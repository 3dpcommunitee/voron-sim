# Reactor for running Klipper in a web browser (Pyodide).
#
# The normal Klipper reactor (klippy/reactor.py) uses greenlets and real time.
# A browser has no greenlets and no threads, so this reactor:
#  - uses a virtual clock (it jumps to the next timer, so a print "runs" fast),
#  - runs pause() as a nested event loop (only timers run inside a pause),
#  - calls "readable" file handlers (the G-code input file) from the main loop only.
# Same public API as klippy/reactor.py. This file is GPLv3, like Klipper.
import os, logging, queue

_NOW = 0.
_NEVER = 9999999999999999.


class ReactorError(Exception):
    pass


class ReactorTimer:
    def __init__(self, callback, waketime):
        self.callback = self.underlying_callback = callback
        self.waketime = waketime
        self.timer_is_running = False


class ReactorCompletion:
    class sentinel: pass

    def __init__(self, reactor):
        self.reactor = reactor
        self.result = self.sentinel
        self.waiting = []

    def test(self):
        return self.result is not self.sentinel

    def complete(self, result):
        self.result = result

    def wait(self, waketime=_NEVER, waketime_result=None):
        r = self.reactor
        while self.result is self.sentinel:
            nt = r._next_timer
            if nt >= waketime or nt >= _NEVER:
                if waketime < _NEVER:
                    r._now = max(r._now, waketime)
                return waketime_result
            r.pause(max(nt, r._now))
        return self.result


class ReactorCallback:
    def __init__(self, reactor, callback, waketime):
        self.reactor = reactor
        self.timer = reactor.register_timer(self.invoke, waketime)
        self.timer.underlying_callback = callback
        self.callback = callback
        self.completion = ReactorCompletion(reactor)

    def invoke(self, eventtime):
        self.reactor.unregister_timer(self.timer)
        res = self.callback(eventtime)
        self.completion.complete(res)
        return self.reactor.NEVER


class ReactorFileHandler:
    def __init__(self, fd, read_callback, write_callback):
        self.fd = fd
        self.read_callback = read_callback
        self.write_callback = write_callback
        self.readable = True


class ReactorMutex:
    def __init__(self, reactor, is_locked):
        self.reactor = reactor
        self.is_locked = is_locked
        self.lock = self.__enter__
        self.unlock = self.__exit__

    def test(self):
        return self.is_locked

    def __enter__(self):
        r = self.reactor
        while self.is_locked:
            if r._next_timer >= _NEVER:
                raise ReactorError("Internal error - mutex deadlock")
            r.pause(max(r._next_timer, r._now))
        self.is_locked = True

    def __exit__(self, type=None, value=None, tb=None):
        self.is_locked = False


class ReactorPreventPause:
    def __init__(self, reactor):
        self.reactor = reactor

    def __enter__(self):
        self.reactor._prevent_pause_count += 1

    def __exit__(self, type=None, value=None, tb=None):
        self.reactor._prevent_pause_count -= 1


class WebReactor:
    NOW = _NOW
    NEVER = _NEVER

    def __init__(self, start_time=1.):
        self._process = False
        self._now = start_time
        self._timers = []
        self._next_timer = self.NEVER
        self._idle_callback = (lambda e, sbt: False)
        self._fds = {}
        self._prevent_pause_count = 0
        self._depth = 0
        self._async_queue = queue.Queue()
        self._latency_callback = (lambda e, pe, rc: None)
        self.max_steps = 50000000

    def monotonic(self):
        return self._now

    # Timers
    def update_timer(self, timer_handler, waketime):
        if timer_handler.timer_is_running:
            return
        timer_handler.waketime = waketime
        self._next_timer = min(self._next_timer, waketime)

    def register_timer(self, callback, waketime=NEVER):
        t = ReactorTimer(callback, waketime)
        self._timers = self._timers + [t]
        self._next_timer = min(self._next_timer, waketime)
        return t

    def unregister_timer(self, timer_handler):
        timer_handler.waketime = self.NEVER
        timers = list(self._timers)
        if timer_handler in timers:
            timers.remove(timer_handler)
        self._timers = timers

    def _check_timers(self, eventtime):
        self._next_timer = self.NEVER
        for t in self._timers:
            waketime = t.waketime
            if eventtime >= waketime and not t.timer_is_running:
                t.waketime = self.NEVER
                t.timer_is_running = True
                try:
                    t.waketime = waketime = t.callback(eventtime)
                finally:
                    t.timer_is_running = False
            if not t.timer_is_running:
                self._next_timer = min(self._next_timer, t.waketime)

    def _recalc_next_timer(self):
        nt = self.NEVER
        for t in self._timers:
            if not t.timer_is_running:
                nt = min(nt, t.waketime)
        self._next_timer = nt

    # Idle notifiers
    def set_idle_notifier(self, callback):
        self._idle_callback = callback

    # Callbacks and completions
    def completion(self):
        return ReactorCompletion(self)

    def register_callback(self, callback, waketime=NOW):
        return ReactorCallback(self, callback, waketime).completion

    def register_async_callback(self, callback, waketime=NOW):
        self._async_queue.put_nowait((ReactorCallback, (self, callback, waketime)))

    def async_complete(self, completion, result):
        self._async_queue.put_nowait((completion.complete, (result,)))

    def _run_async(self):
        while 1:
            try:
                func, args = self._async_queue.get_nowait()
            except queue.Empty:
                break
            func(*args)

    # Pause: run a nested loop of timers until the virtual clock reaches waketime
    def pause(self, waketime):
        if self._prevent_pause_count:
            self.verify_can_pause()
        self._depth += 1
        try:
            steps = 0
            while self._process or self._depth > 0:
                self._run_async()
                self._recalc_next_timer()
                nt = self._next_timer
                if nt > waketime:
                    break
                if nt > self._now:
                    self._now = nt
                self._check_timers(self._now)
                steps += 1
                if steps > self.max_steps:
                    raise ReactorError("Simulation did not finish (too many steps)")
            if waketime < self.NEVER and waketime > self._now:
                self._now = waketime
        finally:
            self._depth -= 1
        return self._now

    def assert_no_pause(self):
        return ReactorPreventPause(self)

    def verify_can_pause(self):
        if self._prevent_pause_count:
            raise ReactorError("Internal error - reactor pause disabled")

    def mutex(self, is_locked=False):
        return ReactorMutex(self, is_locked)

    # File descriptors: files are always "readable"
    def register_fd(self, fd, read_callback, write_callback=None):
        h = ReactorFileHandler(fd, read_callback, write_callback)
        self._fds[fd] = h
        return h

    def unregister_fd(self, file_handler):
        self._fds.pop(file_handler.fd, None)

    def set_fd_wake(self, file_handler, is_readable=True, is_writeable=False):
        file_handler.readable = is_readable

    def set_latency_notifier(self, latency, latency_callback):
        self._latency_callback = latency_callback

    # Main loop
    def run(self):
        self._process = True
        self._prevent_pause_count = 0
        steps = 0
        while self._process:
            self._run_async()
            # timers that are due now
            self._recalc_next_timer()
            if self._next_timer <= self._now:
                self._check_timers(self._now)
                steps += 1
                if steps > self.max_steps:
                    raise ReactorError("Simulation did not finish (too many steps)")
                continue
            # new input (G-code file)
            did = False
            for h in list(self._fds.values()):
                if h.readable and h.read_callback is not None:
                    h.read_callback(self._now)
                    did = True
                    break
            if did:
                continue
            # nothing to read: jump to the next timer
            if self._next_timer >= self.NEVER:
                logging.info("Reactor: nothing left to do")
                break
            self._now = max(self._now, self._next_timer)

    def end(self):
        self._process = False

    def finalize(self):
        pass


Reactor = WebReactor
SelectReactor = PollReactor = EPollReactor = WebReactor
