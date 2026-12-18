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

- No camera picture yet (planned: a camera view like a real chamber camera).
- Physics is simple: no resonance, no real filament flow, no layer shift.
- The MCU emulator is a model of the Octopus, not the real firmware code.

## License

GPL-3.0, like Klipper. Config based on VoronDesign/Voron-2 (GPL-3.0).
