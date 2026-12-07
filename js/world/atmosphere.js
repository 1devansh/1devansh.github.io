// Atmosphere: dust motes in the lamp cone and steam over the mug.
// Both are small ShaderMaterials; neither writes depth or casts shadows.
// Under reduced motion the dust is hidden and the steam is drawn as still,
// faint wisps, so the render loop can idle again.
import * as THREE from '/lib/three.bundle.min.js';

const DUST_BOX_MIN = new THREE.Vector3(-60, 2, -30);
const DUST_BOX_SIZE = new THREE.Vector3(50, 44, 50);
const STEAM_BASE = 0.2;
const STEAM_HOVER = 0.42;
const STEAM_EASE_S = 0.45;
const STILL_TIME = 7.3; // steam pattern shown under reduced motion

function spriteTexture() {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const DUST_VERT = /* glsl */`
uniform float uTime;
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform float uCosOuter;
uniform float uCosInner;
uniform float uLevel;
uniform float uScale;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
attribute vec4 aSeed;
varying float vBright;
void main() {
  // slow drift (a few mm per second) plus a gentle wander, wrapped in the box
  vec3 p = position + aSeed.xyz * uTime * 0.32;
  float s = aSeed.w * 6.2831;
  p += vec3(sin(uTime * 0.21 + s), sin(uTime * 0.16 + s * 1.7), cos(uTime * 0.18 + s * 2.3)) * 1.4;
  p = uBoxMin + mod(p - uBoxMin, uBoxSize);
  vec3 q = (p - uBoxMin) / uBoxSize;
  float edge = smoothstep(0.0, 0.1, min(min(q.x, q.y), q.z))
    * smoothstep(0.0, 0.1, min(min(1.0 - q.x, 1.0 - q.y), 1.0 - q.z));
  // glitter only inside the lamp cone
  vec3 d = p - uLampPos;
  float dist = length(d);
  float cone = smoothstep(uCosOuter, uCosInner, dot(d, uLampDir) / dist);
  float fall = 1.0 / (1.0 + dist * dist * 0.0009);
  float twinkle = 0.65 + 0.35 * sin(uTime * 1.1 + aSeed.w * 41.0);
  vBright = cone * fall * edge * uLevel * twinkle * (0.5 + 0.5 * fract(aSeed.w * 13.7));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp((0.11 + 0.08 * fract(aSeed.w * 7.3)) * uScale / -mv.z, 1.2, 7.0);
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uColor;
varying float vBright;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a;
  gl_FragColor = vec4(uColor * vBright * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STEAM_VERT = /* glsl */`
uniform float uTime;
uniform float uHeight;
uniform float uSeed;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float v = uv.y;
  p.y *= uHeight;
  p.x *= 1.0 + v * 0.9;
  p.x += sin(v * 3.1 + uTime * 0.8 + uSeed * 5.0) * 0.7 * v
       + sin(v * 7.0 - uTime * 1.2 + uSeed * 2.0) * 0.22 * v;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const STEAM_FRAG = /* glsl */`
uniform float uTime;
uniform float uOpacity;
uniform float uSeed;
uniform vec3 uColor;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main() {
  vec2 q = vec2(vUv.x * 1.6 + uSeed * 3.7, vUv.y * 2.4 - uTime * 0.32);
  float n = fbm(q * 1.8 + vec2(0.0, fbm(q * 0.9) * 1.2));
  float side = smoothstep(0.0, 0.42, vUv.x) * (1.0 - smoothstep(0.58, 1.0, vUv.x));
  float vert = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.4, 1.0, vUv.y));
  float a = smoothstep(0.32, 0.8, n) * side * vert * uOpacity;
  gl_FragColor = vec4(uColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createAtmosphere({ hooks, world, mobile }) {
  const { refs, groups, renderer } = world;
  const group = groups.atmosphere;
  const lamp = refs.lampLight;

  /* ---------------- dust ---------------- */
  const maxDust = mobile ? 90 : 220;
  const positions = new Float32Array(maxDust * 3);
  const seeds = new Float32Array(maxDust * 4);
  for (let i = 0; i < maxDust; i += 1) {
    positions[i * 3] = DUST_BOX_MIN.x + Math.random() * DUST_BOX_SIZE.x;
    positions[i * 3 + 1] = DUST_BOX_MIN.y + Math.random() * DUST_BOX_SIZE.y;
    positions[i * 3 + 2] = DUST_BOX_MIN.z + Math.random() * DUST_BOX_SIZE.z;
    seeds[i * 4] = Math.random() * 2 - 1;
    seeds[i * 4 + 1] = Math.random() * 2 - 1.2; // a slight downward settle
    seeds[i * 4 + 2] = Math.random() * 2 - 1;
    seeds[i * 4 + 3] = Math.random();
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  dustGeo.boundingSphere = new THREE.Sphere(
    DUST_BOX_MIN.clone().addScaledVector(DUST_BOX_SIZE, 0.5), DUST_BOX_SIZE.length() / 2 + 4);
  const sprite = spriteTexture();
  const lampDir = new THREE.Vector3().subVectors(lamp.target.position, lamp.position).normalize();
  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLampPos: { value: lamp.position.clone() },
      uLampDir: { value: lampDir },
      uCosOuter: { value: Math.cos(lamp.angle * 0.92) },
      uCosInner: { value: Math.cos(lamp.angle * 0.55) },
      uLevel: { value: 1 },
      uScale: { value: 1000 },
      uBoxMin: { value: DUST_BOX_MIN },
      uBoxSize: { value: DUST_BOX_SIZE },
      uMap: { value: sprite },
      uColor: { value: new THREE.Color('#ffc98a').multiplyScalar(1.6) }
    },
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.name = 'dust';
  dust.frustumCulled = false;
  dust.renderOrder = 2;
  group.add(dust);
  let dustCount = maxDust;

  /* ---------------- steam ---------------- */
  const mug = refs.mug;
  const steam = new THREE.Group();
  steam.name = 'steam';
  steam.position.y = 8.6;
  const wispGeo = new THREE.PlaneGeometry(2.4, 8, 1, 24);
  wispGeo.translate(0, 4, 0);
  const wisps = [
    { x: -0.7, z: 0.3, seed: 0.13, h: 1.0 },
    { x: 0.8, z: -0.4, seed: 0.57, h: 0.85 },
    { x: 0.1, z: 0.9, seed: 0.91, h: 1.15 },
    { x: -0.2, z: -1.0, seed: 0.34, h: 0.75 }
  ].map((w) => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: STILL_TIME },
        uOpacity: { value: 0 },
        uSeed: { value: w.seed },
        uHeight: { value: w.h },
        uColor: { value: new THREE.Color('#fff1de').multiplyScalar(0.75) }
      },
      vertexShader: STEAM_VERT,
      fragmentShader: STEAM_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const mesh = new THREE.Mesh(wispGeo, m);
    mesh.name = 'steam-wisp';
    mesh.position.set(w.x, 0, w.z);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    steam.add(mesh);
    return { mesh, mat: m, h: w.h };
  });
  mug.add(steam);

  /* ---------------- per frame ---------------- */
  let time = 0;
  let density = 0;
  let lift = 1;
  const camLocal = new THREE.Vector3();
  const size = new THREE.Vector2();

  function setDustCount(n) {
    dustCount = Math.max(0, Math.min(maxDust, Math.round(n)));
    dustGeo.setDrawRange(0, dustCount);
    hooks.requestRender();
  }

  function frame(dt) {
    const rm = hooks.reducedMotion;
    const cam = world.rig.camera;
    if (!rm) time += dt;

    // dust
    const dustOn = !rm && dustCount > 0;
    dust.visible = dustOn;
    if (dustOn) {
      dustMat.uniforms.uTime.value = time;
      dustMat.uniforms.uLevel.value = refs.lampLevel === undefined ? 1 : refs.lampLevel;
      renderer.getDrawingBufferSize(size);
      dustMat.uniforms.uScale.value = size.y * 0.5 * cam.projectionMatrix.elements[5];
    }

    // steam: chapter channel, thicker on hover, kept on while the mug is open
    const insp = hooks.inspect;
    const hot = !!insp && (insp.hovered === 'mug' || insp.openId === 'mug');
    const chan = refs.steam || 0;
    const dT = Math.max(chan, insp && insp.openId === 'mug' ? 1 : 0) * (hot ? STEAM_HOVER : STEAM_BASE);
    const hT = hot ? 1.25 : 1;
    const d0 = density, h0 = lift;
    const step = dt / STEAM_EASE_S;
    density = rm ? dT : density + Math.max(-step, Math.min(step, dT - density));
    lift = rm ? hT : lift + Math.max(-step * 0.5, Math.min(step * 0.5, hT - lift));
    const changed = density !== d0 || lift !== h0;
    const shown = density > 0.002;
    steam.visible = shown;
    if (shown) {
      mug.updateWorldMatrix(true, false);
      cam.getWorldPosition(camLocal);
      mug.worldToLocal(camLocal);
      const k = rm ? 0.6 : 1; // still wisps under reduced motion stay faint
      for (const w of wisps) {
        // billboard around the mug's local Y toward the camera
        w.mesh.rotation.y = Math.atan2(camLocal.x - w.mesh.position.x, camLocal.z - w.mesh.position.z);
        w.mat.uniforms.uTime.value = rm ? STILL_TIME : time;
        w.mat.uniforms.uOpacity.value = density * k;
        w.mat.uniforms.uHeight.value = w.h * lift;
      }
    }
    hooks.continuous = !rm && (dustOn || shown);
    if (changed) hooks.requestRender();
  }

  hooks.onFrame.add(frame);

  function dispose() {
    hooks.onFrame.delete(frame);
    sprite.dispose();
  }

  return { group, dust, steam, setDustCount, get dustMax() { return maxDust; }, dispose };
}
