// Entry point for the "Desk at 2am" home page.
// Native scroll -> scroll conductor -> camera rig + world channels -> render.
import * as THREE from '/lib/three.bundle.min.js';
import { CHAPTERS, channelsAt } from './chapters.js';
import { buildWorld, disposeScene } from './scene.js';
import { createCameraRig, isMobileViewport } from './camera.js';
import { startClock, createRail, chapterFromLocation, wireInPageLinks, createCaptions, readDeskData } from './dom.js';
import { createInspect } from './inspect.js';
import { createAtmosphere } from './atmosphere.js';
import { createQuality } from './quality.js';
import { createScreen } from './screen.js';

const root = document.documentElement;
const sections = Array.from(document.querySelectorAll('[data-cam]'));
const canvas = document.getElementById('world');
const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
const coarseQuery = matchMedia('(pointer: coarse)');
const topbar = document.querySelector('.topbar');
const captions = createCaptions(sections);
// Mobile only: the scene reads too dark on a small phone screen.
const EXPOSURE = { desktop: 1.22, mobile: 1.5 };
const FILL_BOOST = { desktop: 1, mobile: 1.8 };

// The old site registered a service worker; make sure it is gone.
if (navigator.serviceWorker) {
  navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
}

// Hooks shared with inspect.js, atmosphere.js (dust, steam) and quality.js
// (governor, depth of field). onFrame callbacks receive (dt, state, world).
// continuous: set by atmosphere.js while dust or steam animate.
export const hooks = {
  THREE,
  chapters: CHAPTERS,
  world: null,
  conductor: null,
  state: null,
  progress: 0,
  channels: {},
  reducedMotion: reduceQuery.matches,
  onFrame: new Set(),
  onChapter: new Set(),
  inspect: null,
  screen: null,
  continuous: false,
  requestRender() { dirty = true; }
};

let dirty = true;
let world = null;
let frame = 0;
let lastTime = 0;
let running = false;
let renderedLast = false;

function setFallback() {
  root.dataset.webgl = 'fallback';
  captions.setMode(false);
  stopLoop();
}

function initWorld() {
  if (!canvas) throw new Error('missing canvas');
  // Probe first so a missing WebGL2 goes straight to the fallback quietly.
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('webgl2 unavailable');
  const lose = probe.getExtension('WEBGL_lose_context');
  if (lose) lose.loseContext();
  const mobile = isMobileViewport();
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, powerPreference: 'high-performance', alpha: false
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = mobile ? EXPOSURE.mobile : EXPOSURE.desktop;
  renderer.shadowMap.enabled = true;
  // r187 removed PCFSoftShadowMap; PCFShadowMap is the soft filtered path now.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  const [cw, ch] = canvasSize();
  renderer.setSize(cw, ch, false);

  const built = buildWorld({ isMobile: mobile, data: readDeskData(), onTexture: () => { dirty = true; } });
  built.refs.textures.setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const rig = createCameraRig();
  built.scene.add(rig.pathRig);
  rig.resize(cw, ch);

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    setFallback();
  });

  return { renderer, rig, ...built, mobile };
}

function applyState(state) {
  if (!world || !state) return;
  // Reduced motion: snap to the nearest chapter endpoint, no easing.
  const p = hooks.reducedMotion ? Math.round(state.exact) : state.smooth;
  if (p === hooks.progress && !dirty) return;
  hooks.progress = p;
  world.rig.update(p);
  world.setChannels(channelsAt(p, hooks.channels));
  dirty = true;
}

function loop(now) {
  if (!running) return;
  frame = requestAnimationFrame(loop);
  const raw = lastTime ? now - lastTime : 0;
  const dt = lastTime ? Math.min(raw / 1000, 1 / 30) : 1 / 60;
  lastTime = now;
  if (hooks.onFrame.size) {
    for (const fn of hooks.onFrame) fn(dt, hooks.state, world);
  }
  if (dirty || hooks.continuous) {
    dirty = false;
    world.quality.render();
    if (renderedLast) world.quality.sample(raw);
    renderedLast = true;
  } else {
    renderedLast = false;
  }
}

function startLoop() {
  if (running || !world || root.dataset.webgl !== 'ok') return;
  running = true;
  lastTime = 0;
  renderedLast = false;
  dirty = true;
  frame = requestAnimationFrame(loop);
}

function stopLoop() {
  running = false;
  cancelAnimationFrame(frame);
  frame = 0;
}

// The canvas is sized in CSS to the large viewport (100lvh), so it does not
// jump when a phone's URL bar collapses. Its own size drives everything.
function canvasSize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  return [w, h];
}

const captionMode = () => root.dataset.webgl === 'ok' && isMobileViewport();

// Mobile: the free rectangle per chapter, between the top bar and the
// chapter's caption at its endpoint (canvas px; the canvas starts at y 0).
function measureFrames(cw) {
  if (!captionMode()) return null;
  const bar = topbar ? topbar.getBoundingClientRect().bottom : 52;
  const heights = captions.heights();
  return heights.map((h) => ({
    left: 14,
    right: cw - 14,
    top: bar + 12,
    bottom: Math.max(bar + 80, window.innerHeight - h - 12)
  }));
}

function setCaptionHeight(index) {
  const h = captions.heights()[index];
  if (h) root.style.setProperty('--cap-h', `${h}px`);
}

let lastW = 0;
let lastH = 0;
function relayout(force = false) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  // Phones fire height-only resizes as the URL bar shows and hides: ignore
  // the small ones so the scene does not re-fit under the finger.
  if (!force && coarseQuery.matches && W === lastW && Math.abs(H - lastH) < 160) return;
  lastW = W;
  lastH = H;
  const mobile = isMobileViewport();
  captions.setMode(captionMode());
  if (hooks.state) setCaptionHeight(Math.round(hooks.state.exact));
  if (!world) return;
  world.mobile = mobile;
  const [cw, ch] = canvasSize();
  world.rig.resize(cw, ch, measureFrames(cw));
  world.quality.resize(cw, ch);
  world.renderer.toneMappingExposure = mobile ? EXPOSURE.mobile : EXPOSURE.desktop;
  world.setMods({ fill: mobile ? FILL_BOOST.mobile : FILL_BOOST.desktop });
  dirty = true;
}

function onResize() {
  relayout(false);
}

function waitForFonts(ms) {
  if (!document.fonts || !document.fonts.ready) return Promise.resolve();
  return Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, ms))]);
}

async function boot() {
  startClock(document.querySelector('[data-clock]'));
  const setRail = createRail(Array.from(document.querySelectorAll('.rail a')));
  let railIndex = -1;
  // The chapter in view is the nearest endpoint. The conductor's own index
  // floors state.exact, so a jump that lands a fraction of a pixel short of
  // an anchor (scrollTo rounds) reported the previous chapter.
  const syncRail = (state) => {
    if (!state) return;
    const index = Math.round(state.exact);
    if (index === railIndex) return;
    railIndex = index;
    setRail(index);
    setCaptionHeight(index);
    for (const fn of hooks.onChapter) fn(index, state);
  };

  try {
    world = initWorld();
    hooks.world = world;
    world.atmosphere = createAtmosphere({ hooks, world, mobile: world.mobile });
    world.quality = createQuality({ hooks, world });
    root.dataset.webgl = 'ok';
  } catch (error) {
    world = null;
    setFallback();
  }

  relayout(true);
  await waitForFonts(1200);
  // caption heights (and so the mobile framing) depend on the web fonts
  relayout(true);
  if (document.fonts && document.fonts.addEventListener) {
    document.fonts.addEventListener('loadingdone', () => relayout(true));
  }

  if (typeof globalThis.createScrollConductor !== 'function') return;
  const conductor = globalThis.createScrollConductor({
    sections,
    damping: 5.2,
    reducedMotion: hooks.reducedMotion,
    onUpdate(state) {
      hooks.state = state;
      captions.update();
      applyState(state);
      syncRail(state);
    }
  });
  hooks.conductor = conductor;

  // Chapter jump: land exactly on the chapter endpoint before starting.
  const anchors = conductor.measure();
  const jump = chapterFromLocation(sections);
  if (jump >= 0) {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    window.scrollTo({ top: anchors[jump], behavior: 'instant' });
  }
  conductor.start();
  hooks.state = conductor.getState();
  applyState(hooks.state);
  // the conductor only reports again once something moves
  syncRail(hooks.state);

  wireInPageLinks(sections, (i) => conductor.goTo(i));

  // Inspect cards work with or without WebGL. ?inspect=<hotspot id> opens one.
  hooks.inspect = createInspect({ hooks, sections, conductor });
  // Screen mode (the monitor as a browsable screen). ?screen=<folder>/<item>.
  hooks.screen = createScreen({ hooks, sections, conductor });
  // the caption chip rows exist now: measure the captions again
  relayout(true);
  conductor.measure();
  conductor.read();
  const params = new URLSearchParams(location.search);
  const inspectId = params.get('inspect');
  if (params.has('screen')) hooks.screen.open(params.get('screen'));
  else if (inspectId) hooks.inspect.open(inspectId);

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  reduceQuery.addEventListener('change', (e) => {
    hooks.reducedMotion = e.matches;
    conductor.setReducedMotion(e.matches);
    dirty = true;
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  window.addEventListener('pagehide', (event) => {
    stopLoop();
    if (event.persisted || !world) return;
    conductor.destroy();
    world.quality.dispose();
    world.atmosphere.dispose();
    world.refs.textures.dispose();
    disposeScene(world.scene);
    world.renderer.dispose();
    world = null;
    hooks.world = null;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) startLoop();
  });

  startLoop();
}

boot();
