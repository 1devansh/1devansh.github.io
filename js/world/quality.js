// Quality tiers, the frame-time governor and the depth-of-field composer.
//
// Tiers: high (desktop default), medium (mobile or coarse pointer default),
// low. Each drop cuts, in order: pixel ratio, depth of field, shadow map
// size, dust. The governor only ever steps down, one tier at a time.
// ?quality=high|medium|low forces a tier and turns the governor off.
import * as THREE from '/lib/three.bundle.min.js';
import { focusAt } from './chapters.js';

export const TIERS = ['high', 'medium', 'low'];

const WARMUP_FRAMES = 90;
const WINDOW = 120;
const SLOW_MS = 22;

// Bokeh: blur = clamp((focus - depth) * aperture, -maxblur, maxblur) in UV.
const APERTURE = 0.00003;
const MAXBLUR = 0.005;

function settingsFor(tier, mobile, dustMax) {
  if (tier === 'high') {
    return { dpr: mobile ? 1.5 : 2, dof: !mobile, shadow: mobile ? 1024 : 2048, dust: dustMax };
  }
  if (tier === 'medium') {
    // Mobile starts here, with the bible's mobile DPR cap and its full
    // (already smaller) dust count.
    return { dpr: mobile ? 1.5 : 1.25, dof: false, shadow: 1024, dust: mobile ? dustMax : Math.round(dustMax / 2) };
  }
  return { dpr: 1, dof: false, shadow: 512, dust: 0 };
}

export function initialTier(mobile) {
  const forced = new URLSearchParams(location.search).get('quality');
  if (TIERS.includes(forced)) return { tier: forced, forced: true };
  const coarse = matchMedia('(pointer: coarse)').matches;
  return { tier: mobile || coarse ? 'medium' : 'high', forced: false };
}

export function createQuality({ hooks, world }) {
  const root = document.documentElement;
  const { renderer, scene, refs } = world;
  const camera = world.rig.camera;
  const lamp = refs.lampLight;
  const start = initialTier(world.mobile);
  let tier = start.tier;
  const governed = !start.forced;
  let settings = null;
  let composer = null;
  let bokeh = null;
  let warm = WARMUP_FRAMES;
  const samples = new Float32Array(WINDOW);
  let count = 0;
  let head = 0;
  let sum = 0;

  const mobile = () => world.rig.mode === 'mobile';
  const dustMax = () => (world.atmosphere ? world.atmosphere.dustMax : 0);
  const dofOn = () => !!settings && settings.dof && !mobile();

  function setPixelRatio() {
    const pr = Math.min(window.devicePixelRatio || 1, settings.dpr);
    if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
    if (composer) composer.setPixelRatio(pr);
  }

  function buildComposer() {
    if (composer) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    target.texture.name = 'Composer.rt1';
    composer = new THREE.EffectComposer(renderer, target);
    composer.addPass(new THREE.RenderPass(scene, camera));
    bokeh = new THREE.BokehPass(scene, camera, { focus: 60, aperture: APERTURE, maxblur: MAXBLUR });
    // Dust and steam write no depth, so keep them out of the depth pass
    // (an override material would turn each wisp into a solid quad).
    const render = bokeh.render.bind(bokeh);
    bokeh.render = (...args) => {
      const atm = world.groups.atmosphere;
      const steam = world.atmosphere && world.atmosphere.steam;
      const a = atm.visible;
      const s = steam ? steam.visible : false;
      atm.visible = false;
      if (steam) steam.visible = false;
      render(...args);
      atm.visible = a;
      if (steam) steam.visible = s;
    };
    composer.addPass(bokeh);
    composer.addPass(new THREE.OutputPass());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
  }

  function disposeComposer() {
    if (!composer) return;
    for (const pass of composer.passes) if (pass.dispose) pass.dispose();
    composer.dispose();
    composer = null;
    bokeh = null;
  }

  function apply(next) {
    tier = next;
    settings = settingsFor(tier, world.mobile, dustMax());
    // 1. pixel ratio
    setPixelRatio();
    // 2. depth of field
    if (dofOn()) buildComposer();
    else disposeComposer();
    // 3. shadow map size
    if (lamp.shadow.mapSize.x !== settings.shadow) {
      lamp.shadow.mapSize.set(settings.shadow, settings.shadow);
      if (lamp.shadow.map) {
        lamp.shadow.map.dispose();
        lamp.shadow.map = null;
      }
    }
    // 4. dust
    if (world.atmosphere) world.atmosphere.setDustCount(settings.dust);
    root.dataset.quality = tier;
    hooks.requestRender();
  }

  function resetWindow() {
    warm = WARMUP_FRAMES;
    count = 0;
    head = 0;
    sum = 0;
  }

  // frameMs: time since the previous rendered frame, only reported when
  // both frames were rendered (an idle loop says nothing about cost).
  function sample(frameMs) {
    if (!governed || tier === 'low') return;
    // the loop restarts with a fresh clock after a hidden tab, so only a
    // stall (debugger, sleep) gets this long
    if (!(frameMs > 0) || frameMs > 2000) return;
    if (warm > 0) { warm -= 1; return; }
    if (count === WINDOW) sum -= samples[head];
    else count += 1;
    samples[head] = frameMs;
    sum += frameMs;
    head = (head + 1) % WINDOW;
    if (count < WINDOW) return;
    const avg = sum / WINDOW;
    if (avg <= SLOW_MS) return;
    const from = tier;
    apply(TIERS[TIERS.indexOf(tier) + 1]);
    console.info(`[desk] quality ${from} to ${tier} (avg frame ${avg.toFixed(1)} ms)`);
    resetWindow();
  }

  let focus = 60;
  function render() {
    if (dofOn() && composer) {
      const insp = hooks.inspect;
      const chapterFocus = focusAt(hooks.progress, 'desktop');
      const lifted = insp && insp.focus;
      focus = lifted ? chapterFocus + (lifted.dist - chapterFocus) * lifted.weight : chapterFocus;
      bokeh.uniforms.focus.value = focus;
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function resize(width, height) {
    settings = settingsFor(tier, world.mobile, dustMax());
    setPixelRatio();
    renderer.setSize(width, height, false);
    if (dofOn()) {
      buildComposer();
      composer.setSize(width, height);
    } else {
      disposeComposer();
    }
  }

  function dispose() {
    disposeComposer();
  }

  apply(tier);

  return {
    render,
    sample,
    resize,
    dispose,
    get tier() { return tier; },
    get dof() { return dofOn(); },
    get focus() { return focus; }
  };
}
