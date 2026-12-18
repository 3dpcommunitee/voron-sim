# Voron 2.4 350 Simulator

A free simulator of a stock **Voron 2.4 350** printer that runs **Klipper**, in your web browser.
No install, no account, no server. Your files stay on your computer.

**Use it:** https://3dpcommunitee.github.io/voron-sim/

## What it does

- **Real Mainsail** (v2.19.0, the real web app, not a copy) on the "Mainsail (real)" page. It talks to a simulated Moonraker (`js/moonraker/server.js`) that runs in the same page, so nothing goes on the network. Home, jog, heat, console, macros, upload and print, pause, cancel, print history and the printer.cfg editor work. Mainsail and the Dashboard show the same simulated printer. See mainsail/SIMULATOR.md.
- **Download kit** (`kit/`): real Klipper + simulated Octopus board + real Moonraker + Mainsail in Docker on your own computer. OrcaSlicer connects to it like a real printer. See kit/README.md.
- **Real Voron frame**: frame, gantry and X beam are meshes from the official Voron 2.4 CAD, stretched to 350 size (see models/README.md).
- **Chamber camera**: the Mainsail Webcam panel shows a simulated camera at the front of the bed (`camera.html`), and the "Camera" button puts the 3D view there. Toolhead colors can be changed (black/red, orange/blue, ...).
- **Dashboard** in the style of Klipper web interfaces (Mainsail-like): status, toolhead (Home all, Home X/Y/Z, QGL, jog arrows, extrude), temperatures with presets and a chart, macros as buttons, fan/speed/flow sliders, emergency stop.
- **Prepare page (slicer)**: an OrcaSlicer-style plate. Add STL or OBJ files (or the 10 sample models), drag them on the bed, move, rotate, scale, lay flat, copy, arrange, and download the plate as one STL. Objects outside the 350 x 350 x 310 build volume turn orange. The plate is kept in this browser.
- **Slicer (runs in your browser)**: OrcaSlicer-style basics. Cuts the plate into layers, makes walls (inner first, outer last, seam at the back), top and bottom solid layers, sparse infill (grid, lines, triangles), skirt, purge line, retraction and fan. Settings: material (PLA, PETG, ABS, ASA), temperatures, layer height, line width, wall loops, top/bottom layers, infill, speeds. The G-code goes to My G-Code Files and opens in Preview.
- **More slicer settings**: supports (normal, threshold angle, on build plate only, interface layers), brim, ironing, gyroid infill, seam position (back, nearest, random), wall order (inner-outer or outer-inner), Z hop.
- **Real Klipper in the browser**: "Check with real Klipper" (Machine page and Preview page) runs the real Klipper host code (Python, via Pyodide/WebAssembly, in a Web Worker) in batch mode with your printer.cfg and G-code. You get the exact Klipper messages (config errors, "Move out of range", ...) and Klipper's print time. The first run downloads about 14 MB, later runs start at once. See klipper-web/README.md.
- **Preview page**: the sliced G-code is run in the virtual printer, then shown layer by layer and colored by line type (outer wall, inner wall, infill, top, bottom, skirt...) with the time for each type, like OrcaSlicer. "Print" sends it to the Device tab (the dashboard) and starts it. The dashboard 3D view also has "Color: line type". Polygon math: Clipper (Boost license, vendor/CLIPPER-LICENSE.txt).
- **3D printer model**: the toolhead (Stealthburner + Clockwork 2.5 + Revo hotend + X carriage) and the 350 bed plate are meshes made from the official Voron CAD files (see models/README.md). Frame, flying gantry, X/Y/Z endstops (light green when hit), purge bucket and brush are simple shapes. The status LEDs change color. The print shows as solid 3D lines.
- **Playback** at real speed, with a speed slider from 1x to 1000x and a time slider.

- **printer.cfg editor** with a checker. It shows errors and warnings as you type, with the same error text that Klipper gives. Click an error to go to the line.
- **Console**. Send G-code (`G28`, `QUAD_GANTRY_LEVEL`, `G1 X100 F6000`, `M109 S240` ...). Your `[gcode_macro]` macros run too (Jinja templates are supported).
- **10 sample prints** (5 fun, 5 calibration) sliced for the stock Voron 2.4 350. Credits and licenses: `prints/README.md`.
- **Your files stay in your browser** (IndexedDB). Upload, "Upload & print", or drag a file onto the page.
- **G-code file runner**. Open a sliced file, or make a test cube. It runs in the virtual printer, stops at the first error (like Klipper), and gives print time and filament used.
- **3D view** of all moves. Use the slider to step through the print. Color by height or speed.
- **Learn an error**: short examples of common Klipper errors (move before home, out of range, cold extrude, too much plastic ...).
- Works on phones (the Android app comes later).

## What is real and what is a model

| Part | Status |
|---|---|
| Config parser and checks | Copies Klipper rules and error text for the common sections |
| Homing, range, extrude checks | Copies Klipper rules and error text |
| Macros (Jinja templates) | Safe subset of Jinja (no `eval`) |
| Print time | Estimate. No look-ahead, so it is a little high |
| Heaters, probe, QGL | Simple models |
| Real Klipper code in the browser | Done for checks: "Check with real Klipper" runs real klippy (batch mode) in WebAssembly. The live Dashboard still uses the JS simulator |

## Run it on your computer

Any static web server works. Example:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. (Opening `index.html` as a file does not work, because browsers block JavaScript modules from `file://`.)

## Tests

```
node tests/run.mjs
```

## License

GPL-3.0 (see `LICENSE`).
The stock config is based on the Voron Design `Voron2_Octopus_Config.cfg` (GPL-3.0).
The 3D view uses [three.js](https://threejs.org) (MIT, see `vendor/THREE-LICENSE.txt`).
This project is not made by or connected to Voron Design or the Klipper project.
