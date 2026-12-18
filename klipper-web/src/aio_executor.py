# Web version of klippy/extras/aio_executor.py (no threads in the browser):
# the work runs at once in the caller.
#
# This file may be distributed under the terms of the GNU GPLv3 license.

class WrapperAIO:
    def __init__(self, executor, object):
        self.object = object
        self.executor = executor
    def __getattr__(self, name):
        attr = getattr(self.object, name)
        if not callable(attr):
            return attr
        def proxy(*args, **kwargs):
            return self.executor.submit(attr, *args, **kwargs)
        return proxy

class Executor:
    def __init__(self, reactor, thread_name=""):
        self.reactor = reactor
    def submit(self, fn, *args, **kwargs):
        return fn(*args, **kwargs)
    def wrap_obj(self, object):
        return WrapperAIO(self, object)
    def join(self):
        pass

class Dispatcher:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
    def allocate_executor(self, name=""):
        return Executor(self.reactor, name)

def load_config(config):
    return Dispatcher(config)
