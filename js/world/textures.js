// Canvas textures for "Desk at 2am", drawn at runtime (no image files except
// the badge owl drawings). Spec: "Canvas textures" in .design/world-bible.md.
// All text comes from the DOM copy via readDeskData() in dom.js.
import * as THREE from '/lib/three.bundle.min.js';

const MONO = '"JetBrains Mono", ui-monospace, Consolas, monospace';
const BODY = '"Hanken Grotesk", system-ui, sans-serif';
const DISPLAY = '"Bricolage Grotesque", "Hanken Grotesk", system-ui, sans-serif';

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'
});

// Monitor screen: 60 x 34 cm plane centred at (0, 30); canvas 1024 x 580.
export const SCREEN = { w: 60, h: 34, cx: 0, cy: 30, px: 1024, py: 580 };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function texture(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 1;
  return t;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Word-wrap `text` into lines no wider than maxW for the current ctx.font.
function wrap(ctx, text, maxW, maxLines = 99) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}...`).width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.replace(/[\s,.:;]+$/, '')}...`;
    return kept;
  }
  return lines;
}

// Largest font size (<= size) at which `text` fits in maxW.
function fitFont(ctx, text, maxW, size, template) {
  let s = size;
  ctx.font = template(s);
  while (s > 10 && ctx.measureText(text).width > maxW) {
    s -= 1;
    ctx.font = template(s);
  }
  return s;
}

/* ---------------- tiny value noise for the wood ---------------- */
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 3) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i += 1) { s += amp * noise(x * f, y * f); f *= 2; amp *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

function drawWood(colorCanvas, roughCanvas) {
  const w = colorCanvas.width, h = colorCanvas.height;
  const cctx = colorCanvas.getContext('2d');
  const rctx = roughCanvas.getContext('2d');
  const col = cctx.createImageData(w, h);
  const rough = rctx.createImageData(w, h);
  const base = [91, 58, 34]; // desk walnut #5b3a22
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const warp = fbm(x / 210, y / 26, 3);
      const ring = 0.5 + 0.5 * Math.sin((y / h * 34 + warp * 5.5) * Math.PI);
      const streak = fbm(x / 60, y / 2.2, 2);
      const v = 0.78 + 0.2 * Math.pow(ring, 3) + 0.16 * (streak - 0.5) + 0.08 * (warp - 0.5);
      const i = (y * w + x) * 4;
      col.data[i] = Math.min(255, base[0] * v * 1.04);
      col.data[i + 1] = Math.min(255, base[1] * v);
      col.data[i + 2] = Math.min(255, base[2] * v * 0.96);
      col.data[i + 3] = 255;
      // linear roughness 0.55..0.7: darker grain lines are a touch rougher
      const r = 0.7 - 0.15 * Math.min(1, Math.max(0, (v - 0.62) / 0.4));
      const g = Math.round(r * 255);
      rough.data[i] = g; rough.data[i + 1] = g; rough.data[i + 2] = g; rough.data[i + 3] = 255;
    }
  }
  cctx.putImageData(col, 0, 0);
  rctx.putImageData(rough, 0, 0);
}

/* ---------------- monitor ---------------- */
// Tile rectangles in screen cm (centre x, y, width, height), matching the
// tile proxies in scene.js: 3 + 2 grid.
export function tileLayout(ids) {
  // Grid starts right of the sticky notes on the left bezel (x < -22).
  const left = -21, right = 28.5, gap = 1.6;
  const w = (right - left - gap * 2) / 3;
  return ids.map((id, i) => {
    const row = i < 3 ? 0 : 1;
    const col = row === 0 ? i : i - 3;
    const x0 = row === 0 ? left : left + (w + gap) / 2;
    return {
      id,
      x: x0 + w / 2 + col * (w + gap),
      y: row === 0 ? 33 : 20.5,
      w,
      h: 11
    };
  });
}

function cmToPx(t) {
  const sx = SCREEN.px / SCREEN.w, sy = SCREEN.py / SCREEN.h;
  return {
    x: (t.x - t.w / 2 - (SCREEN.cx - SCREEN.w / 2)) * sx,
    y: (SCREEN.cy + SCREEN.h / 2 - (t.y + t.h / 2)) * sy,
    w: t.w * sx,
    h: t.h * sy
  };
}

function mix(a, b, t) {
  const pa = a.match(/\w\w/g).map((x) => parseInt(x, 16));
  const pb = b.match(/\w\w/g).map((x) => parseInt(x, 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}

function drawMonitor(ctx, projects, tiles, glow) {
  const { px: W, py: H } = SCREEN;
  ctx.fillStyle = '#0d1219';
  ctx.fillRect(0, 0, W, H);
  // menubar
  ctx.fillStyle = '#151c27';
  ctx.fillRect(0, 0, W, 40);
  ctx.textBaseline = 'middle';
  ctx.font = `400 19px ${MONO}`;
  ctx.fillStyle = '#b8c6d6';
  ctx.textAlign = 'left';
  ctx.fillText('~/devansh', 22, 21);
  ctx.textAlign = 'right';
  ctx.fillText(`Desk ${clockFormat.format(new Date())}`, W - 22, 21);
  // window dots, quiet
  ctx.fillStyle = '#2b3443';
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(W / 2 - 18 + i * 18, 21, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  // title
  ctx.textAlign = 'left';
  ctx.font = `600 36px ${MONO}`;
  ctx.fillStyle = '#9fd3ff';
  ctx.fillText('now building', 44, 96);
  ctx.fillStyle = '#ffb35c';
  ctx.fillRect(44 + ctx.measureText('now building').width + 10, 80, 16, 32);

  tiles.forEach((t) => {
    const p = projects.find((x) => `tile:${x.id}` === t.id) || { name: t.id, line: '', tag: '' };
    const r = cmToPx(t);
    const g = Math.min(1, glow[t.id] || 0);
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.fillStyle = mix('#161e2a', '#2e3a50', g);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = mix('#283244', '#ffb35c', g * 0.85);
    ctx.stroke();
    const pad = 18;
    const inner = r.w - pad * 2;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#eef3f8';
    fitFont(ctx, p.name, inner, 27, (s) => `600 ${s}px ${MONO}`);
    ctx.fillText(p.name, r.x + pad, r.y + pad + 24);
    ctx.font = `400 17px ${MONO}`;
    ctx.fillStyle = mix('#9fb0c3', '#d6e0ea', g);
    wrap(ctx, p.line, inner, 3).forEach((line, i) => {
      ctx.fillText(line, r.x + pad, r.y + pad + 62 + i * 24);
    });
    if (p.tag) {
      ctx.font = `600 14px ${MONO}`;
      const tw = ctx.measureText(p.tag).width + 18;
      const ty = r.y + r.h - pad - 24;
      roundRect(ctx, r.x + pad, ty, tw, 24, 5);
      ctx.fillStyle = p.tag === 'LIVE' ? 'rgba(159,211,255,0.16)' : 'rgba(185,178,165,0.14)';
      ctx.fill();
      ctx.fillStyle = p.tag === 'LIVE' ? '#9fd3ff' : '#c9c2b5';
      ctx.fillText(p.tag, r.x + pad + 9, ty + 17);
    }
  });
}

/* ---------------- badge ---------------- */
function drawBadge(ctx, job, art) {
  const W = 512, H = 820;
  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 0, W, H);
  // lanyard slot
  roundRect(ctx, W / 2 - 46, 26, 92, 18, 9);
  ctx.fillStyle = '#c9c4b8';
  ctx.fill();
  // plain ink band with the company name as text
  ctx.fillStyle = '#1e2531';
  ctx.fillRect(0, 72, W, 128);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2f0ea';
  fitFont(ctx, job.company, W - 80, 64, (s) => `700 ${s}px ${DISPLAY}`);
  ctx.fillText(job.company, W / 2, 138);
  // owl drawing (one per job), or a plain "D" tile until it loads
  const ps = 252, px = (W - ps) / 2, py = 228;
  ctx.save();
  roundRect(ctx, px, py, ps, ps, 12);
  ctx.clip();
  if (art) {
    ctx.drawImage(art, px, py, ps, ps);
  } else {
    ctx.fillStyle = '#d8d3c7';
    ctx.fillRect(px, py, ps, ps);
    ctx.fillStyle = '#1e2531';
    ctx.font = `700 110px ${DISPLAY}`;
    ctx.fillText('D', W / 2, py + ps / 2 + 6);
  }
  ctx.restore();
  roundRect(ctx, px, py, ps, ps, 12);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#1e2531';
  ctx.stroke();
  ctx.fillStyle = '#1e2531';
  fitFont(ctx, 'Devansh', W - 70, 52, (s) => `700 ${s}px ${DISPLAY}`);
  ctx.fillText('Devansh', W / 2, 560);
  ctx.fillStyle = '#3a4150';
  ctx.font = `500 34px ${BODY}`;
  wrap(ctx, job.role, W - 100, 2).forEach((l, i) => ctx.fillText(l, W / 2, 628 + i * 42));
  ctx.fillStyle = '#5b6170';
  fitFont(ctx, job.dates, W - 70, 26, (s) => `400 ${s}px ${MONO}`);
  ctx.fillText(job.dates, W / 2, 738);
  // thin ink rule at the bottom
  ctx.fillStyle = '#1e2531';
  ctx.fillRect(0, H - 22, W, 22);
}

/* ---------------- notepad ---------------- */
const NOTEPAD_TEXT = 'Client work: nutrition store + gym (Django, AWS), portfolio mgmt auth (Spring, Okta, JWT)';

function drawNotepad(ctx) {
  const W = 512, H = 716;
  ctx.fillStyle = '#f4f1e7';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2a2f39';
  ctx.fillRect(0, 0, W, 34);
  const top = 96, step = 46;
  ctx.strokeStyle = '#b9c8db';
  ctx.lineWidth = 2;
  for (let y = top; y < H - 10; y += step) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.strokeStyle = '#e3a0a0';
  ctx.beginPath(); ctx.moveTo(66, 34); ctx.lineTo(66, H); ctx.stroke();
  ctx.fillStyle = '#26345a';
  ctx.font = `italic 400 33px ${BODY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  wrap(ctx, NOTEPAD_TEXT, W - 66 - 40).forEach((line, i) => {
    ctx.fillText(line, 80, top + step * (i + 1) - 10);
  });
}

/* ---------------- paper tag on the lamp cord ---------------- */
function drawTag(ctx) {
  const W = 384, H = 192;
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 4, 4, W - 8, H - 8, 22);
  ctx.fillStyle = '#f4ead6';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W / 2, 30, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#4a3218';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2b1c0c';
  ctx.font = `700 76px ${DISPLAY}`;
  ctx.fillText('pull me', W / 2, 108);
}

/* ---------------- sticky notes ---------------- */
function drawNote(ctx, text, bg) {
  const S = 256;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  ctx.fillRect(0, 0, S, 34);
  ctx.fillStyle = '#2b2416';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let size = 40;
  let lines;
  do {
    ctx.font = `800 ${size}px ${DISPLAY}`;
    lines = wrap(ctx, text, S - 44);
    size -= 2;
  } while ((lines.length * size * 1.12 > S - 90 || lines.some((l) => ctx.measureText(l).width > S - 44)) && size > 18);
  const lh = (size + 2) * 1.12;
  lines.forEach((line, i) => ctx.fillText(line, 22, 72 + i * lh));
}

/* ---------------- phone ---------------- */
const PHONE_ROWS = ['X', 'LinkedIn', 'GitHub', 'Buy me a coffee'];

function drawPhone(ctx, contacts) {
  const W = 360, H = 760;
  ctx.fillStyle = '#0a0e14';
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.font = `600 22px ${MONO}`;
  ctx.fillStyle = '#c4d2e0';
  ctx.fillText(clockFormat.format(new Date()), W / 2, 52);
  ctx.textAlign = 'left';
  ctx.font = `600 34px ${MONO}`;
  ctx.fillStyle = '#e6eef6';
  ctx.fillText('Say hi', 26, 128);
  const rowTop = 166, rowH = 142, gap = 16;
  PHONE_ROWS.forEach((label, i) => {
    const c = contacts.find((x) => x.label === label) || { label, value: '' };
    const y = rowTop + i * rowH;
    roundRect(ctx, 16, y, W - 32, rowH - gap, 14);
    ctx.fillStyle = '#131a24';
    ctx.fill();
    ctx.fillStyle = '#9fd3ff';
    fitFont(ctx, label, W - 70, 30, (s) => `600 ${s}px ${MONO}`);
    ctx.fillText(label, 34, y + 54);
    ctx.fillStyle = '#8b9cb0';
    fitFont(ctx, c.value, W - 70, 22, (s) => `400 ${s}px ${MONO}`);
    ctx.fillText(c.value, 34, y + 94);
  });
}

/* ---------------- keycap legends ---------------- */
// 10 x 8 cells of 100 px. Rows follow the keyboard rows in scene.js
// (back to front), then the 5 x 4 number pad.
const LEGENDS = [
  ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', 'back'],
  ['tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']', '\\'],
  ['caps', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', 'enter'],
  ['shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/', 'shift'],
  ['ctrl', 'win', 'alt', '', 'alt', 'fn', 'menu', 'ctrl'],
  ['num', '/', '*', '-'], ['7', '8', '9', '+'], ['4', '5', '6', '+'], ['1', '2', '3', 'ent'], ['0', '0', '.', 'ent']
];
export const LEGEND_GRID = { cols: 10, rows: 8, cell: 100 };

function drawLegends(ctx, widths) {
  const { cols, cell } = LEGEND_GRID;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const flat = LEGENDS.flat();
  flat.forEach((label, i) => {
    if (!label) return;
    const cx = (i % cols) * cell + cell / 2;
    const cy = Math.floor(i / cols) * cell + cell / 2;
    const stretch = widths[i] || 1; // the cap is scaled in x by this much
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1 / stretch, 1);
    const size = label.length > 1 ? 24 : 40;
    ctx.font = `${label.length > 1 ? 400 : 600} ${size}px ${MONO}`;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  });
}

/* ---------------- public ---------------- */
export function createDeskTextures(data, { onChange = () => {} } = {}) {
  const woodC = canvas(1024, 512);
  const woodR = canvas(1024, 512);
  drawWood(woodC, woodR);
  const desk = { map: texture(woodC, true), roughness: texture(woodR, false) };

  // monitor
  const monC = canvas(SCREEN.px, SCREEN.py);
  const monCtx = monC.getContext('2d');
  const monitor = texture(monC, true);
  const tiles = tileLayout(data.projects.map((p) => `tile:${p.id}`));
  let glow = {};
  const redrawMonitor = () => { drawMonitor(monCtx, data.projects, tiles, glow); monitor.needsUpdate = true; };

  // badges
  const art = {};
  const badges = {};
  const badgeCanvases = {};
  for (const job of data.jobs) {
    const c = canvas(512, 820);
    badgeCanvases[job.id] = c;
    badges[job.id] = texture(c, true);
  }
  const redrawBadges = () => {
    for (const job of data.jobs) {
      drawBadge(badgeCanvases[job.id].getContext('2d'), job, art[job.id] || null);
      badges[job.id].needsUpdate = true;
    }
  };

  const padC = canvas(512, 716);
  const notepad = texture(padC, true);
  const redrawNotepad = () => { drawNotepad(padC.getContext('2d')); notepad.needsUpdate = true; };

  const notes = data.notes.map(() => texture(canvas(256, 256), true));
  const redrawNotes = () => {
    data.notes.forEach((n, i) => {
      drawNote(notes[i].image.getContext('2d'), n.short, n.color);
      notes[i].needsUpdate = true;
    });
  };

  const tagC = canvas(384, 192);
  const tag = texture(tagC, true);
  const redrawTag = () => { drawTag(tagC.getContext('2d')); tag.needsUpdate = true; };

  const phoneC = canvas(360, 760);
  const phone = texture(phoneC, true);
  const redrawPhone = () => { drawPhone(phoneC.getContext('2d'), data.contacts); phone.needsUpdate = true; };

  const legC = canvas(LEGEND_GRID.cols * LEGEND_GRID.cell, LEGEND_GRID.rows * LEGEND_GRID.cell);
  const legends = texture(legC, false);
  let legendWidths = [];
  const redrawLegends = () => { drawLegends(legC.getContext('2d'), legendWidths); legends.needsUpdate = true; };

  const redrawAll = () => {
    redrawMonitor(); redrawBadges(); redrawNotepad(); redrawNotes(); redrawPhone(); redrawLegends(); redrawTag();
    onChange();
  };
  redrawAll();

  // Real fonts first, then redraw every text texture once.
  const fonts = document.fonts;
  const loads = fonts ? [
    `400 20px ${MONO}`, `600 20px ${MONO}`, `500 20px ${BODY}`, `italic 400 20px ${BODY}`,
    `700 20px ${DISPLAY}`, `800 20px ${DISPLAY}`
  ].map((f) => fonts.load(f).catch(() => null)) : [];
  const ready = Promise.race([
    Promise.all(loads).then(() => (fonts ? fonts.ready : null)),
    new Promise((r) => setTimeout(r, 3000))
  ]).then(redrawAll);

  // One owl drawing per job (images/badge-owl-<id>.svg); a job without one
  // keeps the plain "D" tile.
  for (const job of data.jobs) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { art[job.id] = img; redrawBadges(); onChange(); };
    img.onerror = () => { delete art[job.id]; };
    img.src = `/images/badge-owl-${job.id}.svg`;
  }

  // Live desk clock on the monitor and phone, redrawn each minute.
  let clockTimer = 0;
  const tick = () => {
    const now = new Date();
    clockTimer = setTimeout(() => { redrawMonitor(); redrawPhone(); onChange(); tick(); },
      60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  };
  tick();

  return {
    desk, monitor, badges, notepad, notes, tag, phone, legends, tiles, ready,
    setLegendWidths(w) { legendWidths = w; redrawLegends(); },
    // glow: { 'tile:<id>': 0..1 } -> redraw lighter tiles
    setTileGlow(next) {
      let changed = false;
      for (const t of tiles) {
        const a = next[t.id] || 0;
        if (Math.abs(a - (glow[t.id] || 0)) > 0.001) changed = true;
      }
      if (!changed) return false;
      glow = { ...next };
      redrawMonitor();
      return true;
    },
    setAnisotropy(n) {
      for (const t of [desk.map, desk.roughness, monitor]) { t.anisotropy = n; t.needsUpdate = true; }
    },
    dispose() { clearTimeout(clockTimer); }
  };
}
