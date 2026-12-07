// Camera rig: pathRig > inputRig > camera.
// pathRig follows a centripetal Catmull-Rom curve through the chapter
// endpoints; the camera looks at a second curve through the chapter targets.
// inputRig carries the small camera push used when inspecting a monitor tile.
import * as THREE from '/lib/three.bundle.min.js';
import { CHAPTERS } from './chapters.js';

// Monitor screen plane (scene.js): 60 x 34 cm, centre (0, 30), front at z -26.98.
export const SCREEN_CENTER = new THREE.Vector3(0, 30, -26.98);
export const SCREEN_SIZE = [60, 34];
const SCREEN_FOV = { desktop: 38, mobile: 50 };

// Same condition as the mobile layout in css/home.css.
export const MOBILE_QUERY = '(max-width: 759.98px), (max-aspect-ratio: 1/1)';
const mobileQuery = matchMedia(MOBILE_QUERY);
export function isMobileViewport() {
  return mobileQuery.matches;
}

// Mobile chapter pose: from the view direction, fov and landmark box in
// chapters.js, find the camera distance and lens shift that fit the box's
// projection into `rect` (px, canvas space) of a W x H canvas.
const FIT_UP = new THREE.Vector3(0, 1, 0);
function fitPose(spec, rect, W, H) {
  const d = new THREE.Vector3(...spec.dir).normalize();
  const boxes = Array.isArray(spec.box) ? spec.box : [spec.box];
  // look at the centre of the union of the boxes
  const lo3 = new THREE.Vector3(Infinity, Infinity, Infinity);
  const hi3 = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const b of boxes) {
    lo3.min(new THREE.Vector3(...b.center).addScaledVector(new THREE.Vector3(...b.size), -0.5));
    hi3.max(new THREE.Vector3(...b.center).addScaledVector(new THREE.Vector3(...b.size), 0.5));
  }
  const c = lo3.clone().add(hi3).multiplyScalar(0.5);
  const right = new THREE.Vector3().crossVectors(d, FIT_UP).normalize();
  const up = new THREE.Vector3().crossVectors(right, d).normalize();
  const pts = [];
  const v = new THREE.Vector3();
  for (const b of boxes) {
    const [sx, sy, sz] = b.size;
    for (let i = 0; i < 8; i += 1) {
      v.set((i & 1 ? 0.5 : -0.5) * sx, (i & 2 ? 0.5 : -0.5) * sy, (i & 4 ? 0.5 : -0.5) * sz)
        .add(new THREE.Vector3(...b.center)).sub(c);
      pts.push([v.dot(right), v.dot(up), v.dot(d)]);
    }
  }
  const t = Math.tan(THREE.MathUtils.degToRad(spec.fov) / 2);
  const aspect = W / H;
  const x0 = (rect.left / W) * 2 - 1;
  const x1 = (rect.right / W) * 2 - 1;
  const y0 = 1 - (rect.bottom / H) * 2;
  const y1 = 1 - (rect.top / H) * 2;
  const ext = (dist) => {
    let l = Infinity, r = -Infinity, b = Infinity, tp = -Infinity;
    for (const [px, py, pz] of pts) {
      const depth = dist + pz;
      const nx = px / (depth * t * aspect);
      const ny = py / (depth * t);
      if (nx < l) l = nx;
      if (nx > r) r = nx;
      if (ny < b) b = ny;
      if (ny > tp) tp = ny;
    }
    return { l, r, b, t: tp };
  };
  const fits = (e) => e.r - e.l <= x1 - x0 && e.t - e.b <= y1 - y0;
  let lo = Math.max(...pts.map((p) => -p[2])) + 2;
  let hi = 2000;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(ext(mid))) hi = mid;
    else lo = mid;
  }
  const e = ext(hi);
  const pos = c.clone().addScaledVector(d, -hi);
  return {
    pos: pos.toArray(),
    target: c.toArray(),
    fov: spec.fov,
    shift: [(x0 + x1) / 2 - (e.l + e.r) / 2, (y0 + y1) / 2 - (e.b + e.t) / 2],
    focus: hi
  };
}

export function createCameraRig() {
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.5, 600);
  camera.name = 'camera';
  const pathRig = new THREE.Group();
  pathRig.name = 'pathRig';
  const inputRig = new THREE.Group();
  inputRig.name = 'inputRig';
  pathRig.add(inputRig);
  inputRig.add(camera);

  const last = CHAPTERS.length - 1;
  const target = new THREE.Vector3();
  const position = new THREE.Vector3();
  let mode = null;
  let posCurve = null;
  let targetCurve = null;
  let endpoints = [];
  let fov = 40;
  let shiftX = 0;
  let shiftY = 0;
  let progress = 0;
  let screenW = 0;
  let screenFit = 'fit';
  const frame = { pos: new THREE.Vector3(), fov: 40, d: 0 };

  // Head-on pose in front of the screen centre. 'fit': the 60 x 34 screen
  // fills 82% of the viewport width, or 88% of the height if that is the
  // tighter fit. 'height': fills 88% of the height only (mobile panel mode,
  // where a narrow viewport would otherwise pull the camera back).
  function screenFrame(fit = 'fit') {
    const f = SCREEN_FOV[mode] || 38;
    const t = Math.tan(THREE.MathUtils.degToRad(f) / 2);
    const byW = SCREEN_SIZE[0] / (0.82 * 2 * t * camera.aspect);
    const byH = SCREEN_SIZE[1] / (0.88 * 2 * t);
    const d = fit === 'height' ? byH : Math.max(byW, byH);
    frame.fov = f;
    frame.d = d;
    frame.pos.set(SCREEN_CENTER.x, SCREEN_CENTER.y, SCREEN_CENTER.z + d);
    return frame;
  }

  // Mobile free rectangles, one per chapter (canvas px), and the canvas size.
  let frames = null;
  let size = [window.innerWidth, window.innerHeight];

  function mobileEndpoints() {
    const [W, H] = size;
    return CHAPTERS.map((c, i) => {
      const r = (frames && frames[i]) || { left: 14, right: W - 14, top: 64, bottom: H * 0.68 };
      const pose = fitPose(c.mobile, r, W, H);
      c.mobile.focus = pose.focus; // keeps focusAt(..., 'mobile') meaningful
      return pose;
    });
  }

  function build(nextMode) {
    mode = nextMode;
    endpoints = mode === 'mobile' ? mobileEndpoints() : CHAPTERS.map((c) => c[mode]);
    // Mobile endpoints are fitted, not hand-tuned, so keep the path close to
    // the straight line between them (a loose spline swung the camera
    // through the lamp cord between `writing` and `toolbox`).
    const type = mode === 'mobile' ? 'catmullrom' : 'centripetal';
    const tension = mode === 'mobile' ? 0.25 : 0.5;
    posCurve = new THREE.CatmullRomCurve3(
      endpoints.map((e) => new THREE.Vector3(...e.pos)), false, type, tension);
    targetCurve = new THREE.CatmullRomCurve3(
      endpoints.map((e) => new THREE.Vector3(...e.target)), false, type, tension);
  }

  function applyProjection() {
    camera.fov = fov;
    camera.updateProjectionMatrix();
    // Lens shift: offsets the image in NDC without changing perspective.
    const m = camera.projectionMatrix.elements;
    m[8] = -shiftX;
    m[9] = -shiftY;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  // p: chapter progress, 0..CHAPTERS.length-1 (conductor smooth value).
  function update(p) {
    progress = Math.min(last, Math.max(0, p));
    const t = progress / last;
    // getPoint (not getPointAt): parameter t = i / last lands exactly on endpoint i.
    posCurve.getPoint(t, position);
    targetCurve.getPoint(t, target);

    const i = Math.min(last, Math.floor(progress));
    const j = Math.min(last, i + 1);
    const k = progress - i;
    const a = endpoints[i];
    const b = endpoints[j];
    const ease = k * k * (3 - 2 * k);
    fov = a.fov + (b.fov - a.fov) * ease;
    shiftX = a.shift[0] + (b.shift[0] - a.shift[0]) * ease;
    shiftY = a.shift[1] + (b.shift[1] - a.shift[1]) * ease;

    // Screen mode override: blend toward a head-on pose in front of the
    // monitor screen (weight already eased by screen.js).
    if (screenW > 0) {
      const f = screenFrame(screenFit);
      position.lerp(f.pos, screenW);
      target.lerp(SCREEN_CENTER, screenW);
      fov += (f.fov - fov) * screenW;
      shiftX *= 1 - screenW;
      shiftY *= 1 - screenW;
    }

    pathRig.position.copy(position);
    pathRig.updateMatrixWorld(true);
    camera.lookAt(target);
    applyProjection();
  }

  // width, height: the canvas's own size (it can be taller than innerHeight
  // on phones). nextFrames: mobile free rectangles per chapter, optional.
  function resize(width, height, nextFrames) {
    camera.aspect = width / height;
    size = [width, height];
    if (nextFrames !== undefined) frames = nextFrames;
    const nextMode = isMobileViewport() ? 'mobile' : 'desktop';
    if (nextMode !== mode || nextMode === 'mobile') build(nextMode);
    update(progress);
    return mode;
  }

  build(isMobileViewport() ? 'mobile' : 'desktop');
  update(0);

  // Small camera push in world units (inspecting a monitor tile). pathRig has
  // no rotation, so a world offset is also inputRig's local offset.
  function setPush(x, y, z) {
    if (inputRig.position.x === x && inputRig.position.y === y && inputRig.position.z === z) return;
    inputRig.position.set(x, y, z);
    update(progress);
  }

  // Screen mode weight 0..1 (eased) and fit ('fit' | 'height').
  function setScreen(w, fit = 'fit') {
    if (w === screenW && fit === screenFit) return;
    screenW = w;
    screenFit = fit;
    update(progress);
  }

  return {
    camera,
    pathRig,
    inputRig,
    target,
    update,
    resize,
    setPush,
    setScreen,
    screenFrame,
    get screenWeight() { return screenW; },
    get shift() { return [shiftX, shiftY]; },
    get mode() { return mode; },
    get endpoints() { return endpoints; },
    get progress() { return progress; }
  };
}
