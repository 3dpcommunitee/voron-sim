# Voron Sim Kit (download version)

This kit runs a full virtual Voron 2.4 350 on your own computer:

- **Real Klipper** (pinned to commit 9ef7a5b)
- **Simulated BTT Octopus (STM32F446)**: our own program speaks the real Klipper MCU protocol.
  Klipper thinks it talks to a real board. Steppers, endstops, Z switch, probe, heaters,
  thermistors and TMC2209 UART are simulated. The 4 Z corners start with a random tilt, so
  `QUAD_GANTRY_LEVEL` does real work.
- **Real Moonraker** and **real Mainsail**
- The stock Voron 2.4 350 Octopus `printer.cfg` (only the serial line and the Pi temperature
  sensor path are changed).

No real printer is needed. Nothing moves. The simulator is free.
If you want to help, click **Support the community printer** in the Mainsail side bar.

## 1. Install Docker

- **Windows / Mac:** install Docker Desktop and start it.
- **Linux:** `curl -fsSL https://get.docker.com | sh`

## 2. Start the kit

```
git clone https://github.com/3dpcommunitee/voron-sim.git
cd voron-sim/kit
docker compose up -d --build
```

The first build takes 5 to 15 minutes. After that, start takes about 20 seconds.

## 3. Open Mainsail

Open **http://localhost** in your browser. (From another computer: `http://<IP of the computer>`.)

Wait until the dashboard shows "Printer is ready". Then try `G28`, `QUAD_GANTRY_LEVEL`,
heat the bed, or upload a G-code file and print it.

## 4. Connect OrcaSlicer

1. In OrcaSlicer, add the printer **Voron 2.4 350 0.4 nozzle** (system printer).
2. Click the WiFi icon next to the printer name ("Physical printer").
3. Host type: **Octo/Klipper**. Hostname, IP or URL: **localhost:7125**
   (or `<IP of the computer>:7125`). Click **Test**. It must say the connection is OK.
4. Slice. Click **Print** (or Send). The file goes to the virtual printer and starts.
5. The **Device** tab shows Mainsail.

`orca/Voron-2.4-350-Sim-Kit.json` is a ready machine preset with these settings and a
`PRINT_START` start G-code. You can copy it into the OrcaSlicer user folder
(`OrcaSlicer/user/default/machine/`) instead of steps 1 to 3.

## Chamber camera

The Mainsail dashboard has a **Webcam** panel. It shows a simulated chamber camera: a wide
view from the top front left corner of the frame, with a time stamp, like a real chamber camera.
To move it, click **Move camera** (top right of the camera picture). Pick a corner (top left,
top right, bottom left, bottom right, or the old front middle place), then fine adjust height,
closer/farther, turn, tilt and lens angle. The setting is saved in your browser.
It follows the real toolhead position and draws what is printed so far.
Open it alone at `http://localhost/camera/camera.html`. Other colors: in
`printer_data/config/moonraker.conf`, change `stream_url` to for example
`/camera/camera.html?toolhead=orange-blue&filament=2a62d6`.

## Cosmetics (printer colors)

Mainsail's side menu has **Cosmetics (printer colors)** (or open `http://localhost/camera/cosmetics.html`).
It shows the printer standing still. Pick colors for the primary and accent printed parts
(Voron's `[a]_` files are accent), the toolhead, extrusions, rails, motors and panels. The
camera uses the same colors. "Copy share link" makes a link with your colors in it.

## Fault simulator (troubleshooting practice)

Open **http://localhost/faults/** (or "Fault simulator" in the Mainsail side bar). Switch on a
fault, then use the printer the normal way. Klipper is real, so you get the real Klipper error.
Each fault says what you see and what to check on a real printer.

Faults: hotend thermistor open / short / loose, bed thermistor open, hotend heater dead, bed
heater dead, X endstop stuck, X / Y / Z endstop dead, probe dead, probe stuck, Z0 motor dead,
TMC2209 over temperature (X), TMC2209 short to ground (Y), TMC2209 UART not answering (Z),
USB cable unplugged.

After a fault: clear it, then `FIRMWARE_RESTART`. If Klipper does not answer, use the Mainsail
power menu > Klipper > Restart, then `FIRMWARE_RESTART`.

## Printer size (250, 300 or 350)

The kit starts as a Voron 2.4 350. `printer_data/config/sizes/` (also in Mainsail, Machine
page, folder `sizes`) has the stock config for each size:
`printer-250.cfg`, `printer-300.cfg` and `printer-350.cfg`. Only the size values are
different (X/Y/Z limits, Z endstop place, gantry corners, leveling points, brush), with the
values from the official Voron config.

1. Copy the file for your size over `printer_data/config/printer.cfg`
   (or paste its text into printer.cfg in Mainsail).
2. `FIRMWARE_RESTART`. The simulated machine and the chamber camera take the new size
   from printer.cfg.
3. In OrcaSlicer use the same size: `orca/Voron-2.4-250-Sim-Kit.json`,
   `orca/Voron-2.4-300-Sim-Kit.json` or `orca/Voron-2.4-350-Sim-Kit.json`.

## Your files

All data is in `kit/printer_data/` on your computer:

- `config/printer.cfg` - edit it in Mainsail or with any text editor. Then `FIRMWARE_RESTART`.
- `gcodes/` - uploaded G-code files.
- `logs/` - `klippy.log`, `moonraker.log`, `octopus-sim.log`.

To go back to the stock config, delete `printer_data/config/printer.cfg` and restart.

## Commands

| What | Command |
|---|---|
| Stop | `docker compose down` |
| Start again | `docker compose up -d` |
| See logs | `docker compose logs -f` |
| Update | `git pull` then `docker compose up -d --build` |

## Ports

- 80: Mainsail (web page)
- 7125: Moonraker (OrcaSlicer connects here)

If port 80 is used by another program, change `"80:80"` to `"8080:80"` in
`docker-compose.yml` and open `http://localhost:8080`.

## Limits (what is not simulated yet)

- The camera is a 3D drawing, not a photo. Lines are drawn as blocks, no strings or blobs.
- Physics is simple: no resonance, no real filament flow, no layer shift.
- The MCU emulator is a model of the Octopus, not the real firmware code.

## License

GPL-3.0, like Klipper. Config based on VoronDesign/Voron-2 (GPL-3.0).
