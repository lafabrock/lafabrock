(() => {
  'use strict';
  const app = document.getElementById('app');
  const root = document.documentElement;

  // ---------- theme ----------
  // the theme is set in <head> (saved choice, else the system setting); the button switches and remembers it
  if (!root.dataset.theme) root.dataset.theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.getElementById('theme').addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
  });

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(mixcloud\.com|hearthis\.at|hearthis\.app|youtube\.com|youtu\.be)$/.test(x.hostname) ? x.href : ''; } catch { return ''; } };
  const fold = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const norm = s => {
    let x = fold(s);
    x = x.replace(/[([][^)\]]*[)\]]/g, ' ');
    x = x.replace(/\s(feat\.?|ft\.?|featuring)\s.*$/, ' ');
    x = x.replace(/\s-\s.*(remaster|version|edit|mix|live|explicit).*$/, ' ');
    x = x.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the\s/, '');
    return x;
  };
  // artist keys: spellings that differ only by spaces or punctuation (Jay Z, JAY-Z, JayZ) share one key
  const AKEYS = new Map();
  const akey = a => { const k = norm(a); if (!k) return k; const c = k.replace(/ /g, ''); if (!AKEYS.has(c)) AKEYS.set(c, k); return AKEYS.get(c); };
  const CAT = { 'Season episode': 'Épisodes de saison', 'Guest / collab': 'Invité / collab', 'Birthday mixtape': "Mixtape d'anniversaire", 'Early mix': 'Premiers mixes', 'Tribute': 'Hommage', 'Music Only (duplicate)': 'Music Only (doublon)' };
  const cat = c => CAT[c] || c;
  const SRC = { 'Mixcloud tracklist': 'tracklist Mixcloud', 'Mixcloud chapters': 'chapitres Mixcloud', 'Mixcloud comment': 'commentaire Mixcloud', 'hearthis description': 'description hearthis', 'None': 'aucune', 'None (see original)': "aucune (voir l'original)" };
  const srcLabel = x => SRC[x] || x;
  const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const label = t => t.artist ? `${t.artist} – ${t.title}` : t.title;
  const hl = (text, q) => {
    const s = esc(text);
    if (!q) return s;
    const f = fold(text), i = f.indexOf(q);
    if (i < 0) return s;
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  };
  const plural = (n, w, pl) => `${n.toLocaleString('fr')} ${n > 1 ? (pl || w + 's') : w}`;
  const searchIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

  // ---------- data ----------
  let DB;
  function build(raw) {
    const shows = raw.shows;
    const showById = new Map(), showBySlug = new Map(), legacy = new Map();
    const tracks = [];
    const songs = new Map();   // key -> {key, artist, title, plays:[], count}
    const artists = new Map(); // akey -> {key, name, count, shows:Set}
    for (const s of shows) {
      showById.set(s.id, s);
      s.slug = s.slug || String(s.id);
      showBySlug.set(s.slug, s);
      if (s.legacy) legacy.set(s.legacy, s);
      s.day = s.aired || s.date; // broadcast date when known, else the upload date
      s.year = +s.date.slice(0, 4);
      s.items = s.tracks.map((t, i) => ({ type: t[0], artist: t[1], title: t[2], ts: t[3], pos: i + 1, show: s, counted: s.counted && t[4] !== 0 }));
      s.links = (s.links || (s.url ? [{ site: 'Mixcloud', url: s.url }] : [])).map(l => ({ ...l, url: safeUrl(l.url), stream: l.stream ? safeUrl(l.stream) : '' })).filter(l => l.url);
      s.cover = s.cover && /^https:\/\//.test(s.cover) ? s.cover : '';
      // Spotify playlist pasted in the Mixcloud description -> "Listen on Spotify" button (link rebuilt from the id only)
      const sp = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/([A-Za-z0-9]{22})/.exec(s.description || '');
      s.spotify = sp ? 'https://open.spotify.com/playlist/' + sp[1] : '';
      s.platform = s.account === 'hearthis' ? (s.version_of ? 'alternate' : 'hearthis') : 'mixcloud';
      const tl = s.items.filter(t => t.type === 'track');
      s.nTracks = tl.length;
      tl.forEach((t, i) => {
        t.prev = tl[i - 1] || null; t.next = tl[i + 1] || null;
        t.key = akey(t.artist) + '|' + norm(t.title);
        t.search = fold(t.artist + ' ' + t.title);
        let g = songs.get(t.key);
        if (!g) { g = { key: t.key, artist: t.artist, title: t.title, plays: [], count: 0 }; songs.set(t.key, g); }
        g.plays.push(t);
        if (t.counted) g.count++;
        t.song = g;
        tracks.push(t);
        const ak = akey(t.artist);
        if (ak && t.counted) {
          let a = artists.get(ak);
          if (!a) { a = { key: ak, name: t.artist, count: 0, shows: new Set(), songs: new Set(), spell: new Map() }; artists.set(ak, a); }
          a.count++; a.shows.add(s.id); a.songs.add(t.key); a.spell.set(t.artist, (a.spell.get(t.artist) || 0) + 1);
        }
      });
    }
    for (const g of songs.values()) g.search = fold(g.artist + ' ' + g.title);
    // show each artist under its most used spelling (all-caps loses ties)
    const caps = x => x === x.toUpperCase() && x !== x.toLowerCase();
    for (const a of artists.values()) a.name = [...a.spell].sort((x, y) => y[1] - x[1] || caps(x[0]) - caps(y[0]))[0][0];
    // seasons: main uploads only (no alternate versions, no Music Only duplicates)
    const seasons = new Map();
    for (const s of shows) {
      if (!s.season) continue;
      let se = seasons.get(s.season);
      if (!se) { se = { n: s.season, eps: new Map(), uploads: [], first: s.date, last: s.date }; seasons.set(s.season, se); }
      se.uploads.push(s);
      if (s.date < se.first) se.first = s.date;
      if (s.date > se.last) se.last = s.date;
      const main = !s.version_of && s.counted;
      let ep = se.eps.get(s.episode);
      if (!ep) { ep = { n: s.episode, main: [], extra: [] }; se.eps.set(s.episode, ep); }
      (main ? ep.main : ep.extra).push(s);
    }
    for (const se of seasons.values()) {
      se.episodes = [...se.eps.values()].filter(e => e.main.length).sort((x, y) => x.n - y.n);
      se.tracks = se.episodes.reduce((n, e) => n + e.main.reduce((m, s) => m + s.nTracks, 0), 0);
      se.live = se.episodes.filter(e => e.main.some(s => /\blive\b/i.test(s.name))).length;
    }
    const years = [...new Set(shows.map(s => s.year))].sort((a, b) => b - a);
    const cats = [...new Set(shows.map(s => s.category))].sort();
    // song/artist dates (counted plays only)
    for (const g of songs.values()) {
      g.dates = g.plays.filter(p => p.counted).map(p => p.show.date).sort();
      g.first = g.dates[0] || g.plays[0].show.date; g.last = g.dates[g.dates.length - 1] || g.first;
      let gap = 0;
      for (let i = 1; i < g.dates.length; i++) gap = Math.max(gap, (new Date(g.dates[i]) - new Date(g.dates[i - 1])) / 864e5);
      g.gap = gap;
    }
    for (const t of tracks) {
      const ak = akey(t.artist), a = artists.get(ak);
      if (!a || !t.counted) continue;
      a.first = !a.first || t.show.date < a.first ? t.show.date : a.first;
      a.last = !a.last || t.show.date > a.last ? t.show.date : a.last;
      a.years = a.years || {}; a.years[t.show.year] = (a.years[t.show.year] || 0) + 1;
    }
    return { raw, shows, showById, showBySlug, legacy, tracks, songs, artists, years, cats, seasons };
  }

  // ---------- routing ----------
  function parse() {
    const h = location.hash.replace(/^#\/?/, '') || 'home';
    const [path, qs] = h.split('?');
    const parts = path.split('/').map(decodeURIComponent);
    return { parts, params: new URLSearchParams(qs || '') };
  }
  function setTab(name) {
    document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === name));
  }
  const HOME_TITLE = "La fabrock — les archives de l'émission de Radio 666";
  function render() {
    if (!DB) return;
    const { parts, params } = parse();
    const [p0, p1] = parts;
    // old links used a number (#/show/418): send them to the show's permanent address
    if (p0 === 'show' && /^\d+$/.test(p1 || '') && DB.legacy.has(+p1)) {
      const q = params.toString();
      history.replaceState(null, '', '#/show/' + DB.legacy.get(+p1).slug + (q ? '?' + q : ''));
      return render();
    }
    // ?moi=1 shows the « + À réutiliser » buttons on this device, ?moi=0 hides them
    if (params.has('moi')) {
      try { if (params.get('moi') === '1') localStorage.setItem('fabrock-moi', '1'); else localStorage.removeItem('fabrock-moi'); } catch (e) {}
      const np = new URLSearchParams(params); np.delete('moi');
      const q = np.toString();
      history.replaceState(null, '', '#/' + parts.join('/') + (q ? '?' + q : ''));
      return render();
    }
    // old sections, now merged: Saisons -> Émissions, Titres/Artistes -> Musique
    const old = { seasons: 'shows', songs: 'music', artists: 'music' }[p0];
    if (old) {
      const np = new URLSearchParams(params);
      if (p0 === 'seasons') { np.delete('view'); }
      if (p0 === 'artists' && !np.get('q')) np.set('top', 'artists');
      const q = np.toString();
      history.replaceState(null, '', '#/' + old + (q ? '?' + q : ''));
      return render();
    }
    route(p0, p1, params);
    const h = app.querySelector('h1'), t = h ? h.textContent.trim() : '';
    document.title = !p0 || p0 === 'home' || !t ? HOME_TITLE : /fabrock/i.test(t) ? t : t + ' — La fabrock';
    const an = document.getElementById('announce'); if (an) an.textContent = t;
  }
  function route(p0, p1, params) {
    Video.close();
    if (p0 === 'show' && p1) { setTab('shows'); return viewShow(p1, params); }
    if (p0 === 'song' && p1) { setTab('music'); return viewSong(p1); }
    if (p0 === 'artist' && p1) { setTab('music'); return viewArtist(p1); }
    if (p0 === 'season' && p1) { setTab('shows'); return viewSeason(+p1); }
    if (p0 === 'shows') { setTab('shows'); return viewShows(params); }
    if (p0 === 'music') { setTab('music'); return viewMusic(params); }
    if (p0 === 'videos') { setTab('videos'); return viewVideos(params); }
    if (p0 === 'upcoming') { setTab('upcoming'); return viewUpcoming(params); }
    if (p0 === 'random') { setTab('shows'); return viewRandom(params); }
    setTab('home'); return viewHome();
  }
  const replaceParams = (base, obj) => {
    const p = new URLSearchParams();
    Object.entries(obj).forEach(([k, v]) => { if (v) p.set(k, v); });
    const s = p.toString();
    history.replaceState(null, '', `#/${base}${s ? '?' + s : ''}`);
  };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // ---------- player ----------
  const tsSec = ts => { if (ts == null || ts === '') return null; const p = String(ts).trim().split(':').map(Number); if (p.some(isNaN) || p.length < 2) return null; return p.reduce((n, x) => n * 60 + x, 0); };
  const fmtTs = sec => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = Math.floor(sec % 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };

  // hearthis first (free seeking) when it is the same mix to the minute, so that the timings match; otherwise Mixcloud first
  const sameMix = (s, l) => !s.duration || !l.duration || Math.abs(l.duration / 60 - s.duration) <= 1;
  const sources = s => {
    const ht = s.links.filter(l => l.site === 'hearthis' && l.stream), mc = s.links.filter(l => l.site === 'Mixcloud');
    return ht.length && (!mc.length || sameMix(s, ht[0])) ? [...ht, ...mc] : [...mc, ...ht];
  };
  const playable = s => sources(s).length > 0;
  const hasTs = s => s.items.some(t => tsSec(t.ts) != null);
  const jumpable = (s, t) => playable(s) && tsSec(t.ts) != null && !(t.pos === 1 && tsSec(t.ts) === 0 && !s.items.some(x => tsSec(x.ts) > 0));

  // songs (and jingles) of a show with a start and an end, in playing order
  const cues = s => {
    if (s._cues) return s._cues;
    const l = s.items.map(t => ({ t, sec: tsSec(t.ts) })).filter(x => x.sec != null).sort((a, b) => a.sec - b.sec);
    l.forEach((x, i) => { x.end = l[i + 1] ? l[i + 1].sec : (s.duration || 0) * 60; });
    return (s._cues = l.some(x => x.sec > 0) ? l : []);
  };
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  // where the listener stopped in each show (kept on this device only, 40 shows at most)
  const Resume = {
    all: () => store.get('fabrock-pos', {}),
    get(s) { const x = this.all()[s.slug]; return x && x.p >= 60 && (!s.duration || x.p < s.duration * 60 - 90) ? x.p : 0; },
    save(s, p) {
      const a = this.all(); a[s.slug] = { p: Math.floor(p), t: Date.now() };
      Object.keys(a).sort((x, y) => a[y].t - a[x].t).slice(40).forEach(k => delete a[k]);
      store.set('fabrock-pos', a);
    },
    last() { const a = this.all(); const k = Object.keys(a).sort((x, y) => a[y].t - a[x].t).find(k => { const s = DB.showBySlug.get(k); return s && this.get(s); }); return k ? DB.showBySlug.get(k) : null; }
  };
  // Mixcloud lets free listeners seek 6 times forward and 6 times back per show and per rolling hour: count the ones made here
  const Quota = {
    MAX: 6, HOUR: 3600e3,
    list(s) { return (store.get('fabrock-mc', {})[s.slug] || []).filter(x => Date.now() - x.t < this.HOUR); },
    left(s, dir) { return Math.max(0, this.MAX - this.list(s).filter(x => x.d === dir).length); },
    add(s, dir) {
      const a = store.get('fabrock-mc', {});
      Object.keys(a).forEach(k => { a[k] = a[k].filter(x => Date.now() - x.t < this.HOUR); if (!a[k].length) delete a[k]; });
      (a[s.slug] = a[s.slug] || []).push({ t: Date.now(), d: dir }); store.set('fabrock-mc', a);
    },
    next(s, dir) { const l = this.list(s).filter(x => x.d === dir); return l.length ? Math.max(1, Math.ceil((l[0].t + this.HOUR - Date.now()) / 60e3)) : 0; }
  };

  const Player = (() => {
    const bar = document.getElementById('player');
    let show = null, src = null, widget = null, audio = null, apiPromise = null;
    let pos = 0, saved = 0, playing = false, target = null, seekTimer = null, run = 0;
    const wait = ms => new Promise(ok => setTimeout(ok, ms));
    const within = (p, ms) => Promise.race([p, wait(ms)]);
    const loadApi = () => apiPromise || (apiPromise = new Promise((ok, ko) => {
      const sc = document.createElement('script'); sc.src = 'https://widget.mixcloud.com/media/js/widgetApi.js'; sc.onload = ok; sc.onerror = () => { apiPromise = null; ko(); }; document.head.appendChild(sc);
    }));
    const feedOf = url => new URL(url).pathname;
    const icon = { prev: 'M6 5h2v14H6zM20 5v14L9 12z', next: 'M16 5h2v14h-2zM4 5v14l11-7z', play: 'M7 4v16l13-8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z' };
    const svg = n => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="${icon[n]}"/></svg>`;

    function chrome() {
      const srcs = sources(show), nav = cues(show).length > 0;
      bar.innerHTML = `
        <div class="wrap pl-inner">
          <div class="pl-ctl">
            ${nav ? `<button data-pl="prev" aria-label="Morceau précédent" title="Morceau précédent">${svg('prev')}</button>` : ''}
            <button data-pl="toggle" class="pl-main" aria-label="Lecture">${svg('play')}</button>
            ${nav ? `<button data-pl="next" aria-label="Morceau suivant" title="Morceau suivant">${svg('next')}</button>` : ''}
          </div>
          <div class="pl-meta">
            <div class="pl-song" id="pl-now"></div>
            <a class="pl-name" href="#/show/${show.slug}">${esc([epCode(show), shortName(show)].filter(Boolean).join(' '))}</a>
          </div>
          <div class="pl-slot" id="pl-slot"></div>
          <div class="pl-src" role="group" aria-label="Source">${srcs.map(l => `<button data-src="${esc(l.site)}" aria-pressed="${l === src}" class="${l === src ? 'on' : ''}">${esc(l.site)}</button>`).join('')}</div>
          <button class="pl-close" aria-label="Fermer le lecteur" title="Fermer">×</button>
        </div>
        <div class="wrap pl-msg" id="pl-msg" role="status"></div>`;
      bar.querySelector('.pl-close').onclick = close;
      bar.querySelector('[data-pl="toggle"]').onclick = toggle;
      if (nav) { bar.querySelector('[data-pl="prev"]').onclick = () => step(-1); bar.querySelector('[data-pl="next"]').onclick = () => step(1); }
      bar.querySelectorAll('[data-src]').forEach(b => b.onclick = () => open(show, pos, srcs.find(l => l.site === b.dataset.src)));
    }
    let info = '';
    function msg(t) { info = t || ''; const m = document.getElementById('pl-msg'); if (m) m.textContent = info || quotaText(); }
    function quotaText() {
      if (!show || !src || src.site !== 'Mixcloud' || !cues(show).length) return '';
      const f = Quota.left(show, 1), b = Quota.left(show, -1);
      if (f === Quota.MAX && b === Quota.MAX) return '';
      const part = (n, d, w) => n ? `${n} ${w}` : `aucun ${w} avant ${plural(Quota.next(show, d), 'minute')}`;
      return `Mixcloud limite les sauts de l'écoute gratuite. Il reste environ ${part(f, 1, 'en avant')} et ${part(b, -1, 'en arrière')} pour cette émission.`;
    }
    function state(on) {
      playing = on;
      const b = bar.querySelector('[data-pl="toggle"]');
      if (b) { b.innerHTML = svg(on ? 'pause' : 'play'); b.setAttribute('aria-label', on ? 'Pause' : 'Lecture'); }
      document.body.classList.toggle('is-playing', on);
      mainBtns();
      if (!on && show && pos) Resume.save(show, pos);
      if ('mediaSession' in navigator && audio) navigator.mediaSession.playbackState = on ? 'playing' : 'paused';
    }
    function stop() {
      if (show && pos) Resume.save(show, pos);
      run++; clearTimeout(seekTimer); target = null; jumping = false;
      if (audio) { const a = audio; audio = null; a.pause(); a.removeAttribute('src'); a.load(); }
      widget = null; state(false);
    }
    function close() { stop(); show = src = null; pos = 0; bar.hidden = true; bar.innerHTML = ''; document.body.classList.remove('has-player'); paint(); }

    // ---- current song: player bar and tracklist rows
    const at = p => { let i = -1; const l = show ? cues(show) : []; for (let k = 0; k < l.length; k++) if (l[k].sec <= p + .5) i = k; return i; };
    let lastCue = null;
    // the main button of the show being played follows the player: Pause / Reprendre
    function mainBtns() {
      if (show) document.querySelectorAll('#app [data-main]').forEach(b => { if (b.dataset.show === show.slug) b.textContent = playing ? 'Pause' : '▶ Reprendre'; });
    }
    function paint() {
      const l = show ? cues(show) : [], i = at(pos), q = l[i];
      const done = q && q.end > q.sec ? Math.min(1, Math.max(0, (pos - q.sec) / (q.end - q.sec))) : 0;
      document.querySelectorAll('#app [data-show][data-sec]').forEach(r => {
        const on = !!q && r.dataset.show === show.slug && +r.dataset.pos === q.t.pos;
        r.classList.toggle('now', on);
        if (on) { r.style.setProperty('--p', (done * 100).toFixed(1) + '%'); r.setAttribute('aria-current', 'true'); } else r.removeAttribute('aria-current');
      });
      const now = document.getElementById('pl-now');
      if (now && show) {
        const txt = q ? (q.t.artist ? `<b>${esc(q.t.title)}</b> ${esc(q.t.artist)}` : `<b>${esc(q.t.title)}</b>`) : '<b>En lecture</b>';
        if (now._h !== txt) { now._h = txt; now.innerHTML = txt; }
      }
      if (audio && 'mediaSession' in navigator && window.MediaMetadata && lastCue !== (q || show)) {
        lastCue = q || show;
        navigator.mediaSession.metadata = new MediaMetadata({ title: q ? q.t.title : shortName(show), artist: q ? q.t.artist : 'La fabrock', album: show.name, artwork: show.cover ? [{ src: show.cover }] : [] });
      }
    }
    function track(p) {
      if (!show || target != null) return; // a jump is on its way: keep showing where we are going
      pos = p; paint();
      if (Date.now() - saved > 5000 && p > 0) { saved = Date.now(); Resume.save(show, p); }
    }

    async function open(s, sec = 0, pick) {
      const srcs = sources(s);
      if (!srcs.length) return;
      const same = show && show.id === s.id, want = pick || (same && src) || srcs[0];
      if (same && want === src && (audio || widget)) return seek(sec);
      Video.close(); stop();
      show = s; src = want; pos = sec; lastCue = null; const me = run;
      bar.hidden = false; document.body.classList.add('has-player');
      chrome(); paint(); msg('');
      const slot = document.getElementById('pl-slot');
      if (src.site === 'hearthis') {
        const a = audio = new Audio(); a.controls = true; a.preload = 'auto'; a.src = src.stream;
        slot.appendChild(a);
        if (sec) { target = sec; a.addEventListener('loadedmetadata', () => { a.currentTime = sec; }, { once: true }); a.addEventListener('seeked', () => { target = null; }, { once: true }); }
        a.addEventListener('timeupdate', () => { if (a === audio) track(a.currentTime); });
        a.addEventListener('play', () => { if (a === audio) state(true); });
        a.addEventListener('pause', () => { if (a === audio) state(false); });
        a.addEventListener('error', () => {
          if (a !== audio) return;
          const mc = sources(show).find(l => l.site === 'Mixcloud');
          if (mc) open(show, sec || pos, mc); else msg('hearthis ne répond pas. Réessayez dans un moment.');
        });
        a.play().catch(() => { if (a === audio) msg('Appuyez sur lecture pour démarrer.'); });
        if (!sameMix(show, src) && show.links.some(l => l.site === 'Mixcloud')) msg('Cette version hearthis n\'a pas la même durée : les morceaux peuvent être décalés.');
        if ('mediaSession' in navigator) for (const [k, f] of [['previoustrack', () => step(-1)], ['nexttrack', () => step(1)]]) try { navigator.mediaSession.setActionHandler(k, cues(show).length ? f : null); } catch (e) {}
        return;
      }
      const ifr = document.createElement('iframe');
      ifr.title = 'Lecteur Mixcloud'; ifr.allow = 'autoplay; encrypted-media'; ifr.height = 60; ifr.width = '100%'; ifr.frameBorder = 0;
      ifr.src = `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&mini=1&autoplay=1&feed=${encodeURIComponent(feedOf(src.url))}`;
      slot.appendChild(ifr);
      if (sec) target = sec;
      msg('Chargement de Mixcloud…');
      try {
        await loadApi();
        const w = window.Mixcloud.PlayerWidget(ifr);
        await w.ready;
        if (me !== run) return;
        widget = w;
        w.events.progress.on(p => { if (me === run) track(p); });
        w.events.play.on(() => { if (me !== run) return; state(true); if (target != null && !jumping) jump(me); });
        w.events.pause.on(() => { if (me === run) state(false); });
        w.play();
        if (target != null) await jump(me); else msg('');
      } catch (e) { if (me === run) { target = null; msg('Le lecteur Mixcloud n\'a pas pu se charger. Utilisez plutôt le lien « Mixcloud » de la page.'); } }
    }

    function seek(sec) {
      if (audio) {
        const a = audio, go = () => { a.currentTime = sec; };
        pos = sec; paint();
        if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true });
        a.play().catch(() => msg('Appuyez sur lecture pour démarrer.'));
        return;
      }
      if (!show) return;
      target = pos = sec; paint();
      // several quick clicks (next, next, next) end up as one single jump
      clearTimeout(seekTimer);
      if (widget) { const me = run; seekTimer = setTimeout(() => jump(me), 500); }
    }
    let jumping = false;
    // one click = one request to Mixcloud; a second one is sent only if the first was turned down while the show was starting
    async function jump(me) {
      const w = widget, sec = target;
      if (!w || sec == null || me !== run || jumping) return;
      jumping = true;
      try {
        msg('Saut à ' + fmtTs(sec) + '…');
        if (await within(w.getIsPaused(), 1500) !== false) w.play();
        // a jump asked before playback has really started is lost: wait for the first seconds
        let on = false;
        for (let i = 0; i < 24 && !on; i++) {
          if (me !== run || target !== sec) return;
          on = await within(w.getIsPaused(), 1500) === false && await within(w.getPosition(), 1500) > 0;
          if (!on) await wait(400);
        }
        if (!on) return msg('Appuyez sur lecture dans le lecteur Mixcloud pour démarrer.'); // the jump is made as soon as it plays
        const start = await within(w.getPosition(), 1500) || 0, dir = sec >= start ? 1 : -1;
        let ok = false;
        for (let n = 0; n < 2 && !ok; n++) {
          if (me !== run || target !== sec) return;
          const res = await within(w.seek(sec), 4000);
          for (let i = 0; i < 8 && !ok; i++) { await wait(400); const p = await within(w.getPosition(), 1500); ok = p != null && p >= sec - 3 && p < sec + 15; }
          if (res !== false) break;
          if (!Quota.left(show, dir)) break;
          await wait(1200);
        }
        if (me !== run || target !== sec) return;
        target = null;
        if (ok) { Quota.add(show, dir); pos = sec; paint(); return msg(''); }
        pos = await within(w.getPosition(), 1500) || start; paint();
        const ht = sources(show).find(l => l.site === 'hearthis');
        if (ht) return open(show, sec, ht);
        const m = Quota.next(show, dir);
        msg(`Mixcloud a refusé ce saut : l'écoute gratuite est limitée à ${Quota.MAX} sauts ${dir > 0 ? 'en avant' : 'en arrière'} par heure et par émission.${m ? ` Réessayez dans ${plural(m, 'minute')}.` : ''} La lecture continue.`);
      } catch (e) { if (me === run) { target = null; msg('Impossible d\'aller à ce moment.'); } }
      finally { jumping = false; if (me === run && target != null && target !== sec) jump(me); } // another song was picked meanwhile
    }
    function step(d) {
      const l = cues(show || { items: [] }), i = at(pos);
      if (!l.length) return;
      if (d > 0) { if (l[i + 1]) seek(l[i + 1].sec); return; }
      // previous: back to the start of the song, or to the one before when it has just begun
      const k = i > 0 && pos - l[i].sec < 5 ? i - 1 : Math.max(0, i);
      seek(l[k].sec);
    }
    function toggle() {
      if (audio) return audio.paused ? audio.play().catch(() => {}) : audio.pause();
      if (widget) widget.togglePlay();
    }
    addEventListener('pagehide', () => { if (show && pos) Resume.save(show, pos); });
    return { open, seek, close, step, toggle, markShow: () => { paint(); mainBtns(); }, isOn: s => !!show && show.id === s.id, get playing() { return playing; } };
  })();
  // ---------- video of a show, opened in its page ----------
  // The video is a mix of its own (other length, other timings than Mixcloud): it comes with the timings of its description.
  const ytId = s => { const l = s.links.find(l => l.site === 'YouTube'); return l ? (/(?:v=|youtu\.be\/)([\w-]{11})/.exec(l.url) || [])[1] || '' : ''; };
  let ytData = null;
  const ytLoad = () => ytData || (ytData = fetch('data/youtube.json', { cache: 'no-cache' }).then(r => r.json()).catch(() => { ytData = null; return {}; }));
  const Video = (() => {
    let el = null, player = null, timer = null, run = 0, api = null, list = [];
    const loadApi = () => api || (api = new Promise((ok, ko) => {
      if (window.YT && window.YT.Player) return ok();
      window.onYouTubeIframeAPIReady = ok;
      const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api'; sc.onerror = () => { api = null; ko(); }; document.head.appendChild(sc);
    }));
    const src = (id, sec) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}${sec ? '&start=' + sec : ''}`;
    function paint(p) {
      let i = -1; list.forEach((c, k) => { if (c[0] <= p + .5) i = k; });
      el.querySelectorAll('[data-v]').forEach((li, k) => {
        const on = k === i; li.classList.toggle('now', on);
        if (!on) return li.removeAttribute('aria-current');
        const end = list[k + 1] ? list[k + 1][0] : (player && player.getDuration && player.getDuration()) || p;
        li.setAttribute('aria-current', 'true'); li.style.setProperty('--p', (Math.min(1, Math.max(0, (p - list[k][0]) / Math.max(1, end - list[k][0]))) * 100).toFixed(1) + '%');
      });
    }
    async function open(s) {
      const id = ytId(s), host = document.getElementById('video-slot');
      if (!id || !host) return;
      Player.close(); close(); const me = ++run;
      const chapters = ((await ytLoad()).chapters || {})[s.slug] || [];
      if (me !== run || !host.isConnected) return;
      el = host; list = chapters;
      let n = 0;
      el.innerHTML = `<div class="stage vid ${list.length ? '' : 'solo'}">
        <div class="vid-l"><div class="frame"><iframe src="${src(id)}" title="Vidéo de l'émission ${esc(shortName(s))}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
          <div class="vid-bar"><button class="btn ghost" data-vclose>Fermer la vidéo</button><a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Voir sur YouTube ↗</a></div></div>
        ${list.length ? `<ol class="tl vid-tl" aria-label="Morceaux de la vidéo">${list.map(([sec, label]) => {
          const k = label.indexOf(' - '), who = k > 0 ? label.slice(0, k).trim() : '', what = k > 0 ? label.slice(k + 3).trim() : label, jingle = !who || /^(unknown|autopromo)/i.test(who);
          return `<li class="${jingle ? 'seg' : ''}" data-v="${sec}"><button class="tl-go" aria-label="Aller à ${esc(what)}, ${fmtTs(sec)}"><span class="tl-n">${jingle ? '' : ++n}</span><span class="tl-b"><span class="tt">${esc(what.replace(/_/g, ' '))}</span>${jingle ? '' : `<span class="ta">${esc(who)}</span>`}</span><span class="tl-t">${fmtTs(sec)}</span></button></li>`;
        }).join('')}</ol>` : ''}</div>`;
      app.classList.toggle('has-vlist', list.length > 0); app.classList.add('has-video');
      const th = document.querySelector('.top').offsetHeight; el.style.setProperty('--top-h', th + 'px'); el.style.scrollMarginTop = th + 'px';
      el.scrollIntoView({ block: 'start' });
      if (!list.length) return;
      try {
        await loadApi();
        if (me !== run) return;
        const pl = new window.YT.Player(el.querySelector('iframe'), { events: { onReady: () => {
          if (me !== run) return;
          player = pl; timer = setInterval(() => { if (el && el.isConnected) paint(pl.getCurrentTime() || 0); else close(); }, 1000);
        } } });
      } catch (e) { /* no API: a song reloads the video at the right moment */ }
    }
    function seek(sec) {
      if (player) { player.seekTo(sec, true); player.playVideo(); } else el.querySelector('iframe').src = src(ytId(DB.showBySlug.get(el.dataset.slug)), sec);
      paint(sec);
    }
    function close() {
      run++; clearInterval(timer); timer = null; player = null; list = [];
      if (el) el.innerHTML = '';
      el = null; app.classList.remove('has-video', 'has-vlist');
    }
    document.addEventListener('click', e => {
      const o = e.target.closest('[data-video]'), v = e.target.closest('[data-v]');
      if (o) return void open(DB.showBySlug.get(o.dataset.video));
      if (v && el) return seek(+v.dataset.v);
      if (e.target.closest('[data-vclose]')) { close(); const b = document.querySelector('[data-video]'); if (b) b.focus(); }
    });
    return { open, close };
  })();
  // any element with data-play (seconds) and data-show (slug) starts the show there; clicking the song being played pauses it
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-play]');
    if (!b || e.target.closest('a')) return;
    const s = DB && DB.showBySlug.get(b.dataset.show); if (!s) return;
    e.preventDefault();
    if ((b.classList.contains('now') || 'main' in b.dataset) && Player.isOn(s)) return Player.toggle();
    Player.open(s, +b.dataset.play || 0);
  });
  // main buttons: resume, or start
  function listenBtns(s) {
    const p = Resume.get(s);
    return p ? `<button class="btn" data-main data-show="${s.slug}" data-play="${p}">▶ Reprendre à ${fmtTs(p)}</button><button class="btn ghost" data-show="${s.slug}" data-play="0">Depuis le début</button>`
      : `<button class="btn" data-main data-show="${s.slug}" data-play="0">▶ Écouter l'émission</button>`;
  }
  const outLinks = s => [...s.links.filter(l => l.site !== 'YouTube' || !ytId(s)).map(l => [l.url, l.site === 'Playlist YouTube' ? 'Morceaux sur YouTube' : l.site]), ...(s.spotify ? [[s.spotify, 'Spotify']] : [])];
  const elsewhere = s => { const l = outLinks(s); return l.length ? `<div class="elsewhere">${playable(s) ? 'Aussi sur' : 'À écouter sur'} ${l.map(([u, n]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join(' ')}</div>` : ''; };
  // tracklist: the whole row plays the song
  function trackTable(s) {
    let n = 0;
    return `<ol class="tl">${s.items.map(t => {
      const sec = tsSec(t.ts), go = jumpable(s, t), song = t.type === 'track';
      const body = `<span class="tl-n">${song ? ++n : ''}</span><span class="tl-b"><span class="tt">${esc(t.title)}</span>${t.artist ? `<span class="ta">${esc(t.artist)}</span>` : ''}</span><span class="tl-t">${esc(t.ts || '')}</span>`;
      const inner = go ? `<button class="tl-go" aria-label="Écouter ${esc(t.title)}${t.artist ? ' de ' + esc(t.artist) : ''}, à ${esc(t.ts)}">${body}</button>`
        : song ? `<a class="tl-go" href="#/song/${encodeURIComponent(t.key)}">${body}</a>` : `<div class="tl-go">${body}</div>`;
      const side = song ? `${reuseBtn(t, s)}${t.song.count > 1 ? `<a class="badge hot" href="#/song/${encodeURIComponent(t.key)}" title="${t.counted ? 'Voir les autres passages' : 'Déjà compté dans l\'émission originale'}">${t.song.count}×</a>` : go ? `<a class="tl-i" href="#/song/${encodeURIComponent(t.key)}" aria-label="Fiche de ${esc(t.title)}" title="Fiche du titre">›</a>` : ''}` : '';
      return `<li class="${song ? '' : 'seg'}" data-show="${s.slug}" data-pos="${t.pos}" data-sec="${sec ?? ''}"${go ? ` data-play="${sec}"` : ''}>${inner}<span class="tl-s">${side}</span></li>`;
    }).join('')}</ol>`;
  }

  // ---------- views ----------

  function songRow(g, q) {
    const dates = g.plays.map(p => p.show.day).sort();
    const span = dates.length > 1 ? `${fmtDate(dates[0])} → ${fmtDate(dates[dates.length - 1])}` : fmtDate(dates[0]);
    return `<li><a class="row song-row" href="#/song/${encodeURIComponent(g.key)}">
      <div><div><span class="t">${hl(g.title, q)}</span> <span class="a">· ${hl(g.artist || 'Artiste inconnu', q)}</span></div>
      <div class="meta">${span}</div></div>
      <span class="badge ${g.count > 1 ? 'hot' : ''}" title="Nombre de passages">${g.count}×</span></a></li>`;
  }


  function viewSong(key) {
    const g = DB.songs.get(key);
    if (!g) return notFound('Ce titre n\'est pas dans les archives.');
    const plays = [...g.plays].sort((a, b) => b.show.date.localeCompare(a.show.date));
    const ak = akey(g.artist);
    app.innerHTML = `
      <a class="back" href="javascript:history.back()">← Retour</a>
      <div class="detail-head nocover"><div>
        <div class="eyebrow">Titre</div>
        <h1>${esc(g.title)}</h1>
        <div class="facts">
          ${g.artist ? `<a href="#/artist/${encodeURIComponent(ak)}">${esc(g.artist)}</a>` : '<span>Artiste inconnu</span>'}
          <span>Passé ${plural(g.count, 'fois', 'fois')}</span>
          <span>Première fois : ${fmtDate(plays[plays.length - 1].show.day)}</span>
          <span>Dernière fois : ${fmtDate(plays[0].show.day)}</span>
        </div>${reuseBtn(g, plays[0].show, true) ? `<div class="btns">${reuseBtn(g, plays[0].show, true)}</div>` : ''}</div></div>
      ${relatedSongsBlock(g)}
      <div class="sec-head"><h2>Tous les passages</h2><span class="count">avec ce qui passait avant et après</span></div>
      <div class="list">${plays.map(p => `
        <div class="play">
          <div class="d">${fmtDate(p.show.day)}</div>
          <div class="n">
            <a href="#/show/${p.show.slug}">${esc(p.show.name)}</a>
            <div class="small">Morceau ${p.show.items.filter(x => x.type === 'track').indexOf(p) + 1} sur ${p.show.nTracks}${p.ts ? ` · à ${jumpable(p.show, p) ? `<a href="#/show/${p.show.slug}?t=${tsSec(p.ts)}">▶ ${esc(p.ts)}</a>` : esc(p.ts)}` : ''}${p.counted ? '' : (p.show.version_of ? ' · version alternative, déjà comptée dans l\'émission originale' : ' · doublon Music Only (non compté)')}${p.artist !== g.artist || p.title !== g.title ? ` · listé comme « ${esc(label(p))} »` : ''}</div>
            <div class="ctx">
              <span>Avant</span>${p.prev ? `<a href="#/song/${encodeURIComponent(p.prev.key)}">${esc(label(p.prev))}</a>` : '<em class="small">Premier morceau</em>'}
              <span>Après</span>${p.next ? `<a href="#/song/${encodeURIComponent(p.next.key)}">${esc(label(p.next))}</a>` : '<em class="small">Dernier morceau</em>'}
            </div>
          </div>
          ${p.show.links.length ? `<div class="listen-col">${p.show.links.map(l => `<a class="listen" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.site)} ↗</a>`).join('')}</div>` : '<span></span>'}
        </div>`).join('')}</div>`;
    scrollTo(0, 0);
  }


  function viewShow(slug, params, opts) {
    const s = DB.showBySlug.get(slug);
    if (!s) return notFound('Cette émission n\'est pas dans les archives.');
    const idx = DB.shows.indexOf(s);
    const prev = DB.shows[idx - 1], next = DB.shows[idx + 1];
    app.innerHTML = `
      ${opts?.back ?? '<a class="back" href="#/shows">← Toutes les émissions</a>'}
      <div class="detail-head ${s.cover ? '' : 'nocover'}">
        ${s.cover ? `<img class="cover" src="${esc(s.cover)}" alt="" width="160" height="160" loading="lazy" onerror="this.remove();this.parentElement&&this.parentElement.classList.add('nocover')">` : ''}
        <div>
          <div class="eyebrow">${s.season ? `${s.category === 'Season episode' ? '' : esc(cat(s.category)) + ' · '}Saison ${s.season}, épisode ${s.episode}` : esc(cat(s.category))}</div>
          <h1>${esc(shortName(s))}</h1>
          <div class="facts">
            <span>${s.aired ? `Diffusée le ${fmtDate(s.aired)} · en ligne le ${fmtDate(s.date)}` : `En ligne le ${fmtDate(s.date)}`}</span>
            ${s.duration ? `<span>${s.duration} min</span>` : ''}
            <span>${plural(s.nTracks, 'morceau', 'morceaux')}</span>
          </div>
          ${playable(s) || ytId(s) ? `<div class="btns">${playable(s) ? `<span class="listen-here">${listenBtns(s)}</span>` : ''}${ytId(s) ? `<button class="btn ghost vid-btn" data-video="${s.slug}">Voir la vidéo</button>` : ''}</div>` : ''}
          ${elsewhere(s)}
        </div>
      </div>
      <div id="video-slot" data-slug="${s.slug}"></div>
      ${versionBlock(s)}
      <div class="sec-head show-tl"><h2>Tracklist</h2><span class="count">${!s.items.length ? '' : !playable(s) ? '' : cues(s).length ? 'Cliquez sur un morceau pour l\'écouter' : 'Pas de minutage : impossible d\'aller directement à un morceau'}</span></div>
      ${s.items.length ? trackTable(s) : `<div class="empty"><b>Pas de tracklist</b>${s.version_of ? 'Cette version n\'a pas de tracklist propre. Voir l\'émission originale plus haut.' : 'La liste des morceaux de cette émission n\'est pas disponible.'}</div>`}
      ${s.description ? `<details class="about"><summary>À propos de cette émission</summary><div class="desc">${linkify(s.description)}</div></details>` : ''}
      ${s.tags.length ? `<div class="tags">${s.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="facts more-facts">
        ${s.plays != null ? `<span>${s.plays.toLocaleString('fr')} écoutes${s.account === 'hearthis' ? ' sur hearthis' : ' sur Mixcloud'}${s.favorites != null ? `, ${plural(s.favorites, 'favori')}` : ''}</span>` : ''}
        ${s.links.filter(l => l.site === 'hearthis' && s.account !== 'hearthis').map(l => `<span>${(l.plays || 0).toLocaleString('fr')} écoutes sur hearthis</span>`).join('')}
        <span>Source de la tracklist : ${esc(srcLabel(s.source))}</span>
        <a class="share-link" href="show/${esc(s.slug)}/" title="Page avec la pochette et la tracklist, à partager sur les réseaux">Page à partager ↗</a>
      </div>
      ${commentsBlock(s)}
      ${isOwner() ? spotifyKit(s) : ''}
      ${episodeNav(s)}
      <div class="sec-head">
        ${prev ? `<a class="back" href="#/show/${prev.slug}">← ${esc(shortName(prev).slice(0, 48))}</a>` : '<span></span>'}
        ${next ? `<a class="back" href="#/show/${next.slug}">${esc(shortName(next).slice(0, 48))} →</a>` : ''}
      </div>`;
    bindKit(s);
    Player.markShow();
    const tp = params && params.get('t'); const t0 = tp && /^\d+$/.test(tp) ? +tp : tsSec(tp || '');
    if (t0 != null && playable(s)) {
      const row = [...app.querySelectorAll('.tl [data-sec]')].find(r => r.dataset.sec === String(t0));
      if (row) { row.classList.add('cued'); setTimeout(() => row.scrollIntoView({ block: 'center' }), 50); }
      const lh = app.querySelector('.listen-here');
      if (lh) lh.innerHTML = `<button class="btn" data-show="${s.slug}" data-play="${t0}">▶ Écouter à partir de ${fmtTs(t0)}</button><button class="btn ghost" data-show="${s.slug}" data-play="0">Depuis le début</button>`;
    } else scrollTo(0, 0);
    if (params && params.get('video') === '1') Video.open(s);
  }

  const linkify = t => esc(t).replace(/https:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https:\/\/(www\.)?/, '').replace(/[?].*$/, '').slice(0, 42)}</a>`);

  // ---------- Spotify playlist kit: everything needed to build an episode playlist by hand ----------
  const SITE = 'https://lafabrock.github.io/lafabrock/';
  // ---------- « À réutiliser »: songs marked for a future show (GitHub issues -> data/reuse.json) ----------
  let REUSE = { items: [] };
  const REPO_URL = 'https://github.com/lafabrock/lafabrock';
  const isOwner = () => { try { return localStorage.getItem('fabrock-moi') === '1'; } catch (e) { return false; } };
  const reuseItem = key => REUSE.items.find(x => x.key === key);
  const pendingKeys = () => { try { return JSON.parse(sessionStorage.getItem('fabrock-pending') || '[]'); } catch (e) { return []; } };
  function reuseIssueUrl(t, s) {
    const d = { key: t.key, artist: t.artist, title: t.title, show: s ? s.slug : '' };
    const body = `<!-- reuse ${JSON.stringify(d)} -->\n**${t.artist ? t.artist + ' — ' : ''}${t.title}**\n${s ? `Repéré dans : ${s.name}\n${SITE}show/${s.slug}/` : ''}\n\nNote (facultatif, à écrire sous cette ligne) :\n`;
    return `${REPO_URL}/issues/new?labels=${encodeURIComponent('à réutiliser')}&title=${encodeURIComponent('À réutiliser : ' + (t.artist ? t.artist + ' — ' : '') + t.title)}&body=${encodeURIComponent(body)}`;
  }
  // the « + » button, shown only on the owner's devices
  function reuseBtn(t, s, big) {
    if (!isOwner() || !t.key) return '';
    const it = reuseItem(t.key);
    if (it) return `<a class="rbtn on ${big ? 'big' : ''}" href="#/upcoming?view=reuse" title="Déjà dans « À réutiliser »">✓${big ? ' À réutiliser' : ''}</a>`;
    if (pendingKeys().includes(t.key)) return `<span class="rbtn wait ${big ? 'big' : ''}" title="Ajout en cours (1 à 2 minutes)">⏳${big ? ' Ajout en cours' : ''}</span>`;
    return `<a class="rbtn ${big ? 'big' : ''}" href="${esc(reuseIssueUrl(t, s))}" target="_blank" rel="noopener" data-rkey="${esc(t.key)}" title="Ajouter à « À réutiliser » (ouvre GitHub, puis « Submit new issue »)">+${big ? ' À réutiliser' : ''}</a>`;
  }
  // after a click, show the button as pending until the list is updated
  addEventListener('click', e => {
    const a = e.target.closest('a[data-rkey]'); if (!a) return;
    const p = pendingKeys(); p.push(a.dataset.rkey);
    try { sessionStorage.setItem('fabrock-pending', JSON.stringify(p)); } catch (x) {}
    const big = a.classList.contains('big');
    setTimeout(() => { a.outerHTML = `<span class="rbtn wait ${big ? 'big' : ''}" title="Ajout en cours (1 à 2 minutes)">⏳${big ? ' Ajout en cours' : ''}</span>`; }, 0);
  });
  function reuseList() {
    const items = REUSE.items;
    if (!items.length) return `<div class="empty"><b>La liste est vide</b>${isOwner() ? 'En écoutant une émission, cliquez sur « + » à côté d\'un morceau pour l\'ajouter ici.' : 'Aucun morceau pour l\'instant.'}</div>`;
    return `<ul class="list">${items.map(x => {
      const g = x.key && DB.songs.get(x.key), s = x.show && DB.showBySlug.get(x.show);
      const name = `<span class="t">${esc(x.title)}</span> <span class="a">· ${esc(x.artist || 'Artiste inconnu')}</span>`;
      return `<li><div class="row reuse-row">
        <div><div>${g ? `<a href="#/song/${encodeURIComponent(g.key)}">${name}</a>` : name}</div>
          <div class="meta">${s ? `repéré dans <a href="#/show/${s.slug}">${esc(epCode(s) || shortName(s))}</a> · ` : ''}ajouté le ${fmtDate(x.date)}${g ? ` · passé ${plural(g.count, 'fois', 'fois')}` : ''}</div>
          ${x.note ? `<div class="reuse-note">${esc(x.note)}</div>` : ''}</div>
        ${isOwner() ? `<a class="small" href="${esc(x.url)}" target="_blank" rel="noopener" title="Fermer l'issue sur GitHub pour retirer ce morceau">Retirer ↗</a>` : '<span></span>'}
      </div></li>`;
    }).join('')}</ul>`;
  }
  const kitData = s => {
    const code = s.season != null && s.episode != null ? `S${String(s.season).padStart(2, '0')}E${String(s.episode).padStart(2, '0')}` : '';
    const page = SITE + 'show/' + s.slug + '/';
    const mc = (s.links.find(l => l.site === 'Mixcloud') || s.links[0] || {}).url || '';
    const desc = `La fabrock${code ? ' ' + code : ''} sur Radio 666.${mc ? ' Le mix complet : ' + mc : ''} Tracklist : ${page}`.slice(0, 300);
    return {
      name: s.name.slice(0, 100),
      tracks: s.items.filter(t => t.type === 'track').map(t => `${t.artist} - ${t.title}`).join('\n'),
      desc, page,
      cover: s.cover ? s.cover.replace(/\/unsafe\/\d+x\d+\//, '/unsafe/1000x1000/') : '',
    };
  };
  function spotifyKit(s) {
    if (!s.nTracks) return '';
    const k = kitData(s);
    const box = (id, label, text, rows) => `<div class="kit-step"><div class="kit-head"><b>${label}</b><button class="btn ghost kit-btn" data-kcopy="${id}">Copier</button></div>
      <textarea id="kit-${id}" rows="${rows}" readonly>${esc(text)}</textarea></div>`;
    return `<details class="kit"><summary>Kit playlist Spotify${s.spotify ? ' <span class="small">· playlist déjà liée</span>' : ''}</summary>
      <p class="small">Pour TuneMyMusic (import de texte) et « Modifier les informations » de la playlist dans Spotify.</p>
      <div class="kit-step"><div class="kit-head"><b>1. Tracklist (${s.nTracks} titres)</b><span><button class="btn ghost kit-btn" data-kcopy="tracks">Copier</button><button class="btn ghost kit-btn" data-ktxt>Télécharger le .txt</button></span></div>
        <textarea id="kit-tracks" rows="6" readonly>${esc(k.tracks)}</textarea></div>
      ${box('name', '2. Nom de la playlist', k.name, 2)}
      <div class="kit-step"><div class="kit-head"><b>3. Pochette</b>${k.cover ? '<button class="btn ghost kit-btn" data-kcover>Télécharger le PNG</button>' : '<span class="small">Pas de pochette pour cette émission</span>'}</div>
        ${k.cover ? `<img class="kit-cover" src="${esc(k.cover)}" alt="" loading="lazy">` : ''}</div>
      ${box('desc', '4. Description de la playlist', k.desc, 3)}
      <div class="kit-step"><div class="kit-head"><b>5. Ligne pour la description Mixcloud</b><button class="btn ghost kit-btn" data-kcopy="mc">Copier</button></div>
        <input id="kit-url" type="url" placeholder="Collez ici le lien de la playlist Spotify" value="${esc(s.spotify)}">
        <textarea id="kit-mc" rows="2" readonly></textarea></div>
    </details>`;
  }
  function bindKit(s) {
    const kit = app.querySelector('.kit');
    if (!kit) return;
    const k = kitData(s), $ = id => kit.querySelector('#kit-' + id);
    const flash = (b, txt) => { const o = b.textContent; b.textContent = txt; setTimeout(() => b.textContent = o, 1500); };
    const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    const fileBase = (s.season != null && s.episode != null ? `La fabrock s${String(s.season).padStart(2, '0')}e${String(s.episode).padStart(2, '0')}` : s.name).replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const mcLine = () => {
      const m = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/([A-Za-z0-9]{22})/.exec($('url').value);
      $('mc').value = m ? 'Spautifaille : https://open.spotify.com/playlist/' + m[1] : '';
    };
    $('url').addEventListener('input', mcLine); mcLine();
    kit.querySelectorAll('[data-kcopy]').forEach(b => b.addEventListener('click', async () => {
      const ta = $(b.dataset.kcopy);
      if (!ta.value) return flash(b, 'Collez d\'abord le lien');
      try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand('copy'); }
      flash(b, 'Copié ✓');
    }));
    kit.querySelector('[data-ktxt]').addEventListener('click', () => save(new Blob([k.tracks + '\n'], { type: 'text/plain;charset=utf-8' }), fileBase + '.txt'));
    kit.querySelector('[data-kcover]')?.addEventListener('click', async e => {
      const b = e.currentTarget;
      try {
        const img = await new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = ko; i.src = k.cover + (k.cover.includes('?') ? '&' : '?') + 'kit=1'; });
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        const blob = await new Promise((ok, ko) => c.toBlob(x => x ? ok(x) : ko(), 'image/png'));
        save(blob, fileBase + '.png'); flash(b, 'Téléchargé ✓');
      } catch {
        // Mixcloud refused the conversion: open the full-size image so it can be saved by hand (Spotify also takes JPEG)
        window.open(k.cover, '_blank', 'noopener'); flash(b, 'Ouvert dans un nouvel onglet');
      }
    });
  }

  function platformTag(s) {
    if (s.platform === 'alternate') return '<span class="ptag alt">Version alt.</span>';
    if (s.platform === 'hearthis') return '<span class="ptag ht">seulement hearthis</span>';
    return s.links.some(l => l.site === 'hearthis') ? '<span class="ptag">+ hearthis</span>' : '';
  }
  function versionBlock(s) {
    const orig = (s.version_of || []).map(id => DB.showById.get(id)).filter(Boolean);
    const alts = (s.versions || []).map(id => DB.showById.get(id)).filter(Boolean);
    if (!orig.length && !alts.length) return '';
    let h = '<div class="version">';
    if (orig.length) h += `<div><b>Version alternative.</b> ${esc(s.version_note || '')}</div><div class="small">Original : ${orig.map(o => `<a href="#/show/${o.slug}">${esc(o.name)}</a>`).join(' + ')}. Les titres déjà présents dans l'original ne sont pas comptés deux fois.</div>`;
    if (alts.length) h += `<div><b>Autre${alts.length > 1 ? 's' : ''} version${alts.length > 1 ? 's' : ''} sur hearthis :</b> ${alts.map(o => `<a href="#/show/${o.slug}">${esc(o.name)}</a> <span class="small">(${esc(o.version_note || '')})</span>`).join(' · ')}</div>`;
    return h + '</div>';
  }
  function commentsBlock(s) {
    const cs = s.links.flatMap(l => (l.comments || []).map(c => ({ ...c, site: l.site })));
    if (!cs.length) return '';
    return `<div class="sec-head"><h2>Commentaires sur hearthis</h2><span class="count">${cs.length}</span></div><ul class="comments">${cs.map(c => `<li><b>${esc(c.user)}</b> ${esc(c.text)}</li>`).join('')}</ul>`;
  }


  // ---------- home ----------
  const latestFirst = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;
  function shortName(s) {
    // "La fabrock | s14e03 | Live | Mogwai, ..." -> title part and guests
    const isDate = x => /^(live\s*)?\d{8}$/i.test(x) || /^\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}$/.test(x) || /^\d{1,2}(st|nd|rd|th|h)?\s+(of\s+)?[a-zéû]+\s+\d{4}$/i.test(x) || /^\d{1,2}(st|nd|rd|th)?\s+(of\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)$/i.test(x);
    const parts = s.name.split('|').map(x => x.trim()).filter(x => x && !/^la fabrock$/i.test(x) && !/^s\d+\s*e\d+$/i.test(x) && !/^0\d{3}$/.test(x) && !isDate(x));
    return parts.join(' · ') || s.name;
  }
  function epCode(s) { return s.season ? `S${String(s.season).padStart(2, '0')}E${String(s.episode).padStart(2, '0')}` : ''; }
  function showCard(s) {
    return `<a class="card" href="#/show/${s.slug}">
      ${s.cover ? `<img src="${esc(s.cover)}" alt="" loading="lazy" width="300" height="300" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph'}))">` : '<div class="ph"></div>'}
      <div class="card-b">
        <div class="eyebrow">${epCode(s) || esc(cat(s.category))}</div>
        <div class="card-t">${esc(shortName(s))}</div>
        <div class="small">${fmtDate(s.day)} · ${plural(s.nTracks, 'morceau', 'morceaux')}</div>
        <div class="card-p">${s.links.map(l => `<span class="ptag ${l.site === 'hearthis' ? 'ht' : ''}">${esc(l.site)}</span>`).join('')}${s.spotify ? '<span class="ptag">Spotify</span>' : ''}</div>
      </div></a>`;
  }
  function viewHome() {
    const main = DB.shows.filter(s => !s.version_of && s.counted).sort(latestFirst);
    const latest = main[0];
    const recent = main.slice(1, 13), resume = Resume.last();
    const tl = latest.items.filter(t => t.type === 'track');
    const desc = (latest.description || '').split('\n').filter(Boolean).slice(0, 8).join('\n');
    const seasonsList = [...DB.seasons.values()].sort((a, b) => b.n - a.n);
    app.innerHTML = `
      <section class="feature">
        <div class="feature-art">${latest.cover ? `<img src="${esc(latest.cover)}" alt="" width="300" height="300" onerror="this.remove()">` : ''}</div>
        <div class="feature-body">
          <div class="eyebrow">Dernière émission · ${fmtDate(latest.day)}</div>
          <h1>${esc(shortName(latest))}</h1>
          <div class="facts">${latest.season ? `<a href="#/season/${latest.season}">Saison ${latest.season}, épisode ${latest.episode}</a>` : `<span>${esc(cat(latest.category))}</span>`}${latest.duration ? `<span>${latest.duration} min</span>` : ''}<span>${plural(latest.nTracks, 'morceau', 'morceaux')}</span></div>
          ${playable(latest) ? `<div class="btns listen-here">${listenBtns(latest)}<a class="btn ghost" href="#/show/${latest.slug}">Toute la tracklist</a>${ytId(latest) ? `<a class="btn ghost" href="#/show/${latest.slug}?video=1">Voir la vidéo</a>` : ''}</div>` : `<div class="btns"><a class="btn" href="#/show/${latest.slug}">Voir la tracklist</a></div>`}
          ${elsewhere(latest)}
          ${desc ? `<div class="feature-desc">${esc(desc)}</div>` : ''}
        </div>
        ${tl.length ? `<ol class="feature-tl">${tl.slice(0, 8).map(t => { const go = jumpable(latest, t), b = `<span class="tt">${esc(t.title)}</span> <span class="ta">${esc(t.artist)}</span>`; return `<li data-show="${latest.slug}" data-pos="${t.pos}" data-sec="${tsSec(t.ts) ?? ''}"${go ? ` data-play="${tsSec(t.ts)}"` : ''}>${go ? `<button class="ftl-go" aria-label="Écouter ${esc(t.title)} de ${esc(t.artist)}">${b}</button>` : `<a href="#/song/${encodeURIComponent(t.key)}">${b}</a>`}</li>`; }).join('')}${tl.length > 8 ? `<li class="more-li"><a href="#/show/${latest.slug}">+ ${tl.length - 8} autres</a></li>` : ''}</ol>` : ''}
      </section>
      ${resume && resume.id !== latest.id ? `<div class="resume"><div><div class="small">Vous écoutiez</div><a href="#/show/${resume.slug}">${esc([epCode(resume), shortName(resume)].filter(Boolean).join(' '))}</a></div><button class="btn" data-show="${resume.slug}" data-play="${Resume.get(resume)}">▶ Reprendre à ${fmtTs(Resume.get(resume))}</button></div>` : ''}

      <form class="search home-search" id="hs">${searchIcon}<input id="hq" type="search" placeholder="Je l'ai déjà passé ? Cherchez un titre ou un artiste…" aria-label="Chercher un titre"></form>

      <div class="sec-head"><h2>Dernières émissions</h2><a class="count" href="#/shows">Les ${DB.shows.length} émissions →</a></div>
      <div class="cards">${recent.map(showCard).join('')}</div>

      <div class="sec-head"><h2>Saisons</h2><a class="count" href="#/shows">La grille des saisons →</a></div>
      <div class="season-strip">${seasonsList.map(se => `<a href="#/season/${se.n}" class="chip"><b>S${se.n}</b><span>${se.episodes.length} ép.</span></a>`).join('')}</div>`;
    Player.markShow();
    document.getElementById('hs').addEventListener('submit', e => {
      e.preventDefault();
      location.hash = '#/music?q=' + encodeURIComponent(document.getElementById('hq').value.trim());
    });
    scrollTo(0, 0);
  }

  // ---------- seasons ----------
  function seasonYears(se) {
    const a = se.first.slice(0, 4), b = se.last.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  }
  function viewSeason(n) {
    const se = DB.seasons.get(n);
    if (!se) return notFound('Cette saison n\'est pas dans les archives.');
    const nums = [...DB.seasons.keys()].sort((a, b) => a - b);
    const i = nums.indexOf(n), prev = nums[i - 1], next = nums[i + 1];
    const missing = [];
    const maxEp = Math.max(...se.episodes.map(e => e.n));
    const have = new Set(se.episodes.map(e => e.n));
    for (let k = 1; k <= maxEp; k++) if (!have.has(k)) missing.push(k);
    app.innerHTML = `
      <a class="back" href="#/shows">← Grille des saisons</a>
      <div class="detail-head nocover"><div>
        <div class="eyebrow">Saison ${n} · ${seasonYears(se)}</div>
        <h1>Saison ${n}</h1>
        <div class="facts"><span>${plural(se.episodes.length, 'épisode')}</span>${se.live ? `<span>${se.live} en direct</span>` : ''}<span>${se.tracks.toLocaleString('fr')} morceaux</span><span>${fmtDate(se.first)} → ${fmtDate(se.last)}</span></div>
        ${missing.length ? `<p class="small">Absent${missing.length > 1 ? 's' : ''} des archives : épisode${missing.length > 1 ? 's' : ''} ${missing.join(', ')}.</p>` : ''}
      </div></div>
      <ul class="list">${se.episodes.map(e => {
        const m = e.main[0];
        const allTracks = e.main.reduce((k, s) => k + s.nTracks, 0);
        const others = [...e.main.slice(1), ...e.extra];
        return `<li class="ep">
          <a class="ep-n" href="#/show/${m.slug}">${String(e.n).padStart(2, '0')}</a>
          <div class="ep-b">
            <a class="ep-t" href="#/show/${m.slug}">${esc(shortName(m))}</a>
            <div class="small">${fmtDate(m.day)}${m.duration ? ` · ${e.main.reduce((k, s) => k + (s.duration || 0), 0)} min` : ''} · ${plural(allTracks, 'morceau', 'morceaux')}${e.main.length > 1 ? ` · ${e.main.length} parties` : ''}</div>
            ${others.length ? `<div class="ep-v">${others.map(s => `<a href="#/show/${s.slug}">${s.version_of ? 'Version alt.' : s.counted ? 'Partie' : 'Music Only'}: ${esc(shortName(s).slice(0, 50))}</a>`).join('')}</div>` : ''}
          </div>
          <div class="ep-l">${[...new Set(e.main.flatMap(s => s.links.map(l => l.site).concat(s.spotify ? ['Spotify'] : [])))].map(site => `<span class="ptag ${site === 'hearthis' ? 'ht' : ''}">${esc(site)}</span>`).join('')}</div>
        </li>`;
      }).join('')}</ul>
      <div class="sec-head">
        ${prev ? `<a class="back" href="#/season/${prev}">← Saison ${prev}</a>` : '<span></span>'}
        ${next ? `<a class="back" href="#/season/${next}">Saison ${next} →</a>` : ''}
      </div>`;
    scrollTo(0, 0);
  }


  // ---------- shared helpers for discovery ----------
  const sample = (arr, n) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  const yearsAgo = d => Math.floor((Date.now() - new Date(d)) / 31557600000);
  const mainShows = () => DB.shows.filter(s => !s.version_of && s.counted).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const songLink = g => `<a href="#/song/${encodeURIComponent(g.key)}"><span class="tt">${esc(g.title)}</span> <span class="ta">${esc(g.artist || '')}</span></a>`;
  const artistLink = a => `<a href="#/artist/${encodeURIComponent(a.key)}">${esc(a.name)}</a>`;
  const shuffleBtn = id => `<button class="shuffle" data-shuffle="${id}" aria-label="Mélanger">↻ Mélanger</button>`;
  function panel(title, sub, body, extra = '') {
    return `<section class="panel"><header><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${extra}</header>${body}</section>`;
  }



  function relatedSongsBlock(g) {
    // songs that shared shows with this one; closer in the running order = stronger link
    const score = new Map();
    for (const p of g.plays) {
      if (!p.counted) continue;
      const tl = p.show.items.filter(t => t.type === 'track');
      const i = tl.indexOf(p);
      tl.forEach((t, j) => {
        if (t.key === g.key || !t.counted) return;
        const d = Math.abs(i - j);
        const sc = score.get(t.key) || { g: t.song, shows: new Set(), w: 0, next: 0 };
        sc.shows.add(p.show.id); sc.w += d === 1 ? 4 : d === 2 ? 2 : d <= 4 ? 1 : 0.2; if (d === 1) sc.next++;
        score.set(t.key, sc);
      });
    }
    const rel = [...score.values()].map(x => ({ ...x, s: x.shows.size * 5 + x.w })).sort((a, b) => b.s - a.s).slice(0, 10);
    const ak = akey(g.artist);
    const same = [...DB.songs.values()].filter(x => x.key !== g.key && ak && akey(x.artist) === ak).sort((a, b) => b.count - a.count).slice(0, 6);
    if (!rel.length && !same.length) return '';
    return `<div class="discover two">
      ${rel.length ? panel('Souvent passé avec', 'Des titres des mêmes émissions, les plus proches dans l\'ordre de passage d\'abord', `<ol class="mini">${rel.map(r => `<li>${songLink(r.g)}<span class="small">${r.shows.size > 1 ? `${r.shows.size} émissions` : r.next ? 'juste à côté' : 'même émission'}</span></li>`).join('')}</ol>`) : ''}
      ${same.length ? panel(`Autres titres de ${esc(g.artist)}`, '', `<ol class="mini">${same.map(x => `<li>${songLink(x)}<span class="small">${x.count}×</span></li>`).join('')}</ol>`) : ''}
    </div>`;
  }

  function artistTimeline(a) {
    const ys = DB.years.slice().sort();
    const max = Math.max(...Object.values(a.years || { 0: 1 }));
    return `<div class="timeline" aria-label="Passages par année">${ys.map(y => { const n = (a.years || {})[y] || 0; return `<div class="ty" title="${y} : ${n} passage${n > 1 ? 's' : ''}"><i style="height:${n ? Math.max(8, Math.round(n / max * 100)) : 0}%"></i><span>${String(y).slice(2)}</span></div>`; }).join('')}</div>
      <div class="facts" style="margin-top:6px"><span>Premier passage le ${fmtDate(a.first)}</span><span>Dernier passage le ${fmtDate(a.last)}</span></div>`;
  }

  function relatedArtistsBlock(a) {
    // artists sharing shows with this one, with extra weight when played right before/after it
    const shared = new Map(), adj = new Map();
    for (const id of a.shows) {
      const s = DB.showById.get(id);
      const tl = s.items.filter(t => t.type === 'track' && t.counted);
      const here = new Set(tl.map(t => akey(t.artist)));
      for (const k of here) if (k && k !== a.key) shared.set(k, (shared.get(k) || 0) + 1);
      tl.forEach((t, i) => {
        if (akey(t.artist) !== a.key) return;
        for (const n of [tl[i - 1], tl[i + 1]]) { const k = n && akey(n.artist); if (k && k !== a.key) adj.set(k, (adj.get(k) || 0) + 1); }
      });
    }
    const rel = [...shared.entries()].map(([k, n]) => {
      const b = DB.artists.get(k); if (!b || b.count < 2) return null;
      const nb = adj.get(k) || 0;
      return { b, n, nb, s: nb * 3 + n * n / Math.sqrt(a.shows.size * b.shows.size) * 4 + n * 0.3 };
    }).filter(Boolean).filter(x => x.n >= 2 || x.nb >= 1).sort((x, y) => y.s - x.s).slice(0, 14);
    if (!rel.length) return '';
    return `<div class="sec-head"><h2>Artistes proches</h2><span class="count">passés juste à côté ou dans les mêmes émissions</span></div>
      <div class="chips">${rel.map(x => `<a class="chip" href="#/artist/${encodeURIComponent(x.b.key)}">${esc(x.b.name)}<span>${x.nb ? `${x.nb}× juste à côté` : `${x.n} émissions`}</span></a>`).join('')}</div>`;
  }

  // ---------- shows: season grid by default, list with category filters ----------
  const NOT_SEASON = c => c !== 'Season episode' && c !== 'Music Only (duplicate)';
  // shows recorded live: "Live" in the title, as for the LIVE tag in the season grid
  const IS_LIVE = s => /\blive\b/i.test(s.name || '');
  function showsState(params) {
    const st = { view: params.get('view') || '', cat: params.get('cat') || '', q: params.get('q') || '', year: params.get('year') || '', p: params.get('p') || '', mode: params.get('mode') || '' };
    st.list = st.view === 'list' || !!st.q || !!st.year || !!st.p || (!!st.cat && st.cat !== 'season');
    return st;
  }
  function showsHref(st, over) {
    const o = { ...st, ...over }, p = new URLSearchParams();
    ['view', 'cat', 'q', 'year', 'p', 'mode'].forEach(k => { if (o[k]) p.set(k, o[k]); });
    const s = p.toString();
    return '#/shows' + (s ? '?' + s : '');
  }
  function showsHeader(st) {
    const count = c => DB.shows.filter(s => s.category === c).length;
    const nHors = DB.shows.filter(s => NOT_SEASON(s.category)).length;
    const nLive = DB.shows.filter(IS_LIVE).length;
    const others = DB.cats.filter(NOT_SEASON).map(c => [c, count(c)]).sort((a, b) => b[1] - a[1]);
    const chip = (val, label, n) => `<a class="chip ${st.cat === val ? 'on' : ''}" href="${showsHref(st, { cat: val, view: val && val !== 'season' ? 'list' : st.view })}">${esc(label)}<span>${n}</span></a>`;
    return `
      <section class="hero shows-hero"><div class="hero-top"><div><h1>Émissions</h1>
        <p>${plural(DB.shows.length, 'émission')} depuis 2012 : ${DB.seasons.size} saisons sur Radio 666, plus les invités, collabs, best of et mixes à part.</p></div>
        <div class="weekly-box" id="weekly">${weeklyCard(weeklyShow())}</div></div>
        <div class="grid-tools">
          <div class="seg" role="group" aria-label="Affichage">
            <a href="${showsHref(st, { view: '', cat: st.cat === 'season' ? 'season' : '', q: '', year: '', p: '' })}" class="${st.list ? '' : 'on'}">Grille des saisons</a>
            <a href="${showsHref(st, { view: 'list' })}" class="${st.list ? 'on' : ''}">Liste</a>
          </div>
          <div class="filters inline">
            <input id="fq" type="search" placeholder="Chercher une émission, un invité…" value="${esc(st.q)}" aria-label="Chercher une émission">
            ${st.list ? `<select id="fy" aria-label="Année"><option value="">Toutes les années</option>${DB.years.map(y => `<option ${String(y) === st.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
            <select id="fp" aria-label="Plateforme"><option value="">Toutes les plateformes</option><option value="mixcloud" ${st.p === 'mixcloud' ? 'selected' : ''}>Mixcloud</option><option value="hearthis-any" ${st.p === 'hearthis-any' ? 'selected' : ''}>Aussi sur hearthis</option><option value="hearthis" ${st.p === 'hearthis' ? 'selected' : ''}>Seulement sur hearthis</option><option value="alternate" ${st.p === 'alternate' ? 'selected' : ''}>Versions alternatives</option></select>` : ''}
          </div>
        </div>
        <div class="chips catchips" role="group" aria-label="Catégories">
          ${chip('', 'Tout', DB.shows.length)}${chip('season', 'Saisons', count('Season episode'))}${chip('hors', 'Hors saison', nHors)}${nLive ? chip('live', 'Live', nLive) : ''}
          <span class="catsep" aria-hidden="true"></span>
          ${others.map(([c, n]) => chip(c, cat(c), n)).join('')}
        </div>
      </section>`;
  }
  // one show drawn by chance (the show of the week; ↻ draws another)
  function weeklyCard(s) {
    return `<a class="weekly" href="#/show/${s.slug}" title="${esc(s.name)}">
      <img src="${esc(s.cover)}" alt="" width="300" height="300" onerror="this.remove()">
      <span class="weekly-l">🎲 Au hasard</span><span class="weekly-t">${esc(epCode(s) || shortName(s))}</span></a>
      <button class="weekly-re" type="button" aria-label="Tirer une autre émission" title="Tirer une autre émission">↻</button>`;
  }
  function bindShowsHeader(st) {
    const wb = document.getElementById('weekly');
    if (wb) wb.addEventListener('click', e => {
      if (!e.target.closest('.weekly-re')) return;
      const pool = randomPool(), cur = wb.querySelector('.weekly').getAttribute('href');
      let c; do { c = pool[Math.floor(Math.random() * pool.length)]; } while ('#/show/' + c.slug === cur && pool.length > 1);
      wb.innerHTML = weeklyCard(c);
    });
    const fq = document.getElementById('fq'), fy = document.getElementById('fy'), fp = document.getElementById('fp');
    const go = () => {
      const v = fq.value;
      history.replaceState(null, '', showsHref(st, { q: v.trim(), year: fy ? fy.value : st.year, p: fp ? fp.value : st.p }));
      render();
      const n = document.getElementById('fq'); if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(v.length, v.length); }
    };
    fq.addEventListener('input', debounce(go, 200));
    if (fy) fy.addEventListener('change', go);
    if (fp) fp.addEventListener('change', go);
  }
  function viewShows(params) {
    const st = showsState(params);
    if (!st.list) return viewSeasonGrid(params, st);
    app.innerHTML = showsHeader(st) + '<div id="res"></div>';
    bindShowsHeader(st);
    const q = fold(st.q.trim());
    const platformOk = s => !st.p || (st.p === 'hearthis-any' ? s.links.some(l => l.site === 'hearthis') : s.platform === st.p);
    const catOk = s => !st.cat || (st.cat === 'season' ? s.category === 'Season episode' : st.cat === 'hors' ? NOT_SEASON(s.category) : st.cat === 'live' ? IS_LIVE(s) : s.category === st.cat);
    const words = q.split(/\s+/).filter(Boolean);
    const list = DB.shows.filter(s => (!words.length || words.every(w => fold(s.name).includes(w))) && catOk(s) && (!st.year || String(s.year) === st.year) && platformOk(s))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    document.getElementById('res').innerHTML = list.length ? `
      <div class="sec-head"><h2>${plural(list.length, 'émission')}</h2><span class="count">les plus récentes d'abord</span></div>
      <ul class="list">${list.map(s => `<li><a class="row show-row" href="#/show/${s.slug}">
        <span class="d">${fmtDate(s.day)}</span>
        <div><div class="n">${hl(s.name, words[0] || '')}</div><div class="c">${platformTag(s)}${esc(cat(s.category))}${s.duration ? ` · ${s.duration} min` : ''}${s.plays != null ? ` · ${s.plays.toLocaleString('fr')} écoutes` : ''}</div></div>
        <span class="badge" title="Morceaux">${s.nTracks || '—'}</span></a></li>`).join('')}</ul>`
      : `<div class="empty"><b>Aucune émission trouvée</b>Essayez un autre filtre.</div>`;
    scrollTo(0, 0);
  }

  // ---------- music: songs and artists together ----------
  function viewMusic(params) {
    const q0 = params.get('q') || '';
    let top = params.get('top') === 'artists' ? 'artists' : 'songs';
    let tab = params.get('d') || 'recent';
    app.innerHTML = `
      <section class="hero">
        <h1>Musique</h1>
        <p>Je l'ai déjà passé ? Cherchez un titre ou un artiste dans toutes les tracklists depuis 2012 : où il est passé, et ce qui l'entourait.</p>
        <div class="stats">
          <div class="stat"><b>${DB.tracks.length.toLocaleString('fr')}</b><span>Morceaux passés</span></div>
          <div class="stat"><b>${DB.songs.size.toLocaleString('fr')}</b><span>Titres différents</span></div>
          <div class="stat"><b>${DB.artists.size.toLocaleString('fr')}</b><span>Artistes</span></div>
          <div class="stat"><b>${DB.years[DB.years.length - 1]}–${DB.years[0]}</b><span>À l'antenne</span></div>
        </div>
        <div class="search">${searchIcon}<input id="q" type="search" placeholder="Titre ou artiste : Gorillaz, lady, daft punk around…" value="${esc(q0)}" autocomplete="off" aria-label="Chercher un titre ou un artiste"></div>
        <p class="hint">Les mots peuvent venir du titre comme de l'artiste. Majuscules et accents ignorés. Les doublons « Music Only » sont listés mais pas comptés.</p>
      </section>
      <div id="res"></div>`;
    const input = document.getElementById('q'), res = document.getElementById('res');
    let limit = q0 ? 60 : 20;
    const save = () => replaceParams('music', { q: input.value.trim(), top: top === 'artists' ? 'artists' : '', d: tab === 'recent' ? '' : tab });
    const draw = () => {
      const raw = input.value.trim(), q = fold(raw);
      if (!q) {
        const all = top === 'artists'
          ? [...DB.artists.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
          : [...DB.songs.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
        res.innerHTML = `<div id="disc"></div>
          <div class="sec-head"><h2>Les plus passés</h2>
            <div class="seg" role="group" aria-label="Classement"><a href="#" data-top="songs" class="${top === 'songs' ? 'on' : ''}">Titres</a><a href="#" data-top="artists" class="${top === 'artists' ? 'on' : ''}">Artistes</a></div></div>
          <ul class="list">${all.slice(0, limit).map((x, i) => top === 'artists' ? artistRow(x, '', i + 1) : songRow(x, '')).join('')}</ul>
          ${all.length > limit ? `<button class="more" id="more">Afficher plus</button>` : ''}`;
        drawDiscover(document.getElementById('disc'), tab, t => { tab = t; save(); });
        res.querySelectorAll('[data-top]').forEach(a => a.onclick = e => { e.preventDefault(); top = a.dataset.top; limit = 20; save(); draw(); });
      } else {
        const words = q.split(/\s+/), qh = words[0];
        const songs = [...DB.songs.values()].filter(g => words.every(w => g.search.includes(w)))
          .sort((a, b) => b.count - a.count || a.artist.localeCompare(b.artist));
        const arts = [...DB.artists.values()].filter(a => { const n = fold(a.name); return words.every(w => n.includes(w)); })
          .sort((a, b) => b.count - a.count);
        if (!songs.length && !arts.length) {
          res.innerHTML = `<div class="empty"><b>Jamais passé</b>Rien dans les archives ne correspond à « ${esc(raw)} ».</div>`;
          return;
        }
        res.innerHTML = `
          ${arts.length ? `<div class="sec-head"><h2>${plural(arts.length, 'artiste')}</h2></div>
            <div class="chips">${arts.slice(0, 24).map(a => `<a class="chip" href="#/artist/${encodeURIComponent(a.key)}"><b class="cn">${hl(a.name, qh)}</b><span>${a.count}×</span></a>`).join('')}${arts.length > 24 ? `<span class="small">+ ${arts.length - 24} autres</span>` : ''}</div>` : ''}
          ${songs.length ? `<div class="sec-head"><h2>${plural(songs.length, 'titre')}</h2><span class="count">${plural(songs.reduce((n, g) => n + g.count, 0), 'passage')}</span></div>
            <ul class="list">${songs.slice(0, limit).map(g => songRow(g, qh)).join('')}</ul>
            ${songs.length > limit ? `<button class="more" id="more">Afficher plus (encore ${songs.length - limit})</button>` : ''}` : ''}`;
      }
      const m = document.getElementById('more');
      if (m) m.onclick = () => { limit += 100; draw(); };
    };
    input.addEventListener('input', debounce(() => { limit = input.value.trim() ? 60 : 20; save(); draw(); }, 120));
    draw();
    if (!q0) input.focus({ preventScroll: true });
  }
  function artistRow(a, q, rank) {
    return `<li><a class="row artist-row" href="#/artist/${encodeURIComponent(a.key)}">
      <div>${rank ? `<span class="small">#${rank} </span>` : ''}<span class="t">${hl(a.name, q)}</span></div>
      <span class="small hide-sm">${plural(a.songs.size, 'titre')} · ${plural(a.shows.size, 'émission')}</span>
      <span class="badge ${a.count > 1 ? 'hot' : ''}">${a.count}×</span></a></li>`;
  }

  // compact discovery: one panel, one tab at a time
  function drawDiscover(el, tab, onTab) {
    const songs = [...DB.songs.values()].filter(g => g.count > 0);
    const arts = [...DB.artists.values()];
    const recentShows = mainShows().slice(0, 3);
    const tabs = [['recent', 'Passés récemment'], ['once', 'Une seule fois'], ['gap', 'Le plus long retour'], ['back', 'À ressortir'], ['rand', 'Au hasard']];
    const achip = a => `<a class="chip" href="#/artist/${encodeURIComponent(a.key)}">${esc(a.name)}<span>${a.count}×</span></a>`;
    const body = t => {
      if (t === 'recent') {
        const seen = new Set(), list = [];
        for (const s of recentShows) for (const x of s.items) { if (x.type !== 'track') continue; const a = DB.artists.get(akey(x.artist)); if (a && !seen.has(a.key)) { seen.add(a.key); list.push(a); } }
        return { sub: `Les artistes des ${recentShows.length} dernières émissions (${recentShows.map(s => epCode(s) || fmtDate(s.day)).join(', ')})`, html: `<div class="chips tight">${list.slice(0, 30).map(achip).join('')}</div>` };
      }
      if (t === 'once') {
        const os = songs.filter(g => g.count === 1 && yearsAgo(g.first) >= 3), oa = arts.filter(a => a.count === 1);
        return { sub: `${os.length.toLocaleString('fr')} titres passés une seule fois il y a au moins 3 ans, ${oa.length.toLocaleString('fr')} artistes passés une seule fois`, shuffle: true,
          html: `<ol class="mini cols">${sample(os, 8).map(g => `<li>${songLink(g)}<span class="small">${g.first.slice(0, 4)}</span></li>`).join('')}</ol><div class="chips tight">${sample(oa, 12).map(achip).join('')}</div>` };
      }
      if (t === 'gap') {
        const gaps = songs.filter(g => g.dates.length > 1).sort((a, b) => b.gap - a.gap).slice(0, 10);
        return { sub: 'Des titres revenus à l\'antenne après des années', html: `<ol class="mini cols">${gaps.map(g => `<li>${songLink(g)}<span class="small">${Math.round(g.gap / 365.25)} ans</span></li>`).join('')}</ol>` };
      }
      if (t === 'back') {
        const cb = arts.filter(a => a.count >= 4).sort((x, y) => x.last.localeCompare(y.last)).slice(0, 10);
        return { sub: 'Des artistes passés au moins 4 fois, mais pas depuis longtemps', html: `<ol class="mini cols">${cb.map(a => `<li>${artistLink(a)}<span class="small">dernier : ${a.last.slice(0, 4)} · ${a.count}×</span></li>`).join('')}</ol>` };
      }
      const g = sample(songs, 1)[0], a = sample(arts.filter(x => x.count >= 3), 1)[0];
      const topA = [...DB.songs.values()].filter(x => akey(x.artist) === a.key).sort((x, y) => y.count - x.count)[0];
      return { sub: 'Un titre et un artiste tirés au sort dans les archives', shuffle: true, html: `<div class="picks">
        <div><div class="eyebrow">Titre</div><a class="pick" href="#/song/${encodeURIComponent(g.key)}"><span class="pick-t">${esc(g.title)}</span><span class="pick-a">${esc(g.artist || 'Artiste inconnu')}</span></a><div class="small">Passé ${plural(g.count, 'fois', 'fois')} · d'abord le ${fmtDate(g.first)}</div></div>
        <div><div class="eyebrow">Artiste</div><a class="pick" href="#/artist/${encodeURIComponent(a.key)}"><span class="pick-t">${esc(a.name)}</span><span class="pick-a">${topA ? 'Le plus passé : ' + esc(topA.title) : ''}</span></a><div class="small">${plural(a.count, 'passage')} · ${a.first.slice(0, 4)}–${a.last.slice(0, 4)}</div></div></div>` };
    };
    const draw = () => {
      const b = body(tab);
      el.innerHTML = `<section class="panel dpanel">
        <div class="dtabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-dt="${k}">${l}</button>`).join('')}</div>
        <div class="dsub"><p>${b.sub}</p>${b.shuffle ? shuffleBtn('d') : ''}</div>
        ${b.html}</section>`;
      el.querySelectorAll('[data-dt]').forEach(x => x.onclick = () => { tab = x.dataset.dt; onTab(tab); draw(); });
      const sh = el.querySelector('[data-shuffle]'); if (sh) sh.onclick = draw;
    };
    if (!tabs.some(([k]) => k === tab)) tab = 'recent';
    draw();
  }

  // ---------- videos: latest videos of the channel, or its playlists ----------
  let YT = null;
  function viewVideos(params) {
    if (!ytReady()) return;
    const view = params.get('view') === 'playlists' ? 'playlists' : 'latest';
    const v = params.get('v') || '', pl = params.get('pl') || '';
    const epOf = {}; Object.entries(YT.videos || {}).forEach(([slug, url]) => { const m = /v=([\w-]{11})/.exec(url); if (m) epOf[m[1]] = DB.showBySlug.get(slug); });
    const latest = (YT.latest || []).filter(x => /^[\w-]{11}$/.test(x.id));
    const themes = (YT.themes || []).filter(t => /^https:\/\/www\.youtube\.com\/playlist\?list=[\w-]{13,}/.test(t.url || ''));
    const listId = u => (/list=([\w-]+)/.exec(u) || [])[1];
    const href = o => { const p = new URLSearchParams(); const x = { view: view === 'playlists' ? 'playlists' : '', ...o }; Object.entries(x).forEach(([k, val]) => { if (val) p.set(k, val); }); const s = p.toString(); return '#/videos' + (s ? '?' + s : ''); };
    let stage = '';
    if (v) {
      const it = latest.find(x => x.id === v), ep = epOf[v];
      stage = `<div class="stage"><div class="frame"><iframe src="https://www.youtube-nocookie.com/embed/${esc(v)}?autoplay=1&rel=0" title="${esc(it ? it.title : 'Vidéo YouTube')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
        <div class="stage-b"><h2>${esc(it ? it.title : 'Vidéo')}</h2><div class="facts">${it ? `<span>${fmtDate(it.date)}</span>` : ''}${ep ? `<a href="#/show/${ep.slug}">Tracklist de l'émission →</a>` : ''}<a href="https://www.youtube.com/watch?v=${esc(v)}" target="_blank" rel="noopener">Voir sur YouTube ↗</a><a href="${href({})}">✕ Fermer</a></div></div></div>`;
    } else if (pl) {
      const t = themes.find(x => listId(x.url) === pl);
      stage = `<div class="stage"><div class="frame"><iframe src="https://www.youtube-nocookie.com/embed/videoseries?list=${esc(pl)}&rel=0" title="${esc(t ? t.title : 'Playlist YouTube')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
        <div class="stage-b"><h2>${esc(t ? t.title : 'Playlist')}</h2><div class="facts">${t && t.videos ? `<span>${plural(t.videos, 'vidéo')}</span>` : ''}<a href="https://www.youtube.com/playlist?list=${esc(pl)}" target="_blank" rel="noopener">Voir sur YouTube ↗</a><a href="${href({})}">✕ Fermer</a></div></div></div>`;
    }
    let body;
    if (view === 'latest') {
      body = latest.length ? `<div class="vcards">${latest.map(x => { const ep = epOf[x.id]; return `<a class="vcard ${x.id === v ? 'on' : ''}" href="${href({ v: x.id })}">
          <div class="thumb"><img src="https://i.ytimg.com/vi/${esc(x.id)}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180" onerror="this.remove()"><i class="vplay" aria-hidden="true">▶</i></div>
          <div class="vcard-b"><div class="vcard-t">${esc(x.title)}</div><div class="small">${fmtDate(x.date)}${ep ? ` · ${esc(epCode(ep) || cat(ep.category))}` : ''}</div></div></a>`; }).join('')}</div>`
        : '<div class="empty"><b>Pas encore de vidéos</b>Elles apparaîtront à la prochaine mise à jour.</div>';
    } else {
      const groups = [...new Set(themes.map(t => t.group))];
      body = groups.map(g => { const ts = themes.filter(t => t.group === g); return `<div class="sec-head"><h2>${esc(g)}</h2><span class="count">${plural(ts.length, 'playlist')}</span></div>
        <ul class="list">${ts.map(t => `<li><a class="row show-row ${listId(t.url) === pl ? 'on' : ''}" href="${href({ pl: listId(t.url) })}"><span class="d">▶</span>
          <div><div class="n">${esc(t.title)}</div><div class="small">Playlist YouTube</div></div><span class="badge">${t.videos ? plural(t.videos, 'vidéo') : '—'}</span></a></li>`).join('')}</ul>`; }).join('');
    }
    app.innerHTML = `
      <section class="hero"><h1>Vidéos</h1>
        <p>Les mixes en vidéo et les playlists de la chaîne <a href="https://www.youtube.com/@lafabrock" target="_blank" rel="noopener">YouTube de La fabrock</a>.</p>
        <div class="grid-tools"><div class="seg" role="group" aria-label="Affichage">
          <a href="#/videos" class="${view === 'latest' ? 'on' : ''}">Dernières vidéos</a><a href="#/videos?view=playlists" class="${view === 'playlists' ? 'on' : ''}">Playlists</a></div>
          <a class="btn ghost" href="https://www.youtube.com/@lafabrock?sub_confirmation=1" target="_blank" rel="noopener">S'abonner à la chaîne ↗</a></div>
      </section>
      ${stage}${body}`;
    if (stage) document.querySelector('.stage').scrollIntoView({ block: 'start' }); else scrollTo(0, 0);
  }

  // ---------- upcoming: tracks spotted for the next shows (public YouTube playlist) ----------
  function ytReady() {
    if (YT) return true;
    app.innerHTML = '<div class="loading"><span class="dot"></span> Chargement des vidéos…</div>';
    fetch('data/youtube.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { YT = d; render(); })
      .catch(() => { app.innerHTML = '<div class="empty"><b>Vidéos indisponibles</b>Impossible de charger la liste des vidéos.</div>'; });
    return false;
  }
  // "Artist - Title (Official Video)" -> what the archives know about it
  function inArchive(v) {
    const clean = x => x.replace(/^\s*\d+\.\s*/, '').replace(/\s+(mit|with|avec)\s+(lyrics|paroles)\s*$/i, '').replace(/\s*[([][^)\]]*(official|video|clip|lyric|visuali[sz]er|audio|from |hd|4k)[^)\]]*[)\]]/gi, '').trim();
    let artist = v.author.replace(/\s*-\s*Topic$/i, ''), title = v.title;
    const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(v.title);
    if (m) { artist = m[1]; title = m[2]; }
    artist = clean(artist); title = clean(title);
    const tryKeys = [[artist, title], [title, artist]];
    for (const [a, t] of tryKeys) { const g = DB.songs.get(akey(a) + '|' + norm(t)); if (g) return { song: g }; }
    // looser: same title, and the artist starts with the same word (« & » vs « et », featurings…)
    for (const [a, t] of tryKeys) {
      const nt = norm(t), w = (norm(a).split(' ')[0] || '');
      if (!nt || w.length < 2) continue;
      for (const g of DB.songs.values()) if (norm(g.title) === nt && norm(g.artist).split(' ')[0] === w) return { song: g };
    }
    const first = x => x.split(/\s*[,&]\s*|\s+feat\.?\s+|\s+ft\.?\s+/i)[0];
    for (const a of [artist, first(artist), v.author.replace(/\s*-\s*Topic$/i, ''), title, first(title)]) {
      const x = DB.artists.get(akey(a)); if (x) return { artist: x };
    }
    return null;
  }
  function viewUpcoming(params) {
    if (!ytReady()) return;
    const list = (YT.upcoming || []).filter(x => /^[\w-]{11}$/.test(x.id));
    const v = params.get('v') || '';
    const seg = on => `<div class="seg" role="group" aria-label="Listes"><a href="#/upcoming" class="${on === 'yt' ? 'on' : ''}">Repérés sur YouTube<span class="segn">${list.length}</span></a><a href="#/upcoming?view=reuse" class="${on === 'reuse' ? 'on' : ''}">À réutiliser<span class="segn">${REUSE.items.length}</span></a></div>`;
    if (params.get('view') === 'reuse') {
      app.innerHTML = `
        <section class="hero"><h1>À venir</h1>
          <p>Des morceaux déjà passés dans les archives, mis de côté pour les rejouer dans une prochaine émission.</p>
          <div class="grid-tools">${seg('reuse')}</div></section>
        ${reuseList()}`;
      scrollTo(0, 0); return;
    }
    const pid = YT.upcoming_playlist;
    const it = list.find(x => x.id === v);
    const tag = x => { const r = inArchive(x); return r ? (r.song ? `<a class="ptag hot" href="#/song/${encodeURIComponent(r.song.key)}" title="Voir les passages">Déjà passé ${r.song.count}×</a>` : `<a class="ptag" href="#/artist/${encodeURIComponent(r.artist.key)}" title="Voir l'artiste">Artiste passé ${r.artist.count}×</a>`) : '<span class="ptag new">Jamais passé</span>'; };
    app.innerHTML = `
      <section class="hero"><h1>À venir</h1>
        <p>Les morceaux repérés pour les prochaines émissions, tirés de la playlist YouTube <a href="https://www.youtube.com/playlist?list=${esc(pid || '')}" target="_blank" rel="noopener">La fabrock likes…</a> Les étiquettes disent s'ils sont déjà passés à l'antenne.</p>
        <div class="grid-tools">${seg('yt')}</div>
        ${pid ? `<div class="grid-tools"><a class="btn" href="${'#/upcoming?v=' + (list[0] ? list[0].id : '')}">▶ Tout écouter</a><a class="btn ghost" href="https://www.youtube.com/playlist?list=${esc(pid)}" target="_blank" rel="noopener">La playlist sur YouTube ↗</a></div>` : ''}
      </section>
      ${v ? `<div class="stage"><div class="frame"><iframe src="https://www.youtube-nocookie.com/embed/${esc(v)}?autoplay=1&rel=0${pid ? '&list=' + esc(pid) : ''}" title="${esc(it ? it.title : 'Vidéo YouTube')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
        <div class="stage-b"><h2>${esc(it ? it.title : 'Vidéo')}</h2><div class="facts">${it ? tag(it) : ''}<a href="https://www.youtube.com/watch?v=${esc(v)}" target="_blank" rel="noopener">Voir sur YouTube ↗</a><a href="#/upcoming">✕ Fermer</a></div></div></div>` : ''}
      ${list.length ? `<div class="vcards">${list.map(x => `<div class="vcard ${x.id === v ? 'on' : ''}"><a class="vlink" href="#/upcoming?v=${esc(x.id)}">
          <div class="thumb"><img src="https://i.ytimg.com/vi/${esc(x.id)}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180" onerror="this.remove()"><i class="vplay" aria-hidden="true">▶</i></div>
          <div class="vcard-b"><div class="vcard-t">${esc(x.title)}</div><div class="small">${esc(x.author.replace(/\s*-\s*Topic$/i, ''))}</div></div></a>
          <div class="vcard-tag">${tag(x)}</div></div>`).join('')}</div>`
        : '<div class="empty"><b>La playlist est vide</b>Les morceaux ajoutés à la playlist apparaîtront ici à la prochaine mise à jour.</div>'}`;
    if (v) document.querySelector('.stage').scrollIntoView({ block: 'start' }); else scrollTo(0, 0);
  }

  // ---------- episode navigation ----------
  function epEntry(season, ep) {
    const se = DB.seasons.get(season); if (!se) return null;
    return se.episodes.find(e => e.n === ep) || null;
  }
  function episodeNav(s) {
    if (!s.season || !DB.seasons.get(s.season)) return '';
    const se = DB.seasons.get(s.season);
    const i = se.episodes.findIndex(e => e.n === s.episode);
    const prevEp = se.episodes[i - 1], nextEp = se.episodes[i + 1];
    const nums = [...DB.seasons.keys()].sort((x, y) => x - y);
    const prevSe = epEntry(nums[nums.indexOf(s.season) - 1], s.episode), nextSe = epEntry(nums[nums.indexOf(s.season) + 1], s.episode);
    const code = (n, e) => `S${String(n).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
    const btn = (e, n, lbl, dir, key) => e
      ? `<a class="nav-b ${dir}" href="#/show/${e.main[0].slug}" data-key="${key}"><span>${lbl}</span><b>${code(n, e.n)}</b><em>${esc(shortName(e.main[0]).slice(0, 38))}</em></a>`
      : `<span class="nav-b ${dir} off"><span>${lbl}</span><b>—</b><em>aucun</em></span>`;
    const pS = nums[nums.indexOf(s.season) - 1], nS = nums[nums.indexOf(s.season) + 1];
    return `<nav class="epnav" aria-label="Navigation entre épisodes">
      ${btn(prevEp, s.season, 'Épisode précédent', 'l', 'ArrowLeft')}
      ${btn(prevSe, pS, `Épisode ${s.episode}, saison précédente`, 'u', 'shift+ArrowLeft')}
      ${btn(nextSe, nS, `Épisode ${s.episode}, saison suivante`, 'd', 'shift+ArrowRight')}
      ${btn(nextEp, s.season, 'Épisode suivant', 'r', 'ArrowRight')}
    </nav>
    <div class="across"><span class="small">L'épisode ${s.episode} dans chaque saison :</span>${nums.map(n => { const e = epEntry(n, s.episode); return e ? `<a class="chip ${n === s.season ? 'on' : ''}" href="#/show/${e.main[0].slug}">S${n}</a>` : `<span class="chip off">S${n}</span>`; }).join('')}<a class="small" href="#/shows?s=${s.season}&e=${s.episode}">Voir dans la grille →</a></div>`;
  }
  addEventListener('keydown', e => {
    if (!location.hash.startsWith('#/show/') || /input|select|textarea/i.test(document.activeElement.tagName) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const key = (e.shiftKey ? 'shift+' : '') + e.key;
    const a = document.querySelector(`.epnav a[data-key="${key}"]`);
    if (a) { e.preventDefault(); location.hash = a.getAttribute('href'); }
  });

  // ---------- season grid ----------
  function viewSeasonGrid(params, st) {
    const list = [...DB.seasons.values()].sort((a, b) => b.n - a.n);
    const maxEp = Math.max(...list.map(se => Math.max(...se.episodes.map(e => e.n))));
    const minEp = Math.min(...list.map(se => Math.min(...se.episodes.map(e => e.n))));
    const eps = []; for (let k = minEp; k <= maxEp; k++) eps.push(k);
    const covers = params.get('mode') !== 'compact';
    const maxTr = Math.max(...list.flatMap(se => se.episodes.map(e => e.main.reduce((n, s) => n + s.nTracks, 0))));
    app.innerHTML = `
      ${showsHeader(st)}
        <div class="grid-tools sub">
          <div class="seg" role="group" aria-label="Densité"><a href="${showsHref(st, { mode: '' })}" class="${covers ? 'on' : ''}">Pochettes</a><a href="${showsHref(st, { mode: 'compact' })}" class="${covers ? '' : 'on'}">Compact</a></div>
          <div class="pan" role="group" aria-label="Se déplacer dans la grille">
            <button data-pan="left" aria-label="Épisodes précédents">←</button><button data-pan="up" aria-label="Saisons plus récentes">↑</button><button data-pan="down" aria-label="Saisons plus anciennes">↓</button><button data-pan="right" aria-label="Épisodes suivants">→</button>
          </div>
        </div>
        <div class="chips rowjump"><span class="small">Aller à la saison :</span>${list.map(se => `<button class="chip" data-row="${se.n}">S${se.n}<span>${se.episodes.length}</span></button>`).join('')}</div>
      <div class="sgrid-wrap ${covers ? '' : 'compact'}" id="sgw" tabindex="0" aria-label="Grille des saisons">
        <div class="sgrid" style="--cols:${eps.length}">
          <div class="sg-corner">S \\ E</div>
          ${eps.map(k => `<div class="sg-col">${String(k).padStart(2, '0')}</div>`).join('')}
          ${list.map(se => `<a class="sg-row" href="#/season/${se.n}" data-rowhead="${se.n}"><b>S${se.n}</b><span>${seasonYears(se)}</span></a>` + eps.map(k => {
            const e = se.episodes.find(x => x.n === k);
            if (!e) return `<div class="sg-cell empty" data-s="${se.n}" data-e="${k}"></div>`;
            const m = e.main[0], tr = e.main.reduce((n, s) => n + s.nTracks, 0);
            const extra = e.main.length - 1 + e.extra.length;
            const live = e.main.some(s => /\\blive\\b/i.test(s.name));
            return `<a class="sg-cell" href="#/show/${m.slug}" data-s="${se.n}" data-e="${k}" title="${esc(epCode(m) + ' · ' + shortName(m) + ' · ' + fmtDate(m.day) + ' · ' + tr + ' morceaux')}" style="--heat:${(tr / maxTr).toFixed(2)}">
              ${covers && m.cover ? `<img src="${esc(m.cover)}" alt="" loading="lazy" width="300" height="300" onerror="this.remove()">` : ''}
              <span class="sg-code">${se.n}${String(k).padStart(2, '0')}</span>${live ? '<span class="sg-live">LIVE</span>' : ''}${extra ? `<span class="sg-x">+${extra}</span>` : ''}
            </a>`;
          }).join('')).join('')}
        </div>
      </div>
      <p class="small">« +1 » signale une partie supplémentaire ou une version alternative. ${covers ? 'Le mode compact colore chaque épisode selon son nombre de morceaux.' : 'Plus une case est foncée, plus l\'épisode a de morceaux.'}</p>`;
    bindShowsHeader(st);
    const w = document.getElementById('sgw');
    // drag to pan
    let drag = null;
    w.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; drag = { x: e.clientX, y: e.clientY, l: w.scrollLeft, t: w.scrollTop, moved: false }; });
    addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; w.classList.add('dragging'); } w.scrollLeft = drag.l - dx; w.scrollTop = drag.t - dy; });
    addEventListener('pointerup', () => { if (drag) setTimeout(() => w.classList.remove('dragging'), 0); drag = drag && drag.moved ? (w.dataset.justDragged = 1, null) : null; });
    w.addEventListener('click', e => { if (w.dataset.justDragged) { e.preventDefault(); delete w.dataset.justDragged; } }, true);
    const cell = w.querySelector('.sg-cell, .sg-cell.empty');
    const stepX = () => (w.querySelector('.sg-col')?.offsetWidth || 90) * 3, stepY = () => (w.querySelector('.sg-row')?.offsetHeight || 90);
    const pan = dir => w.scrollBy({ left: dir === 'left' ? -stepX() : dir === 'right' ? stepX() : 0, top: dir === 'up' ? -stepY() : dir === 'down' ? stepY() : 0, behavior: 'smooth' });
    app.querySelectorAll('[data-pan]').forEach(b => b.onclick = () => pan(b.dataset.pan));
    w.addEventListener('keydown', e => { const m = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key]; if (m) { e.preventDefault(); pan(m); } });
    const goRow = n => { const r = w.querySelector(`[data-rowhead="${n}"]`); if (r) w.scrollTo({ top: r.offsetTop - (w.querySelector('.sg-col')?.offsetHeight || 0), behavior: 'smooth' }); };
    app.querySelectorAll('[data-row]').forEach(b => b.onclick = () => goRow(b.dataset.row));
    // focus a given episode (from a show page)
    const fs = params.get('s'), fe = params.get('e');
    if (fs && fe) {
      const c = w.querySelector(`.sg-cell[data-s="${fs}"][data-e="${fe}"]`);
      if (c) { c.classList.add('focus'); setTimeout(() => { w.scrollTo({ left: c.offsetLeft - w.clientWidth / 2 + c.offsetWidth / 2, top: c.offsetTop - w.clientHeight / 2 + c.offsetHeight / 2 }); }, 30); }
    }
    if (!document.activeElement || document.activeElement.id !== 'fq') w.focus({ preventScroll: true });
    scrollTo(0, 0);
  }


  function viewArtist(key) {
    const a = DB.artists.get(key);
    const songs = [...DB.songs.values()].filter(g => akey(g.artist) === key).sort((x, y) => y.count - x.count || x.title.localeCompare(y.title));
    if (!songs.length) return notFound('Cet artiste n\'est pas dans les archives.');
    const name = a ? a.name : songs[0].artist;
    app.innerHTML = `
      <a class="back" href="#/music?top=artists">← Musique</a>
      <div class="detail-head nocover"><div>
        <div class="eyebrow">Artiste</div><h1>${esc(name)}</h1>
        <div class="facts"><span>${plural(a ? a.count : 0, 'passage')}</span><span>${plural(songs.length, 'titre')}</span><span>${plural(a ? a.shows.size : 0, 'émission')}</span>
        <a href="#/music?q=${encodeURIComponent(name)}">Chercher aussi les feats et remixes →</a></div>
      </div></div>
      ${a ? artistTimeline(a) : ''}
      ${a ? relatedArtistsBlock(a) : ''}
      <div class="sec-head"><h2>Titres</h2></div>
      <ul class="list">${songs.map(g => songRow(g, '')).join('')}</ul>`;
    scrollTo(0, 0);
  }

  function notFound(msg) {
    app.innerHTML = `<div class="empty"><b>Introuvable</b>${esc(msg)}<br><br><a href="#/music">Retour à la recherche</a></div>`;
  }

  // ---------- weekly random show ----------
  // One show drawn by chance every week: weeks roll over on Friday at 00:00,
  // in step with the weekly data update. The draw is seeded, so every visitor
  // sees the same show until the next Friday, without any stored state.
  const FRIDAY_ANCHOR = Date.UTC(2026, 9, 30); // a Friday at 00:00 UTC
  const hashStr = s => { let h = 1779033703; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } return h >>> 0; };
  const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const weekIdx = () => Math.floor((Date.now() - FRIDAY_ANCHOR) / 604800000);
  const randomPool = () => DB.shows.filter(s => s.items.length && !s.version_of && s.counted && s.cover); // known tracklist and cover, no Music Only duplicates or alternate versions
  function weeklyShow() {
    const pool = randomPool();
    const rnd = mulberry32(hashStr('fabrock-weekly-' + weekIdx()));
    return pool[Math.floor(rnd() * pool.length)];
  }
  function viewRandom(params) {
    const weekly = weeklyShow();
    const rp = params.get('reroll');
    const pick = rp ? DB.showBySlug.get(rp) || DB.legacy.get(+rp) || null : null;
    const s = pick && pick.items.length ? pick : weekly;
    const rerolled = s !== weekly;
    const ws = new Date(FRIDAY_ANCHOR + weekIdx() * 604800000);
    const next = new Date(FRIDAY_ANCHOR + (weekIdx() + 1) * 604800000);
    const dfmt = d => d.toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long' });
    const head = `
      <section class="hero" style="padding-bottom:0">
        <div class="eyebrow">L'émission de la semaine</div>
        <h1>${rerolled ? 'Votre tirage perso' : 'L\'émission de la semaine'}</h1>
        <p>${rerolled ? 'Tirée au sort rien que pour vous. ' : `Tirée au sort parmi ${plural(randomPool().length, 'émission')} avec tracklist. `}Une nouvelle émission est tirée chaque vendredi à minuit : cette semaine va du ${esc(dfmt(ws))} au ${esc(dfmt(next))}.</p>
        <div class="btns" style="margin-top:16px">
          <button class="btn" id="rnd-again">🎲 Tirer une autre émission</button>
          ${rerolled ? '<a class="btn ghost" href="#/random">↩ Revenir à l\'émission de la semaine</a>' : ''}
          <a class="btn ghost" href="#/shows">Toutes les émissions →</a>
        </div>
      </section>`;
    viewShow(s.slug, params, { back: head });
    document.getElementById('rnd-again').onclick = () => {
      const pool = randomPool(); let c;
      do { c = pool[Math.floor(Math.random() * pool.length)]; } while (c.id === s.id && pool.length > 1);
      location.hash = '#/random?reroll=' + c.slug;
    };
  }

  // ---------- boot ----------
  fetch('data/reuse.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !Array.isArray(d.items)) return;
    REUSE = d;
    try { sessionStorage.setItem('fabrock-pending', JSON.stringify(pendingKeys().filter(k => !reuseItem(k)))); } catch (e) {}
    if (DB) render();
  }).catch(() => {});
  fetch('data/shows.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(raw => {
      DB = build(raw);
      document.getElementById('foot').innerHTML = `Données mises à jour le ${fmtDate(raw.updated)} · ${plural(DB.shows.length, 'émission')} · Tracklists issues de Mixcloud et hearthis · <a href="show/">Liste de toutes les émissions</a><br>Suivre La fabrock : <a href="https://www.facebook.com/lafabrock" target="_blank" rel="noopener">Facebook</a> · <a href="https://www.youtube.com/@lafabrock" target="_blank" rel="noopener">YouTube</a> · <a href="https://www.instagram.com/lafabrockradio/" target="_blank" rel="noopener">Instagram</a>`;
      installBtn();
      render();
    })
    .catch(e => {
      app.innerHTML = `<div class="empty"><b>Impossible de charger les données</b>data/shows.json est absent, ou la page a été ouverte sans serveur web (${esc(e.message)}).</div>`;
    });
  addEventListener('hashchange', render);

  // ---------- installable app (PWA) ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Chrome offers to install: show an « Installer l'appli » button in the footer
  let installPrompt = null;
  function installBtn() {
    const foot = document.getElementById('foot');
    if (!installPrompt || !foot || !foot.textContent.trim() || document.getElementById('install')) return;
    foot.insertAdjacentHTML('beforeend', '<br><button class="btn ghost install-btn" id="install" type="button">📲 Installer l\'appli La fabrock</button>');
    document.getElementById('install').onclick = async () => { const p = installPrompt; installPrompt = null; p.prompt(); await p.userChoice.catch(() => {}); document.getElementById('install')?.remove(); };
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; installBtn(); });
  addEventListener('appinstalled', () => { installPrompt = null; document.getElementById('install')?.remove(); });
})();
