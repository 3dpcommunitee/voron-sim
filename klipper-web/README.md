# Real Klipper in the browser

`klippy.zip` is the Klipper host software ("klippy", Python) from
https://github.com/Klipper3d/klipper at commit 9ef7a5b (2026-12-11), GPL-3.0.
It runs in the browser with Pyodide (Python compiled to WebAssembly) in a Web Worker
(`js/klipper-worker.js`). It runs in Klipper **batch mode**: the mode that Klipper's own
test suite uses. Klipper reads printer.cfg, runs the G-code and makes all MCU commands,
but no MCU is connected.

## What was changed (all sources are in this folder or in the zip)

- `klippy/reactor.py` is replaced by `src/reactor.py`: no greenlets (Pyodide does not have
  them) and a virtual clock, so a long print is checked in seconds.
- `klippy/chelper/c_helper.so` is the Klipper C helper code compiled to WebAssembly with
  Emscripten 5.0.3 (`emcc -O2 -fPIC -sSIDE_MODULE=1`), with these changes:
  - `src/serialqueue_stub.c` replaces `serialqueue.c` (no threads, no serial port; the MCU
    commands are counted and dropped) and adds `web_free()`.
  - `src/steppersync-web.patch`: step generation runs at once instead of in a thread.
  - `src/pyhelper-web.patch`: no `prctl()` in the browser.
- `src/chelper-init-web.patch`: load the prebuilt library and use `web_free` for `free`.
- `klippy/webrun.py` (new): starts Klipper in batch mode and returns the log and replies.
- `klippy/webstubs/serial` (new): small stand-in for pyserial (no serial ports).
- `src/aio_executor.py` replaces `klippy/extras/aio_executor.py` (used by virtual_sdcard): no worker thread.
- `mcu-octopus-f446.dict`: the MCU data dictionary, made by building Klipper firmware for
  STM32F446 (BTT Octopus) with arm-none-eabi-gcc 13.2 (`out/klipper.dict`).

## Limits

The MCU is not simulated. In batch mode endstops trigger at the end of each homing move,
probes do not measure, and heater waits (M109/M190/TEMPERATURE_WAIT) return at once.
The 3D animation, heaters and timing on the Dashboard still come from the JavaScript
simulator (`js/printer.js`).
