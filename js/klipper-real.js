// Page side of "real Klipper": sends printer.cfg + G-code to the worker and returns
// what Klipper said. The first run downloads Python (Pyodide) and Klipper.
let worker = null;
let nextId = 1;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./klipper-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, progress, result, error } = e.data;
    const p = pending.get(id);
    if (!p) return;
    if (progress) { p.onProgress?.(progress); return; }
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'Klipper worker failed to start'));
    pending.clear();
    worker = null;
  };
  return worker;
}

export function runRealKlipper(config, gcode, onProgress) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, cmd: 'run', config, gcode });
  });
}

// Short summary of a run for people: did it work, and the first error
export function summarize(r) {
  const errors = r.responses.filter((m) => m.startsWith('!!'));
  const ok = r.result === 'exit' && !errors.length;
  let title;
  if (ok) title = 'Klipper ran the whole file with no errors.';
  else if (r.state === 'error' || r.state === 'shutdown' || (r.result === 'error_exit' && !errors.length)) title = 'Klipper did not start: ' + (r.state_message || '').split('\n')[0];
  else if (errors.length) title = 'Klipper stopped: ' + errors[0].replace(/^!!\s*/, '');
  else title = 'Klipper result: ' + r.result;
  return { ok, title, errors };
}
