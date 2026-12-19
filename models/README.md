# 3D models

These mesh files are made from the official Voron Design CAD files. They are GPL-3.0, the same
license as this project.

| File | Made from | Source | License |
|---|---|---|---|
| stealthburner.vsm.gz | Stealthburner_CW2.5_Assembly.step, built with tools/build_stealthburner.py, one mesh per printed piece (Stealthburner + Clockwork 2.5 + Revo Voron hotend + X carriage) | https://github.com/VoronDesign/Voron-Stealthburner (CAD/) | GPL-3.0 |
| printer_static.vsm.gz, printer_gantry.vsm.gz, printer_xbeam.vsm.gz | Voron 2.4 full assembly STEP (250 size, exported from the official Voron-2 CAD), stretched to the 350 size | https://github.com/VoronDesign/Voron-2 (CAD/) | GPL-3.0 |
| boxturtle.vsm.gz | BT_V1.1_release.step (CAD/Cad.zip) and the Voron hard mount legs (STLs/Voron_Hard_Mounts/turtle_leg_*_x4.stl), built with tools/build_addons.py | https://github.com/ArmoredTurtle/BoxTurtle | GPL-3.0 |
| sc_shuttle.vsm.gz, sc_backplate.vsm.gz | SC V1.1 Shuttle + extras.step, CAD/Backplates/StealthBurner.step (tools/build_addons.py) | https://github.com/DraftShift/StealthChanger | GPL-3.0 |
| sc_dock.vsm.gz | CAD/Dock.step: Stealthburner dock, cup blocker (tools/build_addons.py) | https://github.com/DraftShift/ModularDock | GPL-3.0 |
| knomi.vsm.gz | KNOMI1/Customized Printed Parts/StealthBurner Main Body for KNOMI.STL (tools/build_addons.py) | https://github.com/bigtreetech/KNOMI | repo has no LICENSE file; the part is a changed Voron Stealthburner main body (GPL-3.0) |
| filamatrix.vsm.gz, fx_depressor.vsm.gz | CAD/Stealthburner_FilamATrix.step.zip (Clockwork 2 parts) and CAD/beefy_depressor_mount_assembly.step (tools/build_addons.py) | https://github.com/thunderkeys/FilamATrix | GPL-3.0 |
| bed350.vsm.gz | MIC6_Bed_V2_350.step (350 mm bed plate) | https://github.com/VoronDesign/Voron-2 (Drawing_DXFs/Build_Plate/) | GPL-3.0 |

How they were made: the STEP files were meshed with OpenCascade (OCP), screws, inserts, magnets
and small electronics were left out, the parts were grouped by color (main color, red accent,
fans, metal, motor, LEDs) and packed into a small binary format (`VSM1`, 16-bit positions).
`js/model-loader.js` reads the format. Units are mm, Z is up, the nozzle tip is at (0, 0, 0).

Frame, gantry and X beam (`tools/build_frame350.py`): the 250 size assembly was meshed with
`tools/ocp_mesh.py` (skip list `tools/frame_skip.txt`: screws, nuts, the X carriage, the bed,
the Z belts and the Z endstop). Then it was made 350 size: +100 mm on X and Y (cut at the bed
centre) and +100 mm on Z for the frame (cut at z 120). Long parts (extrusions, rails, belts,
panels) are stretched; small parts move with their side. Only the Octopus controller and the
350 skirts are kept from the alternatives in the CAD. Three files, because the parts move:
`printer_static` (frame, skirts, electronics, panels), `printer_gantry` (moves in Z, origin = X
beam centre height) and `printer_xbeam` (moves in Y, origin = X beam centre).

Add-ons (`tools/build_addons.py`, shown by `js/addons.js`): each STEP was meshed with
`tools/ocp_mesh.py` (env `KEEP=<regex>` meshes only the parts named; used for the big FilamATrix and
Modular Dock assemblies that hold many options). Colors follow the official print file prefixes:
`[a]_` accent, `[f]_` flex (TPU), `[c]_` / `[o]_` / `[w]_` diffusers (shown as LED light), the
rest main color. The StealthChanger parts are moved onto the Stealthburner with the MGN12H block
(it is in both CADs). The dock origin is the nozzle tip of a docked tool. The Box Turtle spools are
basic shapes (the CAD has no spools).
