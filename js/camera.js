// Simulated chamber camera (the Mainsail webcam). Two modes:
// 1. Browser version: camera.html is inside Mainsail inside the simulator page. The page's own
//    3D scene is drawn from the camera place (window.top.__voronCamera).
// 2. Download kit: camera.html is served by nginx. It makes its own 3D scene and follows the
//    printer through the Moonraker websocket (toolhead position, print file and file position).
const canvas = document.getElementById('cam');
const ts = document.getElementById('ts');
const msg = document.getElementById('msg');
const params = new URLSearchParams(location.search);

function clock() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const h = d.getHours() % 12 || 12;
  ts.textContent = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(h)}:${p(d.getMinutes())}:${p(d.getSeconds())}${d.getHours() < 12 ? 'AM' : 'PM'}`;
}
clock();
setInterval(clock, 1000);

let host = null;
try { host = window.top && window.top !== window && window.top.__voronCamera; } catch { host = null; }

if (host) {
  const detach = host.attach(canvas);
  addEventListener('pagehide', detach);
} else {
  standalone().catch((e) => { msg.textContent = 'Camera error: ' + e.message; console.error(e); });
}

// ------------------------------------------------------------------ kit mode
// G-code to line segments. "Time" of each segment = byte offset of its line in the file, so
// Moonraker's virtual_sdcard.file_position tells how much is printed.
export function parseGcode(bytes) {
  const seg = [], info = [];
  const dec = new TextDecoder('latin1');
  let x = 0, y = 0, z = 0, e = 0, absXYZ = true, absE = true, start = 0;
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 10) continue;
    const off = start;
    let line = dec.decode(bytes.subarray(start, i));
    start = i + 1;
    const sc = line.indexOf(';'); if (sc >= 0) line = line.slice(0, sc);
    line = line.trim().toUpperCase();
    if (!line) continue;
    const words = line.split(/\s+/), cmd = words[0];
    const val = {};
    for (const w of words.slice(1)) { const k = w[0], v = parseFloat(w.slice(1)); if (!Number.isNaN(v)) val[k] = v; }
    if (cmd === 'G90') { absXYZ = true; absE = true; } else if (cmd === 'G91') { absXYZ = false; absE = false; }
    else if (cmd === 'M82') absE = true; else if (cmd === 'M83') absE = false;
    else if (cmd === 'G92') { if ('E' in val) e = val.E; if ('X' in val) x = val.X; if ('Y' in val) y = val.Y; if ('Z' in val) z = val.Z; }
    else if (cmd === 'G0' || cmd === 'G1' || cmd === 'G2' || cmd === 'G3') {
      const nx = 'X' in val ? (absXYZ ? val.X : x + val.X) : x;
      const ny = 'Y' in val ? (absXYZ ? val.Y : y + val.Y) : y;
      const nz = 'Z' in val ? (absXYZ ? val.Z : z + val.Z) : z;
      let de = 0;
      if ('E' in val) { de = absE ? val.E - e : val.E; e = absE ? val.E : e + val.E; }
      if (nx !== x || ny !== y || nz !== z) {
        seg.push(x, y, z, nx, ny, nz);
        info.push({ type: de > 0 && (nx !== x || ny !== y) ? 'extrude' : 'travel', t0: off, dt: 0, speed: 0 });
      }
      x = nx; y = ny; z = nz;
    }
  }
  return { seg, info };
}

async function standalone() {
  const { Viewer } = await import('./viewer.js');
  const viewer = new Viewer(document.getElementById('hold'));
  viewer.colorMode = 'filament';
  window.__camViewer = viewer;
  viewer.filamentColor = parseInt(params.get('filament') || 'd2232a', 16);
  if (params.get('toolhead')) viewer.model.setToolheadColors(params.get('toolhead'));
  else {
    // colors from the Cosmetics page (same site), and live changes
    const cos = () => { try { const c = JSON.parse(localStorage.getItem('voronsim.cosmetics') || 'null'); if (c) viewer.model.setCosmetics(c); } catch { /* ignore */ } };
    cos();
    addEventListener('storage', (e) => { if (e.key === 'voronsim.cosmetics') cos(); });
  }
  viewer.attachCamera(canvas);
  addEventListener('resize', () => viewer.render());

  let file = '', pos = 0, live = null, loaded = '', state = '', phys = false;
  const show = () => {
    if (loaded && viewer.n) viewer.showTime(state === 'complete' ? Infinity : pos);
    if (live) viewer.setToolhead(live[0], live[1], live[2], state === 'printing' ? 'extrude' : 'idle');
    viewer.render();
  };
  const loadFile = async (name) => {
    loaded = '';
    if (!name) { viewer.setPath([], []); show(); return; }
    msg.textContent = 'Loading ' + name + ' ...';
    const res = await fetch('/server/files/gcodes/' + name.split('/').map(encodeURIComponent).join('/'));
    if (!res.ok) { msg.textContent = 'Cannot load ' + name; return; }
    const { seg, info } = parseGcode(new Uint8Array(await res.arrayBuffer()));
    if (name !== file) return; // file changed while loading
    viewer.setPath(seg, info, { width: 0.45 });
    loaded = name; msg.textContent = '';
    show();
  };
  const apply = (st) => {
    if (st.motion_report && st.motion_report.live_position && !phys) live = st.motion_report.live_position;
    if (st.virtual_sdcard && 'file_position' in st.virtual_sdcard) pos = st.virtual_sdcard.file_position;
    // printer size from printer.cfg (Voron 2.4 250 / 300 / 350): build the model at that size
    const ax = st.toolhead && st.toolhead.axis_maximum;
    if (ax && [ax[0], ax[1], ax[2]].join() !== viewer.size.join()) {
      viewer.configure({ max: [ax[0], ax[1], ax[2]], endstop: [ax[0], ax[1], -0.5], safeZHome: [ax[0] - 117, ax[1]] });
      if (!params.get('toolhead')) { try { const c = JSON.parse(localStorage.getItem('voronsim.cosmetics') || 'null'); if (c) viewer.model.setCosmetics(c); } catch { /* ignore */ } }
      else viewer.model.setToolheadColors(params.get('toolhead'));
    }
    if (st.print_stats) {
      if ('state' in st.print_stats) state = st.print_stats.state;
      if ('filename' in st.print_stats && st.print_stats.filename !== file) { file = st.print_stats.filename; loadFile(file); }
    }
    show();
  };
  const connect = () => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/websocket`);
    ws.onopen = () => {
      msg.textContent = '';
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'printer.objects.subscribe', params: { objects: {
        motion_report: ['live_position'], toolhead: ['axis_maximum'], virtual_sdcard: ['file_position'], print_stats: ['filename', 'state'] } } }));
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === 1 && m.result) apply(m.result.status);
      else if (m.id === 1 && m.error) setTimeout(() => ws.close(), 2000); // Klipper not ready yet
      else if (m.method === 'notify_status_update') apply(m.params[0]);
      else if (m.method === 'notify_klippy_ready') ws.close();
    };
    ws.onclose = () => { msg.textContent = 'No connection to the printer. Trying again ...'; setTimeout(connect, 2000); };
  };
  connect();

  // The physical machine of the simulated Octopus (true toolhead place and gantry tilt). With
  // it the camera shows what really happens (for example a tilted gantry with a dead Z motor),
  // not only what Klipper thinks.
  const poll = async () => {
    try {
      const r = await fetch('/sim/state', { cache: 'no-store' });
      if (r.ok) {
        const st = await r.json();
        const g = st.gantry, z = st.z;   // corners: front left, rear left, front right, rear right
        const w = g[3][0] - g[0][0], d = g[3][1] - g[0][1];
        const left = (z[0] + z[1]) / 2, right = (z[2] + z[3]) / 2, front = (z[0] + z[2]) / 2, rear = (z[1] + z[3]) / 2;
        phys = true;
        live = [st.x, st.y, st.nozzle_z];
        viewer.model.setGantryTilt(Math.atan2(rear - front, d), -Math.atan2(right - left, w));
        show();
      }
    } catch { /* no physical state: use Klipper's position */ }
    setTimeout(poll, phys ? 100 : 5000);
  };
  poll();
}
