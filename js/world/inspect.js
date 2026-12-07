// Inspect: hover a desk object to highlight it, click it to lift it toward
// the camera and open an info card. Every card is also reachable from a
// "Look closer" button in the DOM, with or without WebGL.
// Card content is cloned from the DOM copy (elements with data-hotspot).
import * as THREE from '/lib/three.bundle.min.js';
import { CHAPTERS } from './chapters.js';
import { NOTE_SHORT } from './dom.js';

const WARM = new THREE.Color('#ffb35c');
const HOVER_S = 0.15;
const OPEN_S = 0.45;
const LAMP_S = 0.4;
const PULSE_IN = 0.3;
const PULSE_OUT = 0.6;
const HINT_MS = 12000;
const TAP_SLOP = 8;
// Touch: if the exact ray misses, try rings of points around the tap.
const TAP_RINGS = [9, 18];
// Short chip labels for the mobile caption rows.
const CHIP_LABEL = {
  'tray:ai': 'AI', 'tray:pens': 'Languages', 'tray:usb': 'Data', 'tray:cable': 'Cloud', 'tray:screwdriver': 'Architecture',
  phone: 'Phone', mug: 'Mug'
};
// Markers sit at the object's centre for these kinds; elsewhere at a corner
// so they never cover printed text (tiles, badges, notes, phone, notepad).
const MARKER_CENTRE = new Set(['tray', 'mug']);

const TRAY_ITEMS = {
  'tray:ai': 'Robot', 'tray:pens': 'Pens', 'tray:usb': 'USB stick', 'tray:screwdriver': 'Screwdriver', 'tray:cable': 'Cable'
};

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const noDashes = (s) => s.replace(/\s*[\u2013\u2014]\s*/g, ', ');

function truncate(s, n) {
  if (s.length <= n) return s;
  return `${s.slice(0, n).replace(/\s+\S*$/, '')}...`;
}

// Markdown note -> plain text, first `words` words.
function plainExcerpt(md, words = 45) {
  const body = md
    .replace(/^\uFEFF?---[\s\S]*?\n---\s*/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__|\*|_)(\S[\s\S]*?\S|\S)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim();
  const list = noDashes(body).split(' ');
  return list.length > words ? `${list.slice(0, words).join(' ').replace(/[,.;:]$/, '')}...` : list.join(' ');
}

export function createInspect({ hooks, sections, conductor }) {
  const root = document.documentElement;
  const ids = sections.map((s) => s.id);
  const reduced = () => hooks.reducedMotion;
  const world = () => hooks.world;
  // The canvas's own size (it can be taller than innerHeight on phones).
  const view = () => {
    const c = hooks.world && hooks.world.renderer.domElement;
    return [(c && c.clientWidth) || window.innerWidth, (c && c.clientHeight) || window.innerHeight];
  };
  const touchUi = matchMedia('(hover: none), (pointer: coarse)');

  /* ---------------- hotspot registry ---------------- */
  const hotspots = new Map();
  const domFor = (id) => document.querySelector(`[data-hotspot="${CSS.escape(id)}"]`);

  function labelFor(id, el) {
    if (id.startsWith('tile:')) return { kind: 'Project', name: text(el && el.querySelector('h3')) };
    if (id.startsWith('badge:')) return { kind: 'ID badge', name: text(el && el.querySelector('h3')) };
    if (id === 'notepad') return { kind: 'Notepad', name: text(el && el.querySelector('h3')) };
    if (id.startsWith('note:')) return { kind: 'Sticky note', name: text(el && el.querySelector('a')) };
    if (id.startsWith('tray:')) return { kind: TRAY_ITEMS[id], name: text(el && el.querySelector('dt')) };
    if (id === 'mug') return { kind: 'Coffee mug', name: '' };
    if (id === 'phone') return { kind: 'Phone', name: text(document.querySelector('#contact h2')) };
    if (id === 'lamp') return { kind: 'Lamp', name: '' };
    if (id === 'screen') return { kind: 'Monitor', name: '' };
    return { kind: id, name: '' };
  }

  function register(id, proxy) {
    if (hotspots.has(id)) {
      const hs = hotspots.get(id);
      if (proxy) {
        hs.proxy = proxy;
        hs.info = proxy.userData;
        hs.visual = proxy.userData.visual || null;
        hs.kind = proxy.userData.kind || hs.kind;
      }
      return hs;
    }
    const el = domFor(id);
    const section = el ? el.closest('[data-cam]') : null;
    const chapterId = section ? section.id : (proxy && proxy.userData.chapter) || 'top';
    const info = proxy ? proxy.userData : {};
    const hs = {
      id,
      el,
      kind: info.kind || id.split(':')[0],
      chapter: Math.max(0, ids.indexOf(chapterId)),
      label: labelFor(id, el),
      proxy: proxy || null,
      visual: info.visual || null,
      info,
      h: 0, o: 0, pulse: 0, pulseStart: -1, glowMats: [], glowValue: -1
    };
    hotspots.set(id, hs);
    return hs;
  }

  document.querySelectorAll('[data-hotspot]').forEach((el) => register(el.dataset.hotspot, null));

  const w0 = world();
  if (w0) {
    for (const [id, proxy] of w0.interactives) register(id, proxy);
    w0.scene.updateMatrixWorld(true);
    for (const hs of hotspots.values()) prepareVisual(hs);
  }

  // Per-hotspot materials (cloned so the warm lift stays on this object) and
  // the static base pose of the object that moves.
  function prepareVisual(hs) {
    const v = hs.visual;
    if (!v) return;
    for (const part of [v, ...(hs.info.glowWith || [])]) part.traverse((obj) => {
      if (!obj.isMesh || !obj.material || !obj.material.emissive) return;
      if (obj.material.emissiveMap || obj.material.emissive.getHex() !== 0) return;
      obj.material = obj.material.clone();
      obj.material.emissive.copy(WARM);
      obj.material.emissiveIntensity = 0;
      hs.glowMats.push(obj.material);
    });
    if (hs.kind === 'lamp') return;
    const parent = v.parent;
    hs.base = { pos: v.position.clone(), quat: v.quaternion.clone() };
    hs.parentInv = parent.matrixWorld.clone().invert();
    hs.parentQuatInv = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    hs.worldPos = v.getWorldPosition(new THREE.Vector3());
    hs.worldQuat = v.getWorldQuaternion(new THREE.Quaternion());
    const faceLocal = hs.info.face === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    hs.normal = faceLocal.applyQuaternion(hs.worldQuat).normalize();
    hs.center = new THREE.Vector3(...(hs.info.center || [0, 0, 0]));
  }

  /* ---------------- DOM: twin buttons, card, label, hint ---------------- */
  function lookButton(id, textContent, ariaLabel) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'look';
    b.dataset.inspect = id;
    b.textContent = textContent;
    if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
    b.setAttribute('aria-haspopup', 'dialog');
    return b;
  }

  for (const hs of hotspots.values()) {
    const el = hs.el;
    if (!el || hs.id === 'mug' || hs.id === 'phone') continue;
    const name = hs.label.name || hs.label.kind;
    const b = lookButton(hs.id, 'Look closer', `Look closer at ${name}`);
    if (hs.kind === 'tile') (el.querySelector('.item-links') || el).append(b);
    else el.append(b);
  }
  const contactList = document.querySelector('#contact [data-hotspot="phone"]');
  if (contactList) {
    const row = document.createElement('p');
    row.className = 'look-row';
    if (hotspots.has('mug')) row.append(lookButton('mug', 'Look closer at the mug'));
    row.append(lookButton('phone', 'Look closer at the phone'));
    contactList.after(row);
  }
  /* mobile caption chips: one per object in the chapter, then page links */
  function chipLink(a, label) {
    const c = document.createElement('a');
    c.className = 'chip chip--link';
    c.href = a.getAttribute('href');
    c.textContent = label;
    if (a.target) { c.target = a.target; c.rel = a.rel || 'noopener'; }
    return c;
  }
  const PAGE_CHIP = { '/projects/': 'All projects', '/writing/': 'All writing' };
  sections.forEach((section, index) => {
    const copy = section.querySelector('.copy');
    if (!copy) return;
    const row = document.createElement('div');
    row.className = 'chips';
    if (section.id === 'contact') {
      section.querySelectorAll('.contacts li').forEach((li) => {
        const a = li.querySelector('a');
        if (a) row.append(chipLink(a, text(li.querySelector('span')) || text(a)));
      });
    }
    const list = Array.from(hotspots.values())
      .filter((hs) => hs.chapter === index && hs.el && hs.kind !== 'lamp' && hs.kind !== 'screen');
    if (section.id === 'contact') list.sort((a, b) => (a.id === 'phone' ? -1 : 0) - (b.id === 'phone' ? -1 : 0));
    for (const hs of list) {
      const label = CHIP_LABEL[hs.id]
        || (hs.kind === 'note' ? NOTE_SHORT[hs.id.slice(5)] : '')
        || hs.label.name || hs.label.kind;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.inspect = hs.id;
      b.textContent = label;
      b.setAttribute('aria-haspopup', 'dialog');
      row.append(b);
    }
    const more = section.querySelector('.more a');
    if (more && PAGE_CHIP[more.getAttribute('href')]) row.append(chipLink(more, PAGE_CHIP[more.getAttribute('href')]));
    if (row.childElementCount) copy.append(row);
  });

  document.addEventListener('click', (event) => {
    const b = event.target.closest('button.look[data-inspect], button.chip[data-inspect]');
    if (!b) return;
    event.preventDefault();
    open(b.dataset.inspect, { trigger: b });
  });
  // "Open the screen" (in #now): screen mode at the folder list.
  document.addEventListener('click', (event) => {
    const b = event.target.closest('button[data-screen-open]');
    if (!b || !hooks.screen) return;
    event.preventDefault();
    hooks.screen.open(b.dataset.screenOpen || '', { trigger: b });
  });

  const card = document.createElement('div');
  card.className = 'inspect';
  card.id = 'inspect';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'false');
  card.setAttribute('aria-labelledby', 'inspect-title');
  // the head (Close + meta) stays put while the mobile sheet scrolls
  card.innerHTML = '<div class="inspect__head"><button class="inspect__close" type="button">Close</button>'
    + '<p class="inspect__meta"></p></div><h2 class="inspect__title" id="inspect-title" tabindex="-1"></h2>'
    + '<div class="inspect__body"></div>';
  document.body.append(card);
  const cardMeta = card.querySelector('.inspect__meta');
  const cardTitle = card.querySelector('.inspect__title');
  const cardBody = card.querySelector('.inspect__body');
  card.querySelector('.inspect__close').addEventListener('click', () => close());
  // the card's size decides where the lifted object fits: refit on change
  let refit = false;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => { refit = true; hooks.requestRender(); }).observe(card);
  }
  window.addEventListener('resize', () => { refit = true; }, { passive: true });

  const label = document.createElement('div');
  label.className = 'hs-label';
  label.setAttribute('aria-hidden', 'true');
  label.innerHTML = '<span class="hs-label__name"></span><span class="hs-label__hint"></span>';
  document.body.append(label);
  const labelName = label.querySelector('.hs-label__name');
  const labelHint = label.querySelector('.hs-label__hint');

  let hint = null;
  let hintTimer = 0;
  if (w0) {
    hint = document.createElement('p');
    hint.className = 'hint-chip';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = touchUi.matches ? 'Tap things on the desk' : 'Psst, you can click things on the desk';
    document.body.append(hint);
    requestAnimationFrame(() => hint && hint.classList.add('is-on'));
    hintTimer = setTimeout(hideHint, HINT_MS);
  }
  function hideHint() {
    clearTimeout(hintTimer);
    if (!hint) return;
    const h = hint;
    hint = null;
    h.classList.remove('is-on');
    setTimeout(() => h.remove(), reduced() ? 0 : 400);
  }

  /* ---------------- card content (cloned from the DOM copy) ---------------- */
  function cleanClone(node) {
    const c = node.cloneNode(true);
    c.querySelectorAll('.look, .look-row').forEach((x) => x.remove());
    c.removeAttribute('data-hotspot');
    c.removeAttribute('id');
    c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    return c;
  }
  const para = (str, cls) => {
    const p = document.createElement('p');
    if (cls) p.className = cls;
    p.textContent = str;
    return p;
  };
  const actions = (...links) => {
    const p = document.createElement('p');
    p.className = 'inspect__actions';
    links.filter(Boolean).forEach((a) => p.append(a));
    return p;
  };
  const link = (href, label, newTab) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    if (newTab) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  };

  let blogIndex = null;
  const excerptCache = new Map();
  async function noteExcerpt(slug) {
    if (excerptCache.has(slug)) return excerptCache.get(slug);
    const job = (async () => {
      if (!blogIndex) {
        blogIndex = fetch('/content/blog/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
      }
      const posts = await blogIndex;
      const post = Array.isArray(posts) ? posts.find((p) => p.slug === slug) : null;
      if (post) {
        return { text: noDashes(String(post.excerpt || '')), href: `/post.html?slug=${encodeURIComponent(slug)}` };
      }
      const res = await fetch(`/content/notes/${encodeURIComponent(slug)}.md`);
      if (!res.ok) throw new Error(String(res.status));
      return { text: plainExcerpt(await res.text()), href: `/writing/#${slug}` };
    })().catch(() => ({ text: '', href: `/writing/#${slug}` }));
    excerptCache.set(slug, job);
    return job;
  }

  function fillCard(hs) {
    const el = hs.el;
    let meta = hs.label.kind;
    let title = hs.label.name || hs.label.kind;
    const nodes = [];
    if (hs.kind === 'tile' && el) {
      const desc = el.querySelector('p:not(.item-links)');
      if (desc) nodes.push(cleanClone(desc));
      const links = el.querySelector('.item-links');
      if (links) {
        const a = cleanClone(links);
        a.className = 'inspect__actions';
        nodes.push(a);
      }
    } else if (hs.kind === 'badge' && el) {
      const m = el.querySelector('.meta');
      if (m) nodes.push(cleanClone(m));
      el.querySelectorAll('.points, p:not(.meta)').forEach((p) => nodes.push(cleanClone(p)));
    } else if (hs.id === 'notepad' && el) {
      el.querySelectorAll('.points, p').forEach((p) => nodes.push(cleanClone(p)));
    } else if (hs.kind === 'note' && el) {
      const time = el.querySelector('time');
      meta = `Sticky note · ${text(time)}`;
      const slug = hs.id.slice(5);
      const ex = para('Loading the first few lines...', 'inspect__excerpt is-loading');
      const read = link(`/writing/#${slug}`, 'Read it');
      nodes.push(ex, actions(read));
      noteExcerpt(slug).then((r) => {
        if (openHs !== hs) return;
        ex.classList.remove('is-loading');
        if (r.text) ex.textContent = r.text;
        else ex.remove();
        read.href = r.href;
      });
    } else if (hs.kind === 'tray' && el) {
      meta = `Tool tray · ${hs.label.kind}`;
      const dd = el.querySelector('dd');
      if (dd) nodes.push(para(text(dd), 'inspect__lead'));
      const others = document.createElement('dl');
      others.className = 'inspect__others';
      el.parentElement.querySelectorAll(':scope > div').forEach((div) => {
        if (div === el) return;
        const c = cleanClone(div);
        others.append(c);
      });
      nodes.push(others);
    } else if (hs.id === 'mug') {
      const bmc = Array.from(document.querySelectorAll('#contact .contacts li'))
        .find((li) => text(li.querySelector('span')) === 'Buy me a coffee');
      title = bmc ? text(bmc.querySelector('span')) : 'Buy me a coffee';
      if (el) nodes.push(para(text(el)));
      const a = bmc && bmc.querySelector('a');
      if (a) {
        const c = cleanClone(a);
        c.textContent = title;
        nodes.push(actions(c));
      }
    } else if (hs.id === 'phone' && el) {
      nodes.push(cleanClone(el));
    }
    cardMeta.textContent = meta;
    cardTitle.textContent = title;
    cardBody.replaceChildren(...nodes);
  }

  /* ---------------- open / close ---------------- */
  let openHs = null;
  let pending = null;
  let returnFocus = null;
  let hideTimer = 0;

  // Monitor tiles and the screen itself open screen mode (screen.js), not a card.
  function screenPath(hs) {
    if (hs.kind === 'tile') return `projects/${hs.id.slice(5)}`;
    if (hs.kind === 'screen') return '';
    return null;
  }

  function open(id, { trigger = null } = {}) {
    const hs = hotspots.get(id);
    if (!hs || hs.kind === 'lamp') return false;
    const path = screenPath(hs);
    if (path !== null) {
      if (openHs) close({ restore: false });
      return hooks.screen ? hooks.screen.open(path, { trigger }) : false;
    }
    if (openHs && openHs !== hs) close({ restore: false });
    const active = document.activeElement;
    returnFocus = trigger || (active && active !== document.body && !card.contains(active) ? active : returnFocus);
    const st = conductor.getState();
    if (Math.abs(st.exact - hs.chapter) > 0.2) {
      pending = hs;
      conductor.goTo(hs.chapter);
      const t0 = performance.now();
      const wait = () => {
        if (pending !== hs) return;
        const s = conductor.getState();
        if (Math.abs(s.exact - hs.chapter) < 0.02 || performance.now() - t0 > 2500) show(hs);
        else requestAnimationFrame(wait);
      };
      requestAnimationFrame(wait);
    } else {
      show(hs);
    }
    return true;
  }

  function show(hs) {
    pending = null;
    openHs = hs;
    touchFocus = null;
    fillCard(hs);
    const side = (CHAPTERS[hs.chapter] && CHAPTERS[hs.chapter].side) || 'left';
    card.classList.toggle('inspect--left', side === 'left');
    card.classList.toggle('inspect--right', side !== 'left');
    card.dataset.hotspot = hs.id;
    clearTimeout(hideTimer);
    card.hidden = false;
    card.scrollTop = 0;
    // next frame so the transition runs from the hidden state
    requestAnimationFrame(() => { if (openHs === hs) card.classList.add('is-open'); });
    cardTitle.focus({ preventScroll: true });
    root.dataset.inspect = hs.id;
    sections.forEach((s, i) => s.classList.toggle('is-inspecting', i === hs.chapter));
    hideHint();
    updateLabel();
    hooks.requestRender();
  }

  function close({ restore = true } = {}) {
    pending = null;
    if (!openHs) return;
    openHs = null;
    delete root.dataset.inspect;
    sections.forEach((s) => s.classList.remove('is-inspecting'));
    card.classList.remove('is-open');
    delete card.dataset.hotspot;
    hideTimer = setTimeout(() => { if (!openHs) card.hidden = true; }, reduced() ? 0 : 200);
    if (restore) {
      const target = returnFocus;
      returnFocus = null;
      if (target && document.contains(target)) target.focus({ preventScroll: true });
      else if (card.contains(document.activeElement)) document.activeElement.blur();
    }
    hooks.requestRender();
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (openHs || pending) { close(); event.preventDefault(); }
    else if (touchFocus) { touchFocus = null; updateLabel(); hooks.requestRender(); }
  });

  // Scrolling more than 25% of a chapter away closes the card.
  window.addEventListener('scroll', () => {
    if (!openHs) return;
    const st = conductor.getState();
    if (Math.abs(st.exact - openHs.chapter) > 0.25) close({ restore: false });
  }, { passive: true });

  /* ---------------- pointer: hover, click, tap ---------------- */
  const raycaster = new THREE.Raycaster();
  raycaster.layers.enableAll();
  const ndc = new THREE.Vector2();
  let pointer = null; // { x, y, empty }
  let pointerDirty = false;
  let hovered = null;
  let touchFocus = null;
  let down = null;
  let lastProgress = NaN;

  const isEmpty = (target) => target instanceof Element
    && !target.closest('.copy, .topbar, .rail, .inspect, .screen, .hint-chip, .skip, a, button, input, textarea, select');

  function pick(x, y) {
    const wd = world();
    if (!wd) return null;
    const [W, H] = view();
    ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
    raycaster.setFromCamera(ndc, wd.rig.camera);
    const list = [];
    for (const hs of hotspots.values()) if (hs.proxy) list.push(hs.proxy);
    list.push(...wd.blockers);
    if (openHs && openHs.visual) list.push(openHs.visual);
    const hits = raycaster.intersectObjects(list, true);
    if (!hits.length) return null;
    const obj = hits[0].object;
    for (const hs of hotspots.values()) if (hs.proxy === obj || (hs.proxy && obj.parent === hs.proxy)) return hs;
    if (openHs && openHs.visual) {
      let o = obj;
      while (o) { if (o === openHs.visual) return openHs; o = o.parent; }
    }
    return null; // a blocker: solid desk, monitor, keyboard or lamp arm
  }

  // Forgiving touch pick: the exact point first, then rings around it; on a
  // ring, the hit whose object centre lies closest to the tap wins.
  function pickTouch(x, y) {
    const exact = pick(x, y);
    if (exact) return exact;
    const wd = world();
    if (!wd) return null;
    const [W, H] = view();
    for (const r of TAP_RINGS) {
      let best = null;
      let bestD = Infinity;
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2;
        const hs = pick(x + Math.cos(a) * r, y + Math.sin(a) * r);
        if (!hs || !hs.proxy) continue;
        hs.proxy.getWorldPosition(tmpV).project(wd.rig.camera);
        const d = Math.hypot((tmpV.x * 0.5 + 0.5) * W - x, (-tmpV.y * 0.5 + 0.5) * H - y);
        if (d < bestD) { bestD = d; best = hs; }
      }
      if (best) return best;
    }
    return null;
  }

  function scrollingFast() {
    const st = hooks.state;
    return !!st && Math.abs(st.smooth - st.exact) > 0.15;
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY, empty: isEmpty(e.target) };
    pointerDirty = true;
    if (hovered || pointer.empty) hooks.requestRender();
  }, { passive: true });
  root.addEventListener('pointerleave', () => {
    pointer = null;
    pointerDirty = true;
    hooks.requestRender();
  });

  window.addEventListener('pointerdown', (e) => {
    const empty = isEmpty(e.target);
    down = { x: e.clientX, y: e.clientY, type: e.pointerType, button: e.button, empty };
    // Touch on empty space: skip the compat mousedown, which would pull focus
    // off an opening card. Scrolling is governed by touch-action, not this.
    if (e.pointerType === 'touch' && empty && world()) e.preventDefault();
  });
  window.addEventListener('pointercancel', () => { down = null; }, { passive: true });
  const screenActive = () => !!(hooks.screen && hooks.screen.active);

  window.addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    // screen.js handles clicks while screen mode is active
    if (screenActive()) { touchFocus = null; return; }
    if (!d || !d.empty || !isEmpty(e.target)) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP) return;
    if (d.type === 'mouse' && d.button !== 0) return;
    if (d.type === 'touch') {
      // One tap opens. With a card open, a tap on the scene above the sheet
      // closes it.
      touchFocus = null;
      if (openHs) { close(); return; }
      const hit = scrollingFast() ? null : pickTouch(e.clientX, e.clientY);
      if (hit) { hideHint(); activate(hit); }
      hooks.requestRender();
      return;
    }
    const hit = scrollingFast() ? null : pick(e.clientX, e.clientY);
    if (hit) activate(hit);
    else if (openHs) close();
  }, { passive: true });

  function activate(hs) {
    if (hs.kind === 'lamp') {
      pullCord();
      return;
    }
    if (openHs === hs) return;
    if (screenPath(hs) !== null) { hovered = null; touchFocus = null; updateLabel(); }
    open(hs.id);
  }

  /* ---------------- lamp pull cord ---------------- */
  // A damped pendulum plus a short tug. The lamp switches at the bottom of the
  // tug. Until someone uses it, the cord gives itself a small nudge now and then.
  const cordS = { ang: 0, vel: 0, tug: -1, depth: 0, flipped: true, used: false, idle: 0, y: 0 };
  function switchLamp() {
    lampOn = !lampOn;
    updateLabel();
    hooks.requestRender();
  }
  function pullCord() {
    cordS.used = true;
    hideHint();
    if (reduced()) { switchLamp(); return; }
    if (!cordS.flipped) return; // already on its way down
    Object.assign(cordS, { tug: 0, depth: 2.6, flipped: false });
    hooks.requestRender();
  }
  function updateCord(wd, dt, hs) {
    const cord = wd.refs.cord;
    if (!cord) return false;
    const c = cordS;
    const shade = (0.5 + 0.32 * lampV) + 0.18 * (hs ? hs.h : 0);
    cord.tag.material.color.setRGB(shade, shade * 0.9, shade * 0.74);
    if (reduced()) {
      cord.group.rotation.z = 0;
      cord.group.position.y = cord.baseY;
      return false;
    }
    if (!c.used && hooks.progress < 1.4 && !screenActive()) {
      c.idle += dt;
      if (c.idle > 4.5) { c.idle = 0; c.vel += 0.75; c.tug = 0; c.depth = 0.9; }
    }
    if (c.tug >= 0) {
      c.tug += dt;
      const t = Math.min(1, c.tug / 0.36);
      c.y = -c.depth * Math.sin(Math.PI * t);
      if (!c.flipped && t >= 0.5) { c.flipped = true; c.vel += 1.1; switchLamp(); }
      if (t >= 1) { c.tug = -1; c.y = 0; }
    }
    c.vel += (-26 * c.ang - 1.3 * c.vel) * dt;
    c.ang += c.vel * dt;
    const moving = c.tug >= 0 || Math.abs(c.ang) > 0.002 || Math.abs(c.vel) > 0.01;
    if (!moving) { c.ang = 0; c.vel = 0; }
    cord.group.rotation.z = c.ang;
    cord.group.position.y = cord.baseY + c.y;
    return moving;
  }

  function updateLabel() {
    const hs = touchFocus || hovered;
    if (!hs || hs === openHs) {
      label.classList.remove('is-on');
      root.classList.toggle('is-hot', !!hovered && hovered !== openHs);
      return;
    }
    root.classList.toggle('is-hot', !!hovered);
    const name = hs.label.name ? ` · ${hs.kind === 'note' ? truncate(hs.label.name, 34) : hs.label.name}` : '';
    labelName.textContent = `${hs.label.kind}${name}`;
    const touch = hs === touchFocus;
    labelHint.textContent = hs.kind === 'lamp'
      ? `click to switch it ${lampOn ? 'off' : 'on'}`
      : screenPath(hs) !== null ? 'click to open' : 'click to look';
    label.classList.toggle('is-anchored', touch);
    label.classList.add('is-on');
    placeLabel();
  }

  const tmpV = new THREE.Vector3();
  function placeLabel() {
    const hs = touchFocus || hovered;
    if (!hs || !label.classList.contains('is-on')) return;
    const lw = label.offsetWidth, lh = label.offsetHeight;
    let x, y;
    if (hs === touchFocus && world()) {
      const [W, H] = view();
      hs.proxy.getWorldPosition(tmpV).project(world().rig.camera);
      x = (tmpV.x * 0.5 + 0.5) * W - lw / 2;
      y = (-tmpV.y * 0.5 + 0.5) * H - lh - 28;
    } else if (pointer) {
      x = pointer.x + 14;
      y = pointer.y + 14;
      if (x + lw > window.innerWidth - 8) x = pointer.x - 14 - lw;
      if (y + lh > window.innerHeight - 8) y = pointer.y - 14 - lh;
    } else return;
    x = Math.max(8, Math.min(window.innerWidth - lw - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - lh - 8, y));
    label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  /* ---------------- discoverability pulse ---------------- */
  const seenChapters = new Set();
  hooks.onChapter.add((index) => {
    if (seenChapters.has(index)) return;
    seenChapters.add(index);
    if (reduced() || !world()) return;
    const now = performance.now();
    for (const hs of hotspots.values()) if (hs.chapter === index && hs.proxy) hs.pulseStart = now;
    hooks.requestRender();
  });

  /* ---------------- mobile markers: what can be tapped ---------------- */
  // A small warm ring over each tappable object of the current chapter,
  // positioned by projecting its proxy. Shown only when the camera has
  // settled on a chapter endpoint and nothing is open.
  const markerLayer = document.createElement('div');
  markerLayer.className = 'hs-markers';
  markerLayer.setAttribute('aria-hidden', 'true');
  document.body.append(markerLayer);
  let markerChapter = -1;
  let markerKey = '';
  let markersOn = false;
  const markerEls = new Map();
  const bbox = new THREE.Box3();
  const mk = new THREE.Vector3();
  const mkPts = [];

  function markerList(index) {
    return Array.from(hotspots.values()).filter((hs) => hs.chapter === index && hs.proxy && hs.kind !== 'screen');
  }

  function markerPoint(hs, cam, W, H) {
    const g = hs.proxy.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    bbox.copy(g.boundingBox);
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity, behind = false;
    // the proxy's own (rotated) box corners, not a world-aligned box
    for (let i = 0; i < 8; i += 1) {
      mk.set(i & 1 ? bbox.max.x : bbox.min.x, i & 2 ? bbox.max.y : bbox.min.y, i & 4 ? bbox.max.z : bbox.min.z)
        .applyMatrix4(hs.proxy.matrixWorld).project(cam);
      if (mk.z > 1) behind = true;
      const x = (mk.x * 0.5 + 0.5) * W;
      const y = (-mk.y * 0.5 + 0.5) * H;
      mkPts[i] = [x, y];
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
    }
    if (behind) return null;
    if (MARKER_CENTRE.has(hs.kind)) return [(l + r) / 2, (t + b) / 2];
    // the real corner nearest the box's top right, pulled a little inside.
    // Bottom right for the lamp cord (its tag hangs there) and the monitor
    // tiles (their names run along the top).
    const low = hs.kind === 'lamp' || hs.kind === 'tile';
    let best = null;
    let bestD = Infinity;
    for (const [x, y] of mkPts) {
      const dd = (r - x) + (low ? b - y : y - t);
      if (dd < bestD) { bestD = dd; best = [x, y]; }
    }
    const cx = (l + r) / 2, cy = (t + b) / 2;
    const k = Math.min(1, 8 / Math.max(1, Math.hypot(best[0] - cx, best[1] - cy)));
    // slide toward the centre until a tap there really hits this object
    // (a neighbour can overlap the corner)
    for (const f of [k, 0.3, 0.5, 0.7, 1]) {
      const x = best[0] + (cx - best[0]) * f;
      const y = best[1] + (cy - best[1]) * f;
      if (pick(x, y) === hs) return [x, y];
    }
    return null;
  }

  function updateMarkers() {
    const wd = world();
    const st = hooks.state;
    const idx = st ? Math.round(st.exact) : -1;
    const settled = !!st && Math.abs(st.exact - idx) < 0.03 && Math.abs(hooks.progress - idx) < 0.03;
    const show = !!wd && wd.rig.mode === 'mobile' && settled && !openHs && !pending && !screenActive();
    // the camera pose is part of the key: late fonts re-fit it in place
    const key = show
      ? `${idx}|${hooks.progress}|${window.innerWidth}x${window.innerHeight}|${wd.rig.pathRig.position.toArray()}|${wd.rig.shift}`
      : 'off';
    if (key === markerKey) return;
    markerKey = key;
    if (!show) {
      if (markersOn) markerLayer.classList.remove('is-on');
      markersOn = false;
      return;
    }
    if (idx !== markerChapter) {
      markerChapter = idx;
      markerEls.clear();
      markerLayer.replaceChildren();
      for (const hs of markerList(idx)) {
        const el = document.createElement('span');
        el.className = 'hs-marker';
        markerLayer.append(el);
        markerEls.set(hs, el);
      }
    }
    const cam = wd.rig.camera;
    cam.updateMatrixWorld();
    const [W, H] = view();
    const copy = sections[idx] && sections[idx].querySelector('.copy');
    const capTop = copy ? copy.getBoundingClientRect().top : window.innerHeight;
    const top = barHeight() + 8;
    for (const [hs, el] of markerEls) {
      const p = markerPoint(hs, cam, W, H);
      const ok = p && p[0] > 8 && p[0] < W - 8 && p[1] > top && p[1] < capTop - 8;
      el.hidden = !ok;
      // `translate`, not `transform`: the pulse animates `scale`, which would
      // also scale a transform's offset and throw the marker off its object
      if (ok) el.style.translate = `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`;
    }
    if (!markersOn) {
      markersOn = true;
      // restart the single slow pulse each time the markers appear
      for (const el of markerEls.values()) {
        el.classList.remove('is-pulse');
        void el.offsetWidth;
        el.classList.add('is-pulse');
      }
      markerLayer.classList.add('is-on');
    }
  }

  /* ---------------- per-frame animation ---------------- */
  let lampOn = true;
  let lampV = 1;
  let dimV = 0;
  let pushV = 0;
  let pushHs = null;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const hoverPos = new THREE.Vector3();
  const hoverQuat = new THREE.Quaternion();
  const openPos = new THREE.Vector3();
  const openQuat = new THREE.Quaternion();
  const camPos = new THREE.Vector3();
  const camQuat = new THREE.Quaternion();
  const vX = new THREE.Vector3();
  const vY = new THREE.Vector3();
  const vZ = new THREE.Vector3();
  const up = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const rollQ = new THREE.Quaternion();
  const axisX = new THREE.Vector3(1, 0, 0);
  const tileGlow = {};
  const focus = { dist: 0, weight: 0 };
  let focusOn = false;
  let heldOwner = null;

  // Lifted pose in world space: on the free side of the frame, facing the
  // camera, sized to a fixed share of the view.
  // Final on-screen box of the open card (CSS: centred below the top bar on
  // desktop, a bottom sheet on mobile), ignoring its opening transition.
  function cardBox(hs, mobile) {
    if (openHs !== hs || card.hidden) return null;
    const r = card.getBoundingClientRect();
    const h = card.offsetHeight;
    const top = mobile ? window.innerHeight - h : (window.innerHeight + barHeight()) / 2 - h / 2;
    return { left: r.left, right: r.right, top, bottom: top + h };
  }
  // Bottom edge of the fixed top bar (includes the safe-area inset on phones).
  const topbarEl = document.querySelector('.topbar');
  function barHeight() {
    if (topbarEl) {
      const b = topbarEl.getBoundingClientRect().bottom;
      if (b > 0) return b;
    }
    return parseFloat(getComputedStyle(root).getPropertyValue('--bar-h')) || 64;
  }

  // Screen-space box of the lifted object (its size x depth box around the
  // visual centre, in the current openPos / openQuat).
  const corner = new THREE.Vector3();
  const sRect = { left: 0, right: 0, top: 0, bottom: 0, w: 0, h: 0 };
  function screenRect(hs, cam) {
    const [W, H] = view();
    const [w, h] = hs.info.size || [8, 8];
    const d = hs.info.depth || Math.min(w, h) * 0.3;
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (let i = 0; i < 8; i += 1) {
      const a = (i & 1 ? 0.5 : -0.5) * w;
      const v = (i & 2 ? 0.5 : -0.5) * h;
      const c = (i & 4 ? 0.5 : -0.5) * d;
      if (hs.info.face === 'z') corner.set(a, v, c);
      else corner.set(a, c, v);
      corner.add(hs.center).applyQuaternion(openQuat).add(openPos).project(cam);
      const x = (corner.x * 0.5 + 0.5) * W;
      const y = (-corner.y * 0.5 + 0.5) * H;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      if (y > b) b = y;
    }
    Object.assign(sRect, { left: l, right: r, top: t, bottom: b, w: r - l, h: b - t });
    return sRect;
  }

  // Lifted pose: place the object, then project it and, while it overlaps
  // the card, leaves the free area or is too big, move it back along the
  // camera ray and toward the free side.
  const PAD = 20;
  function liftedPose(hs, cam, mobile) {
    cam.getWorldPosition(camPos);
    cam.getWorldQuaternion(camQuat);
    // W x H: canvas size (projection space); VH: visible viewport height
    const [W, H] = view();
    const VH = Math.min(H, window.innerHeight);
    const shift = world().rig.shift;
    let sx = mobile ? 0 : Math.max(-0.5, Math.min(0.5, shift[0] * 1.05));
    let sy = mobile ? 0.5 : 0.02;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const [sw, sh] = hs.info.size || [8, 8];

    const box = cardBox(hs, mobile);
    const topB = barHeight() + 8;
    const area = { left: 8, right: W - 8, top: topB, bottom: VH - 8 };
    if (box && mobile) area.bottom = Math.max(topB + 40, box.top - PAD);
    else if (box && box.right < W / 2) area.left = box.right + PAD;
    else if (box) area.right = box.left - PAD;
    const areaH = area.bottom - area.top;
    const areaW = area.right - area.left;
    // Mobile: big, about three quarters of the free area above the sheet
    // (or most of its width), so the badge art and name read.
    const fracH = mobile ? (0.76 * areaH) / H : 0.26;
    const fracW = mobile ? (0.84 * areaW) / W : 0.3;
    let dist = Math.max(sh / (2 * tanHalf * fracH), sw / (2 * tanHalf * cam.aspect * fracW), mobile ? 4 : 8);
    // always clearly in front of where the object rests
    const rest = camPos.distanceTo(hs.worldPos);
    dist = Math.min(dist, rest * (mobile ? 0.9 : 0.78));
    const maxH = mobile ? areaH * 0.82 : Math.min(H * 0.38, areaH * 0.94);
    const maxW = mobile ? areaW * 0.9 : Math.min(areaW * 0.9, W * 0.34);

    for (let iter = 0; iter < 14; iter += 1) {
      poseAt(hs, cam, sx, sy, dist);
      const r = screenRect(hs, cam);
      const scale = Math.max(r.h / maxH, r.w / maxW);
      if (scale > 1.001) { dist = Math.min(dist * scale * 1.02, rest * 0.95); continue; }
      let dx = 0, dy = 0;
      if (r.left < area.left) dx = area.left - r.left;
      else if (r.right > area.right) dx = area.right - r.right;
      if (r.top < area.top) dy = area.top - r.top;
      else if (r.bottom > area.bottom) dy = area.bottom - r.bottom;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
      sx += (dx * 2) / W;
      sy -= (dy * 2) / H;
      if (iter > 8) dist = Math.min(dist * 1.06, rest * 0.95);
    }
  }

  const liftT = new THREE.Vector3();
  function poseAt(hs, cam, sx, sy, dist) {
    const dir = vX.set(sx, sy, 0.5).unproject(cam).sub(camPos).normalize();
    openPos.copy(camPos).addScaledVector(dir, dist);
    liftT.copy(openPos);
    // basis facing the camera, top toward the camera's up
    up.set(0, 1, 0).applyQuaternion(camQuat);
    const toCam = vY.copy(camPos).sub(openPos).normalize();
    if (hs.info.face === 'z') {
      vZ.copy(toCam);
      vY.copy(up).addScaledVector(vZ, -up.dot(vZ)).normalize();
      vX.crossVectors(vY, vZ);
    } else {
      // local +y faces the camera, local -z is the top
      const yAxis = toCam.clone();
      vZ.copy(up).addScaledVector(yAxis, -up.dot(yAxis)).normalize().negate();
      vY.copy(yAxis);
      vX.crossVectors(vY, vZ);
    }
    basis.makeBasis(vX, vY, vZ);
    openQuat.setFromRotationMatrix(basis);
    // place the object's visual centre (not its pivot) on the target point
    openPos.sub(tmpV.copy(hs.center).applyQuaternion(openQuat));
  }

  function applyPose(hs, cam, mobile) {
    const e = easeOut(hs.o);
    const tilt = hs.info.tilt || 0;
    const needOpen = hs.o > 0 || tilt > 0;
    if (needOpen) liftedPose(hs, cam, mobile);
    if (hs.o > 0) (hs.liftT || (hs.liftT = new THREE.Vector3())).copy(liftT);
    hoverPos.copy(hs.worldPos).addScaledVector(hs.normal, (hs.info.lift || 0) * hs.h);
    hoverQuat.copy(hs.worldQuat);
    if (tilt) hoverQuat.slerp(openQuat, tilt * hs.h);
    if (hs.info.roll) hoverQuat.multiply(rollQ.setFromAxisAngle(axisX, hs.info.roll * hs.h));
    if (hs.o > 0) {
      pos.copy(hoverPos).lerp(openPos, e);
      quat.copy(hoverQuat).slerp(openQuat, e);
    } else {
      pos.copy(hoverPos);
      quat.copy(hoverQuat);
    }
    hs.visual.position.copy(pos.applyMatrix4(hs.parentInv));
    hs.visual.quaternion.copy(hs.parentQuatInv).multiply(quat);
    // light the lifted object from just in front of it
    const held = world().refs.heldLight;
    if (held && hs.o > 0) {
      const d = camPos.distanceTo(openPos);
      held.position.copy(camPos).lerp(openPos, 0.55).addScaledVector(up, d * 0.12);
      const r = held.position.distanceTo(openPos);
      // the phone's glossy glass turns this light into a glare over its text
      held.intensity = (hs.kind === 'phone' ? 0.12 : 1.5) * r * r * e;
      heldOwner = hs;
    } else if (held && heldOwner === hs) {
      held.intensity = 0;
      heldOwner = null;
    }
  }

  hooks.onFrame.add((dt) => {
    const wd = world();
    if (!wd) return;
    const cam = wd.rig.camera;
    const mobile = wd.rig.mode === 'mobile';
    const rm = reduced();
    const now = performance.now();
    let busy = false;
    let focusO = 0;
    let focusHs = null;

    // hover raycast: at most once per frame, only when something moved
    const camMoved = hooks.progress !== lastProgress;
    lastProgress = hooks.progress;
    if (pointerDirty || camMoved) {
      pointerDirty = false;
      let next = null;
      if (pointer && pointer.empty && !scrollingFast() && !screenActive()) next = pick(pointer.x, pointer.y);
      if (next !== hovered) {
        hovered = next;
        updateLabel();
      } else if (hovered) placeLabel();
    }
    if (touchFocus && camMoved) placeLabel();

    for (const hs of hotspots.values()) {
      if (!hs.proxy) continue;
      const hT = (hs === hovered || hs === touchFocus) && hs !== openHs ? 1 : 0;
      const oT = hs === openHs ? 1 : 0;
      const h0 = hs.h, o0 = hs.o;
      hs.h = rm ? hT : approach(hs.h, hT, dt / HOVER_S);
      hs.o = rm ? oT : approach(hs.o, oT, dt / OPEN_S);
      let pulse = 0;
      if (hs.pulseStart >= 0) {
        const t = (now - hs.pulseStart) / 1000;
        if (t >= PULSE_IN + PULSE_OUT) hs.pulseStart = -1;
        else pulse = t < PULSE_IN ? easeOut(t / PULSE_IN) : 1 - (t - PULSE_IN) / PULSE_OUT;
        busy = true;
      }
      const moving = hs.h !== h0 || hs.o !== o0;
      if (moving) busy = true;
      if (hs.info.hover && (moving || hs.hoverInit !== true)) {
        hs.hoverInit = true;
        hs.info.hover(hs.h, hs.o);
      }
      if (hs.o > focusO) { focusO = hs.o; focusHs = hs; }
      const glow = Math.max(hs.h * (1 - hs.o), pulse * 0.8, hs.kind === 'tile' ? hs.o * 0.6 : 0);
      if (hs.kind === 'tile') {
        tileGlow[hs.id] = glow;
        continue;
      }
      if (Math.abs(glow - hs.glowValue) > 0.0005) {
        hs.glowValue = glow;
        const k = 0.22 * (hs.info.glow ?? 1) * glow;
        for (const m of hs.glowMats) m.emissiveIntensity = k;
      }
      if (hs.visual && hs.base && (moving || (hs.o > 0 && (camMoved || refit)))) applyPose(hs, cam, mobile);
    }
    // depth-of-field focus for the object being lifted (quality.js reads it)
    if (focusHs) {
      cam.getWorldPosition(camPos);
      const target = focusHs.liftT || focusHs.proxy.getWorldPosition(tmpV);
      focus.dist = camPos.distanceTo(target);
      focus.weight = easeOut(focusO);
      focusOn = true;
    } else {
      focusOn = false;
    }

    if (refit) { refit = false; busy = true; }
    const tex = wd.refs.textures;
    if (tex && tex.setTileGlow(tileGlow)) busy = true;

    // scene dim and lamp switch
    const dimT = openHs ? 1 : 0;
    const lampT = lampOn ? 1 : 0;
    const d0 = dimV, l0 = lampV;
    dimV = rm ? dimT : approach(dimV, dimT, dt / OPEN_S);
    lampV = rm ? lampT : approach(lampV, lampT, dt / LAMP_S);
    if (dimV !== d0 || lampV !== l0) {
      wd.setMods({ dim: 1 - 0.25 * easeOut(dimV), lamp: lampV });
      busy = true;
    }

    if (updateCord(wd, dt, hotspots.get('lamp'))) busy = true;
    updateMarkers();

    // camera push toward an open monitor tile (none under reduced motion)
    if (openHs && openHs.kind === 'tile') pushHs = openHs;
    const pT = openHs && openHs.kind === 'tile' && !rm ? 1 : 0;
    const p0 = pushV;
    pushV = rm ? pT : approach(pushV, pT, dt / OPEN_S);
    if (pushV !== p0 || (pushV > 0 && camMoved)) {
      if (pushHs && pushV > 0) {
        const base = wd.rig.pathRig.position;
        pushHs.proxy.getWorldPosition(tmpV).sub(base).multiplyScalar(0.15 * easeOut(pushV));
        wd.rig.setPush(tmpV.x, tmpV.y, tmpV.z);
      } else {
        wd.rig.setPush(0, 0, 0);
      }
      busy = true;
    }

    if (busy) hooks.requestRender();
  });

  return {
    open,
    close,
    get openId() { return openHs ? openHs.id : null; },
    get hovered() { return hovered ? hovered.id : null; },
    get focus() {
      const s = hooks.screen && hooks.screen.focus;
      if (s) return s;
      return focusOn ? focus : null;
    },
    hotspots
  };
}
