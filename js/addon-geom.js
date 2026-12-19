// Where the add-ons are on a Voron 2.4 (printer coordinates of the nozzle tip), for the 3D model
// (js/addons.js) and the simulated G-code (js/printer.js). No three.js here, so Node tests can use it.

// The add-ons the user picked on the Cosmetics page: { bt, sc (tools, 0 = off), fx }
let current = { bt: false, sc: 0, fx: false };
export function setAddons(a) {
  current = { bt: !!(a && a.bt), sc: Math.max(0, parseInt(a && a.sc, 10) || 0), fx: !!(a && a.fx) };
  if (current.sc === 1) current.sc = 0;
}
export const getAddons = () => current;

// How many StealthChanger tools fit on the front of a Voron 2.4 (StealthChanger wiki, Docks.md:
// a Stealthburner needs 76 mm, the gantry needs 20 mm each side; the front extrusion is X + 120).
export const maxTools = (X) => Math.max(2, Math.min(6, Math.floor((X + 120 - 40) / 76)));

// Nozzle tip of a tool in dock i of n (the dock's cup blocker). The dock hangs from the front top
// extrusion (CAD frame: top extrusion centre at Y -30, Z = Z max + 161.9).
export function dockPos(i, n, X, Zmax) {
  return [X / 2 + (i - (n - 1) / 2) * 76, 12.9, Zmax + 161.9 - 169];
}

// StealthChanger dock path (DraftShift StealthChanger Klipper/Toolhead_T0.cfg, params_sc_path),
// offsets from the dock position. Dropoff runs it in order: the last two points are after the
// tool is in the dock (shuttle goes down 10 mm and back 16 mm). Pickup runs it backwards.
export const SC_PATH = [{ y: 9.5, z: 4 }, { y: 9.5, z: 2 }, { y: 5.5, z: 0 }, { y: 0, z: 0, f: 0.5 }, { y: 0, z: -10 }, { y: 16, z: -10 }];
export const SC_IN_DOCK = 3; // index of the point where the tool sits in the dock

// FilamATrix: the Beefy Depressor screw tip (gantry, left side, near the rear). The cutting arm
// (left side of the toolhead, from X -40) touches it with the nozzle at X = CUT_X; full cut
// is CUT_PUSH mm more to the left.
export const CUT_X = 30, CUT_PUSH = 8;
export const cutY = (Y) => Y - 10;

// AFC lane LED colors (AFC-Klipper-Add-On config/AFC.cfg defaults, R,G,B)
export const AFC_LED = { ready: '#00cc00', loading: '#ffffff', loaded: '#0000ff', fault: '#ff0000', off: '#000000' };
