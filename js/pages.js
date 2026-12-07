/* Pages script: clock, writing list, single post. No frameworks. */
(function () {
  'use strict';

  // Old service workers from earlier versions of the site
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); }).catch(function () {});
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDate(d) {
    var t = new Date(d + 'T00:00:00');
    if (isNaN(t)) return esc(d);
    return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function tagsText(tags) {
    if (!tags) return '';
    return (Array.isArray(tags) ? tags : [tags]).join(', ');
  }
  function parseFrontMatter(text) {
    text = text.replace(/\r\n?/g, '\n');
    var m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!m) return { meta: {}, body: text };
    var meta = {};
    m[1].split('\n').forEach(function (line) {
      var i = line.indexOf(':');
      if (i < 0) return;
      var key = line.slice(0, i).trim();
      var val = line.slice(i + 1).trim();
      if ((val[0] === '"' && val.slice(-1) === '"') || (val[0] === "'" && val.slice(-1) === "'")) val = val.slice(1, -1);
      if (val[0] === '[' && val.slice(-1) === ']') {
        val = val.slice(1, -1).split(',').map(function (s) { return s.trim().replace(/^["']|["']$/g, ''); });
      }
      meta[key] = val;
    });
    return { meta: meta, body: m[2] };
  }
  function readingTime(text) { return Math.max(1, Math.ceil(text.trim().split(/\s+/).length / 200)); }
  function md(text) { return window.marked ? marked.parse(text) : '<p>' + esc(text) + '</p>'; }
  function byDate(a, b) { return new Date(b.date) - new Date(a.date); }

  // ---------- clock ----------
  var clock = document.getElementById('clock');
  if (clock) {
    var fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    var tick = function () { clock.textContent = 'Desk ' + fmt.format(new Date()); };
    tick();
    setInterval(tick, 15000);
  }

  // ---------- writing list ----------
  var list = document.getElementById('writing-list');
  if (list) {
    var loadPosts = fetch('/content/blog/index.json').then(function (r) { return r.json(); }).catch(function () { return []; });
    var loadNotes = fetch('/content/notes/index.json').then(function (r) { return r.json(); }).then(function (notes) {
      return Promise.all(notes.map(function (n) {
        return fetch('/content/notes/' + n.file).then(function (r) { return r.text(); }).then(function (t) {
          var fm = parseFrontMatter(t);
          return Object.assign({}, n, fm.meta, { slug: n.file.replace(/\.md$/, ''), body: fm.body });
        });
      }));
    }).catch(function () { return []; });

    Promise.all([loadPosts, loadNotes]).then(function (res) {
      var items = res[0].map(function (p) { return Object.assign({ kind: 'post' }, p); })
        .concat(res[1].map(function (n) { return Object.assign({ kind: 'note' }, n); }))
        .sort(byDate);
      list.innerHTML = items.length ? items.map(function (it) {
        if (it.kind === 'post') {
          return '<li class="piece" id="' + esc(it.slug) + '"><div class="piece__head">' +
            '<span class="piece__date">' + fmtDate(it.date) + '</span>' +
            '<span class="piece__title"><a href="/post.html?slug=' + encodeURIComponent(it.slug) + '">' + esc(it.title) + '</a>' +
            '<span class="tag tag--post">Post</span></span>' +
            (it.excerpt ? '<p class="piece__excerpt">' + esc(it.excerpt) + '</p>' : '') +
            '</div></li>';
        }
        return '<li class="piece"><details id="' + esc(it.slug) + '"><summary>' +
          '<span class="piece__date">' + fmtDate(it.date) + '</span>' +
          '<span class="piece__title">' + esc(it.title) + '<span class="tag tag--note">Note</span></span>' +
          '</summary><div class="piece__body prose">' + md(it.body) + '</div></details></li>';
      }).join('') : '<li class="piece"><p class="quiet">Nothing published yet.</p></li>';
      openHash();
    });

    var openHash = function () {
      var id = decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      var el = document.getElementById(id);
      if (!el) return;
      if (el.tagName === 'DETAILS') el.open = true;
      el.scrollIntoView();
    };
    window.addEventListener('hashchange', openHash);
  }

  // ---------- single post ----------
  var postBody = document.getElementById('post-content');
  var postTitle = document.getElementById('post-title');
  var postMeta = document.getElementById('post-meta');
  if (postBody && postTitle) {
    var slug = new URLSearchParams(location.search).get('slug');
    var missing = function () {
      postTitle.textContent = 'Post not found';
      postBody.innerHTML = '<p>I couldn\'t find that post. <a href="/writing/">See all writing</a>.</p>';
    };
    if (!slug) {
      missing();
    } else {
      fetch('/content/blog/' + encodeURIComponent(slug) + '.md')
        .then(function (r) { if (!r.ok) throw new Error('missing'); return r.text(); })
        .then(function (t) {
          var fm = parseFrontMatter(t);
          var title = fm.meta.title || slug;
          postTitle.textContent = title;
          document.title = title + ' | Devansh';
          var bits = [];
          if (fm.meta.date) bits.push('<span>' + fmtDate(fm.meta.date) + '</span>');
          bits.push('<span>' + readingTime(fm.body) + ' min read</span>');
          if (fm.meta.tags) bits.push('<span>' + esc(tagsText(fm.meta.tags)) + '</span>');
          postMeta.innerHTML = bits.join('');
          postBody.innerHTML = md(fm.body);
        })
        .catch(missing);
    }
  }
})();
