// A small pop-up menu like the wxWidgets menus of OrcaSlicer (dark theme).
// Item: { label, key, icon, action, enabled: () => bool, checked: () => bool, sub: [items], tip } or '-' (separator).

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

let open = []; // the open menus (a sub menu is after its parent)

export function closeMenus(from = 0) {
  for (const m of open.splice(from)) { m.el.remove(); m.onClose?.(); }
}

document.addEventListener('pointerdown', (e) => {
  if (!open.length) return;
  if (open.some(m => m.el.contains(e.target) || m.anchor?.contains(e.target))) return;
  closeMenus();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open.length) { closeMenus(); e.stopPropagation(); } }, true);
window.addEventListener('blur', () => closeMenus());
window.addEventListener('resize', () => closeMenus());

// Show a menu under (or beside) the anchor element. level 0 closes the other menus first.
export function showMenu(items, anchor, { level = 0, side = false, onClose, cls = '' } = {}) {
  closeMenus(level);
  const box = el('div', 'omenu ' + cls);
  box.setAttribute('role', 'menu');
  const entry = { el: box, anchor, onClose };
  open.push(entry);
  for (const it of items) {
    if (it === '-') { box.append(el('div', 'omenu-sep')); continue; }
    const row = el('button', 'omenu-item');
    row.type = 'button';
    row.setAttribute('role', 'menuitem');
    const ok = it.enabled ? !!it.enabled() : true;
    row.disabled = !ok;
    if (it.tip) row.title = it.tip;
    const ic = el('span', 'omenu-ic');
    if (it.checked) { if (it.checked()) ic.textContent = '✓'; }
    else if (it.icon) { const i = el('img'); i.src = `img/orca/${it.icon}.svg`; i.alt = ''; ic.append(i); }
    row.append(ic, el('span', 'omenu-l', it.label), el('span', 'omenu-k', it.key || ''), el('span', 'omenu-arrow', it.sub ? '›' : ''));
    if (it.sub) {
      const openSub = () => { if (!row.disabled) showMenu(it.sub, row, { level: level + 1, side: true }); };
      row.addEventListener('pointerenter', openSub);
      row.addEventListener('click', openSub);
    } else {
      row.addEventListener('pointerenter', () => closeMenus(level + 1));
      row.addEventListener('click', () => { closeMenus(); it.action?.(); });
    }
    box.append(row);
  }
  document.body.append(box);
  const r = anchor.getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight;
  let x = side ? r.right - 2 : r.left, y = side ? r.top - 4 : r.bottom + 2;
  if (x + w > innerWidth - 4) x = side ? r.left - w + 2 : Math.max(4, innerWidth - w - 4);
  if (y + h > innerHeight - 4) y = Math.max(4, innerHeight - h - 4);
  box.style.left = x + 'px';
  box.style.top = y + 'px';
  return box;
}

export function isMenuOpen() { return open.length > 0; }
