// Buttons "Check with real Klipper" and the box that shows what Klipper said.
import { runRealKlipper, summarize } from './klipper-real.js';

function fmt(sec) {
  if (sec == null || !isFinite(sec)) return '-';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Run and show the result in `box`. `getConfig` and `getGcode` give the texts.
export async function checkWithRealKlipper(box, button, config, gcode, label) {
  box.hidden = false;
  box.textContent = '';
  box.className = 'real-out busy';
  const status = el('div', 'real-title', 'Starting real Klipper…');
  box.appendChild(status);
  button.disabled = true;
  const t0 = performance.now();
  try {
    const r = await runRealKlipper(config, gcode, (p) => { status.textContent = p; });
    const sum = summarize(r);
    box.className = 'real-out ' + (sum.ok ? 'ok' : 'bad');
    status.textContent = sum.title;
    const dl = el('dl', 'stats');
    const rows = [['Checked', label], ['Klipper state', r.state + (r.state_message && r.state !== 'ready' ? '' : '')],
      ['Klipper print time', fmt(r.print_time) + ' (heater waits are skipped in batch mode)'],
      ['Took', ((performance.now() - t0) / 1000).toFixed(1) + ' s']];
    for (const [k, v] of rows) { dl.append(el('dt', '', k), el('dd', '', v)); }
    box.appendChild(dl);
    if (r.state !== 'ready' && r.state_message) box.appendChild(el('pre', 'real-pre', r.state_message.trim()));
    const replies = r.responses.filter((m) => m !== 'ok');
    const d1 = el('details');
    d1.appendChild(el('summary', '', `Klipper console replies (${replies.length})`));
    d1.appendChild(el('pre', 'real-pre', replies.slice(-200).join('\n') || '(none)'));
    const d2 = el('details');
    d2.appendChild(el('summary', '', `klippy.log (${r.log.length} lines)`));
    d2.appendChild(el('pre', 'real-pre', r.log.map(([lv, m]) => `${lv === 'INFO' ? '' : lv + ': '}${m}`).join('\n')));
    box.append(d1, d2);
    box.appendChild(el('p', 'muted', 'This is the real Klipper host code (Python) running in your browser in batch mode, with the MCU dictionary of an Octopus (STM32F446). The MCU itself is not simulated: endstops trigger at the end of each homing move, and heaters do not wait.'));
  } catch (e) {
    box.className = 'real-out bad';
    status.textContent = 'Real Klipper could not run here: ' + e.message;
  }
  button.disabled = false;
}
