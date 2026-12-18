# Mainsail in the simulator

This folder is the official Mainsail release v2.19.0
(https://github.com/mainsail-crew/mainsail, GPL-3.0), made by `tools/patch_mainsail.py`.
The Mainsail code is not changed. The script only:

- changes absolute paths (`/assets/...`, `/img/...`, `/fonts/...`) so Mainsail runs from a sub folder,
- sets the page router to hash mode, so a reload works on a static host,
- removes the service worker,
- adds `../js/moonraker/shim.js`, which sends Mainsail's WebSocket and HTTP calls for
  `moonraker.sim` to the simulated Moonraker in the simulator page (`js/moonraker/server.js`).

To update: download `mainsail.zip` from the Mainsail releases, unzip it, and run
`python3 tools/patch_mainsail.py <folder>`.
