// Screen mode: clicking the monitor moves the camera in until the screen
// fills most of the view, then a small browsable "desk OS" made of HTML is
// laid exactly over the projected screen. Content comes from
// /content/desk/monitor.json (folders > items), rendered with textContent.
//
// Layouts: 'overlay' (desktop, over the 3D screen), 'panel' (narrow
// viewports, full-viewport panel after the camera push), 'float' (no WebGL,
// centred panel over the night background).
import * as THREE from '/lib/three.bundle.min.js';
import { startClock } from './dom.js';
import { SCREEN_CENTER } from './camera.js';

const DATA_URL = '/content/desk/monitor.json';
const TWEEN_MS = 700;
const FADE_MS = 180;
const COPIED_MS = 1500;
const EXIT_SCROLL = 0.25;
const PANEL_MIN_PX = 600;
const MOBILE_PX = 760;
const TAP_SLOP = 8;
// The part of the 60 x 34 screen the HTML covers: everything right of the
// three sticky notes stuck on its left edge (they reach x = -22.4), full
// height. The notes stay visible on the dimmed strip to the left.
const REGION = { left: -22, right: 30, bottom: 13, top: 47, z: SCREEN_CENTER.z };
const TAG_TEXT = { live: 'LIVE', 'open-source': 'OPEN SOURCE', 'in-progress': 'IN PROGRESS', private: 'PRIVATE' };
const TAG_TONE = { live: 'warm', 'open-source': 'cool' };

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const str = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const list = (v) => (Array.isArray(v) ? v : []);

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

function button(cls, text) {
  const b = node('button', cls, text);
  b.type = 'button';
  return b;
}

// Only https: and mailto: links make it onto the screen.
function safeUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'mailto:' ? u.href : null;
  } catch (error) {
    return null;
  }
}

function normalise(json) {
  return list(json && json.folders)
    .filter((f) => f && str(f.id))
    .map((f) => ({
      id: str(f.id),
      label: str(f.label) || str(f.id),
      title: str(f.title),
      intro: str(f.intro),
      items: list(f.items)
        .filter((i) => i && str(i.id) && str(i.name))
        .map((i) => ({
          id: str(i.id),
          name: str(i.name),
          tag: str(i.tag).toLowerCase(),
          year: str(i.year),
          stack: str(i.stack),
          summary: str(i.summary),
          details: list(i.details).map(str).filter(Boolean),
          links: list(i.links)
            .map((l) => ({ label: str(l && l.label), url: safeUrl(l && l.url) }))
            .filter((l) => l.label && l.url),
          install: list(i.install)
            .map((x) => ({ label: str(x && x.label), command: str(x && x.command) }))
            .filter((x) => x.command)
        }))
    }));
}

// '<folder>' or '<folder>/<item>' -> { folder, item } (null when absent).
function parsePath(path) {
  const parts = String(path || '').split('/').map((p) => {
    try { return decodeURIComponent(p).trim(); } catch (error) { return p.trim(); }
  }).filter(Boolean);
  return { folder: parts[0] || null, item: parts[1] || null };
}

function tagChip(tag) {
  if (!tag) return null;
  const chip = node('span', `screen__tag screen__tag--${TAG_TONE[tag] || 'quiet'}`,
    TAG_TEXT[tag] || tag.replace(/[-_]+/g, ' ').toUpperCase());
  return chip;
}

export function createScreen({ hooks, sections, conductor }) {
  const root = document.documentElement;
  const ids = sections.map((s) => s.id);
  const nowIndex = Math.max(0, ids.indexOf('now'));
  const world = () => hooks.world;
  const webgl = () => root.dataset.webgl === 'ok' && !!hooks.world;
  const reduced = () => hooks.reducedMotion;

  /* ---------------- data ---------------- */
  let data = null;
  let loading = null;
  let failed = false;
  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) {
      failed = false;
      loading = fetch(DATA_URL, { credentials: 'same-origin' })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json();
        })
        .then((json) => {
          data = normalise(json);
          return data;
        })
        .catch((error) => {
          loading = null;
          failed = true;
          throw error;
        });
    }
    return loading;
  }
  // prefetch once the scene has settled
  const idle = window.requestIdleCallback
    ? (fn) => window.requestIdleCallback(fn, { timeout: 5000 })
    : (fn) => setTimeout(fn, 3000);
  idle(() => load().catch(() => {}));

  /* ---------------- DOM ---------------- */
  const box = node('div', 'screen');
  box.id = 'screen';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', "Devansh's screen");

  const bar = node('div', 'screen__bar');
  const home = button('screen__home', '~/devansh');
  const crumbs = node('span', 'screen__path');
  const clock = node('time', 'screen__clock', 'Desk');
  const exitBtn = button('screen__exit', 'Back to desk');
  bar.append(home, crumbs, clock, exitBtn);

  const body = node('div', 'screen__body');
  const side = node('nav', 'screen__side');
  side.setAttribute('aria-label', 'Folders');
  const sideList = node('ul', 'screen__folders');
  side.append(sideList);
  const pane = node('div', 'screen__main');
  body.append(side, pane);

  const live = node('p', 'screen__live');
  live.setAttribute('aria-live', 'polite');
  box.append(bar, body, live);
  document.body.append(box);

  /* ---------------- views ---------------- */
  let view = { folder: null, item: null };
  const scrollMemo = new Map();

  function resolve() {
    if (!data) return { folder: null, item: null };
    const folder = view.folder ? data.find((f) => f.id === view.folder) || null : null;
    const item = folder && view.item ? folder.items.find((i) => i.id === view.item) || null : null;
    view = { folder: folder ? folder.id : null, item: item ? item.id : null };
    return { folder, item };
  }

  function renderSide(folder) {
    const rows = (data || []).map((f) => {
      const li = node('li');
      const b = button('screen__folder');
      b.dataset.folder = f.id;
      b.append(node('span', 'screen__folder-name', `${f.label}/`), node('span', 'screen__count', String(f.items.length)));
      b.setAttribute('aria-label', `${f.label}, ${f.items.length} ${f.items.length === 1 ? 'item' : 'items'}`);
      if (folder && folder.id === f.id) b.setAttribute('aria-current', 'true');
      li.append(b);
      return li;
    });
    sideList.replaceChildren(...rows);
  }

  function renderCrumbs(folder, item) {
    const parts = [];
    if (folder) {
      const label = `/${folder.label}`;
      if (item) {
        const b = button('screen__crumb', label);
        b.dataset.folder = folder.id;
        parts.push(b);
        const cur = node('span', 'screen__crumb is-current', `/${item.id}`);
        cur.setAttribute('aria-current', 'page');
        parts.push(cur);
      } else {
        const cur = node('span', 'screen__crumb is-current', label);
        cur.setAttribute('aria-current', 'page');
        parts.push(cur);
      }
    }
    crumbs.replaceChildren(...parts);
    if (folder) home.removeAttribute('aria-current');
    else home.setAttribute('aria-current', 'page');
  }

  function heading(text) {
    const h = node('h2', 'screen__title', text);
    h.tabIndex = -1;
    return h;
  }

  function rootView() {
    const wrap = node('div', 'screen__view');
    wrap.append(heading('~/devansh'));
    const ul = node('ul', 'screen__list');
    for (const f of data) {
      const li = node('li');
      const b = button('screen__row');
      b.dataset.folder = f.id;
      const head = node('span', 'screen__row-head');
      head.append(node('span', 'screen__row-name', `${f.label}/`),
        node('span', 'screen__row-meta', `${f.items.length} ${f.items.length === 1 ? 'item' : 'items'}`));
      b.append(head);
      if (f.title) b.append(node('span', 'screen__row-sum', f.title));
      li.append(b);
      ul.append(li);
    }
    wrap.append(ul);
    return wrap;
  }

  function folderView(folder) {
    const wrap = node('div', 'screen__view');
    wrap.append(heading(folder.title || `${folder.label}/`));
    if (folder.intro) wrap.append(node('p', 'screen__intro', folder.intro));
    if (!folder.items.length) {
      wrap.append(node('p', 'screen__note', 'Nothing here yet.'));
      return wrap;
    }
    const ul = node('ul', 'screen__list');
    for (const item of folder.items) {
      const li = node('li');
      const b = button('screen__row');
      b.dataset.item = item.id;
      const head = node('span', 'screen__row-head');
      head.append(node('span', 'screen__row-name', item.name));
      const chip = tagChip(item.tag);
      if (chip) head.append(chip);
      if (item.year) head.append(node('span', 'screen__row-meta', item.year));
      b.append(head);
      if (item.summary) b.append(node('span', 'screen__row-sum', item.summary));
      li.append(b);
      ul.append(li);
    }
    wrap.append(ul);
    return wrap;
  }

  function itemView(folder, item) {
    const wrap = node('div', 'screen__view screen__view--item');
    const back = button('screen__back', `\u2190 ${folder.label}/`);
    back.dataset.back = item.id;
    back.setAttribute('aria-label', `Back to ${folder.label}`);
    wrap.append(back, heading(item.name));
    const meta = node('p', 'screen__meta');
    const chip = tagChip(item.tag);
    if (chip) meta.append(chip);
    const bits = [item.year, item.stack].filter(Boolean).join(' \u00b7 ');
    if (bits) meta.append(node('span', 'screen__meta-text', bits));
    if (meta.childNodes.length) wrap.append(meta);
    if (item.summary) wrap.append(node('p', 'screen__summary', item.summary));
    for (const d of item.details) wrap.append(node('p', 'screen__detail', d));
    if (item.links.length) {
      const row = node('p', 'screen__links');
      for (const l of item.links) {
        const a = node('a', 'screen__btn', l.label);
        a.href = l.url;
        if (!l.url.startsWith('mailto:')) {
          a.target = '_blank';
          a.rel = 'noopener';
          a.setAttribute('aria-label', `${l.label}, ${item.name} (opens in a new tab)`);
        }
        row.append(a);
      }
      wrap.append(row);
    }
    if (item.install.length) {
      const inst = node('div', 'screen__install');
      for (const x of item.install) {
        const block = node('div', 'screen__code-block');
        if (x.label) block.append(node('p', 'screen__code-label', x.label));
        const code = node('div', 'screen__code');
        const c = node('code', null, x.command);
        const copyBtn = button('screen__copy', 'Copy');
        copyBtn.dataset.command = x.command;
        copyBtn.setAttribute('aria-label', `Copy command: ${x.command}`);
        code.append(c, copyBtn);
        block.append(code);
        inst.append(block);
      }
      wrap.append(inst);
    }
    return wrap;
  }

  function statusView() {
    const wrap = node('div', 'screen__view');
    if (failed) {
      wrap.append(heading('~/devansh'), node('p', 'screen__note', "Couldn't load the screen."));
      const retry = button('screen__btn', 'Try again');
      retry.dataset.retry = '';
      wrap.append(retry);
    } else {
      wrap.append(node('p', 'screen__note', 'Loading...'));
    }
    return wrap;
  }

  // focus: 'heading' | 'keep' | { item: id } (the list row for that item)
  function render({ focus = 'heading' } = {}) {
    const prevKey = pane.dataset.key || '';
    if (prevKey) scrollMemo.set(prevKey, pane.scrollTop);
    if (!data) {
      renderSide(null);
      renderCrumbs(null, null);
      pane.replaceChildren(statusView());
      pane.dataset.key = '';
      return;
    }
    const { folder, item } = resolve();
    renderSide(folder);
    renderCrumbs(folder, item);
    let content;
    if (folder && item) content = itemView(folder, item);
    else if (folder) content = folderView(folder);
    else content = rootView();
    pane.replaceChildren(content);
    const key = item ? `${folder.id}/${item.id}` : folder ? folder.id : '~';
    pane.dataset.key = key;
    pane.scrollTop = typeof focus === 'object' && !item ? scrollMemo.get(key) || 0 : 0;
    if (phase === 'in' || phase === 'open') syncUrl(true);
    if (!shown || focus === 'keep') return;
    let target = null;
    if (typeof focus === 'object' && focus.item) {
      target = pane.querySelector(`[data-item="${CSS.escape(focus.item)}"]`);
    }
    if (!target) target = pane.querySelector('.screen__title');
    if (target) target.focus({ preventScroll: true });
  }

  function go(folder, item, opts) {
    view = { folder, item };
    render(opts);
  }

  /* ---------------- events inside the screen ---------------- */
  box.addEventListener('click', (event) => {
    const t = event.target.closest('button');
    if (!t || !box.contains(t)) return;
    if (t === exitBtn) { exit(); return; }
    if (t === home) { go(null, null); return; }
    if (t.dataset.back !== undefined) { go(view.folder, null, { focus: { item: t.dataset.back } }); return; }
    if (t.dataset.item !== undefined) { go(view.folder, t.dataset.item); return; }
    if (t.dataset.folder !== undefined) {
      const from = view.item && view.folder === t.dataset.folder ? view.item : null;
      go(t.dataset.folder, null, from ? { focus: { item: from } } : undefined);
      return;
    }
    if (t.dataset.command !== undefined) { copy(t); return; }
    if (t.dataset.retry !== undefined) {
      failed = false;
      render();
      load().then(() => render(), () => render());
    }
  });

  const copyTimers = new WeakMap();
  async function copy(btn) {
    const command = btn.dataset.command;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(command);
        ok = true;
      }
    } catch (error) {
      ok = false;
    }
    if (!ok) {
      // no clipboard access: select the command so it can be copied by hand
      const code = btn.parentElement.querySelector('code');
      const range = document.createRange();
      range.selectNodeContents(code);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    btn.textContent = ok ? 'Copied' : 'Selected';
    live.textContent = ok ? 'Copied to the clipboard' : 'Command selected';
    clearTimeout(copyTimers.get(btn));
    copyTimers.set(btn, setTimeout(() => {
      btn.textContent = 'Copy';
      live.textContent = '';
    }, COPIED_MS));
  }

  // focus trap
  const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = Array.from(box.querySelectorAll(FOCUSABLE)).filter((n) => n.getClientRects().length > 0);
    if (!items.length) return;
    const first = items[0];
    const lastItem = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !box.contains(active))) {
      event.preventDefault();
      lastItem.focus();
    } else if (!event.shiftKey && (active === lastItem || !box.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || phase === 'idle' || phase === 'out') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    exit();
  }, true);

  /* ---------------- open / close ---------------- */
  let phase = 'idle'; // idle | pending | in | open | out
  let shown = false;
  let w = 0; // linear tween time 0..1
  let screenOff = 0;
  let layout = 'overlay';
  let returnFocus = null;
  let openExact = nowIndex;
  let pendingToken = 0;
  let fadeTimer = 0;
  let stopClock = null;

  function pickLayout() {
    const W = window.innerWidth;
    if (!webgl()) return W < MOBILE_PX ? 'panel' : 'float';
    if (W < MOBILE_PX) return 'panel';
    const rig = world().rig;
    const f = rig.screenFrame('fit');
    const visW = 2 * f.d * Math.tan(THREE.MathUtils.degToRad(f.fov) / 2) * rig.camera.aspect;
    const px = (W * (REGION.right - REGION.left)) / visW;
    return px < PANEL_MIN_PX ? 'panel' : 'overlay';
  }

  function applyLayout() {
    box.classList.toggle('screen--overlay', layout === 'overlay');
    box.classList.toggle('screen--panel', layout === 'panel');
    box.classList.toggle('screen--float', layout === 'float');
    if (layout !== 'overlay') {
      for (const p of ['left', 'top', 'width', 'height', '--sw']) box.style.removeProperty(p);
      last.l = NaN;
    }
    if (layout === 'panel' && shown) root.dataset.screenLock = '';
    else delete root.dataset.screenLock;
  }

  function setInert(on) {
    for (const n of document.querySelectorAll('main, .rail, .skip, .hint-chip')) n.inert = on;
  }

  function open(path = '', { trigger = null } = {}) {
    const next = parsePath(path);
    view = next;
    if (phase === 'open') {
      render();
      return true;
    }
    if (phase === 'in') return true;
    if (phase === 'idle' || phase === 'pending') {
      const active = document.activeElement;
      returnFocus = trigger || (active && active !== document.body && !box.contains(active) ? active : null);
    }
    if (hooks.inspect && hooks.inspect.openId) hooks.inspect.close({ restore: false });
    if (!data) load().then(() => { if (shown) render(); }, () => { if (shown) render(); });

    if (!webgl()) {
      begin(conductor ? conductor.getState().exact : nowIndex);
      show();
      return true;
    }
    if (phase === 'out') {
      clearTimeout(fadeTimer);
      begin(nowIndex);
      return true;
    }
    const st = conductor.getState();
    if (Math.abs(st.exact - nowIndex) > 0.2) {
      phase = 'pending';
      const token = ++pendingToken;
      conductor.goTo(nowIndex);
      const t0 = performance.now();
      const wait = () => {
        if (phase !== 'pending' || token !== pendingToken) return;
        const s = conductor.getState();
        if (Math.abs(s.exact - nowIndex) < 0.02 || performance.now() - t0 > 2500) begin(nowIndex);
        else requestAnimationFrame(wait);
      };
      requestAnimationFrame(wait);
    } else {
      begin(nowIndex);
    }
    return true;
  }

  function begin(exact) {
    phase = 'in';
    openExact = exact;
    layout = pickLayout();
    root.dataset.screen = 'on';
    syncUrl(true);
    if (webgl()) {
      applyWorld();
      hooks.requestRender();
    }
  }

  function show() {
    phase = 'open';
    clearTimeout(fadeTimer);
    const wasShown = shown;
    shown = true;
    layout = pickLayout();
    applyLayout();
    box.hidden = false;
    if (layout === 'overlay') place();
    if (!wasShown) {
      // next frame so the fade runs from the hidden state
      requestAnimationFrame(() => requestAnimationFrame(() => { if (shown && phase === 'open') box.classList.add('is-on'); }));
    } else {
      box.classList.add('is-on');
    }
    setInert(true);
    if (!stopClock) stopClock = startClock(clock);
    render();
    if (webgl()) hooks.requestRender();
  }

  function exit({ restore = true } = {}) {
    if (phase === 'idle' || phase === 'out') return;
    if (phase === 'pending') {
      phase = 'idle';
      pendingToken += 1;
      returnFocus = null;
      return;
    }
    const wasShown = shown;
    phase = 'out';
    box.classList.remove('is-on');
    setInert(false);
    delete root.dataset.screenLock;
    syncUrl(false);
    const target = returnFocus;
    returnFocus = null;
    if (box.contains(document.activeElement)) document.activeElement.blur();
    const done = () => {
      box.hidden = true;
      shown = false;
      if (stopClock) { stopClock(); stopClock = null; }
      delete root.dataset.screen;
      // the opener is focusable again now that the page copy is visible
      if (restore && target && document.contains(target)) target.focus({ preventScroll: true });
      if (!webgl()) finish();
      else hooks.requestRender();
    };
    clearTimeout(fadeTimer);
    if (wasShown && !reduced()) fadeTimer = setTimeout(done, FADE_MS);
    else done();
  }

  function finish() {
    phase = 'idle';
    w = 0;
    screenOff = 0;
    delete root.dataset.screen;
    if (webgl()) {
      applyWorld();
      hooks.requestRender();
    }
  }

  /* ---------------- URL (?screen=<folder>/<item>) ---------------- */
  function pathString() {
    return [view.folder, view.folder ? view.item : null].filter(Boolean).map(encodeURIComponent).join('/');
  }
  function syncUrl(on) {
    const params = new URLSearchParams(location.search);
    params.delete('screen');
    let qs = params.toString();
    if (on) qs = `${qs ? `${qs}&` : ''}screen=${pathString()}`;
    const url = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, '', url);
  }

  /* ---------------- world: camera, lights, overlay placement ---------------- */
  function applyWorld() {
    const wd = world();
    if (!wd) return;
    const e = easeInOut(w);
    wd.rig.setScreen(e, layout === 'panel' ? 'height' : 'fit');
    wd.setMods({ room: 1 - 0.3 * e, screenOff: easeOut(screenOff) });
  }

  const corner = new THREE.Vector3();
  const last = { l: NaN, t: NaN, w: NaN, h: NaN };
  function place() {
    const wd = world();
    if (!wd || layout !== 'overlay') return;
    const cam = wd.rig.camera;
    cam.updateMatrixWorld();
    // the canvas's own size: it can be taller than innerHeight on phones
    const cv = wd.renderer.domElement;
    const W = cv.clientWidth || window.innerWidth;
    const H = cv.clientHeight || window.innerHeight;
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (let i = 0; i < 4; i += 1) {
      corner.set(i & 1 ? REGION.right : REGION.left, i & 2 ? REGION.top : REGION.bottom, REGION.z).project(cam);
      const x = (corner.x * 0.5 + 0.5) * W;
      const y = (-corner.y * 0.5 + 0.5) * H;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
    }
    const width = r - l;
    const height = b - t;
    if (Math.abs(l - last.l) < 0.01 && Math.abs(t - last.t) < 0.01
      && Math.abs(width - last.w) < 0.01 && Math.abs(height - last.h) < 0.01) return;
    Object.assign(last, { l, t, w: width, h: height });
    box.style.left = `${l.toFixed(2)}px`;
    box.style.top = `${t.toFixed(2)}px`;
    box.style.width = `${width.toFixed(2)}px`;
    box.style.height = `${height.toFixed(2)}px`;
    box.style.setProperty('--sw', width.toFixed(1));
  }

  let lastTick = 0;
  hooks.onFrame.add(() => {
    // wall-clock step (the loop's dt is clamped, which would stretch the
    // 700ms tween on slow frames)
    const now = performance.now();
    const dt = lastTick ? Math.min(0.25, (now - lastTick) / 1000) : 1 / 60;
    lastTick = now;
    if (!world()) return;
    if (phase === 'idle' || phase === 'pending') {
      if (w === 0 && screenOff === 0) return;
    }
    const rm = reduced();
    const wT = phase === 'in' || phase === 'open' ? 1 : phase === 'out' && shown ? w : 0;
    const sT = shown && phase === 'open' ? 1 : 0;
    const w0 = w;
    const s0 = screenOff;
    w = rm ? wT : approach(w, wT, (dt * 1000) / TWEEN_MS);
    screenOff = rm ? sT : approach(screenOff, sT, (dt * 1000) / FADE_MS);
    if (w !== w0 || screenOff !== s0) {
      applyWorld();
      hooks.requestRender();
    }
    if (phase === 'in' && w >= 1) show();
    else if (phase === 'out' && !shown && w <= 0) finish();
    if (shown && layout === 'overlay') place();
  });

  // Scrolling more than 25% of a chapter away exits (not in the panel, where
  // page scroll is locked).
  window.addEventListener('scroll', () => {
    if ((phase !== 'in' && phase !== 'open') || layout === 'panel' || !conductor) return;
    const st = conductor.getState();
    if (Math.abs(st.exact - openExact) > EXIT_SCROLL) exit();
  }, { passive: true });

  // A click outside the screen (on the dimmed room, or the floating panel's
  // backdrop) exits.
  let downOut = null;
  window.addEventListener('pointerdown', (e) => {
    downOut = null;
    if (phase !== 'open' || layout === 'panel' || box.contains(e.target)) return;
    if (e.target instanceof Element && e.target.closest('.topbar')) return;
    downOut = { x: e.clientX, y: e.clientY, button: e.button };
  }, true);
  window.addEventListener('pointerup', (e) => {
    const d = downOut;
    downOut = null;
    if (!d || phase !== 'open' || d.button !== 0 || box.contains(e.target)) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) return;
    exit({ restore: true });
  }, true);

  window.addEventListener('resize', () => {
    if (phase === 'idle' || phase === 'pending') return;
    const next = pickLayout();
    if (next !== layout) {
      layout = next;
      if (shown) applyLayout();
      applyWorld();
    }
    last.l = NaN;
    if (shown && layout === 'overlay') requestAnimationFrame(place);
    if (webgl()) hooks.requestRender();
  }, { passive: true });

  return {
    open,
    exit,
    close: exit,
    get active() { return phase !== 'idle'; },
    get phase() { return phase; },
    get layout() { return layout; },
    get path() { return pathString(); },
    // depth-of-field focus while the camera is in front of the screen
    get focus() {
      const wd = world();
      if (!wd || w <= 0) return null;
      const f = wd.rig.screenFrame(layout === 'panel' ? 'height' : 'fit');
      return { dist: f.d, weight: easeInOut(w) };
    }
  };
}
