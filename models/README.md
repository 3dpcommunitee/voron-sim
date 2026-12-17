# 3D models

These mesh files are made from the official Voron Design CAD files. They are GPL-3.0, the same
license as this project.

| File | Made from | Source | License |
|---|---|---|---|
| stealthburner.vsm.gz | Stealthburner_CW2.5_Assembly.step (Stealthburner + Clockwork 2.5 + Revo Voron hotend + X carriage) | https://github.com/VoronDesign/Voron-Stealthburner (CAD/) | GPL-3.0 |
| bed350.vsm.gz | MIC6_Bed_V2_350.step (350 mm bed plate) | https://github.com/VoronDesign/Voron-2 (Drawing_DXFs/Build_Plate/) | GPL-3.0 |

How they were made: the STEP files were meshed with OpenCascade (OCP), screws, inserts, magnets
and small electronics were left out, the parts were grouped by color (main color, red accent,
fans, metal, motor, LEDs) and packed into a small binary format (`VSM1`, 16-bit positions).
`js/model-loader.js` reads the format. Units are mm, Z is up, the nozzle tip is at (0, 0, 0).
The frame, gantry and other parts are still simple shapes.
