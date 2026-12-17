// Runs the real Klipper host software (klippy, Python) in this worker with Pyodide.
// The worker has its own memory and does not block the page.
// Messages in:  { id, cmd: 'run', config, gcode }
// Messages out: { id, progress: 'text' } and { id, result } or { id, error }
import { loadPyodide } from '../vendor/pyodide/pyodide.mjs';

const BASE = new URL('../', import.meta.url).href;
let ready = null;

async function boot(report) {
  report('Loading Python (WebAssembly), first time about 14 MB…');
  const py = await loadPyodide({ indexURL: BASE + 'vendor/pyodide/' });
  report('Loading cffi and Jinja2…');
  await py.loadPackage(['cffi', 'jinja2'], { messageCallback: () => {} });
  report('Loading Klipper…');
  const zip = await (await fetch(BASE + 'klipper-web/klippy.zip')).arrayBuffer();
  py.unpackArchive(zip, 'zip', { extractDir: '/' });
  const dict = new Uint8Array(await (await fetch(BASE + 'klipper-web/mcu-octopus-f446.dict')).arrayBuffer());
  py.FS.writeFile('/mcu.dict', dict);
  py.runPython("import sys; sys.path.insert(0, '/klippy'); sys.dont_write_bytecode = True; import webrun");
  return py;
}

self.onmessage = async (e) => {
  const { id, cmd, config, gcode } = e.data;
  const report = (p) => self.postMessage({ id, progress: p });
  try {
    if (!ready) ready = boot(report);
    const py = await ready;
    if (cmd !== 'run') throw new Error('unknown command ' + cmd);
    report('Klipper is running the file…');
    py.globals.set('CFG', config);
    py.globals.set('GC', gcode);
    const out = py.runPython('import json, webrun\njson.dumps(webrun.run(CFG, GC, "/mcu.dict"))');
    py.globals.delete('CFG');
    py.globals.delete('GC');
    self.postMessage({ id, result: JSON.parse(out) });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
