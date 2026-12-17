// Runs the slicer away from the page, so the page does not freeze while it works.
import { slice } from './slicer.js';

self.onmessage = (e) => {
  const { tris, settings } = e.data;
  try {
    let last = 0;
    const r = slice(tris, settings, (p, msg) => {
      const now = Date.now();
      if (now - last > 100 || p >= 1) { last = now; self.postMessage({ progress: p, msg }); }
    });
    self.postMessage({ done: true, gcode: r.gcode, stats: r.stats });
  } catch (err) {
    self.postMessage({ error: err.message || String(err) });
  }
};
