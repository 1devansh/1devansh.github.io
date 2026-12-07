// DOM side of the home page: clock, chapter rail, in-page links, chapter
// jump from the URL, and the mobile caption fade. Works without WebGL.

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'
});

export function startClock(el) {
  if (!el) return () => {};
  let timer = 0;
  const tick = () => {
    const now = new Date();
    const text = clockFormat.format(now);
    el.textContent = `Desk ${text}`;
    el.setAttribute('datetime', text);
    timer = setTimeout(tick, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  };
  tick();
  return () => clearTimeout(timer);
}

export function createRail(railLinks) {
  let current = -1;
  return function setActive(index) {
    if (index === current) return;
    current = index;
    railLinks.forEach((a, i) => {
      if (i === index) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  };
}

// Index of the chapter named by `?screen=`, `?inspect=<hotspot>`, `#id` or
// `?chapter=N`, or -1. Screen mode always opens at the monitor (`now`).
export function chapterFromLocation(sections) {
  const ids = sections.map((s) => s.id);
  const params = new URLSearchParams(location.search);
  if (params.has('screen') && ids.includes('now')) return ids.indexOf('now');
  const inspect = params.get('inspect');
  if (inspect) {
    const el = document.querySelector(`[data-hotspot="${CSS.escape(inspect)}"]`);
    const section = el && el.closest('[data-cam]');
    if (section) return ids.indexOf(section.id);
  }
  const hash = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (hash) {
    const i = ids.indexOf(hash);
    if (i >= 0) return i;
  }
  const n = new URLSearchParams(location.search).get('chapter');
  if (n !== null && /^\d+$/.test(n)) {
    const i = Number(n);
    if (i >= 0 && i < sections.length) return i;
  }
  return -1;
}

// In-page links (#top, #contact, rail) go to the chapter endpoint instead of
// the section top, and move focus to the chapter heading.
export function wireInPageLinks(sections, goTo) {
  const ids = sections.map((s) => s.id);
  const onClick = (event) => {
    const a = event.target.closest('a[href^="#"]');
    if (!a || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const i = ids.indexOf(a.getAttribute('href').slice(1));
    if (i < 0) return;
    event.preventDefault();
    goTo(i);
    history.replaceState(null, '', i === 0 ? location.pathname + location.search : `#${ids[i]}`);
    const heading = sections[i].querySelector('h1, h2');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}

// Shortened writing titles for the sticky notes (one per piece).
export const NOTE_SHORT = {
  'virtual-threads-pinning': 'Virtual threads vs synchronized',
  'ai-makes-it-harder-to-learn': 'AI makes it harder to learn',
  'jooq-over-hibernate': 'jOOQ over Hibernate',
  'gc-pause-debugging': 'That 200ms GC pause',
  'record-classes-dtos': 'Records as DTOs'
};

const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

// Everything the canvas textures print, read from the DOM copy so the page
// has one source of truth.
export function readDeskData() {
  const projects = Array.from(document.querySelectorAll('#now [data-hotspot^="tile:"]')).map((li) => {
    const desc = text(li.querySelector('p:not(.item-links)'));
    const first = desc.split(/(?<=\.)\s/)[0];
    const line = first.split(/[:,]/)[0].replace(/\.$/, '');
    const links = Array.from(li.querySelectorAll('.item-links a')).map(text);
    return {
      id: li.dataset.hotspot.slice(5),
      name: text(li.querySelector('h3')),
      line,
      tag: links.some((l) => l === 'Try it' || l === 'Read it') ? 'LIVE' : 'OPEN SOURCE'
    };
  });
  const jobs = Array.from(document.querySelectorAll('#work [data-hotspot^="badge:"]')).map((li) => {
    const meta = text(li.querySelector('.meta'));
    const cut = meta.lastIndexOf(', ');
    return {
      id: li.dataset.hotspot.slice(6),
      company: text(li.querySelector('h3')),
      role: cut > 0 ? meta.slice(0, cut) : meta,
      dates: cut > 0 ? meta.slice(cut + 2) : ''
    };
  });
  const notes = Array.from(document.querySelectorAll('#writing [data-hotspot^="note:"]')).map((li) => {
    const slug = li.dataset.hotspot.slice(5);
    const title = text(li.querySelector('a'));
    return { slug, title, short: NOTE_SHORT[slug] || title };
  });
  const contacts = Array.from(document.querySelectorAll('#contact .contacts li')).map((li) => ({
    label: text(li.querySelector('span')),
    value: text(li.querySelector('a'))
  }));
  return { projects, jobs, notes, contacts };
}

// Mobile caption mode (css/home.css): each chapter's copy is a short sticky
// caption at the bottom of the viewport. When a caption leaves (its section
// ends and it rises with it), fade it out before it climbs out of the bottom
// 36% of the screen, so text never crosses the scene.
export function createCaptions(sections) {
  const copies = sections.map((s) => s.querySelector('.copy')).filter(Boolean);
  let on = false;
  function update() {
    if (!on) return;
    const H = window.innerHeight;
    for (const c of copies) {
      const r = c.getBoundingClientRect();
      const rise = H - r.bottom;
      let o = 1;
      if (rise > 0.5) {
        const room = 0.36 * H - r.height;
        o = Math.max(0, 1 - rise / Math.max(12, Math.min(72, room)));
      }
      const v = o.toFixed(3);
      if (c.style.getPropertyValue('--cap-o') !== v) c.style.setProperty('--cap-o', v);
    }
  }
  function setMode(next) {
    on = !!next;
    if (on) update();
    else copies.forEach((c) => c.style.removeProperty('--cap-o'));
  }
  return {
    update,
    setMode,
    heights: () => sections.map((s) => {
      const c = s.querySelector('.copy');
      return c ? c.offsetHeight : 0;
    })
  };
}
