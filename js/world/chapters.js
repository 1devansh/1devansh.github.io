// Chapter ledger, mirrored from .design/world-bible.md ("Chapter ledger").
// One array drives the camera path and every world channel. Units are cm.
//
// camera.shift is a lens shift in NDC units (x, y). It slides the landmark
// into the free side of the frame without changing the perspective:
// copy on the left -> positive x (landmark moves right), copy at the bottom
// on mobile -> positive y (landmark moves up).
//
// channels: lamp = lamp intensity multiplier, screen = monitor emissive,
// phone = phone screen emissive, steam = mug steam opacity.
// camera.focus is the depth-of-field focus distance (cm) from that camera
// position to the chapter landmark (desktop high tier only uses it).
//
// mobile is not a hand-tuned pose: it gives a view direction (camera to
// landmark), a vertical fov and the landmark box (world centre and size, cm,
// measured from the object positions in scene.js; a list of boxes when the
// landmark is several objects, so empty corners do not count). camera.js picks the
// distance and lens shift so the projected box fits the free rectangle
// between the top bar and the chapter caption on the current screen.

export const CHAPTERS = [
  {
    id: 'top',
    landmark: 'keyboard',
    side: 'left',
    weight: 1.0,
    desktop: { pos: [0, 12, 62], target: [0, 18, -28], fov: 40, shift: [0.32, 0], focus: 51 },
    // monitor, keyboard and the lamp cord tag
    mobile: { dir: [0.06, -0.42, -1], fov: 48, box: [
      { center: [0, 30, -28], size: [62.4, 36.4, 2] },
      { center: [0, 1.25, 12], size: [44, 2.5, 14] },
      { center: [-35, 19.2, -2.6], size: [8.5, 4.5, 1] }
    ] },
    channels: { lamp: 1.0, screen: 1.0, phone: 0.3, steam: 0 }
  },
  {
    id: 'now',
    landmark: 'monitor',
    side: 'right',
    weight: 1.3,
    desktop: { pos: [6, 31, 72], target: [0, 29, -28], fov: 38, shift: [-0.32, 0], focus: 99 },
    // the monitor screen, as wide as the phone allows
    mobile: { dir: [0, -0.1, -1], fov: 44, box: { center: [0, 30, -27], size: [62.4, 36.4, 2] } },
    channels: { lamp: 1.0, screen: 1.0, phone: 0.3, steam: 0 }
  },
  {
    id: 'work',
    landmark: 'badges',
    side: 'left',
    weight: 1.0,
    desktop: { pos: [62, 46, 66], target: [54, 0, 16], fov: 36, shift: [0.26, 0], focus: 64 },
    // three badges and the notepad, seen steeply from above
    mobile: { dir: [-0.12, -1.5, -1], fov: 44, box: { center: [55, 0.5, 17.2], size: [29.2, 1, 29.1] } },
    channels: { lamp: 1.1, screen: 0.7, phone: 0.3, steam: 0 }
  },
  {
    id: 'writing',
    landmark: 'sticky-notes',
    side: 'right',
    weight: 1.0,
    desktop: { pos: [-10, 30, 40], target: [-34, 19, -16], fov: 38, shift: [-0.36, 0], focus: 63 },
    // the three sticky notes on the bezel, close enough to read
    mobile: { dir: [-0.22, -0.16, -1], fov: 44, box: { center: [-27, 28.1, -26.4], size: [9.6, 25, 1] } },
    channels: { lamp: 1.0, screen: 0.7, phone: 0.3, steam: 0 }
  },
  {
    id: 'toolbox',
    landmark: 'tool-tray',
    side: 'right',
    weight: 1.0,
    desktop: { pos: [-28, 26, 54], target: [-50, 0, 24], fov: 36, shift: [-0.3, 0], focus: 45 },
    // the tray with the robot behind it
    mobile: { dir: [-0.45, -1.1, -0.8], fov: 44, box: [
      { center: [-50, 1.25, 24], size: [26.8, 2.5, 13.6] },
      { center: [-55, 3.65, 14.4], size: [4.6, 7.3, 2.8] }
    ] },
    channels: { lamp: 1.1, screen: 0.7, phone: 0.3, steam: 0 }
  },
  {
    id: 'contact',
    landmark: 'mug-and-phone',
    side: 'left',
    weight: 1.0,
    desktop: { pos: [34, 28, 40], target: [64, 3, -10], fov: 40, shift: [0.36, 0], focus: 62 },
    // mug and phone together
    mobile: { dir: [-0.45, -0.95, -1], fov: 44, box: [
      { center: [55, 4.5, -16], size: [11, 9, 9] },
      { center: [70, 0.4, -4], size: [9.8, 1, 16] }
    ] },
    channels: { lamp: 1.0, screen: 0.7, phone: 1.0, steam: 1 }
  }
];

export const CHANNEL_KEYS = ['lamp', 'screen', 'phone', 'steam'];

// Interpolate world channels between the two chapters around `progress`
// (a float in 0..CHAPTERS.length-1). Called once per frame.
export function channelsAt(progress, out = {}) {
  const last = CHAPTERS.length - 1;
  const p = Math.min(last, Math.max(0, progress));
  const i = Math.min(last, Math.floor(p));
  const j = Math.min(last, i + 1);
  const t = p - i;
  const a = CHAPTERS[i].channels;
  const b = CHAPTERS[j].channels;
  for (const key of CHANNEL_KEYS) out[key] = a[key] + (b[key] - a[key]) * t;
  return out;
}

// Depth-of-field focus distance at `progress` for 'desktop' or 'mobile'.
export function focusAt(progress, mode = 'desktop') {
  const last = CHAPTERS.length - 1;
  const p = Math.min(last, Math.max(0, progress));
  const i = Math.min(last, Math.floor(p));
  const j = Math.min(last, i + 1);
  const t = p - i;
  const a = CHAPTERS[i][mode].focus;
  const b = CHAPTERS[j][mode].focus;
  return a + (b - a) * t;
}
