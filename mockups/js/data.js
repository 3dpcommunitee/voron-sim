// SAMPLE DATA for the mockup. Nothing here is real: no real people, no real money.
// The real site will get this from a server.

export const PRINTER = {
  name: 'Community Voron 2.4 350',
  short: 'Voron #1',
  location: 'Builder\'s shop, USA',
  firmware: 'Klipper v0.13 / Moonraker / Mainsail',
  config: 'Stock Voron 2.4 350 (Octopus, Stealthburner, Revo, textured PEI)',
  viewers: 128,
  uptimeDays: 41,
};

// what the printer is doing now (the camera plays this G-code file)
export const NOW = {
  file: 'benchy.gcode.gz',
  name: '3DBenchy',
  by: 'mira_k',
  votes: 212,
  material: 'ABS',
  color: 0xff7a1a,
  colorName: 'Polymaker ABS Orange',
  grams: 13.5,
  thumb: 'benchy',
};

// money pools ("feed the printer")
export const FUNDS = {
  power: { label: 'Power', balance: 42.18, perDay: 0.86, unit: 'days', note: 'About 6.1 kWh a day at $0.14 a kWh (bed 105 C, chamber closed).' },
  filament: { label: 'Filament', balance: 63.4, perKg: 21.5, shelfKg: 2.4, note: 'Money for the next spools. The vote picks the color and brand.' },
  upgrades: { label: 'Upgrades', balance: 118.75 },
  general: { label: 'General (parts, repairs, hosting)', balance: 27.1 },
  goal: { label: 'Crowdfund: build the printer safely', raised: 1312, target: 5000, backers: 74 },
};

export const FILAMENT_VOTE = [
  { id: 'f1', brand: 'Polymaker', name: 'ABS Galaxy Black', material: 'ABS', color: '#1d1f2a', sparkle: true, price: 22.99, votes: 87, funded: 14.2 },
  { id: 'f2', brand: 'eSun', name: 'ABS+ Fire Engine Red', material: 'ABS', color: '#c8161d', price: 19.99, votes: 64, funded: 19.99 },
  { id: 'f3', brand: 'Polymaker', name: 'ASA Teal', material: 'ASA', color: '#138c8c', price: 24.99, votes: 51, funded: 6.0 },
  { id: 'f4', brand: 'Fusion Filaments', name: 'ABS Signal White', material: 'ABS', color: '#f1f1ec', price: 27.5, votes: 33, funded: 0 },
  { id: 'f5', brand: 'Siraya Tech', name: 'Fibreheart ABS-GF Grey', material: 'ABS-GF', color: '#6d7177', price: 34.99, votes: 22, funded: 0, warn: 'Needs a hardened nozzle (see Upgrades)' },
  { id: 'f6', brand: 'Bambu Lab', name: 'PETG HF Blue', material: 'PETG', color: '#2f6bd8', price: 18.99, votes: 9, funded: 0 },
];

export const SPOOLS = [
  { name: 'Polymaker ABS Orange', color: '#ff7a1a', left: 640, of: 1000, inUse: true },
  { name: 'Polymaker ABS Grey', color: '#8a8d92', left: 1000, of: 1000 },
  { name: 'eSun ABS+ Black', color: '#1b1b1b', left: 780, of: 1000 },
];

export const UPGRADES = [
  { id: 'u1', name: 'Nevermore V6 carbon filter', why: 'Cleans ABS fumes in the chamber. Safer for the shop.', cost: 48, funded: 48, votes: 143, status: 'Installed', link: 'https://github.com/nevermore3d/Nevermore_Micro' },
  { id: 'u2', name: 'Smart plug with power meter', why: 'Shows real power use (kWh) on this page. Can cut power if smoke is found.', cost: 22, funded: 22, votes: 120, status: 'Ordered' },
  { id: 'u3', name: 'Second camera (top view)', why: 'A view from the top. Good to see the whole bed and the first layer.', cost: 35, funded: 29.5, votes: 118, status: 'Funding' },
  { id: 'u4', name: 'Eddy current probe (Beacon or Cartographer)', why: 'Very fast bed mesh and Z offset. Better first layers.', cost: 85, funded: 31.25, votes: 102, status: 'Funding' },
  { id: 'u5', name: 'CAN bus toolhead board (EBB36)', why: 'One cable to the toolhead in place of many wires. Fewer wire breaks.', cost: 42, funded: 10, votes: 77, status: 'Funding' },
  { id: 'u6', name: 'Hardened steel nozzle set', why: 'Lets the printer use glass or carbon filled filament.', cost: 30, funded: 8, votes: 61, status: 'Funding' },
  { id: 'u7', name: 'Filament runout sensor', why: 'Pauses the print when the spool is empty. Saves prints at night.', cost: 15, funded: 0, votes: 58, status: 'Funding' },
  { id: 'u9', name: 'Room air purifier (HEPA + carbon)', why: 'Cleans the room air, not only the chamber. VOC and PM2.5 sensors show if it works.', cost: 140, funded: 62, votes: 131, status: 'Funding' },
  { id: 'u10', name: 'Second heat detector + smoke alarm by the door', why: 'Two detectors, so one bad sensor can not hide a fire. Home Assistant checks both.', cost: 38, funded: 38, votes: 125, status: 'Ordered' },
  { id: 'u8', name: 'Multi-color unit (Box Turtle style)', why: 'Up to 4 colors in one print. Big job, needs many parts.', cost: 320, funded: 0, votes: 49, status: 'Idea' },
];

// The public NEVER sends G-code. They send a model (STL/3MF). The server checks it,
// slices it with the locked community profile, and a moderator looks at it.
export const QUEUE = [
  { id: 'q1', name: 'Calibration Cat', file: 'calicat', by: 'dezign_fan', votes: 164, hours: 0.6, grams: 9, license: 'CC BY', checks: 'pass' },
  { id: 'q2', name: 'Voron Design Cube v7', file: 'voron_cube', by: 'gantry_guy', votes: 151, hours: 1.4, grams: 28, license: 'GPL-3.0', checks: 'pass' },
  { id: 'q3', name: 'Spot the Cow', file: 'spot', by: 'moo_moo', votes: 133, hours: 3.1, grams: 46, license: 'CC0', checks: 'pass' },
  { id: 'q4', name: 'Utah Teapot', file: 'teapot', by: 'tea_time', votes: 97, hours: 1.2, grams: 22, license: 'Public domain', checks: 'pass' },
  { id: 'q5', name: 'Stanford Bunny', file: 'bunny', by: 'hopper', votes: 71, hours: 2.7, grams: 39, license: 'Free, with credit', checks: 'pass' },
  { id: 'q6', name: 'Tolerance Test', file: 'tolerance', by: 'calib_nerd', votes: 38, hours: 0.9, grams: 12, license: 'AGPL-3.0', checks: 'pass' },
];

export const PIPELINE = [
  { step: 'Upload', text: 'You send an STL or 3MF model. Not G-code. Max 50 MB.' },
  { step: 'Auto check', text: 'The server checks the file: it is a real mesh, it fits 350 x 350 x 310 mm, it is not too big (max 6 hours, max 150 g), no bad words in the name.' },
  { step: 'Slice', text: 'The server slices it with the locked community profile (ABS, 0.2 mm, safe speeds). You can not change the G-code.' },
  { step: 'Klipper check', text: 'The G-code runs in the simulator with real Klipper first. If Klipper gives an error, the file stops here.' },
  { step: 'Human review', text: 'A moderator looks at the model and the preview. No weapons, no hate, no copied paid models.' },
  { step: 'Vote', text: 'The file goes in the queue. The community votes. The top file prints next.' },
];

export const MY_SUBMISSIONS = [
  { name: 'phone_stand_v3.stl', stage: 4, note: 'Waiting for a moderator' },
  { name: 'big_vase.3mf', stage: 1, fail: 'Too big: needs 9.2 hours. Max is 6 hours. Make it smaller.' },
];

export const GALLERY = [
  { name: 'Temperature Tower (ABS 260-230 C)', file: 'temptower', date: '2026-12-16', hours: 1.8, grams: 31, votes: 188, result: 'Good. 245 C was best.', went: 'Kept on the shelf for tests' },
  { name: 'Ringing Tower', file: 'ringing_tower', date: '2026-12-15', hours: 0.8, grams: 18, votes: 142, result: 'Small ringing on Y. Input shaper run after.', went: 'Kept for tests' },
  { name: 'String Hell', file: 'stringhell', date: '2026-12-14', hours: 0.5, grams: 6, votes: 96, result: 'Some strings at 0.5 mm retract.', went: 'Recycled into a test part' },
  { name: 'Voron Design Cube v7', file: 'voron_cube', date: '2026-12-12', hours: 1.4, grams: 28, votes: 175, result: 'Good', went: 'Weekly thank-you print: supporter names on the base' },
  { name: 'Calibration Cat', file: 'calicat', date: '2026-12-11', hours: 0.6, grams: 9, votes: 121, result: 'Failed at layer 12 (fell off the bed). Bed cleaned, printed again.', went: 'Recycled', failed: true },
];

export const LEDGER = [
  { date: '2026-12-17', kind: 'in', who: 'anon', pool: 'filament', amount: 5, note: 'Donation' },
  { date: '2026-12-17', kind: 'out', who: '-', pool: 'power', amount: -0.86, note: 'Power, 6.1 kWh (smart plug reading)' },
  { date: '2026-12-16', kind: 'in', who: 'gantry_guy', pool: 'upgrades', amount: 20, note: 'For: Eddy current probe' },
  { date: '2026-12-16', kind: 'out', who: '-', pool: 'upgrades', amount: -22, note: 'Bought: smart plug (receipt #1043)' },
  { date: '2026-12-15', kind: 'in', who: 'mira_k', pool: 'power', amount: 10, note: 'Donation' },
  { date: '2026-12-14', kind: 'out', who: '-', pool: 'filament', amount: -21.5, note: 'Bought: Polymaker ABS Orange 1 kg (receipt #1042)' },
  { date: '2026-12-13', kind: 'out', who: '-', pool: 'general', amount: -6.2, note: 'Hosting (small cloud server, 1 month)' },
  { date: '2026-12-12', kind: 'in', who: 'anon', pool: 'general', amount: 15, note: 'Donation' },
];

// what the crowdfund pays for. Same numbers as the launch page (launch/). Safety and air come first.
export const BUILD = [
  { what: 'Fire suppression (auto extinguisher, smoke + heat detectors, thermal fuse, auto power cut, metal tray)', cost: 450, group: 'Safety', safety: true },
  { what: 'Air purification (Nevermore, room HEPA + carbon cleaner, VOC and PM2.5 sensors)', cost: 350, group: 'Air', safety: true },
  { what: 'Monitoring + Home Assistant (HA box, Zigbee, power-meter plugs, temp and humidity sensors)', cost: 300, group: 'Monitoring', safety: true },
  { what: 'UPS battery backup (safe stop on power loss)', cost: 150, group: 'Safety', safety: true },
  { what: 'Voron 2.4 350 kit with shipping', cost: 1700, group: 'Printer' },
  { what: 'Cameras + Raspberry Pi 5', cost: 350, group: 'Printer' },
  { what: 'Filament (6 months)', cost: 350, group: 'Running' },
  { what: 'Spare parts and tools', cost: 250, group: 'Printer' },
  { what: 'Website and servers (1 year)', cost: 250, group: 'Running' },
  { what: 'Subscriptions and power', cost: 350, group: 'Running' },
  { what: 'Payment and platform fees', cost: 250, group: 'Running' },
  { what: 'Reserve (for surprises)', cost: 250, group: 'Running' },
];

export const MONTHLY = [
  { m: 'Jul', in: 210, out: 95 }, { m: 'Aug', in: 260, out: 140 }, { m: 'Sep', in: 190, out: 160 },
  { m: 'Oct', in: 320, out: 210 }, { m: 'Nov', in: 410, out: 260 }, { m: 'Dec', in: 280, out: 150 },
];

export const CHAT_USERS = {
  mira_k: { color: '#ff9f43', badge: 'supporter' },
  gantry_guy: { color: '#54a0ff', badge: 'builder' },
  dezign_fan: { color: '#1dd1a1' },
  moo_moo: { color: '#feca57' },
  calib_nerd: { color: '#ff6b6b', badge: 'supporter' },
  tea_time: { color: '#c8d6e5' },
  hopper: { color: '#a29bfe' },
  printer_mod: { color: '#ff5252', badge: 'mod' },
  klippy: { color: '#4caf50', badge: 'bot' },
};

export const CHAT = [
  { u: 'klippy', t: 'Print started: 3DBenchy (voted by 212 people). Bed 105 C, nozzle 250 C.' },
  { u: 'gantry_guy', t: 'that first layer looks clean' },
  { u: 'mira_k', t: 'my benchy is finally printing!!' },
  { u: 'calib_nerd', t: 'what pressure advance is it on?' },
  { u: 'printer_mod', t: '0.042 for this ABS. You can see all settings in the Printer config page.' },
  { u: 'klippy', t: 'mira_k gave $10 to Power. Thank you! Power now: 49 days.', don: true },
  { u: 'moo_moo', t: 'vote for the cow next 🐄' },
  { u: 'dezign_fan', t: 'cat is #1 in the queue, sorry cow' },
  { u: 'hopper', t: 'is the nevermore on? smells nice from here lol' },
  { u: 'printer_mod', t: 'Yes, Nevermore is on. Chamber is 52 C.' },
];

// random chat lines so the page looks alive
export const CHAT_RANDOM = [
  ['tea_time', 'the overhang on the bow looks good'],
  ['gantry_guy', 'QGL was 0.006 mm this morning, nice'],
  ['dezign_fan', 'how many hours left?'],
  ['calib_nerd', 'input shaper numbers please 🙏'],
  ['printer_mod', 'Shaper: mzv X 62.4 Hz, ei Y 41.2 Hz.'],
  ['moo_moo', 'can we do a teapot in teal after the vote?'],
  ['hopper', 'voted galaxy black for the next spool'],
  ['mira_k', 'this is so cool'],
];

export const RULES = [
  'Be nice. No hate, no spam, no links to sell things.',
  'You can not send G-code or control the printer. Only moderators can pause, stop or start a print.',
  'Send models (STL or 3MF) only. Every file is checked by the server, sliced with the locked profile, tested in the simulator and looked at by a person.',
  'No weapons, weapon parts, or copied paid models.',
  'Donations are gifts (not tax-deductible). They pay for safety gear, power, filament, parts and hosting. All money in and out is on the Funds page.',
  'One free vote a day for each item. A bigger gift does not give more votes (votes can not be bought).',
  'Donor month: for the first month after the build, only supporters (any gift, any size) can send and vote on prints. Supporters control the printer only through the checked queue, never with raw G-code.',
];

// Donor month: the first month after the build and calibration
export const DONOR_MONTH = { on: true, day: 12, days: 30, supporters: 74 };

// What supporters get (all cost $0). No mailed rewards, no paid features, no extra votes.
export const PERKS = [
  'Your name on the supporters wall (or stay anonymous)',
  'A supporter badge in the chat',
  'Donor month: you pick and queue the first month of prints',
  'The live build stream (supporters only)',
  'A weekly thank-you print on camera with supporter names',
];

// Home Assistant sensors in the printer room (sample values, they move a little)
export const MONITOR = [
  { id: 'smoke', name: 'Smoke detector', kind: 'state', value: 'Clear', ok: true, note: 'Trips the smart plug and the alarm' },
  { id: 'heat', name: 'Heat detector (over printer)', kind: 'num', value: 31.2, unit: '°C', warn: 55, alarm: 70 },
  { id: 'chamber', name: 'Chamber temperature', kind: 'num', value: 52.3, unit: '°C', warn: 65, alarm: 75 },
  { id: 'voc', name: 'VOC (room)', kind: 'num', value: 118, unit: 'ppb', warn: 400, alarm: 1000, dec: 0 },
  { id: 'pm25', name: 'PM2.5 (room)', kind: 'num', value: 4.1, unit: 'µg/m³', warn: 25, alarm: 55 },
  { id: 'nevermore', name: 'Nevermore filter', kind: 'state', value: 'On, carbon 71% left', ok: true },
  { id: 'power', name: 'Power use (smart plug)', kind: 'num', value: 248, unit: 'W', warn: 900, alarm: 1100, dec: 0 },
  { id: 'kwh', name: 'Energy today', kind: 'num', value: 3.42, unit: 'kWh', dec: 2 },
  { id: 'ups', name: 'UPS', kind: 'state', value: 'On line power, battery 100%, 38 min', ok: true },
  { id: 'fire', name: 'Fire suppression (auto extinguisher)', kind: 'state', value: 'Ready, pressure OK', ok: true },
  { id: 'door', name: 'Room door', kind: 'state', value: 'Closed', ok: true },
  { id: 'ha', name: 'Home Assistant automations', kind: 'state', value: '6 of 6 active', ok: true, note: 'Smoke or heat alarm: cut power, stop print, alert moderators' },
];

// supporters wall (sample names). Amounts are never shown.
export const SUPPORTERS = {
  total: 74, anonymous: 21,
  names: ['mira_k', 'gantry_guy', 'calib_nerd', 'tea_time', 'hopper', 'moo_moo', 'dezign_fan', 'printer_mod',
    'ZeroOffset', 'QGL_Queen', 'BeltTension', 'ABS_Andy', 'PEI_Pete', 'NozzleNinja', 'ShaperSam', 'FirstLayerFred',
    'KlipperKid', 'StealthBurner99', 'TapTapTap', 'VoronVet', 'CanBusCarl', 'Nevermore_Nora', 'BedMeshBen',
    'ExtruderEmma', 'PIDPaul', 'Rail_Rita', 'ZHopZoe', 'HotendHank', 'SpoolSally', 'TimelapseTom', 'GyroidGina',
    'BridgeBob', 'PurgeLinePat', 'CoolingCody', 'HeatsetHeidi', 'MicroSwissMo', 'Fusion_Faye', 'WireLoomWill',
    'OctopusOlly', 'ThermistorTess', 'CrimpChris', 'BowdenBeth', 'ChamberCharlie', 'RetractRay', 'LDO_Lou',
    'MeshMaya', 'InputIvy', 'OrcaOscar', 'SliceSteve', 'BrimBrenda', 'SkirtSkye', 'SeamSeb', 'TreeTrina'],
  weekly: { title: 'Thank-you plaque #3', date: '2026-12-14', file: 'voron_cube', note: '53 names on the base, printed live on camera. Kept on the wall behind the printer.' },
};

// the build (streamed live for supporters only), then calibration, then donor month
export const BUILD_LOG = [
  { step: 'Unbox and check every part', done: true, date: '2026-12-01', stream: '2 h 10 m' },
  { step: 'Frame (squared to 0.1 mm)', done: true, date: '2026-12-02', stream: '3 h 05 m' },
  { step: 'A/B drives and gantry', done: true, date: '2026-12-04', stream: '4 h 20 m' },
  { step: 'Z drives and belts', done: true, date: '2026-12-06', stream: '2 h 45 m' },
  { step: 'Bed, heater, thermal fuse', done: true, date: '2026-12-07', stream: '1 h 50 m' },
  { step: 'Electronics: Octopus, Pi 5, power supply, wiring', done: true, date: '2026-12-09', stream: '5 h 30 m' },
  { step: 'Stealthburner, Clockwork 2, Revo hotend', done: true, date: '2026-12-11', stream: '3 h 15 m' },
  { step: 'Safety install: auto extinguisher, smoke + heat detectors, metal tray, UPS', done: true, date: '2026-12-12', stream: '2 h 40 m' },
  { step: 'Home Assistant: sensors, power-meter plug, automations (smoke = power cut)', done: true, date: '2026-12-13', stream: '2 h 05 m' },
  { step: 'Klipper, Moonraker, Mainsail, first power on', done: true, date: '2026-12-14', stream: '1 h 55 m' },
  { step: 'Calibration: PID, QGL, Z offset, bed mesh, input shaper, pressure advance, flow', now: true, date: '2026-12-18', stream: 'LIVE now' },
  { step: 'Test prints (Voron cube, temp tower, tolerance) and a 24 h burn-in with a person watching', date: 'next' },
  { step: 'Safety test: smoke alarm cuts power, UPS safe stop, fire suppression check', date: 'next' },
  { step: 'Donor month starts: supporters pick and queue the prints', date: 'after tests' },
  { step: 'Open to everyone', date: 'after donor month' },
];

export const SAFETY = [
  { name: 'Thermal runaway protection', state: 'On (Klipper verify_heater)', ok: true },
  { name: 'Smoke and heat detectors', state: 'OK. Home Assistant cuts power with the smart plug and alerts moderators.', ok: true },
  { name: 'Air (VOC and PM2.5 sensors, Nevermore filter, room exhaust)', state: 'OK. Shown live on the Live page.', ok: true },
  { name: 'UPS (battery backup)', state: 'Klipper and Home Assistant stay on for a safe stop if power goes out.', ok: true },
  { name: 'Fire extinguisher (automatic, over the printer)', state: 'Installed', ok: true },
  { name: 'Person on call', state: 'Moderator online: printer_mod', ok: true },
  { name: 'Night mode', state: 'No new print after 11 PM local time', ok: true },
  { name: 'Spaghetti detection (camera AI)', state: 'Planned upgrade', ok: false },
];

export const MOD_PENDING = [
  { name: 'phone_stand_v3.stl', by: 'gantry_guy', size: '82 x 70 x 95 mm', hours: 1.9, grams: 34, auto: ['Mesh OK', 'Fits the bed', 'Sliced', 'Klipper check: no errors'], flags: [] },
  { name: 'cable_clip_x20.3mf', by: 'calib_nerd', size: '120 x 90 x 8 mm', hours: 0.7, grams: 11, auto: ['Mesh OK', 'Fits the bed', 'Sliced', 'Klipper check: no errors'], flags: [] },
  { name: 'toy_blaster_part.stl', by: 'new_user_77', size: '180 x 40 x 30 mm', hours: 2.2, grams: 48, auto: ['Mesh OK', 'Fits the bed', 'Sliced', 'Klipper check: no errors'], flags: ['Name word: "blaster" (look at it)', 'New account (1 day)'] },
];
