// Community printer mockup: page logic. All data is sample data (js/data.js).
// Votes, chat and "donations" are kept only in this browser (localStorage). No server.
import * as D from './data.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thumb = f => `thumbs/${f}.png`;
const icon = (id, cls = '') => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;
const today = () => new Date().toISOString().slice(0, 10);
function hms(s) {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(x).padStart(2, '0')}s`;
}

// The page has a strict Content-Security-Policy (no inline style attributes), so sizes and
// colors are put in data-w / data-bg / data-fg and set here with the CSSOM (allowed).
function applyStyles(root) {
  for (const el of root.querySelectorAll('[data-w],[data-bg],[data-fg]')) {
    if (el.dataset.w != null) el.style.width = Math.max(0, Math.min(100, +el.dataset.w)) + '%';
    if (el.dataset.bg) el.style.backgroundColor = el.dataset.bg;
    if (el.dataset.fg) el.style.color = el.dataset.fg;
  }
}
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { applyStyles(n); if (n.matches('[data-w],[data-bg],[data-fg]')) applyStyles(n.parentNode); } })
  .observe(document.body, { childList: true, subtree: true });

// ---------- saved state (this browser only) ----------
const KEY = 'community-printer-mockup-v1';
const S = Object.assign({ supporter: false, dm: null, votes: {}, extra: {}, funds: {}, chat: [], name: '', subs: [], modDone: {}, log: [], suggestions: [] },
  JSON.parse(localStorage.getItem(KEY) || '{}'));
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const votedToday = id => S.votes[id] === today();
const votes = (id, base) => base + (S.extra[id] || 0);
const TMP = {}; // gifts from the fake viewers: not saved
const add = k => (S.funds[k] || 0) + (TMP[k] || 0);
const fund = k => D.FUNDS[k].balance + add(k);
const upFunded = u => u.funded + add('up:' + u.id);
const filFunded = f => f.funded + add('fil:' + f.id);

function vote(id) {
  if (votedToday(id)) return false;
  S.votes[id] = today();
  S.extra[id] = (S.extra[id] || 0) + 1;
  save();
  return true;
}
const dmOn = () => S.dm ?? D.DONOR_MONTH.on;
const lockedForMe = id => dmOn() && !S.supporter && id.startsWith('q');
function voteBtn(id, base) {
  if (lockedForMe(id)) return `<div class="vote"><button disabled title="Donor month: only supporters vote on prints">${icon('lock')}<b>${votes(id, base)}</b></button><small>supporters</small></div>`;
  const on = votedToday(id);
  return `<div class="vote"><button data-vote="${id}" class="${on ? 'on' : ''}" ${on ? 'disabled' : ''} title="${on ? 'You voted today. Come back tomorrow.' : 'Vote (1 free vote a day)'}">${icon('up')}<b>${votes(id, base)}</b></button><small>${on ? 'voted' : 'vote'}</small></div>`;
}

// ---------- routing ----------
const pages = ['live', 'queue', 'filament', 'upgrades', 'funds', 'gallery', 'build', 'supporters', 'about', 'mod'];
function route() {
  const p = (location.hash || '#live').slice(1);
  const page = pages.includes(p) ? p : 'live';
  for (const x of pages) $('#page-' + x).hidden = x !== page;
  $$('#tabs a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  render[page] && render[page]();
  if (page === 'live') { const c = $('#chat-log'); setTimeout(() => { c.scrollTop = c.scrollHeight; }, 0); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// ---------- top bar ----------
function renderFuel() {
  const p = fund('power'), f = fund('filament');
  const days = p / D.FUNDS.power.perDay;
  const kg = f / D.FUNDS.filament.perKg + D.FUNDS.filament.shelfKg;
  $('#fuel-mini').innerHTML = `${icon('bolt')}<b>${Math.floor(days)}</b> days power ${icon('spool')}<b>${kg.toFixed(1)}</b> kg filament`;
  const row = (el, ic, lbl, val, pct, cls, low) => {
    el.className = 'fuel-row' + (low ? ' low' : '');
    el.innerHTML = `${icon(ic)}<span class="lbl">${lbl}</span><span class="val">${val}</span><div class="bar ${cls}"><i data-w="${Math.min(100, pct)}"></i></div>`;
  };
  row($('#fuel-power'), 'bolt', 'Power', `${Math.floor(days)} days (${money(p)})`, days / 60 * 100, 'ok', days < 14);
  row($('#fuel-fil'), 'spool', 'Filament', `${kg.toFixed(1)} kg (${money(f)})`, kg / 6 * 100, 'or', kg < 1.5);
}

// ---------- DONOR MONTH ----------
function renderDM() {
  for (const b of $$('[data-dm]')) b.hidden = !dmOn();
  for (const d of $$('[data-dm-day]')) d.textContent = D.DONOR_MONTH.day;
  for (const w of $$('[data-dm-who]')) w.innerHTML = S.supporter
    ? `<span class="chip ok">${icon('check')} You are a supporter</span> <button class="btn small" data-demo-sup="0">Demo: see as a viewer</button>`
    : `<button class="btn small primary" data-donate="general">${icon('heart')}Become a supporter</button> <button class="btn small" data-demo-sup="1">Demo: see as a supporter</button>`;
  const t = $('#dm-toggle'); if (t) t.checked = dmOn();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-demo-sup]'); if (!b) return;
  S.supporter = b.dataset.demoSup === '1'; save(); refresh();
});
document.addEventListener('change', e => {
  if (e.target.id === 'dm-toggle') { S.dm = e.target.checked; save(); logMod('Donor month ' + (S.dm ? 'ON' : 'OFF')); refresh(); }
});
function refresh() {
  renderDM(); renderNext();
  const p = (location.hash || '#live').slice(1);
  render[p] && render[p]();
}

// ---------- SAFETY AND AIR (Home Assistant, sample values) ----------
const MON = D.MONITOR.map(m => ({ ...m }));
const DRIFT = { heat: 0.15, chamber: 0.2, voc: 6, pm25: 0.4, power: 18, kwh: 0 };
function tickMonitor() {
  let worst = 0;
  const cells = MON.map(m => {
    let lvl = 0, val = m.value;
    if (m.kind === 'num') {
      m.value = Math.max(0, m.value + (Math.random() - 0.5) * (DRIFT[m.id] ?? 0));
      if (m.id === 'kwh') m.value += 0.0002;
      if (m.alarm && m.value >= m.alarm) lvl = 2; else if (m.warn && m.value >= m.warn) lvl = 1;
      val = m.value.toFixed(m.dec ?? 1) + ' ' + m.unit;
    } else if (!m.ok) lvl = 2;
    worst = Math.max(worst, lvl);
    const pct = m.alarm ? Math.min(100, m.value / m.alarm * 100) : null;
    const extra = pct != null
      ? `<div class="bar ${lvl ? '' : 'ok'}"><i data-w="${pct}"></i></div><div class="ml">alarm at ${m.alarm} ${m.unit}</div>`
      : (m.note ? `<div class="ml">${esc(m.note)}</div>` : '');
    return `<div class="mon ${['ok', 'warn', 'err'][lvl]}"><div class="mn">${esc(m.name)}</div><div class="mv">${esc(val)}</div>${extra}</div>`;
  });
  $('#mon-grid').innerHTML = cells.join('');
  const chip = $('#mon-chip');
  chip.textContent = ['All OK', 'Check', 'ALARM'][worst];
  chip.className = 'chip ' + ['ok', 'warn', 'err'][worst];
  $('#mon-time').textContent = 'updated ' + clockText().slice(11);
}

// ---------- LIVE ----------
let cam = null;
async function startCamera() {
  try {
    const { CameraSim, VIEWS } = await import('./camera.js');
    cam = new CameraSim($('#cam-canvas'), { filamentColor: D.NOW.color, onDone: printDone });
    cam.speed = +$('#cam-speed').value;
    await cam.load('../prints/' + D.NOW.file, 0.38);
    $('#cam-loading').hidden = true;
    $('#cam-view').onchange = e => { cam.setView(e.target.value); $('#cam-name').textContent = VIEWS[e.target.value].name; };
    $('#cam-speed').onchange = e => { cam.speed = +e.target.value; };
  } catch (e) {
    console.error(e);
    $('#cam-loading').textContent = 'The 3D camera could not start in this browser (WebGL needed).';
  }
}
$('#cam-full').onclick = () => {
  const el = $('#cam');
  if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.();
};

function clockText(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(h)}:${p(d.getMinutes())}:${p(d.getSeconds())}${ap}`;
}

// temperatures: simple noise around the target, like a real PID loop
const TEMPS = [
  { name: 'Extruder', color: '#ff5252', target: 250, val: 249.8, pw: 0.38 },
  { name: 'Heater bed', color: '#2196f3', target: 105, val: 105.1, pw: 0.27 },
  { name: 'Chamber', color: '#ffb74d', target: null, val: 52.3, pw: null },
  { name: 'Octopus MCU', color: '#9e9e9e', target: null, val: 43.1, pw: null },
  { name: 'Raspberry Pi', color: '#7e57c2', target: null, val: 48.6, pw: null },
];
const hist = TEMPS.slice(0, 3).map(t => Array.from({ length: 120 }, () => t.val));
function tickTemps() {
  TEMPS.forEach((t, i) => {
    const goal = t.target ?? t.val;
    t.val += (goal - t.val) * 0.2 + (Math.random() - 0.5) * (t.target ? 0.5 : 0.15);
    if (t.pw != null) t.pw = Math.max(0.05, Math.min(1, t.pw + (Math.random() - 0.5) * 0.06));
    if (i < 3) { hist[i].push(t.val); hist[i].shift(); }
  });
  $('#temps').innerHTML = TEMPS.map(t => `<tr><td><span class="dot" data-bg="${t.color}"></span>${t.name}</td>
    <td>${t.pw != null ? Math.round(t.pw * 100) + '%' : ''}</td><td>${t.val.toFixed(1)}°C</td><td>${t.target != null ? t.target + '°C' : ''}</td></tr>`).join('');
  const W = 300, H = 70, max = 280;
  $('#tchart').innerHTML = [50, 100, 150, 200, 250].map(v => `<line x1="0" x2="${W}" y1="${H - v / max * H}" y2="${H - v / max * H}" stroke="#2a2a2a" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('') +
    hist.map((h, i) => `<polyline fill="none" stroke="${TEMPS[i].color}" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${h.map((v, j) => `${(j / 119 * W).toFixed(1)},${(H - v / max * H).toFixed(1)}`).join(' ')}"/>`).join('');
  const fanPct = 60 + Math.round(Math.random() * 2);
  $('#fans').innerHTML = `<span>Part fan <b>40%</b></span><span>Hotend fan <b>100%</b></span><span>Nevermore <b>${fanPct}%</b></span><span>Lights <b>On</b></span><span>Speed <b>100%</b></span><span>Flow <b>100%</b></span>`;
}

function tickStatus() {
  $('#cam-ts').textContent = clockText();
  if (!cam || !cam.status()) return;
  const s = cam.status();
  const pct = Math.min(100, s.progress * 100);
  $('#st-bar').style.width = pct + '%';
  $('#st-pct').textContent = pct.toFixed(1) + '%';
  $('#st-left').textContent = 'About ' + hms(s.total - s.elapsed) + ' left (real time)';
  $('#st-layer').textContent = `${s.layer} of ${s.layers}`;
  $('#st-z').textContent = s.z.toFixed(2) + ' mm';
  $('#st-elapsed').textContent = hms(s.elapsed);
  $('#st-total').textContent = hms(s.total);
  $('#st-fil').textContent = `${s.filament.toFixed(2)} of ${s.filamentTotal.toFixed(2)} m`;
  $('#st-speed').textContent = Math.round(s.speed) + ' mm/s';
  $('#st-pos').textContent = `X ${s.x.toFixed(2)}  Y ${s.y.toFixed(2)}  Z ${s.z.toFixed(2)}`;
}

function renderNowCard() {
  $('#st-thumb').src = thumb(D.NOW.thumb);
  $('#st-file').textContent = D.NOW.name;
  $('#st-sub').textContent = `Voted by ${D.NOW.votes} people. Sent by ${D.NOW.by}. ${D.NOW.colorName}.`;
}

function sortedQueue() { return [...D.QUEUE].sort((a, b) => votes(b.id, b.votes) - votes(a.id, a.votes)); }
function renderNext() {
  $('#next-list').innerHTML = sortedQueue().slice(0, 4).map(q =>
    `<li><img src="${thumb(q.file)}" alt=""><span class="nm">${esc(q.name)}</span><span class="vt">${votes(q.id, q.votes)} votes</span></li>`).join('');
}

// chat
const chatLog = [];
const BAD = /\b(damn|hell no|idiot|stupid|hate)\b/gi; // tiny word filter for the mockup
function addChat(m, scroll = true) {
  chatLog.push(m);
  const el = $('#chat-log');
  const u = D.CHAT_USERS[m.u] || (m.sup ? { color: '#ffb74d', badge: 'supporter' } : { color: '#bbb' });
  const badge = u.badge ? `<span class="badge ${u.badge}">${u.badge}</span>` : '';
  const div = document.createElement('div');
  div.className = 'msg' + (m.don ? ' don' : '') + (m.mine ? ' mine' : '');
  div.innerHTML = `${badge}<span class="u" data-fg="${u.color}">${esc(m.u)}</span>${esc(m.t)}`;
  el.appendChild(div);
  while (el.children.length > 150) el.firstChild.remove();
  if (scroll) el.scrollTop = el.scrollHeight;
  $('#chat-count').textContent = `${D.PRINTER.viewers + Math.round(Math.random() * 6)} here`;
}
$('#chat-form').addEventListener('submit', e => {
  e.preventDefault();
  const t = $('#chat-in').value.trim();
  if (!t) return;
  const name = ($('#chat-name').value.trim() || 'guest').replace(/[^\w-]/g, '').slice(0, 16) || 'guest';
  S.name = name;
  const m = { u: name, t: t.replace(BAD, s => '*'.repeat(s.length)), mine: true, sup: S.supporter };
  S.chat.push(m); S.chat = S.chat.slice(-30); save();
  addChat(m);
  $('#chat-in').value = '';
});

function toast(html) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.innerHTML = html;
  $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), 6200);
}

// fake viewers: random chat lines and small donations so the page looks alive
const FAKE_DONORS = ['tea_time', 'hopper', 'anon', 'moo_moo', 'dezign_fan', 'calib_nerd'];
function fakeActivity() {
  if (Math.random() < 0.28) {
    const who = FAKE_DONORS[Math.floor(Math.random() * FAKE_DONORS.length)];
    const pool = Math.random() < 0.5 ? 'power' : 'filament';
    const amt = [1, 2, 3, 5, 5, 10][Math.floor(Math.random() * 6)];
    donated(who, pool, amt, '', true);
  } else {
    const [u, t] = D.CHAT_RANDOM[Math.floor(Math.random() * D.CHAT_RANDOM.length)];
    addChat({ u, t });
  }
  setTimeout(fakeActivity, 7000 + Math.random() * 9000);
}

// ---------- DONATE (mock) ----------
let dnAmount = 5;
function poolOptions() {
  const o = [['power', 'Power (electricity)'], ['filament', 'Filament fund'], ['upgrades', 'Upgrade fund (top voted upgrade)'], ['general', 'General (parts, repairs, hosting)']];
  for (const u of D.UPGRADES) if (u.status === 'Funding') o.push(['up:' + u.id, 'Upgrade: ' + u.name]);
  for (const f of D.FILAMENT_VOTE) o.push(['fil:' + f.id, 'Spool: ' + f.brand + ' ' + f.name]);
  return o;
}
function dnWhat() {
  const pool = $('#dn-pool').value, a = dnAmount;
  let t = '';
  if (pool === 'power') t = `${money(a)} runs the printer for about ${(a / D.FUNDS.power.perDay).toFixed(1)} days.`;
  else if (pool === 'filament' || pool.startsWith('fil:')) t = `${money(a)} buys about ${Math.round(a / D.FUNDS.filament.perKg * 1000)} g of filament (about ${Math.max(1, Math.round(a / D.FUNDS.filament.perKg * 1000 / 13.5))} benchys).`;
  else if (pool.startsWith('up:')) { const u = D.UPGRADES.find(x => 'up:' + x.id === pool); t = `${money(Math.max(0, u.cost - upFunded(u)))} more is needed for this upgrade.`; }
  else t = `${money(a)} helps pay for parts, repairs and the web server.`;
  $('#dn-what').textContent = t;
  $('#dn-go span').textContent = `Give ${money(a)}`;
}
function openDonate(pool = 'general') {
  $('#dlg-body').hidden = false;
  $('#dlg-thanks')?.remove();
  $('#dn-pool').innerHTML = poolOptions().map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  $('#dn-pool').value = pool;
  $('#dn-name').value = S.name || '';
  $('#modal').hidden = false;
  dnWhat();
  $('#dn-pool').focus();
}
function closeDonate() { $('#modal').hidden = true; }
$('#dlg-close').onclick = closeDonate;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeDonate(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDonate(); });
$('#amounts').addEventListener('click', e => {
  const b = e.target.closest('.amt'); if (!b) return;
  $$('.amt').forEach(x => x.classList.toggle('active', x === b));
  dnAmount = +b.dataset.v; $('#dn-other').value = ''; dnWhat();
});
$('#dn-other').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  if (v > 0) { dnAmount = Math.min(10000, Math.round(v * 100) / 100); $$('.amt').forEach(x => x.classList.remove('active')); dnWhat(); }
});
$('#dn-pool').onchange = dnWhat;
$('#dn-go').onclick = () => {
  const name = ($('#dn-name').value.trim() || 'anon').replace(/[^\w-]/g, '').slice(0, 16) || 'anon';
  S.name = name === 'anon' ? S.name : name;
  const pool = $('#dn-pool').value;
  S.supporter = true;
  donated(name, pool, dnAmount, $('#dn-msg').value.trim().replace(BAD, s => '*'.repeat(s.length)));
  renderDM();
  $('#dlg-body').hidden = true;
  const th = document.createElement('div');
  th.id = 'dlg-thanks'; th.className = 'thanks';
  th.innerHTML = `${icon('heart')}<h2>Thank you, ${esc(name)}!</h2><p>You are now a <b>supporter</b>: a badge in chat, your name on the supporters wall (or stay anonymous), and in donor month you can send and vote on prints.</p>
    <p class="muted fine">MOCKUP: no money moved. The numbers change only in this browser.</p><button class="btn primary" id="dlg-ok">Back to the printer</button>`;
  $('.dialog').appendChild(th);
  $('#dlg-ok').onclick = closeDonate;
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-donate]');
  if (b) openDonate(b.dataset.donate);
});

function poolName(pool) {
  if (pool.startsWith('up:')) return 'upgrade: ' + D.UPGRADES.find(x => 'up:' + x.id === pool).name;
  if (pool.startsWith('fil:')) { const f = D.FILAMENT_VOTE.find(x => 'fil:' + x.id === pool); return 'spool: ' + f.brand + ' ' + f.name; }
  return D.FUNDS[pool].label;
}
function donated(who, pool, amt, msg, fake = false) {
  const F = fake ? TMP : S.funds;
  F[pool] = (F[pool] || 0) + amt;
  // a gift to one upgrade or one spool also counts in the upgrade or filament pool totals
  if (pool.startsWith('up:')) F.upgrades = (F.upgrades || 0) + amt;
  if (pool.startsWith('fil:')) F.filament = (F.filament || 0) + amt;
  if (!fake) S.ledger = [...(S.ledger || []), { date: today(), kind: 'in', who, pool: pool.split(':')[0] === 'up' ? 'upgrades' : pool.split(':')[0] === 'fil' ? 'filament' : pool, amount: amt, note: 'Donation (mockup, this browser)' + (msg ? ': ' + msg : '') }];
  save();
  let extra = '';
  if (pool === 'power') extra = ` Power now: ${Math.floor(fund('power') / D.FUNDS.power.perDay)} days.`;
  if (pool === 'filament') extra = ` That is about ${Math.round(amt / D.FUNDS.filament.perKg * 1000)} g.`;
  addChat({ u: 'klippy', t: `${who} gave ${money(amt)} to ${poolName(pool)}.${extra}${msg ? ' "' + msg + '"' : ''} Thank you!`, don: true });
  toast(`<b>${esc(who)}</b> fed the printer ${money(amt)} (${esc(poolName(pool))})`);
  renderFuel();
  const p = (location.hash || '#live').slice(1);
  if (p !== 'live' && render[p]) render[p]();
}

// ---------- PRINT DONE: the top voted file prints next ----------
const COLORS = [0xff7a1a, 0x8a8d92, 0x1d1f2a, 0x138c8c, 0xc8161d];
async function printDone() {
  const doneName = D.NOW.name;
  addChat({ u: 'klippy', t: `Print done: ${doneName}. Next up: the top voted file. Bed cool down and the moderator clears the plate (about 10 minutes, skipped in the demo).`, don: true });
  D.GALLERY.unshift({ name: doneName, file: D.NOW.thumb, date: today(), hours: +(cam.g.total / 3600).toFixed(1), grams: D.NOW.grams, votes: D.NOW.votes, result: 'Good', went: 'Kept on the shelf' });
  const next = sortedQueue()[0];
  if (!next) return;
  D.QUEUE.splice(D.QUEUE.indexOf(next), 1);
  Object.assign(D.NOW, { file: next.file + '.gcode.gz', name: next.name, by: next.by, votes: votes(next.id, next.votes), thumb: next.file, grams: next.grams, color: COLORS[Math.floor(Math.random() * COLORS.length)] });
  D.NOW.colorName = 'Polymaker ABS';
  renderNowCard(); renderNext();
  const p = (location.hash || '#live').slice(1);
  render[p] && render[p]();
  toast(`Now printing: <b>${esc(next.name)}</b> (${votes(next.id, next.votes)} votes)`);
  cam.setFilamentColor(D.NOW.color);
  await cam.load('../prints/' + D.NOW.file, 0);
  cam.paused = false;
  addChat({ u: 'klippy', t: `Print started: ${next.name}, sent by ${next.by}.` });
}
$('#finish-now').onclick = () => { if (cam && cam.g) { cam.simTime = cam.g.total - 0.5; cam.paused = false; logMod('Demo: finish print now'); } };

// ---------- SAFETY ALARM DEMO ----------
let alarmTimers = [];
function setMon(id, patch) { const m = MON.find(x => x.id === id); if (m) Object.assign(m, patch); }
$('#alarm-test').onclick = () => {
  logMod('TEST: smoke alarm started');
  const steps = [
    [0, () => { setMon('smoke', { value: 'SMOKE FOUND', ok: false }); addChat({ u: 'klippy', t: 'ALARM (test): smoke detector tripped.', don: true }); }],
    [800, () => { setMon('power', { value: 0 }); setMon('ha', { value: 'Automation ran: power cut', ok: false }); if (cam) cam.paused = true;
      $('#st-chip').textContent = 'Shutdown'; $('#st-chip').className = 'chip err'; logMod('Home Assistant: smart plug OFF (printer power cut)'); }],
    [1500, () => { setMon('ups', { value: 'Pi + Home Assistant on battery, 97%', ok: true }); logMod('Klipper: shutdown, heaters off'); }],
    [2200, () => { setMon('fire', { value: 'Armed, ready to fire at 68 °C', ok: true }); logMod('Alert sent to 3 moderators (phone + chat)'); }],
  ];
  $('#alarm-bar').hidden = false; $('#cam-alarm').hidden = false;
  alarmTimers = steps.map(([t, f]) => setTimeout(() => { f(); tickMonitor(); }, t));
};
$('#alarm-reset').onclick = () => {
  alarmTimers.forEach(clearTimeout);
  for (const m of D.MONITOR) setMon(m.id, { value: m.value, ok: m.ok });
  $('#alarm-bar').hidden = true; $('#cam-alarm').hidden = true;
  $('#st-chip').textContent = 'Printing'; $('#st-chip').className = 'chip ok';
  if (cam) cam.paused = false;
  logMod('Alarm reset after a person checked the printer');
  tickMonitor();
};

// ---------- QUEUE ----------
function renderQueue() {
  $('#q-now').innerHTML = `<img src="${thumb(D.NOW.thumb)}" alt=""><div><div class="st-file">${esc(D.NOW.name)}</div>
    <div class="muted">Sent by ${esc(D.NOW.by)}. ${D.NOW.votes} votes. ${esc(D.NOW.colorName)}, ${D.NOW.grams} g.</div>
    <div class="bar big mt8" ><i id="q-now-bar"></i></div><a class="small-link" href="#live">Watch it on the camera</a></div>`;
  const list = sortedQueue();
  $('#q-total').textContent = `${list.length} files, about ${list.reduce((a, q) => a + q.hours, 0).toFixed(1)} hours`;
  $('#q-list').innerHTML = list.map((q, i) => `<div class="q"><span class="rank">${i + 1}</span><img src="${thumb(q.file)}" alt="">
    <div><div class="nm">${esc(q.name)}</div><div class="meta">by ${esc(q.by)} · ${q.hours} h · ${q.grams} g · ${esc(q.license)}</div>
    <span class="checks">${icon('check')}Checked: mesh, size, slice, Klipper, moderator</span></div>${voteBtn(q.id, q.votes)}</div>`).join('');
  $('#pipeline').innerHTML = D.PIPELINE.map(p => `<li><b>${p.step}</b><span>${p.text}</span></li>`).join('');
  renderSubs();
}
function renderSubs() {
  const all = [...S.subs, ...D.MY_SUBMISSIONS];
  $('#my-subs').innerHTML = all.map(s => {
    const bars = D.PIPELINE.map((_, i) => `<i class="${s.fail && i === s.stage ? 'fail' : i < s.stage ? 'done' : i === s.stage ? 'now' : ''}"></i>`).join('');
    const st = s.fail ? `<div class="st bad">Stopped at "${D.PIPELINE[s.stage].step}": ${esc(s.fail)}</div>` : `<div class="st">Step ${s.stage + 1} of ${D.PIPELINE.length}: ${D.PIPELINE[s.stage].step}. ${esc(s.note || '')}</div>`;
    return `<div class="sub"><div class="nm">${esc(s.name)}</div><div class="stages">${bars}</div>${st}</div>`;
  }).join('');
}
function fakeUpload(file) {
  const name = file.name;
  if (dmOn() && !S.supporter) {
    $('#upload-sim').innerHTML = `<p class="chip warn">Donor month: only supporters can send models.</p><p class="muted">A gift of any size makes you a supporter. After donor month, everyone can send models.</p>`;
    return;
  }
  if (/\.(gcode|gco|g|bgcode)$/i.test(name)) {
    $('#upload-sim').innerHTML = `<p class="chip err">G-code is not accepted.</p><p class="muted">Send the model (STL or 3MF). The server slices it with the locked profile, so the printer is always safe.</p>`;
    return;
  }
  if (!/\.(stl|3mf)$/i.test(name)) { $('#upload-sim').innerHTML = `<p class="chip err">Only STL or 3MF files.</p>`; return; }
  const sub = { name, stage: 0, note: '' };
  S.subs.unshift(sub); S.subs = S.subs.slice(0, 5);
  $('#upload-sim').innerHTML = `<p class="muted">Mockup: the file stays on your computer. Below you can see the steps it would go through.</p>`;
  const notes = ['Uploading...', 'Checking the mesh and the size...', 'Slicing with the community profile...', 'Running the G-code in the simulator with real Klipper...', 'Waiting for a moderator. This can take a few hours.'];
  const step = () => {
    sub.note = notes[sub.stage] || '';
    save(); renderSubs();
    if (sub.stage < 4) { sub.stage++; setTimeout(step, 1300); }
  };
  step();
}
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) fakeUpload(f); });
$('#file-in').onchange = e => { const f = e.target.files[0]; if (f) fakeUpload(f); e.target.value = ''; };

// ---------- FILAMENT ----------
function renderFilament() {
  const list = [...D.FILAMENT_VOTE].sort((a, b) => votes(b.id, b.votes) - votes(a.id, a.votes));
  $('#fil-grid').innerHTML = list.map((f, i) => {
    const got = filFunded(f), pct = got / f.price * 100;
    return `<div class="fil ${i === 0 ? 'lead' : ''}">
      <div class="top-row"><span class="swatch ${f.sparkle ? 'sparkle' : ''}" data-bg="${f.color}"></span>
      <div><div class="nm">${esc(f.name)}</div><div class="br">${esc(f.brand)} · ${f.material} · 1 kg</div></div></div>
      ${i === 0 ? '<span class="chip warn">Top vote: bought next</span>' : ''}
      ${f.warn ? `<div class="warn">${esc(f.warn)}</div>` : ''}
      <div class="row"><span>${money(got)} of ${money(f.price)}</span><span>${Math.min(100, pct).toFixed(0)}%</span></div>
      <div class="bar or"><i data-w="${Math.min(100, pct)}"></i></div>
      <div class="acts">${voteBtn(f.id, f.votes)}<button class="btn small" data-donate="fil:${f.id}">${icon('heart')}Fund it</button></div></div>`;
  }).join('');
  $('#spools').innerHTML = D.SPOOLS.map(s => `<div class="spool"><span class="swatch" data-bg="${s.color}"></span>
    <div class="info"><div>${esc(s.name)} ${s.inUse ? '<span class="chip ok">In the printer</span>' : ''}</div><small>${s.left} g of ${s.of} g left</small>
    <div class="bar or"><i data-w="${s.left / s.of * 100}"></i></div></div></div>`).join('');
  const f = fund('filament');
  $('#fil-fund').innerHTML = `${money(f)} <small>about ${(f / D.FUNDS.filament.perKg).toFixed(1)} kg</small>`;
  $('#fil-note').textContent = D.FUNDS.filament.note;
}

// ---------- UPGRADES ----------
let upFilter = 'all';
$('#up-filter').addEventListener('click', e => {
  const b = e.target.closest('.chip-btn'); if (!b) return;
  upFilter = b.dataset.f;
  $$('#up-filter .chip-btn').forEach(x => x.classList.toggle('active', x === b));
  renderUpgrades();
});
const UP_CHIP = { Installed: 'ok', Ordered: 'info', Funding: 'warn', Idea: 'idle', 'Waiting for a moderator': 'idle' };
function renderUpgrades() {
  const all = [...D.UPGRADES, ...S.suggestions];
  const list = all.filter(u => upFilter === 'all' || u.status === upFilter)
    .sort((a, b) => (a.status === 'Installed') - (b.status === 'Installed') || votes(b.id, b.votes) - votes(a.id, a.votes));
  $('#up-fund').textContent = `Upgrade fund: ${money(fund('upgrades'))}`;
  $('#up-list').innerHTML = list.map(u => {
    const got = upFunded(u), pct = u.cost ? got / u.cost * 100 : 0;
    return `<div class="up">${voteBtn(u.id, u.votes)}
      <div class="nm">${esc(u.name)} <span class="chip ${UP_CHIP[u.status] || 'idle'}">${u.status}</span></div>
      <div class="why">${esc(u.why)}</div>
      <div><div class="money"><span>${money(got)} of ${money(u.cost)}</span><span>${Math.min(100, pct).toFixed(0)}%</span></div>
      <div class="bar ${pct >= 100 ? 'ok' : 'bl'}"><i data-w="${Math.min(100, pct)}"></i></div></div>
      <div class="acts">${u.status === 'Funding' || u.status === 'Idea' ? `<button class="btn small" data-donate="${u.status === 'Funding' ? 'up:' + u.id : 'upgrades'}">${icon('heart')}Fund it</button>` : ''}
      ${u.link ? `<a class="btn small" href="${u.link}" target="_blank" rel="noopener">Parts info</a>` : ''}</div></div>`;
  }).join('') || '<p class="muted">Nothing here.</p>';
}
$('#suggest-form').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#sg-name').value.trim(); if (!name) return;
  S.suggestions.push({ id: 's' + Date.now(), name, why: $('#sg-why').value.trim() || 'No reason given.', cost: parseFloat($('#sg-cost').value) || 0, funded: 0, votes: 1, status: 'Waiting for a moderator' });
  save(); e.target.reset(); upFilter = 'all';
  $$('#up-filter .chip-btn').forEach(x => x.classList.toggle('active', x.dataset.f === 'all'));
  renderUpgrades();
});

// ---------- FUNDS ----------
function renderFunds() {
  const g = D.FUNDS.goal, raised = g.raised;
  $('#goal').innerHTML = `<div class="card-h">${esc(g.label)}</div><div class="g-row"><span class="big-num">$${raised.toLocaleString()}</span>
    <span class="muted">of $${g.target.toLocaleString()} · ${g.backers} backers</span><button class="btn primary right" data-donate="general">${icon('heart')}Back the build</button></div>
    <div class="bar ok"><i data-w="${raised / g.target * 100}"></i></div>
    <p class="muted">Safety first: fire suppression, smoke and heat detectors, UPS, air filtering and sensors, and Home Assistant monitoring are bought before the printer goes live. The build is streamed live for supporters.</p>`;
  const B = D.BUILD, tot = B.reduce((a, b) => a + b.cost, 0);
  const groups = {};
  for (const b of B) groups[b.group] = (groups[b.group] || 0) + b.cost;
  const GC = { Safety: 'err', Air: 'info', Monitoring: 'warn', Printer: 'idle', Running: 'ok' };
  void groups;
  $('#build').innerHTML = `<thead><tr><th>Group</th><th>What</th><th class="r">Cost</th></tr></thead><tbody>` +
    B.map(b => `<tr><td><span class="chip ${GC[b.group]}">${b.group}</span></td><td>${esc(b.what)}</td><td class="n">${money(b.cost)}</td></tr>`).join('') +
    `<tr class="sum"><td></td><td><b>Total</b> (safety, air and monitoring: ${money(B.filter(b => b.safety).reduce((a, b) => a + b.cost, 0))})</td><td class="n"><b>${money(tot)}</b></td></tr></tbody>`;
  const P = [['power', 'bolt', `${Math.floor(fund('power') / D.FUNDS.power.perDay)} days of power`],
    ['filament', 'spool', `about ${(fund('filament') / D.FUNDS.filament.perKg).toFixed(1)} kg to buy`],
    ['upgrades', 'up', 'goes to the top voted upgrade'], ['general', 'money', 'parts, repairs, hosting']];
  $('#pools').innerHTML = P.map(([k, ic, sub]) => `<div class="pool"><div class="lbl">${icon(ic)}${esc(D.FUNDS[k].label)}</div><div class="pamt">${money(fund(k))}</div><div class="sub2">${sub}</div><button class="btn" data-donate="${k}">Give</button></div>`).join('');
  // monthly chart
  const M = D.MONTHLY, W = 420, H = 200, top = 450, bw = 22;
  let s = '';
  for (const v of [0, 100, 200, 300, 400]) { const y = H - 24 - v / top * (H - 34); s += `<line x1="34" x2="${W}" y1="${y}" y2="${y}" stroke="#2a2a2a"/><text x="28" y="${y + 4}" text-anchor="end">$${v}</text>`; }
  M.forEach((m, i) => {
    const x = 50 + i * ((W - 60) / M.length);
    const hi = m.in / top * (H - 34), ho = m.out / top * (H - 34);
    s += `<rect x="${x}" y="${H - 24 - hi}" width="${bw}" height="${hi}" fill="#4caf50" rx="2"><title>In: $${m.in}</title></rect>`;
    s += `<rect x="${x + bw + 3}" y="${H - 24 - ho}" width="${bw}" height="${ho}" fill="#e57373" rx="2"><title>Out: $${m.out}</title></rect>`;
    s += `<text x="${x + bw}" y="${H - 8}" text-anchor="middle">${m.m}</text>`;
  });
  $('#mchart').innerHTML = s;
  const rows = [...(S.ledger || []).slice().reverse(), ...D.LEDGER];
  $('#ledger').innerHTML = `<thead><tr><th>Date</th><th>Who</th><th>Pool</th><th>What</th><th class="r">Amount</th></tr></thead><tbody>` +
    rows.map(r => `<tr><td>${r.date}</td><td>${esc(r.who)}</td><td>${esc(D.FUNDS[r.pool]?.label.split(' (')[0] || r.pool)}</td><td>${esc(r.note)}</td><td class="n ${r.amount < 0 ? 'neg' : 'pos'}">${money(r.amount)}</td></tr>`).join('') + '</tbody>';
  $('#csv').onclick = () => {
    const csv = 'date,who,pool,note,amount\n' + rows.map(r => [r.date, r.who, r.pool, '"' + r.note.replace(/"/g, '""') + '"', r.amount].join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'community-printer-ledger-SAMPLE.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

// ---------- GALLERY ----------
function renderGallery() {
  $('#gal-grid').innerHTML = D.GALLERY.map(g => `<div class="gal ${g.failed ? 'failed' : ''}"><img src="${thumb(g.file)}" alt="">
    <div class="b"><div class="nm">${esc(g.name)} ${g.failed ? '<span class="chip err">Failed</span>' : '<span class="chip ok">Done</span>'}</div>
    <div class="meta">${g.date} · ${g.hours} h · ${g.grams} g · ${g.votes} votes</div>
    <div class="res">${esc(g.result)}</div><div class="meta">Where it went: ${esc(g.went)}</div></div></div>`).join('');
}

// ---------- BUILD STREAM ----------
function renderBuild() {
  const L = D.BUILD_LOG, done = L.filter(s => s.done).length;
  $('#bl-pct').textContent = `${done} of ${L.length} steps`;
  $('#bl-bar').style.width = (done / L.length * 100) + '%';
  $('#buildlog').innerHTML = L.map(s => `<li class="${s.done ? 'done' : s.now ? 'now' : 'todo'}">${icon(s.done ? 'check' : s.now ? 'live' : 'info')}<span>${esc(s.step)}</span><span class="dt">${esc(s.date)}</span></li>`).join('');
  const now = L.find(s => s.now);
  $('#bs-state').textContent = now ? 'Streaming now' : 'Off air';
  $('#bs-player').innerHTML = S.supporter
    ? `<div class="scene"><img src="${thumb('voron_cube')}" alt=""></div><div class="ov"><span class="live-pill"><i></i>LIVE</span><span>${D.SUPPORTERS.total} supporters watching</span></div>
       <div class="cap"><b>Now:</b> ${esc(now ? now.step : '')}<br><span class="muted">Mockup: the real stream plays here (private link, supporters only).</span></div>`
    : `<div class="lockmsg">${icon('lock')}<h2>Supporters only</h2><p class="muted">The build is streamed live for supporters. A gift of any size gives you the private link.</p>
       <button class="btn primary" data-donate="general">${icon('heart')}Become a supporter</button> <button class="btn" data-demo-sup="1">Demo: see as a supporter</button></div>`;
  $('#bs-vods').innerHTML = L.filter(s => s.done).reverse().map(s => `<div class="vod"><span>${S.supporter ? icon('live') : icon('lock')} ${esc(s.step)}</span><span class="d">${s.date} · ${s.stream}</span></div>`).join('');
}

// ---------- SUPPORTERS ----------
function renderSupporters() {
  const U = D.SUPPORTERS, me = S.supporter && S.name ? S.name : null;
  $('#sup-total').textContent = U.total + (me ? 1 : 0);
  $('#sup-anon').textContent = `${U.anonymous} chose to stay anonymous`;
  const w = U.weekly;
  $('#sup-weekly').innerHTML = `<img src="${thumb(w.file)}" alt=""><div><div class="st-file">This week: ${esc(w.title)}</div><div class="muted">${w.date}</div><p>${esc(w.note)}</p><a class="small-link" href="#gallery">All done prints</a></div>`;
  const names = [...(me ? [me] : []), ...U.names];
  $('#wall').innerHTML = names.map(n => `<span class="${n === me ? 'me' : ''}">${esc(n)}</span>`).join('') +
    `<span class="anon">+ ${U.anonymous} anonymous</span>`;
}

// ---------- ABOUT ----------
function renderAbout() {
  $('#rules').innerHTML = D.RULES.map(r => `<li>${esc(r)}</li>`).join('');
  $('#perks').innerHTML = D.PERKS.map(r => `<li>${esc(r)}</li>`).join('');
  $('#safety').innerHTML = D.SAFETY.map(s => `<li class="${s.ok ? '' : 'no'}">${icon(s.ok ? 'check' : 'info')}<div>${esc(s.name)}<small>${esc(s.state)}</small></div></li>`).join('');
  const P = D.PRINTER;
  $('#printer-kv').innerHTML = [['Printer', P.name], ['Parts', P.config], ['Software', P.firmware], ['Where', P.location], ['Online', P.uptimeDays + ' days without a stop']]
    .map(([k, v]) => `<tr><th>${k}</th><td class="plain">${esc(v)}</td></tr>`).join('');
}

// ---------- MODERATOR ----------
function logMod(t) {
  S.log.unshift(`${clockText().slice(11)}  printer_mod: ${t}`); S.log = S.log.slice(0, 40); save();
  $('#mod-log').innerHTML = S.log.map(l => `<li>${esc(l)}</li>`).join('');
}
function renderMod() {
  $('#mod-count').textContent = `${D.MOD_PENDING.filter(m => !S.modDone[m.name]).length} waiting`;
  $('#mod-list').innerHTML = D.MOD_PENDING.map((m, i) => {
    const done = S.modDone[m.name];
    return `<div class="modf ${done ? 'done' : ''}"><img src="${thumb(['voron_cube', 'tolerance', 'stringhell'][i % 3])}" alt="">
      <div class="nm">${esc(m.name)} <span class="muted" >by ${esc(m.by)}</span></div>
      <div class="auto">${m.auto.map(a => `<span>${icon('check')}${esc(a)}</span>`).join('')}</div>
      ${m.flags.length ? `<div class="flags">Look at: ${m.flags.map(esc).join(' · ')}</div>` : `<div class="muted fine">${esc(m.size)} · ${m.hours} h · ${m.grams} g</div>`}
      <div></div><div class="acts">${done ? `<span class="chip ${done === 'Approved' ? 'ok' : 'err'}">${done}</span>` :
      `<button class="btn small" data-modf="${esc(m.name)}" data-r="Approved">${icon('check')}Approve</button><button class="btn small danger" data-modf="${esc(m.name)}" data-r="Rejected">${icon('x')}Reject</button>`}</div></div>`;
  }).join('');
  $('#mod-log').innerHTML = S.log.map(l => `<li>${esc(l)}</li>`).join('') || '<li class="muted">No actions yet.</li>';
}
document.addEventListener('click', e => {
  const m = e.target.closest('[data-modf]');
  if (m) { S.modDone[m.dataset.modf] = m.dataset.r; logMod(`${m.dataset.r} ${m.dataset.modf}`); renderMod(); return; }
  const c = e.target.closest('[data-mod]');
  if (c) {
    const a = c.dataset.mod;
    logMod(a + ' (mockup: nothing sent)');
    if (cam && a === 'Pause') { cam.paused = true; $('#st-chip').textContent = 'Paused'; $('#st-chip').className = 'chip warn'; }
    if (cam && a === 'Resume') { cam.paused = false; $('#st-chip').textContent = 'Printing'; $('#st-chip').className = 'chip ok'; }
    if (a === 'EMERGENCY STOP') { if (cam) cam.paused = true; $('#st-chip').textContent = 'Shutdown'; $('#st-chip').className = 'chip err'; addChat({ u: 'klippy', t: 'Emergency stop by a moderator. Printer is safe. (mockup)', don: true }); }
  }
  const v = e.target.closest('[data-vote]');
  if (v && vote(v.dataset.vote)) {
    const p = (location.hash || '#live').slice(1);
    render[p] && render[p]();
    renderNext();
  }
});

const render = { build: renderBuild, supporters: renderSupporters, queue: renderQueue, filament: renderFilament, upgrades: renderUpgrades, funds: renderFunds, gallery: renderGallery, about: renderAbout, mod: renderMod };

// ---------- start ----------
renderFuel();
renderDM();
renderNowCard();
renderNext();
$('#chat-name').value = S.name || '';
for (const m of D.CHAT) addChat(m, false);
for (const m of S.chat) addChat(m, false);
$('#chat-log').scrollTop = 1e9;
tickTemps();
setInterval(tickTemps, 1000);
tickMonitor();
setInterval(tickMonitor, 2000);
setInterval(() => {
  tickStatus();
  const b = $('#q-now-bar'); if (b && cam?.status()) b.style.width = (cam.status().progress * 100) + '%';
}, 250);
setInterval(() => { $('#viewers').textContent = D.PRINTER.viewers + Math.round((Math.random() - 0.3) * 8); }, 5000);
setTimeout(fakeActivity, 4000);
route();
startCamera();
// test hook
if (new URLSearchParams(location.search).has('debug')) window.__mock = { get cam() { return cam; }, S };
