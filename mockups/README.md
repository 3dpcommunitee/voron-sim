# Community Printer mockup

A clickable mockup of the web page for the real community Voron 2.4 350
(step 3 of the plan). **Sample data only. No real money moves.**

Open it: https://3dpcommunitee.github.io/voron-sim/mockups/

## Pages

| Page | What it shows |
|---|---|
| Live | 3D "chamber camera" (front, low, wide angle, timestamp, like the real camera), Mainsail-style status (file, progress, layer, height, filament, speed, position), temperatures with a chart, "Feed the printer" (power and filament gauges), up next, community chat with donation messages |
| Print queue | Vote on checked files only (1 free vote a day). Send a model (STL/3MF only, G-code is refused). The 6 checks a file goes through. "My files" with progress |
| Filament | Vote on the next spool, fund a spool, spools on the shelf, filament fund |
| Upgrades | Upvote and fund upgrades (Funding, Ordered, Installed, Idea), suggest an upgrade |
| Funds | Crowdfund goal, 4 money pools, money in and out by month, running costs, full ledger with CSV download |
| Done prints | Every finished (or failed) print, and where it went |
| About and rules | How it works, rules, safety, the printer, how the real site keeps the printer safe |
| Donor month | Banner on Live and Print queue. For the first month after the build only supporters send and vote on prints (checked queue only). A mock gift makes you a supporter; a demo button switches between viewer and supporter. Moderators can turn it on or off |
| Safety and air | Live page panel with Home Assistant sensors: smoke, heat, chamber, VOC, PM2.5, Nevermore, power, energy, UPS, fire suppression, automations |
| Build stream | Supporters-only live build (locked for viewers), past streams, build log from unboxing to donor month |
| Supporters | Supporters wall (no amounts, anonymous allowed), weekly thank-you print |
| Moderator | What a moderator sees: approve or reject files, chat tools, pause/resume/cancel/emergency stop, action log, "Test smoke alarm" demo (power cut, Klipper shutdown, UPS, alerts) and "finish this print now" (the top voted file prints next) |

## How it is made

- Plain HTML, CSS and JavaScript. No build. Same strict Content-Security-Policy as the simulator.
- `js/camera.js`: the camera. A real sample G-code file (`../prints/benchy.gcode.gz`) plays on the
  printer model, so the toolhead moves and the print grows. A lens shader adds the wide angle
  (barrel) look, vignette and sensor noise. Camera views: chamber (front), top, nozzle.
  The speed menu is only for the demo. The real camera is always 1x.
- `js/printer-model.js` and `js/model-loader.js`: copies of the simulator files (Voron CAD toolhead
  and bed), with orange and blue parts like the real printer.
- `vendor/three.mock.min.js`: three.js r187 (MIT) with the extra parts the camera needs
  (shader, render target, point light, canvas texture).
- `js/data.js`: all sample data (names, votes, money). The real site gets this from a server.
- `thumbs/*.png`: pictures of the sample models, made from `../prints/stl/` with `thumbs/make.html`.
- Votes, chat, "donations" and uploads are kept only in your browser (localStorage).
  Clear the site data to reset.
