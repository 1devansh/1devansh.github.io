# World bible: "Desk at 2am"

The home page of devansh's site is one live Three.js world: his desk at night, seen from keycap height. Native scroll moves the camera across the desk; each object on the desk holds one section of the site. The /projects/ and /writing/ pages are normal DOM pages in the same night palette.

Chosen by the user on 6 Dec 2026 from four 3D directions written with the `build-threejs-scroll-worlds` skill. Product facts live in `PRODUCT.md`; this file owns the world.

## World sentence

Travel at keycap height across Devansh's desk at 2am: from the monitor glow where his live projects run, past the ID badges of his day jobs and the sticky notes of his writing, through the tool tray, to the coffee mug and phone where you can reach him.

## Interaction contract

Scroll owns the camera and the chapter. Pointer, touch and keyboard pick out objects on the desk (a project tile on the monitor, a badge, a sticky note, the mug, a contact row on the phone). Every 3D hotspot is mirrored by a real DOM link or button in document order, so the whole site works with WebGL off.

## Topology

Continuous geography: one desk, one scene, one renderer, one camera path. No chapter teleports; the camera always travels over the desk surface.

## Scale and units

| decision | value |
|---|---|
| units | 1 unit = 1 cm |
| desk top | 160 x 80 x 3 cm, top surface at y = 0, centre at x = 0, z = 0 (front edge z = +40, back edge z = -40) |
| camera near / far | 0.5 / 600 |
| human reference | a keycap is 1.8 cm wide, a mug is 9 cm tall |
| bevels | 1 to 3% of object width (RoundedBoxGeometry), nothing razor sharp |

## Object layout (desk top, y = 0)

| object | centre (x, y, z) | size | holds |
|---|---|---|---|
| monitor | (0, 0, -28), screen centre y = 30 | screen 60 x 34, bezel 1.2, stand + base | Now building (screen shows the live projects as tiles) |
| keyboard | (0, 0, 12) | 44 x 14 x 2.5, keycaps instanced (about 80) | hero |
| mouse | (32, 0, 14) | 6 x 11 | prop |
| desk lamp | base (-66, 0, -26), head near (-36, 46, -8) aiming at the desk centre-left | arm of 2 segments | key light (warm), only shadow caster |
| sticky notes | 3 on the monitor's left bezel (x -31..-22, y 18..40, z -26.5) + 2 on the desk at (-46, 0.05, 2) | 7.6 x 7.6 each, slight random tilt, curled corner | Writing |
| ID badges | (44, 0.3, 20) and (52, 0.3, 26), lanyards trailing toward the back | card 5.4 x 8.6 x 0.1 | The day job |
| client notepad | (64, 0.2, 10) | 10 x 14 | client work |
| tool tray | (-50, 0, 24) | 26 x 12 x 2.5, holds 2 pens, a USB stick, a small screwdriver, a coiled cable | Toolbox |
| coffee mug | (54, 0, -16) | r 4.2, h 9, with handle, faint steam | Buy me a coffee |
| phone | (70, 0.4, -4) | 7.2 x 15 x 0.8, screen lit | Say hi (contact links) |
| back wall | z = -60, with a window and blinds at x = 40..100 | | moonlight stripes, city glow |

## Palette

| role | value | use |
|---|---|---|
| room dark | `#0b0e13` | page ground, wall, negative space |
| wall mid | `#161b24` | wall plane, far forms |
| desk walnut | `#5b3a22` | desk albedo (canvas wood grain, linear roughness 0.55 to 0.7) |
| lamp warm | `#ffb35c` | lamp light, focus rings, active chapter in the rail |
| screen cool | `#9fd3ff` | monitor and phone glow |
| moon blue | `#4a6a9a` | fill light through the blinds |
| sticky yellow | `#ffe066` | notes |
| sticky pink | `#ff8fb1` | notes |
| card white | `#f2f0ea` | badges, notepad |
| text light | `#f3efe6` | all DOM text on the night ground |
| text quiet | `#b9b2a5` | secondary DOM text (still 7:1 on room dark) |

One accent: lamp warm. No neon, no gradients on DOM surfaces, no glassmorphism panels.

## Type

- Display and DOM headings: **Bricolage Grotesque** (Google Fonts, variable opsz/wdth, weights 500 to 800).
- Body: **Hanken Grotesk** 400/500/600.
- Screen UI inside the 3D monitor/phone canvases, the clock, keycap legends: **JetBrains Mono**.
- Sentence case everywhere. No eyebrow/kicker labels above headings. Numbers tabular.

## Light and atmosphere

| light | role | values (start) |
|---|---|---|
| lamp SpotLight | key, warm, the only shadow caster | colour `#ffb35c`, intensity tuned so the lit desk patch reads clearly, angle about 0.75 rad, penumbra 0.6, shadow map 2048 desktop / 1024 mobile |
| monitor RectAreaLight or a cool PointLight in front of the screen | practical | `#9fd3ff`, low, lights the keyboard tops |
| moon DirectionalLight through the blinds | fill | `#4a6a9a`, low, from the window side |
| HemisphereLight | ambient floor | very low; the room stays dark |
| emissive | screen, phone, lamp bulb | match glow to the actual lights |

Fog: `FogExp2` `#0b0e13`, density about 0.004 so the back wall falls off. Dust motes: a small Points cloud (about 300, 150 on mobile) inside the lamp cone only. Post (desktop high tier only): BokehPass shallow depth of field focused on the current chapter's landmark, then OutputPass. Mobile and low tier: no post passes.

## Chapter ledger

Six chapters. Each `<section>` in the DOM carries `data-cam` and an id used for the URL hash and nav. Desktop camera values are tuned against screenshots. Mobile (below 760 px width, or height >= width) has no hand-tuned poses: see "Mobile layout" below. The mobile column in this table is historical.

| # | id | landmark | camera position | target | fov | mobile position / fov | DOM copy side |
|---|---|---|---|---|---|---|---|
| 0 | `top` | keyboard, monitor glow ahead | (0, 6, 38) | (0, 14, -28) | 40 | (0, 10, 56) / 55 | left |
| 1 | `now` | monitor screen with project tiles | (4, 30, 26) | (0, 29, -28) | 38 | (0, 31, 60) / 52 | right of screen on desktop, below on mobile |
| 2 | `work` | the two ID badges and the notepad | (58, 34, 50) | (50, 0, 18) | 36 | (52, 46, 62) / 50 | left |
| 3 | `writing` | sticky notes on the bezel and desk | (-12, 26, 28) | (-32, 18, -18) | 38 | (-20, 30, 52) / 52 | right |
| 4 | `toolbox` | tool tray | (-28, 26, 54) | (-50, 0, 24) | 36 | (-40, 38, 62) / 50 | right |
| 5 | `contact` | mug and phone | (40, 20, 26) | (62, 4, -10) | 40 | (52, 30, 46) / 52 | left |

`scrollWeight`: 1.0 for all, 1.3 for `now`.

World channels per chapter (interpolated from the same conductor state): lamp intensity 1.0 everywhere except a slight lift on `work` and `toolbox` (1.1); screen emissive 1.0 on `top`/`now`, 0.7 elsewhere; phone screen emissive 0.3, rising to 1.0 on `contact`; mug steam opacity 0 until `contact`; depth-of-field focus distance = distance from camera to the chapter target.

## Interaction matrix

| hotspot (3D) | chapter where it is live | hover / focus | activate | DOM mirror |
|---|---|---|---|---|
| project tile on the monitor (one per live project) | `now` | tile lightens, cursor pointer, label underline | open the project link (new tab) | the project's link in the `now` section |
| ID badge (Aspire, Paytm, Addepar) | `work` | badge lifts 0.6 cm and tilts toward camera | toggles its detail paragraph in the DOM (aria-expanded) | a button per job in the `work` section |
| sticky note | `writing` | note lifts and flutters its curled corner | go to that piece on /writing/ | the list of pieces in the `writing` section |
| tool tray item | `toolbox` | item rolls slightly, its group label highlights | none (decorative), highlights the matching DOM group | toolbox list |
| coffee mug | `contact` | steam thickens | open Buy me a coffee (new tab) | Buy me a coffee link |
| phone contact row | `contact` | row highlights | open that contact link | contact list |

Raycast only against named proxy meshes on a dedicated layer. One raycast per frame at most, skipped when the pointer did not move. Hotspots outside their chapter are unavailable. Touch: one tap opens (the lamp cord toggles on one tap). If the exact ray misses, rings of points 9 and 18 px around the tap are tried and the hit nearest the tap wins. A drag past 8 px is a scroll and never opens anything.

## DOM content (final copy, in his voice)

Voice rules: warm, short sentences, first person, sentence case, plain words, an occasional ":)", **no em or en dashes anywhere in rendered copy**, no hashtags, no marketing words.

### Top bar (fixed)
- Left: "Devansh" (link to `#top`).
- Nav: "Projects" (`/projects/`), "Writing" (`/writing/`), "Say hi" (`#contact`).
- Right: live clock "Desk 02:14" in JetBrains Mono, computed in `Asia/Kolkata`.
- Mobile: one row, 52 px plus the top safe area, name left, nav right, no clock, 44 px tap targets. Landscape phones (height up to 500 px): one compact 44 px row.

### Chapter rail (fixed, bottom left)
"01 Desk · 02 Now building · 03 Day job · 04 Writing · 05 Toolbox · 06 Say hi", each an anchor; the active one is lamp warm with `aria-current="true"`.

### 0 `top`
- h1: "Hey, I'm Devansh"
- p: "I build backend systems for payments by day. After work I build small things and ship them, mostly tools for people who build with AI."
- p (quiet): "This is my desk at 2am. Scroll and have a look around :)"

### 1 `now`, h2 "What I'm building right now"
- p: "Everything here is live, so go try it. I post the progress on X as I go."
- Telegraphese: "A telegraph office for your prompts. You pay per word like it's 1866 and every message gets read back. Built for Kiroween 2026." Links: "Try it" https://telegraphese.vercel.app, "Code" https://github.com/1devansh/telegraphese
- Last Brand Standing: "One spot on the internet. Bids start at $1, anyone can take it by outbidding the brand on it, and the whole page becomes the brand that holds it." Link: "Try it" https://last-brand-standing.vercel.app
- Start Search fix: "A fix guide for one annoying Windows 11 bug: apps that won't open from Search unless you run them as admin." Links: "Read it" https://1devansh.github.io/start-search-fix/, "Code" https://github.com/1devansh/start-search-fix
- chrome-profile-router: "Makes Claude in Chrome use the right Chrome profile, so it stops reaching for your work account when you meant your personal one." Link: "Code" https://github.com/1devansh/chrome-profile-router
- Tab Sweep: "A Chrome extension that closes tabs you've stopped looking at, the oldest ones when you have too many, and duplicates." Link: "Code" https://github.com/1devansh/tab-sweep
- Link: "See everything I'm working on" → `/projects/`

### 2 `work`, h2 "The day job"
- p: "By day I work on backend systems where things really can't break."
- Aspire, Paytm, Addepar: job title, dates and bullet points each; the copy lives in `index.html`. The hotspot ids stay `badge:payments`, `badge:merchants` and `badge:trading`, matching the owl files.
- Client work: "I've also built a nutrition store and gym platform in Django on AWS, where a loyalty system I designed lifted repeat purchases by 60%, and the auth and entitlements layer for a portfolio management system with Spring Security, Okta SSO and JWT."
- p (quiet): "I'd rather build something simple that scales than something clever that breaks under pressure."

### 3 `writing`, h2 "Things I've written"
- p: "Notes from work, mostly Java and backend stuff, plus the odd opinion."
- Items (newest first), each linking to `/writing/#<slug>`:
  - "Virtual threads and synchronized blocks don't mix", 24 Feb 2026 (`virtual-threads-pinning`)
  - "AI makes it harder to learn when you're starting out", 20 Feb 2026 (blog post `ai-makes-it-harder-to-learn`)
  - "Why I reach for jOOQ over Hibernate for read-heavy services", 12 Feb 2026 (`jooq-over-hibernate`)
  - "Tracking down a 200ms GC pause in a latency-sensitive service", 30 Jan 2026 (`gc-pause-debugging`)
  - "Java records as DTOs: the gotcha with Jackson and no-arg constructors", 18 Jan 2026 (`record-classes-dtos`)
- Links: "All writing" → `/writing/`, "Medium" https://medium.com/@devanshsharma2099

### 4 `toolbox`, h2 "What's in the tray"
- Languages and frameworks: Java, Python, Spring Boot, Django, Quarkus, Vert.x, Hibernate, jOOQ
- Data and messaging: Kafka, PostgreSQL, MySQL
- Cloud: AWS (EC2, S3, SNS, SQS, RDS, SES), Docker, Kubernetes
- Architecture: microservices, DAG architecture, REST APIs, multithreading
- Testing: JUnit, Mockito, TestNG, TDD
- AI: LLM APIs, agents and tool calling, MCP, Claude Code, Cursor
- Machine learning: PyTorch, TensorFlow, OpenCV

### 5 `contact`, h2 "Say hi"
- p: "X is the best way to reach me. I'm there most days, posting what I'm building. If something here helped you, you can buy me a coffee :)"
- X: @1DevanshBuilds https://x.com/1DevanshBuilds
- LinkedIn: https://linkedin.com/in/sharmadevansh (shown as "My profile")
- GitHub: https://github.com/1devansh
- Medium: https://medium.com/@devanshsharma2099 (shown as "My posts")
- HackerRank: https://www.hackerrank.com/ds8611 (shown as "My profile")
- Buy me a coffee: https://buymeacoffee.com/1devanshbuilds
- Footer: "© 2026 Devansh"

## Mobile layout

Mobile means `(max-width: 759.98px), (max-aspect-ratio: 1/1)` (CSS) and `isMobileViewport()` (camera.js, same query). The desk is the main thing on screen; text is a short caption and the detail opens on tap.

- **Caption** (mobile with `data-webgl="ok"`): each chapter is 130svh tall and its `.copy` is `position: sticky` at the bottom. It shows the heading, the first line of copy and one row of chips; the rest of the copy stays in the DOM (the cards read it) but is hidden with CSS. Behind it: one bottom-up gradient from room dark, ending at the caption's top edge. A caption that leaves fades out before it climbs above the bottom 36% of the screen (dom.js `createCaptions`). The caption hides while a card is open.
- **Chips**: real buttons built by inspect.js from the hotspot registry, one per object in the chapter (project names; Aspire, Paytm, Addepar, Client work; the short note titles; AI, Languages, Data, Cloud, Architecture; Phone, Mug), then the page link (All projects, All writing). On `#contact` the contact links come first. Horizontal scroll with snap, 44 px tall, right-edge fade. Hidden everywhere else, so desktop tab order is unchanged. Focus returns to the chip when its card or the screen closes.
- **Camera**: each chapter in chapters.js gives a view direction, a fov and the landmark as one or more world boxes. camera.js finds the distance and lens shift that fit the projected boxes into the free rectangle between the top bar and that chapter's measured caption (14 px side margin, 12 px top and bottom), on resize and after the fonts load. The mobile path is a Catmull-Rom with tension 0.25 so it stays near the straight line between endpoints.

| chapter | landmark boxes | view |
|---|---|---|
| `top` | monitor, keyboard, lamp cord tag | front, slightly above |
| `now` | monitor bezel (as wide as the screen allows) | head on |
| `work` | three badges and the notepad | steep, from above and in front |
| `writing` | the three bezel sticky notes | close, from the front right |
| `toolbox` | tray and robot | from front right, above |
| `contact` | mug and phone | from front right, above (the badges stay out of frame) |

- **Light**: mobile raises tone mapping exposure to 1.5 (desktop 1.22) and the warm fill and hemisphere light by 1.8x. The lamp pool stays the brightest area.
- **Markers**: a 14 px warm ring with a dot (DOM, `aria-hidden`, no pointer events) over each tappable object of the current chapter, placed at a real corner of the object (centre for tray items and the mug) and only where a tap there hits that object. They fade in once the camera settles on an endpoint and hide while scrolling, off screen, under the bar or caption, and while a card or the screen is open. One slow pulse when they appear, none with reduced motion.
- **Hint**: "Tap things on the desk" on touch, just above the caption, gone after the first tap or 12 s.
- **Sheet**: opaque, at most 52svh, scrolls inside with a sticky head (meta and Close), body 1rem, title 1.35rem, bottom safe area respected. The lifted object fills about three quarters of the free area above the sheet. A tap on the scene above the sheet closes it.
- **Browser chrome**: the canvas is `100lvh` tall and height-only resizes under 160 px on coarse pointers are ignored. All projection maths use the canvas's own size.
- **No WebGL**: the full text layout, no lead space, no chips.
- **Landscape phones** (`(max-height: 500px) and (orientation: landscape)`): the desktop layout with no wide left padding, copy at most half the screen, no rail, a compact bar and a card that fits the height.

## Canvas textures (drawn at runtime; the only image files are the badge owls)

- **Monitor screen** (1024 x 580): dark editor-like UI in JetBrains Mono, a menubar with "~/devansh" and the live desk clock ("Desk 02:14"), title "now building", five project tiles (name + one short line + LIVE or OPEN SOURCE tag). Tile rectangles are known in UV space so a raycast UV maps to a tile.
- **ID badges** (512 x 820 each): card white, a plain ink-coloured band (no company logos, no brand colours), the company name as plain text ("Aspire", "Paytm", "Addepar"), "Devansh", the role and dates, and a 252 x 252 comic drawing in a rounded ink frame.
  - The drawing is one character in three moods, a night owl developer in a hoodie, inked comic style (thick #1e2531 outlines, flat colour, one shade tone, halftone background): `images/badge-owl-payments.svg` (wide awake at 2am, headphones, steaming mug, amber), `images/badge-owl-merchants.svg` (winking, thumbs up, "hoot!" speech bubble, blue), `images/badge-owl-trading.svg` (round glasses, oversized hoodie, pencil behind an ear tuft, sticky yellow). Each SVG is 432 x 432 with no external fonts or images. If one fails to load, the slot shows a plain "D" tile.
- **Notepad**: lined paper, handwriting-like text in Hanken Grotesk italic: "Client work: nutrition store + gym (Django, AWS), portfolio mgmt auth (Spring, Okta, JWT)".
- **Sticky notes**: the writing titles, shortened, in a marker-like weight.
- **Phone screen** (360 x 760): a contact list (X, LinkedIn, GitHub, Buy me a coffee) in four tall rows, rows known in UV space.
- **Desk wood**: procedural grain (layered sine + noise streaks) at 1024 x 512, sRGB; a roughness variant (linear).
- **Keycap legends**: a small atlas; the home row spells nothing cute, plain QWERTY.

## Performance budget

| budget | mobile | desktop |
|---|---|---|
| DPR cap | 1.5 | 2 |
| triangles visible | < 200k | < 600k |
| draw calls | < 80 | < 140 |
| shadowed lights | 1 | 1 |
| post passes | none | Bokeh + Output on high tier only |
| JS transfer | `lib/three.bundle.min.js` is ~195 KB gzip; site code < 60 KB | same |
| textures | all canvas-generated, max 1024 px | max 2048 px for the screen |

Quality governor: start at high on desktop, medium on mobile/coarse pointers; after shader warm-up, if 120 frames average above 22 ms, drop one tier (DPR, then post, then shadow map size, then dust). Never oscillate.

## Accessibility and failure

- `<html data-webgl="ok|fallback">` is set after the renderer initialises or fails.
- With WebGL unavailable or context lost: the canvas hides and a fixed, designed night background (CSS: room dark ground, a soft warm radial glow at upper left like the lamp) sits behind the full DOM story.
- `prefers-reduced-motion`: the camera snaps to the nearest chapter endpoint (no easing), dust and steam stop, no pointer parallax.
- Every hotspot has a DOM twin; headings in order (one h1, h2 per chapter); visible focus rings (2px lamp warm, 3px offset); the rail and nav are real links.
- Chapter jump for testing and sharing: the URL hash (`#now`, `#work`, ...) scrolls to that section on load, and `?chapter=N` does the same.
