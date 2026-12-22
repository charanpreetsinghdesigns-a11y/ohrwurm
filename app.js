/* Ohrwurm — personal German app. Calm, clear, a little addictive. */
"use strict";

/* ================= storage ================= */
const KEY = "ohrwurm-v1";
const DEFAULTS = {
  cards: {}, seconds: {}, wordCursor: 0, labCursor: 0, lastVisit: 0, extra: [], aiCalls: {}, log: [], coach: null, chat: [],
  songs: null, songIdx: 0, sessions: 0,
  settings: { rate: 0.85, voiceURI: "", autoSpeak: true, apiKey: "", model: "gemini-flash-latest",
              bpm: 90, beats: 8, offset: 0, backing: "beat", trackName: "", showEn: true, slowSong: false,
              theme: "system", goal: 5, sounds: true, haptics: true, intensity: "firm", micLang: "de-DE", speakReplies: false },
};
let S = load();
function load() {
  let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch {}
  s = s ? { ...structuredClone(DEFAULTS), ...s, settings: { ...DEFAULTS.settings, ...s.settings } } : structuredClone(DEFAULTS);
  if (!s.songs) s.songs = [{ ...DEFAULT_SONG }];
  if (s.song) { s.songs.unshift({ ...s.song }); delete s.song; }
  if (s.srs) { // migrate the old Leitner boxes to FSRS cards
    const DAYS = [0, 0.01, 1, 3, 7, 21, 60];
    for (const [k, c] of Object.entries(s.srs)) if (!s.cards[k]) {
      const st = DAYS[c.box] || 0.5;
      s.cards[k] = { state: c.box >= 2 ? 2 : 1, s: st, d: 5, due: c.due, last: c.due - st * 864e5, reps: c.box, lapses: 0 };
    }
    delete s.srs;
  }
  return s;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => dayKey();
const store = name => ({ // small JSON caches for API results, kept apart from progress
  get(k) { try { return JSON.parse(localStorage.getItem("ohrwurm-" + name) || "{}")[k]; } catch { return undefined; } },
  set(k, v) { try { const o = JSON.parse(localStorage.getItem("ohrwurm-" + name) || "{}"); o[k] = v; localStorage.setItem("ohrwurm-" + name, JSON.stringify(o)); } catch {} },
});
const tatCache = store("tatoeba"), lexCache = store("lexicon");

const idb = (() => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open("ohrwurm", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction("files", mode); const q = fn(t.objectStore("files")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { put: (k, v) => tx("readwrite", s => s.put(v, k)), get: k => tx("readonly", s => s.get(k)) };
})();

/* ================= time + streak ================= */
let lastAct = Date.now();
["pointerdown", "keydown", "scroll", "touchmove"].forEach(e => addEventListener(e, () => { lastAct = Date.now(); }, { capture: true, passive: true }));
setInterval(() => {
  const active = document.visibilityState === "visible" && Date.now() - lastAct < 45e3;
  if (!active && !music.playing) return;
  const k = today(), before = S.seconds[k] || 0;
  S.seconds[k] = before + 5; save();
  const goal = S.settings.goal * 60;
  if (before < goal && S.seconds[k] >= goal) onGoalReached();
  if (cur === "home") paintRing();
}, 5000);
const minsToday = () => Math.floor((S.seconds[today()] || 0) / 60);
const practiced = k => (S.seconds[k] || 0) >= 60;
const mondayOf = d => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return dayKey(x); };
function streakInfo() {
  // A day counts when you practised at least one minute. Up to two quiet days per week never break it.
  const first = Object.keys(S.seconds).filter(practiced).sort()[0];
  const misses = {}; let count = 0;
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (practiced(dayKey(d))) count++;
  if (first) for (let i = 0; i < 800; i++) {
    d.setDate(d.getDate() - 1); const k = dayKey(d);
    if (k < first) break;
    if (practiced(k)) { count++; continue; }
    const wk = mondayOf(d); misses[wk] = (misses[wk] || 0) + 1;
    if (misses[wk] > 2) break;
  }
  const wkNow = mondayOf(new Date());
  return { count, restLeft: Math.max(0, 2 - (misses[wkNow] || 0)) };
}
function weekDots() {
  const mon = new Date(mondayOf(new Date()) + "T12:00:00"), t = today();
  const first = Object.keys(S.seconds).filter(practiced).sort()[0] || t;
  let missed = 0;
  return ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((l, i) => {
    const d = new Date(mon); d.setDate(mon.getDate() + i); const k = dayKey(d);
    let cls = "";
    if (practiced(k)) cls = "on"; else if (k < t && k > first && ++missed <= 2) cls = "rest";
    if (k === t) cls += " now";
    return `<span class="${cls}" title="${k}">${l}</span>`;
  }).join("");
}

/* ================= speech ================= */
let voices = [];
function loadVoices() {
  voices = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith("de"));
  voices.sort((a, b) => score(b) - score(a));
  function score(v) {
    const n = v.name.toLowerCase();
    return (/google|premium|enhanced|neural|natural/.test(n) ? 4 : 0) + (v.lang === "de-AT" ? 2 : 0)
      + (/^(anna|petra|markus|yannick|helena)\b/.test(n) ? 1 : 0)
      - (/grandma|grandpa|rocko|shelley|eddy|flo|reed|sandy|bad news|bahh|bells|boing|bubbles|cellos|wobble|zarvox/.test(n) ? 5 : 0);
  }
}
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function voice() { if (!voices.length) loadVoices(); return voices.find(v => v.voiceURI === S.settings.voiceURI) || voices[0]; }
let warnedNoVoice = false;
async function speak(text, rate = S.settings.rate, el = null) {
  if (!("speechSynthesis" in window)) return;
  if (!voices.length) await new Promise(r => { speechSynthesis.addEventListener("voiceschanged", r, { once: true }); setTimeout(r, 1200); });
  return new Promise(res => {
    speechSynthesis.cancel();
    const v = voice();
    if (!v) { // never let an English voice read German
      if (!warnedNoVoice) { warnedNoVoice = true; alert("No German voice found on this device.\nAndroid: Settings → Text-to-speech → Google speech engine → Install voice data → Deutsch."); }
      return res();
    }
    const u = new SpeechSynthesisUtterance(text.replace(/\s*\/\s*/g, ", ").replace(/(\w)'/g, "$1"));
    u.voice = v; u.lang = v.lang; u.rate = rate;
    if (el) el.classList.add("speaking");
    u.onend = u.onerror = () => { if (el) el.classList.remove("speaking"); res(); };
    speechSynthesis.speak(u);
  });
}
const slowRate = () => Math.max(0.55, S.settings.rate - 0.25);

/* ================= feedback: haptics, sound, splash ================= */
const fx = document.getElementById("fx");
const tick = (ms = 8) => { if (S.settings.haptics && navigator.vibrate) navigator.vibrate(ms); };
let actx;
function plip(big = false) {
  if (!S.settings.sounds || music.playing) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = big ? [[784, 0], [988, .08], [1319, .16]] : [[880, 0], [1320, .07]];
    notes.forEach(([f, t]) => {
      const o = actx.createOscillator(), g = actx.createGain(), at = actx.currentTime + t;
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.06, at + .01); g.gain.exponentialRampToValueAtTime(.0001, at + .3);
      o.connect(g).connect(actx.destination); o.start(at); o.stop(at + .32);
    });
  } catch {}
}
function splash(x, y, n = 8) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const g = document.createElement("div"); g.style.cssText = `position:absolute;left:${x}px;top:${y}px`;
  g.innerHTML = '<div class="ripple"></div><div class="ripple r2"></div>';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * .4, d = 34 + Math.random() * 24;
    const p = document.createElement("div"); p.className = "drop";
    p.style.setProperty("--dx", Math.cos(a) * d + "px"); p.style.setProperty("--dy", Math.sin(a) * d + "px");
    p.style.setProperty("--rot", (a * 180 / Math.PI + 135) + "deg"); g.appendChild(p);
  }
  fx.appendChild(g); setTimeout(() => g.remove(), 900);
}
function celebrate(el, big = false) {
  const r = el.getBoundingClientRect(); splash(r.left + r.width / 2, r.top + r.height / 2, big ? 12 : 8);
  tick(18); plip(big);
}
function toast(t) { const el = h(`<div class="toast">${esc(t)}</div>`); document.body.appendChild(el); setTimeout(() => el.remove(), 2700); }
function onGoalReached() {
  tick(25); plip(true);
  const ring = document.querySelector(".ring");
  if (ring) { ring.classList.remove("done"); void ring.offsetWidth; ring.classList.add("done"); celebrate(ring, true); }
  else toast(`Tagesziel geschafft · ${S.settings.goal} min`);
}

/* ================= FSRS ================= */
const WI = Object.fromEntries(WORDS.map((w, i) => [w[0], i]));
const cardOf = i => S.cards["w" + i];
function rate(i, g) { S.cards["w" + i] = FSRS.review(cardOf(i), g); save(); }
const known = i => { const c = cardOf(i); return c && c.state === 2; };
const metIdx = () => Object.keys(S.cards).filter(k => k[0] === "w").map(k => +k.slice(1));
const solidCount = () => Object.entries(S.cards).filter(([k, c]) => k[0] === "w" && c.state === 2 && c.s >= 7).length;
function dueList(pool) {
  const now = Date.now();
  return Object.entries(S.cards).filter(([k, c]) => k[0] === "w" && c.due <= now && (!pool || pool.includes(+k.slice(1))))
    .sort((a, b) => a[1].due - b[1].due).map(([k]) => +k.slice(1));
}
function nextNew(pool) {
  if (pool) return pool.find(j => !cardOf(j)) ?? null;
  while (S.wordCursor < WORDS.length && cardOf(S.wordCursor)) S.wordCursor++;
  return S.wordCursor < WORDS.length ? S.wordCursor : null;
}
const packOf = i => PACKS.find(p => p.words.includes(WORDS[i][0]));

/* ================= helpers ================= */
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mins = s => Math.round((s || 0) / 60);
const weekSeconds = () => { const c = Date.now() - 7 * 864e5; return Object.entries(S.seconds).filter(([d]) => new Date(d + "T12:00:00") > c).reduce((a, [, s]) => a + s, 0); };
const view = document.getElementById("view");
function h(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
const I = (n, duo = false) => `<i class="${duo ? "ph-duotone" : "ph"} ph-${n}" aria-hidden="true"></i>`;
const lemma = w => w.split(" / ")[0].replace(/^(der|die|das)\s+/, "");
const splitArticle = w => { const m = w.match(/^(der|die|das)\s+(.+)$/); return m ? [m[1], m[2]] : ["", w]; };
function mount(el) { view.innerHTML = ""; view.scrollTop = 0; view.appendChild(el); }
function applyTheme() {
  const t = S.settings.theme, root = document.documentElement;
  if (t === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector("meta[name=theme-color]").content = dark ? "#0F1414" : "#FAF8F4";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

/* ================= photos (pre-fetched by tools/fetch_media.py) ================= */
const PH = typeof PHOTOS === "object" ? PHOTOS : {};
const FQ = typeof FREQ === "object" ? FREQ : {};
function photoHTML(key, icon = "image", alt = "") {
  const p = PH[key];
  const img = p ? `<img src="${esc(p.src)}" alt="${esc(alt)}" loading="lazy" decoding="async" onload="this.classList.add('ready')" onerror="this.remove()">` : "";
  return `<div class="photo">${p ? "" : `<div class="ph-wrap">${I(icon, true)}</div>`}${img}</div>`;
}
function creditHTML(key) {
  const p = PH[key]; if (!p) return "";
  return `<p class="credit">Photo: <a href="${esc(p.creditUrl)}" target="_blank" rel="noopener">${esc(p.credit)}</a> · ${esc(p.license)} · <a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">${esc(p.source)}</a></p>`;
}
function freqHTML(w) {
  const f = FQ[w]; if (f == null) return "";
  const on = Math.max(1, Math.min(5, f));
  return `<span class="freq" title="How common it is (DWDS)">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= on ? "on" : ""}"></i>`).join("")}</span>`;
}

/* ================= Tatoeba example sentences ================= */
const tatInflight = {};
let tatQueue = Promise.resolve(); // one request at a time, so Tatoeba never sees a burst
function tatoeba(word) {
  const q = lemma(word);
  const hit = tatCache.get(q); if (hit && hit.length) return Promise.resolve(hit);
  if (!navigator.onLine) return Promise.resolve(null);
  if (tatInflight[q]) return tatInflight[q];
  const url = "https://api.tatoeba.org/unstable/sentences?" + new URLSearchParams({ lang: "deu", q, sort: "relevance", limit: "50", "trans:lang": "eng", showtrans: "matching" });
  const run = () => fetch(url).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.data) return null;
    const re = new RegExp(`(^|[^\\p{L}])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "iu");
    const all = [];
    for (const s of d.data) {
      const tr = (s.translations || []).flat().find(t => t && t.lang === "eng");
      if (!tr || /\b(Tom|Mary|Maria)\b/.test(s.text)) continue;
      const n = s.text.split(/\s+/).length;
      all.push({ id: s.id, de: s.text, en: tr.text, by: s.owner || "Tatoeba", n, exact: re.test(s.text) });
    }
    const good = all.filter(x => x.exact && x.n >= 2 && x.n <= 10);
    const out = (good.length ? good : all.filter(x => x.n <= 12)).sort((a, b) => a.de.length - b.de.length).slice(0, 6)
      .map(({ id, de, en, by }) => ({ id, de, en, by }));
    if (out.length) tatCache.set(q, out); // never cache an empty answer, so it can try again later
    return out;
  }).catch(() => null);
  const p = tatQueue.then(run).finally(() => { delete tatInflight[q]; });
  tatQueue = p.then(() => new Promise(r => setTimeout(r, 250)), () => {});
  return tatInflight[q] = p;
}
const tatSrc = x => `Sentence <a href="https://tatoeba.org/en/sentences/show/${x.id}" target="_blank" rel="noopener">#${x.id}</a> by ${esc(x.by)} · Tatoeba · CC BY 2.0 FR`;

/* ================= word sheet: Wiktionary + OpenThesaurus + Tatoeba ================= */
async function lexicon(word) {
  const q = lemma(word), hit = lexCache.get(q); if (hit) return hit;
  const strip = s => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const [wk, ot] = await Promise.all([
    fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(q)}`).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch(`https://www.openthesaurus.de/synonyme/search?q=${encodeURIComponent(q)}&format=application/json`).then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  const defs = ((wk && wk.de) || []).slice(0, 2).map(e => ({ pos: e.partOfSpeech, list: (e.definitions || []).map(d => strip(d.definition)).filter(Boolean).slice(0, 3) }));
  const syn = [...new Set(((ot && ot.synsets) || []).flatMap(s => s.terms.map(t => t.term)))].filter(t => t.toLowerCase() !== q.toLowerCase() && t.length < 28).slice(0, 10);
  const syn2 = syn.filter(t => !t.toLowerCase().startsWith(q.toLowerCase() + " ("));
  const res = { defs, syn: syn2 };
  if (wk && ot) lexCache.set(q, res); // cache only complete answers
  return res;
}
function sheet(html) {
  const scrim = h(`<div class="scrim"></div>`), sh = h(`<div class="sheet" role="dialog"><div class="handle"></div>${html}</div>`);
  const close = () => { scrim.remove(); sh.remove(); };
  scrim.onclick = close; document.body.append(scrim, sh);
  let y0 = null; sh.addEventListener("touchstart", e => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sh.addEventListener("touchend", e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 80) close(); });
  return { el: sh, close };
}
function openWord(i) {
  const [de, en] = WORDS[i], [art, noun] = splitArticle(de), q = lemma(de);
  const s = sheet(`<div class="overline">Word</div>
    <div class="wordrow"><div><span class="article">${esc(art)}</span><span class="title-1" lang="de">${esc(noun)}</span></div>
      <button class="icon-btn" data-a="hear" aria-label="Hear it">${I("speaker-high")}</button></div>
    <p class="meaning"><b>${esc(en)}</b>${freqHTML(de)}</p>
    <h4 class="overline">Meaning · Wiktionary</h4><div id="defs"><div class="skeleton"></div><div class="skeleton"></div></div>
    <h4 class="overline">Similar words · OpenThesaurus</h4><div id="syn"><div class="skeleton"></div></div>
    <h4 class="overline">More examples · Tatoeba</h4><div id="exs" class="ex-list"><div class="skeleton"></div><div class="skeleton"></div></div>
    <p class="caption" style="margin-top:var(--s-5)"><a href="https://en.wiktionary.org/wiki/${encodeURIComponent(q)}#German" target="_blank" rel="noopener">Wiktionary</a> · <a href="https://www.dwds.de/wb/${encodeURIComponent(q)}" target="_blank" rel="noopener">DWDS</a> · CC BY-SA</p>`);
  s.el.querySelector('[data-a="hear"]').onclick = e => speak(de, undefined, e.currentTarget);
  const offline = '<p class="callout muted">Needs internet the first time. After that it\u2019s saved.</p>';
  lexicon(de).then(({ defs, syn }) => {
    s.el.querySelector("#defs").innerHTML = defs.length ? defs.map(d => `<p class="caption">${esc(d.pos)}</p><ol>${d.list.map(x => `<li>${esc(x)}</li>`).join("")}</ol>`).join("") : (navigator.onLine ? '<p class="callout muted">No entry found.</p>' : offline);
    s.el.querySelector("#syn").innerHTML = syn.length ? `<div class="syn">${syn.map(x => `<span lang="de">${esc(x)}</span>`).join("")}</div>` : (navigator.onLine ? '<p class="callout muted">None found.</p>' : offline);
  });
  tatoeba(de).then(list => {
    s.el.querySelector("#exs").innerHTML = list && list.length ? list.slice(0, 5).map(x => `<div class="ex"><b lang="de">${esc(x.de)}</b><span>${esc(x.en)}</span><p class="credit" style="margin-top:2px">${tatSrc(x)}</p></div>`).join("") : (navigator.onLine ? '<p class="callout muted">None found.</p>' : offline);
    s.el.querySelectorAll(".ex b").forEach(b => b.onclick = () => speak(b.textContent));
  });
}

/* ================= tile builder ================= */
function tileBuilder(item, onDone) {
  const words = item.de.split(" ");
  let order = shuffle(words); if (words.length > 1) while (order.join(" ") === item.de) order = shuffle(words);
  let wrong = 0, hinted = false;
  const el = h(`<div class="tiles"><div class="overline">Build it</div><div class="prompt" style="margin-top:var(--s-2)">${esc(item.en)}</div>
      <div class="answer"></div><div class="pool"></div>
      <div class="note" hidden><b>Why:</b> ${esc(item.note || "")}</div>${item.pa ? `<div class="pa" hidden><span class="overline">In Punjabi</span>${esc(item.pa)}</div>` : ""}</div>`);
  const ans = el.querySelector(".answer"), pool = el.querySelector(".pool");
  const draw = () => { pool.innerHTML = ""; order.forEach((w, i) => { const b = h(`<button class="tile" lang="de">${esc(w)}</button>`);
      b.onclick = e => { e.stopPropagation(); tick(6); ans.appendChild(mk(w)); order.splice(i, 1); draw(); check(); }; pool.appendChild(b); }); };
  const mk = w => { const b = h(`<button class="tile" lang="de">${esc(w)}</button>`);
    b.onclick = e => { e.stopPropagation(); if (el.classList.contains("ok")) return; tick(6); b.remove(); order.push(w); draw(); }; return b; };
  const check = () => {
    const got = [...ans.children].map(b => b.textContent);
    if (got.length !== words.length) return;
    if (got.join(" ") === item.de) {
      el.classList.add("ok"); el.querySelectorAll("[hidden]").forEach(x => x.hidden = false);
      celebrate(ans); speak(item.de + (item.en.endsWith("?") ? "?" : ".")); logEv("b", { de: item.de, wrong, hint: hinted, src: item.src || "lab" }); onDone && onDone();
    } else {
      wrong++; tick(12); ans.classList.remove("shake"); void ans.offsetWidth; ans.classList.add("shake");
      setTimeout(() => { order = shuffle(words); ans.innerHTML = ""; draw(); }, 450);
    }
  };
  el.hint = () => { hinted = true; el.querySelector(".note").hidden = false; speak(item.de); };
  draw(); return el;
}

/* ================= ring ================= */
const RING_C = 2 * Math.PI * 56;
function ringHTML(size = "") {
  return `<div class="ring ${size}"><svg viewBox="0 0 132 132"><circle class="track" cx="66" cy="66" r="56" fill="none" stroke-width="13"/>
    <circle class="fill" cx="66" cy="66" r="56" fill="none" stroke-width="13" stroke-linecap="round" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/></svg>
    <div class="center"><div class="numeral">0</div><div class="caption">of ${S.settings.goal} min</div></div></div>`;
}
function paintRing(root = document) {
  const ring = root.querySelector(".ring"); if (!ring) return;
  const m = minsToday(), g = S.settings.goal, f = Math.min(1, (S.seconds[today()] || 0) / (g * 60));
  ring.querySelector(".fill").style.strokeDashoffset = RING_C * (1 - Math.max(f, 0.015));
  ring.querySelector(".numeral").textContent = m;
  ring.querySelector(".caption").textContent = f >= 1 ? "min · goal met" : `of ${g} min`;
  ring.classList.toggle("done", f >= 1);
}

/* ================= HOME ================= */
function greeting() { const hr = new Date().getHours(); return hr < 11 ? "Guten Morgen" : hr < 18 ? "Guten Tag" : "Guten Abend"; }
function renderHome() {
  const away = S.lastVisit && Date.now() - S.lastVisit > 20 * 3600e3;
  S.lastVisit = Date.now(); save();
  const due = dueList().length, st = streakInfo(), goalMet = (S.seconds[today()] || 0) >= S.settings.goal * 60;
  const learned = p => p.words.filter(w => cardOf(WI[w])).length;
  const date = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  const sub = away ? "Schön, dass du da bist. Pick up right where you left off." : due ? `${due} word${due === 1 ? "" : "s"} ready to review` : "New words are waiting";
  const p = h(`<div class="page">
    <div class="head"><div><div class="overline">${esc(date)}</div><h1 class="title-1">${greeting()}</h1><p class="callout muted">${sub}</p></div>
      <button class="icon-btn quiet sm" data-go="home" aria-label="Back to Lena">${I("x")}</button></div>

    <div class="card">
      <div class="today">${ringHTML()}
        <div class="streak"><div class="overline">Streak</div><div class="n"><span class="numeral">${st.count}</span><span>${st.count === 1 ? "day" : "days"}</span></div>
          <div class="caption">${st.count ? `${st.restLeft} rest day${st.restLeft === 1 ? "" : "s"} left` : "Your first day starts now"}</div></div></div>
      <div class="week">${weekDots()}</div>
      <div class="today-foot"><button class="btn primary wide" id="go">${I("play")} ${goalMet ? "One more round · 3 min" : "Start a 4-min session"}</button></div>
    </div>

    <div style="margin-top:var(--s-3)">${coachTeaser()}</div>

    <section class="blk"><div class="sec"><h2 class="title-2">Word packs</h2></div>
      <div class="shelf">${PACKS.map(pk => { const l = learned(pk), n = pk.words.length; return `<button class="pack" data-pack="${pk.id}">
        ${photoHTML("pack:" + pk.id, pk.icon, pk.en)}<div class="pt" lang="de">${esc(pk.title)}</div>
        <div class="pd"><span class="caption">${l}/${n}</span><div class="bar"><i style="width:${(l / n) * 100}%"></i></div></div></button>`; }).join("")}</div>
    </section>

    <section class="blk" style="margin-top:var(--s-5)">
      <button class="card feature" data-go="lab"><div class="tile-ic">${I("puzzle-piece", true)}</div>
        <div class="tx"><div class="title-3">Sentence lab</div><div class="callout">Where does the verb go? ${Math.min(S.labCursor, LAB.length)} of ${LAB.length}</div></div>${I("caret-right")}</button>
      <button class="card soft feature" data-go="music" style="margin-top:var(--s-3)"><div class="tile-ic" style="background:var(--surface)">${I("music-notes", true)}</div>
        <div class="tx"><div class="title-3">Musik</div><div class="callout">${esc(song().title)}</div></div>${I("caret-right")}</button>
    </section>

    <section class="blk"><div class="sec"><h2 class="title-2">Say it out loud</h2><button class="link" data-go="shadow">See all</button></div>
      <div class="list">${SHADOW.slice(0, 3).map(([de, en], i) => `<div class="row"><button class="icon-btn sm" data-say="${i}" aria-label="Hear">${I("speaker-high")}</button>
        <div class="tx"><b lang="de">${esc(de)}</b><span>${esc(en)}</span></div></div>`).join("")}</div>
    </section>
  </div>`);
  p.querySelector("#go").onclick = () => startSession();
  p.querySelectorAll("[data-pack]").forEach(b => b.onclick = () => openFeed(b.dataset.pack));
  p.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go));
  p.querySelectorAll("[data-say]").forEach(b => b.onclick = () => speak(SHADOW[+b.dataset.say][0], undefined, b));
  mount(p);
  requestAnimationFrame(() => requestAnimationFrame(() => paintRing(p)));
}

/* ================= FEED + SESSION ================= */
let feed = null; // { el, pack, session: {queue, i, total, done:{}, startSec}, step }
const PATTERN = ["word", "word", "listen", "word", "build", "word", "phrase", "word"];
function openFeed(packId) { feed = { pack: packId || null, step: 0 }; go("feed"); }
function startSession() {
  const reviews = dueList().slice(0, 8);
  const fresh = []; let cursor = S.wordCursor;
  while (fresh.length < Math.max(2, 9 - reviews.length) && cursor < WORDS.length) { if (!cardOf(cursor)) fresh.push(cursor); cursor++; }
  const words = shuffle(reviews).concat(fresh).slice(0, 10);
  const q = words.map(i => ({ t: "word", i }));
  q.splice(Math.min(3, q.length), 0, { t: "listen" });
  q.splice(Math.min(7, q.length), 0, { t: "build" });
  if (q.length > 9) q.splice(10, 0, { t: "phrase" });
  q.push({ t: "end" });
  feed = { pack: null, step: 0, session: { queue: q, total: q.length - 1, seen: 0, reviewed: 0, fresh: 0, startSec: S.seconds[today()] || 0 } };
  go("feed");
}

function slideFor(item) {
  if (item.t === "word") return wordSlide(item.i);
  if (item.t === "listen") {
    const pool = [...metIdx().map(i => ({ de: WORDS[i][3], en: WORDS[i][4] })), ...S.extra];
    return listenSlide(pool.length ? pick(pool) : { de: WORDS[0][3], en: WORDS[0][4] });
  }
  if (item.t === "build") { const it = LAB[S.labCursor % LAB.length]; return buildSlide(it); }
  if (item.t === "phrase") return phraseSlide(pick(SHADOW));
  if (item.t === "drill") return drillSlide(item.d);
  return endSlide();
}
function nextEndless() {
  const type = PATTERN[feed.step++ % PATTERN.length];
  if (type !== "word") return { t: type };
  const pk = PACKS.find(p => p.id === feed.pack), pool = pk ? pk.words.map(w => WI[w]) : null;
  let i = dueList(pool)[0]; if (i == null) i = nextNew(pool);
  if (i == null) i = pick(pool || metIdx().length ? (pool || metIdx()) : [0]);
  return { t: "word", i };
}
function advance(slide, delay = 0) { setTimeout(() => { const n = slide.nextElementSibling; if (n && n.classList.contains("slide")) n.scrollIntoView({ behavior: "smooth" }); }, delay); }

function wordSlide(i) {
  const [de, en, , exDe, exEn] = WORDS[i], [art, noun] = splitArticle(de), card = cardOf(i), isNew = !card;
  const hasPhoto = !!PH[de], pk = packOf(i);
  const s = h(`<section class="slide ${hasPhoto ? "" : "no-photo"}">
    ${hasPhoto ? photoHTML(de, "image", en) + creditHTML(de) : '<div class="grow"></div>'}
    <div class="wordblock">
      <div class="overline">${isNew ? "New word" : "Review"}${pk ? " · " + esc(pk.title) : ""}</div>
      <div class="wordrow"><button class="w" style="text-align:left" aria-label="Word details"><span class="article">${esc(art)}</span><span class="display" lang="de">${esc(noun)}</span></button></div>
      <p class="meaning veil"><b>${esc(en)}</b>${freqHTML(de)}</p>
    </div>
    <div class="example"><div class="de" lang="de">${esc(exDe)}</div><div class="en veil">${esc(exEn)}</div><div class="src" hidden></div></div>
    <div class="tools">
      <button class="icon-btn" data-a="hear" aria-label="Hear">${I("speaker-high")}</button>
      <button class="icon-btn quiet" data-a="slow" aria-label="Slowly">${I("gauge")}</button>
      <button class="icon-btn quiet" data-a="show" aria-label="Show meaning">${I("eye")}</button>
      <button class="icon-btn quiet" data-a="more" aria-label="More about this word">${I("book-open-text")}</button>
    </div>
    <div class="grow"></div>
    <div class="rate">${[[1, "Again", "again"], [2, "Hard", "hard"], [3, "Good", "good"], [4, "Easy", "easy"]].map(([g, l, c]) =>
      `<button class="btn ${c}" data-g="${g}">${l}<small>${FSRS.preview(card, g)}</small></button>`).join("")}</div>
  </section>`);
  s.dataset.say = de + ". " + exDe;
  let peek = false, slow = false;
  const reveal = () => s.querySelectorAll(".veil").forEach(v => v.classList.add("open"));
  s.querySelectorAll(".veil").forEach(v => v.onclick = () => { if (!s.classList.contains("done")) peek = true; reveal(); });
  s.querySelector('[data-a="hear"]').onclick = e => speak(s.dataset.say, undefined, e.currentTarget);
  s.querySelector('[data-a="slow"]').onclick = () => { slow = true; speak(s.dataset.say, slowRate()); };
  s.querySelector('[data-a="show"]').onclick = () => { tick(); if (!s.classList.contains("done")) peek = true; reveal(); };
  s.querySelector('[data-a="more"]').onclick = () => openWord(i);
  s.querySelector(".w").onclick = () => openWord(i);
  s.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
    if (s.classList.contains("done")) return;
    const g = +b.dataset.g; rate(i, g); logEv("r", { w: de, g, peek, slow }); s.classList.add("done"); reveal();
    if (feed.session) { feed.session.seen++; isNew ? feed.session.fresh++ : feed.session.reviewed++; if (g === 1) requeue(i); }
    if (g >= 3) { celebrate(b, g === 4); const ph = s.querySelector(".photo"); if (ph) { ph.classList.remove("flash"); void ph.offsetWidth; ph.classList.add("flash"); } advance(s, 650); }
    else { tick(10); advance(s, 1100); }
    paintProgress();
  });
  // Swap in a real Tatoeba sentence (if one is ready before you see this card).
  tatoeba(de).then(list => {
    if (!list || !list.length || s.dataset.seen) return;
    const x = list[0]; s.querySelector(".example .de").textContent = x.de; s.querySelector(".example .en").textContent = x.en;
    const src = s.querySelector(".example .src"); src.innerHTML = tatSrc(x); src.hidden = false;
    s.dataset.say = de + ". " + x.de;
  });
  return s;
}
function requeue(i) {
  const q = feed.session.queue, endAt = q.findIndex(x => x.t === "end");
  q.splice(endAt, 0, { t: "word", i }); feed.session.total++;
  const endSlide = feed.el.querySelector(".slide.end"); if (endSlide) endSlide.remove();
  const s = wordSlide(i); feed.el.appendChild(s); observer.observe(s);
  const e = endSlideEl(); feed.el.appendChild(e); observer.observe(e);
}
function listenSlide(x) {
  const s = h(`<section class="slide">
    <div class="overline">Listen first</div><p class="callout muted" style="margin-top:var(--s-1)">Hear it twice before you look.</p>
    <div class="listen-stage"><button class="big-play" aria-label="Play">${I("headphones")}</button></div>
    <div class="say-text veil" lang="de">${esc(x.de)}</div><p class="callout muted veil" style="margin-top:4px">${esc(x.en)}</p>
    <div class="duo"><button class="btn quiet" data-a="slow">${I("gauge")} Slower</button><button class="btn secondary" data-a="show">${I("eye")} Show text</button></div>
  </section>`);
  s.dataset.say = x.de; s.dataset.speakEl = ".big-play"; s.dataset.logSeen = "ls";
  const bp = s.querySelector(".big-play");
  bp.onclick = () => speak(x.de, undefined, bp);
  s.querySelector('[data-a="slow"]').onclick = () => speak(x.de, slowRate(), bp);
  s.querySelector('[data-a="show"]').onclick = () => { tick(); if (!s.dataset.shown) { s.dataset.shown = 1; logEv("lshow", { de: x.de }); } s.querySelectorAll(".veil").forEach(v => v.classList.add("open")); };
  s.querySelectorAll(".veil").forEach(v => v.onclick = () => s.querySelectorAll(".veil").forEach(v => v.classList.add("open")));
  s.dataset.kind = "extra";
  return s;
}
function buildSlide(it) {
  const s = h(`<section class="slide"><div class="grow"></div></section>`);
  const tb = tileBuilder(it, () => { S.labCursor++; save(); advance(s, 1800); });
  s.dataset.kind = "extra";
  s.appendChild(tb); s.appendChild(h(`<div class="grow"></div>`));
  s.appendChild(h(`<div class="duo"><button class="btn quiet" data-a="hint">${I("lightbulb")} Hint</button><button class="btn quiet" data-a="skip">Skip</button></div>`));
  s.querySelector('[data-a="hint"]').onclick = () => tb.hint();
  s.querySelector('[data-a="skip"]').onclick = () => advance(s);
  return s;
}
function phraseSlide([de, en]) {
  const s = h(`<section class="slide">
    <div class="overline">Say it with me</div><p class="callout muted" style="margin-top:var(--s-1)">Whisper it right after the voice. Nobody hears you.</p>
    <div class="listen-stage"><button class="big-play" aria-label="Play">${I("chat-circle-dots")}</button></div>
    <div class="say-text" lang="de">${esc(de)}</div><p class="callout muted" style="margin-top:4px">${esc(en)}</p>
    <div class="duo"><button class="btn quiet" data-a="slow">${I("gauge")} Slower</button><button class="btn secondary" data-a="next">${I("check")} Said it</button></div>
  </section>`);
  s.dataset.say = de; s.dataset.speakEl = ".big-play";
  const bp = s.querySelector(".big-play");
  bp.onclick = () => speak(de, undefined, bp);
  s.querySelector('[data-a="slow"]').onclick = () => speak(de, slowRate(), bp);
  s.querySelector('[data-a="next"]').onclick = e => { logEv("say", { de }); celebrate(e.currentTarget); advance(s, 500); };
  s.dataset.kind = "extra";
  return s;
}
function endSlideEl() {
  const s = h(`<section class="slide end">${ringHTML()}<h2 class="title-1">Fertig.</h2><p class="callout muted" id="endsub"></p>
    <div class="stats3"></div>
    <div class="btns"><button class="btn primary" data-a="more">${I("play")} Keep going</button><button class="btn quiet" data-a="home">Done for now</button></div></section>`);
  s.querySelector('[data-a="more"]').onclick = () => openFeed(null);
  s.querySelector('[data-a="home"]').onclick = () => go("home");
  return s;
}
const endSlide = endSlideEl;
function paintEnd(s) {
  const ss = feed.session, m = Math.max(1, Math.round(((S.seconds[today()] || 0) - ss.startSec) / 60));
  s.querySelector(".stats3").innerHTML = `<div><span class="numeral">${ss.reviewed}</span><span class="caption">reviewed</span></div>
    <div><span class="numeral">${ss.fresh}</span><span class="caption">new words</span></div><div><span class="numeral">${m}</span><span class="caption">min</span></div>`;
  const goal = (S.seconds[today()] || 0) >= S.settings.goal * 60;
  s.querySelector("#endsub").textContent = feed.tough ? "Tough round done. The coach saw every answer." : goal ? "Today\u2019s ring is closed. Bis morgen!" : "Every minute counts toward today\u2019s ring.";
  if (!s.dataset.counted) { s.dataset.counted = 1; S.sessions++; save(); }
  const bar = document.querySelector(".feed-top .bar > i"); if (bar) bar.style.width = "100%";
  requestAnimationFrame(() => { paintRing(s); if (goal) setTimeout(() => celebrate(s.querySelector(".ring"), true), 700); });
}
function paintProgress() {
  const bar = document.querySelector(".feed-top .bar > i"); if (!bar || !feed.session) return;
  bar.style.width = Math.min(100, (feed.session.seen / feed.session.total) * 100) + "%";
}

let observer = null, userGestured = false;
addEventListener("pointerdown", () => { userGestured = true; }, { once: true, capture: true });
function renderFeed() {
  if (!feed) feed = { pack: null, step: 0 };
  const ss = feed.session, pk = PACKS.find(p => p.id === feed.pack);
  const wrap = h(`<div style="position:absolute;inset:0">
    <div class="feed-top">${ss ? `<button class="icon-btn" data-a="close" aria-label="End session">${I("x")}</button><div class="bar"><i style="width:0%"></i></div>`
      : `<div class="chip">${pk ? esc(pk.title) : "Für dich"}</div><div style="flex:1"></div>${pk ? `<button class="icon-btn" data-a="all" aria-label="All words">${I("x")}</button>` : ""}`}</div>
    <div class="feed"></div></div>`);
  feed.el = wrap.querySelector(".feed");
  mount(wrap);
  const ca = wrap.querySelector('[data-a="close"]'); if (ca) ca.onclick = () => go("home");
  const aa = wrap.querySelector('[data-a="all"]'); if (aa) aa.onclick = () => openFeed(null);
  observer = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const c = e.target; c.dataset.seen = 1;
      if (c.dataset.logSeen && !c.dataset.logged) { c.dataset.logged = 1; logEv(c.dataset.logSeen); }
      if (c.classList.contains("end")) { paintEnd(c); continue; }
      if (ss && c.dataset.kind === "extra" && !c.dataset.counted) { c.dataset.counted = 1; ss.seen++; paintProgress(); }
      if (S.settings.autoSpeak && !music.playing && c.dataset.say && !c.dataset.spoken && userGestured) {
        c.dataset.spoken = 1; speak(c.dataset.say, undefined, c.dataset.speakEl ? c.querySelector(c.dataset.speakEl) : null);
      }
      if (!ss && (c === feed.el.lastElementChild || c.nextElementSibling === feed.el.lastElementChild)) addSlides(5);
    }
  }, { root: feed.el, threshold: 0.6 });
  if (ss) ss.queue.forEach(it => { const s = slideFor(it); feed.el.appendChild(s); observer.observe(s); });
  else addSlides(6);
  paintProgress();
}
function addSlides(n) { for (let k = 0; k < n; k++) { const s = slideFor(nextEndless()); feed.el.appendChild(s); observer.observe(s); } }

/* ================= LAB ================= */
let labIdx = Math.min(S.labCursor, LAB.length - 1);
function renderLab() {
  const it = LAB[labIdx];
  const p = h(`<div class="page">
    <div class="head"><div><div class="overline">Sentence lab · ${labIdx + 1} of ${LAB.length}</div><h1 class="title-1">Where does the verb go?</h1></div></div>
    <div class="steps">${LAB.map((_, i) => `<i class="${i === labIdx ? "cur" : i < S.labCursor ? "on" : ""}"></i>`).join("")}</div>
    <div class="card" id="lb" style="margin-top:var(--s-5)"></div>
    <div class="lab-foot"><button class="icon-btn quiet" id="prev" aria-label="Previous">${I("caret-left")}</button>
      <button class="btn quiet" id="hint">${I("lightbulb")} Hint</button><button class="btn primary" id="next">Next ${I("arrow-right")}</button></div>

    <section class="blk"><div class="sec"><h2 class="title-2">Write your own</h2></div>
      <p class="callout muted" style="margin-bottom:var(--s-3)">Try a sentence. LanguageTool checks it (your text is sent to their server).</p>
      <textarea class="write" id="mine" lang="de" placeholder="Ich wohne seit zwei Jahren in Berlin." spellcheck="false"></textarea>
      <button class="btn secondary" id="check" style="margin-top:var(--s-3)">${I("check-circle")} Check my sentence</button>
      <div class="lt" id="lt"></div>
    </section>

    <section class="blk" style="margin-top:var(--s-5)"><button class="card feature" data-go="shadow"><div class="tile-ic">${I("chat-circle-dots", true)}</div>
      <div class="tx"><div class="title-3">Say it out loud</div><div class="callout">${SHADOW.length} phrases for real life and interviews</div></div>${I("caret-right")}</button></section>
  </div>`);
  const tb = tileBuilder(it, () => { S.labCursor = Math.max(S.labCursor, labIdx + 1); save(); });
  p.querySelector("#lb").appendChild(tb);
  p.querySelector("#hint").onclick = () => tb.hint();
  p.querySelector("#prev").onclick = () => { labIdx = (labIdx - 1 + LAB.length) % LAB.length; renderLab(); };
  p.querySelector("#next").onclick = () => { labIdx = (labIdx + 1) % LAB.length; renderLab(); };
  p.querySelector("[data-go]").onclick = () => go("shadow");
  p.querySelector("#check").onclick = () => checkSentence(p.querySelector("#mine").value.trim(), p.querySelector("#lt"));
  mount(p);
}
async function checkSentence(text, out) {
  if (!text) return;
  if (!navigator.onLine) { out.innerHTML = '<p class="callout muted">Needs internet.</p>'; return; }
  out.innerHTML = '<div class="skeleton"></div>';
  try {
    const r = await fetch("https://api.languagetool.org/v2/check", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ language: "de-DE", text, motherTongue: "en" }) });
    const d = await r.json(), ms = d.matches || [];
    logEv("w", { n: ms.length, cats: [...new Set(ms.map(m => m.rule && m.rule.category && m.rule.category.id).filter(Boolean))] });
    if (!ms.length) { out.innerHTML = `<div class="good">${I("check-circle")} Sieht gut aus. That looks right.</div>`; celebrate(out); speak(text); return; }
    out.innerHTML = ms.slice(0, 5).map(m => {
      const bad = text.substr(m.offset, m.length), fix = (m.replacements[0] || {}).value;
      return `<div class="hit"><mark lang="de">${esc(bad)}</mark>${fix ? ` → <span class="fix" lang="de">${esc(fix)}</span>` : ""}<div class="caption" style="margin-top:4px">${esc(m.message)}</div></div>`;
    }).join("") + `<p class="credit">Checked by LanguageTool</p>`;
  } catch { out.innerHTML = '<p class="callout muted">Couldn\u2019t reach LanguageTool. Try again later.</p>'; }
}

/* ================= SAY IT (shadow) ================= */
const recs = {};
function renderShadow() {
  const p = h(`<div class="page">
    <div class="head"><div><div class="overline">Speaking</div><h1 class="title-1">Say it out loud</h1>
      <p class="callout muted">Hear it, then say it right after. On the train, whisper. Recordings stay on this phone.</p></div>
      <button class="icon-btn quiet sm" data-a="back" aria-label="Back">${I("x")}</button></div>
    <div class="list phrases" id="sl"></div></div>`);
  p.querySelector('[data-a="back"]').onclick = () => go("home");
  const list = p.querySelector("#sl");
  SHADOW.forEach(([de, en], i) => {
    const r = h(`<div class="phrase"><div class="say-text" lang="de" style="font-size:20px;line-height:26px">${esc(de)}</div><p class="callout muted" style="margin-top:2px">${esc(en)}</p>
      <div class="acts"><button class="btn sm secondary">${I("speaker-high")} Hear</button><button class="btn sm quiet rec">${I("microphone")} Record</button>
      <button class="btn sm quiet mine" ${recs[i] ? "" : "disabled"}>${I("play")} Mine</button></div></div>`);
    const [play, rec, mine] = r.querySelectorAll("button");
    play.onclick = () => speak(de, undefined, play);
    mine.onclick = () => recs[i] && new Audio(recs[i]).play();
    let mr = null;
    rec.onclick = async () => {
      if (mr) { mr.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mr = new MediaRecorder(stream); const chunks = [];
        mr.ondataavailable = e => chunks.push(e.data);
        mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); recs[i] = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType }));
          mr = null; rec.classList.remove("live"); rec.innerHTML = I("microphone") + " Record"; mine.disabled = false;
          speak(de).then(() => new Audio(recs[i]).play()); };
        mr.start(); logEv("rec", { i }); rec.classList.add("live"); rec.innerHTML = I("stop") + " Stop"; tick(10);
      } catch { alert("Microphone not available."); }
    };
    list.appendChild(r);
  });
  mount(p);
}

/* ================= MUSIK ================= */
const music = { playing: false, audio: null, ctx: null, beatTimer: null, start: 0, last: -1, loop: null, line: 0 };
const song = () => S.songs[Math.min(S.songIdx, S.songs.length - 1)];
function coverSVG(seed) {
  const r = n => { const x = Math.sin(seed * 99.1 + n * 7.3) * 43758.5; return x - Math.floor(x); };
  const cx = 58 + r(1) * 30, cy = 18 + r(2) * 30;
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">${[10, 20, 31, 43, 56, 70, 85].map((rad, k) =>
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad}" stroke-width="${(k < 2 ? 2.2 : 1.1).toFixed(1)}" opacity="${(1 - k * 0.12).toFixed(2)}"/>`).join("")}
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" style="fill:var(--aqua);stroke:none"/></svg>`;
}
const coverHTML = (i, cls = "") => `<div class="cover ${cls}">${coverSVG(i + 1)}<div class="ct" lang="de">${esc(S.songs[i].title)}</div></div>`;

function renderMusic() {
  const st = S.settings, sg = song(), si = Math.min(S.songIdx, S.songs.length - 1);
  const p = h(`<div class="page player">
    <div class="head" style="margin-bottom:var(--s-4)"><div><div class="overline">Musik · ${st.backing === "track" && st.trackName ? "your track" : "built-in beat"}</div></div></div>
    ${coverHTML(si, music.playing ? "playing" : "")}
    <div class="np"><div><h1 class="title-2" lang="de">${esc(sg.title)}</h1><div class="caption">${st.bpm} BPM · ${sg.lines.length} lines</div></div></div>
    <div class="prog"><div class="bar"><i id="pg" style="width:0%"></i></div><div class="times"><span class="caption" id="ln">Line 1</span><span class="caption">${sg.lines.length}</span></div></div>
    <div class="ctrls">
      <button class="icon-btn ${st.showEn ? "on" : ""}" id="en" aria-label="Translation">${I("translate")}</button>
      <button class="icon-btn" id="pv" aria-label="Previous song">${I("skip-back")}</button>
      <button class="pp" id="mplay" aria-label="Play">${I(music.playing ? "pause" : "play")}</button>
      <button class="icon-btn" id="nx" aria-label="Next song">${I("skip-forward")}</button>
      <button class="icon-btn ${st.slowSong ? "on" : ""}" id="sl" aria-label="Slower voice">${I("gauge")}</button></div>
    <div class="lyrics">${sg.lines.map((l, i) => `<div class="ly" data-i="${i}"><div class="de" lang="de">${esc(l.de)}</div>${st.showEn ? `<div class="en">${esc(l.en)}</div>` : ""}</div>`).join("")}</div>

    <section class="blk"><div class="sec"><h2 class="title-2">Your songs</h2></div>
      <div class="list">${S.songs.map((s, i) => `<button class="row ${i === si ? "on" : ""}" data-s="${i}" style="width:100%;text-align:left">${coverHTML(i, "sm")}
        <div class="tx"><b lang="de">${esc(s.title)}</b><span>${s.lines.length} lines</span></div>${i === si && music.playing ? I("waveform") : ""}</button>`).join("")}</div></section>

    <details class="more" style="margin-top:var(--s-5)"><summary><div class="tile-ic" style="width:40px;height:40px;border-radius:12px">${I("music-notes", true)}</div>Backing tune${I("caret-down")}</summary><div class="in">
      <div class="field"><label>Play over</label><select class="input" id="backing"><option value="beat">Built-in beat</option><option value="track">My karaoke / instrumental track</option></select></div>
      <div class="field"><label>Add a track from your phone (stays on this phone)</label><input type="file" id="file" accept="audio/*"></div>
      <div class="grid2" style="margin-top:var(--s-4)"><div class="field"><label>Tempo (BPM)</label><input class="input" type="number" id="bpm" min="50" max="180" value="${st.bpm}"></div>
        <div class="field"><label>Beats per line</label><select class="input" id="beats"><option>4</option><option>8</option><option>16</option></select></div></div>
      <div class="grid2" style="margin-top:var(--s-4)"><div class="field"><label>Vocals start at (s)</label><input class="input" type="number" id="offset" min="0" step="0.5" value="${st.offset}"></div>
        <div class="field"><label>&nbsp;</label><button class="btn quiet" id="tap">Tap tempo</button></div></div>
      <p class="caption" style="margin-top:var(--s-3)">Play your track and tap on each beat. Set \u201cVocals start at\u201d to when the singer normally starts.</p></div></details>

    <details class="more"><summary><div class="tile-ic" style="width:40px;height:40px;border-radius:12px">${I("sparkle", true)}</div>Write a new song${I("caret-down")}</summary><div class="in">
      <div class="field"><label>Topic or words to practise</label><input class="input" id="topic" placeholder="At the doctor, weil + dass, food words"></div>
      <div class="field"><label>Feel of the tune</label><input class="input" id="feel" placeholder="Slow romantic Punjabi pop"></div>
      <button class="btn primary wide" id="gen" style="margin-top:var(--s-4)">${I("sparkle")} Write lyrics</button>
      <p class="caption" id="genmsg" style="margin-top:var(--s-2)">${st.apiKey ? "Uses your free Google AI Studio key." : "Add your Google AI Studio key in Du first."}</p></div></details>
  </div>`);
  mount(p);
  const $ = s => p.querySelector(s);
  $("#backing").value = st.backing; $("#beats").value = String(st.beats);
  const set = (k, v) => { st[k] = v; save(); };
  $("#mplay").onclick = () => { tick(); music.playing ? stopMusic() : startMusic(); };
  $("#pv").onclick = () => switchSong(-1);
  $("#nx").onclick = () => switchSong(1);
  $("#en").onclick = () => { set("showEn", !st.showEn); renderMusic(); };
  $("#sl").onclick = () => { set("slowSong", !st.slowSong); $("#sl").classList.toggle("on", st.slowSong); };
  p.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { S.songIdx = +b.dataset.s; save(); stopMusic(); renderMusic(); });
  $("#backing").onchange = e => { set("backing", e.target.value); stopMusic(); renderMusic(); };
  $("#bpm").onchange = e => set("bpm", Math.max(50, Math.min(180, +e.target.value || 90)));
  $("#beats").onchange = e => set("beats", +e.target.value);
  $("#offset").onchange = e => set("offset", Math.max(0, +e.target.value || 0));
  $("#file").onchange = async e => { const f = e.target.files[0]; if (!f) return; await idb.put("track", f); set("trackName", f.name); set("backing", "track"); stopMusic(); renderMusic(); };
  let taps = [];
  $("#tap").onclick = () => { tick(6); const t = performance.now(); taps = taps.filter(x => t - x < 3000); taps.push(t);
    if (taps.length >= 4) { const bpm = Math.round(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1))); set("bpm", bpm); $("#bpm").value = bpm; } };
  $("#gen").onclick = async () => {
    const msg = $("#genmsg"); msg.textContent = "Writing\u2026";
    try {
      const knownW = metIdx().map(i => WORDS[i][0]).slice(-40).join(", ") || "ich, du, sein, haben, gehen, kommen";
      const secs = (st.beats * 60 / st.bpm).toFixed(1);
      const out = await ai(`You write German lyrics for a learner (level A1–A2, native Punjabi/Hindi, fluent English) to be spoken rhythmically over a backing track.
Topic: ${$("#topic").value || "everyday life in Berlin"}. Feel: ${$("#feel").value || "calm pop"}.
Prefer these known words: ${knownW}. Introduce at most 5 new useful words.
Write 8 short lines, each speakable in about ${secs} seconds (roughly 5–9 words). Repeat a catchy hook line. Correct, natural German only.
Return JSON: {"title": string, "lines": [{"de": string, "en": string}]}`);
      if (!out.lines || !out.lines.length) throw new Error("No lines returned");
      S.songs.push({ title: out.title || "Neues Lied", lines: out.lines.slice(0, 16) });
      S.songIdx = S.songs.length - 1; save(); stopMusic(); renderMusic(); celebrate(document.querySelector(".player .cover"));
    } catch (err) { msg.textContent = "Couldn\u2019t write lyrics: " + err.message; }
  };
  paintMusic();
}
function switchSong(d) { const was = music.playing; stopMusic(); S.songIdx = (S.songIdx + d + S.songs.length) % S.songs.length; save(); if (cur === "music") renderMusic(); else paintMini(); if (was) startMusic(); }
async function startMusic() {
  const st = S.settings; userGestured = true;
  music.playing = true; music.last = -1; music.line = 0; paintMusic();
  if (st.backing === "track") {
    const blob = await idb.get("track");
    if (!blob) { alert("Add a track first (Backing tune)."); return stopMusic(); }
    music.audio = new Audio(URL.createObjectURL(blob)); music.audio.loop = true; music.audio.volume = 0.8;
    await music.audio.play();
  } else { music.ctx = new AudioContext(); music.start = music.ctx.currentTime + 0.1; scheduleBeat(); }
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: song().title, artist: "Ohrwurm" });
    navigator.mediaSession.setActionHandler("pause", stopMusic);
    navigator.mediaSession.setActionHandler("nexttrack", () => switchSong(1));
    navigator.mediaSession.setActionHandler("previoustrack", () => switchSong(-1));
  }
  music.loop = setInterval(tickMusic, 50);
}
function now() { return music.audio ? music.audio.currentTime : music.ctx ? music.ctx.currentTime - music.start : 0; }
function tickMusic() {
  const st = S.settings, lines = song().lines;
  const t = now() - st.offset; if (t < 0) return;
  const idx = Math.floor(t / (st.beats * 60 / st.bpm));
  if (idx === music.last) return; music.last = idx;
  music.line = idx % lines.length; paintMusic();
  if (music.audio) music.audio.volume = 0.45;
  speak(lines[music.line].de, st.slowSong ? 0.7 : Math.max(0.75, st.rate)).then(() => { if (music.audio) music.audio.volume = 0.8; });
}
function paintMusic() {
  const lines = song().lines, i = music.line;
  document.querySelectorAll(".ly").forEach(el => el.classList.toggle("now", music.playing && +el.dataset.i === i));
  const nowEl = document.querySelector(".ly.now"); if (nowEl && cur === "music") nowEl.scrollIntoView({ block: "center", behavior: "smooth" });
  const pg = document.getElementById("pg"); if (pg) pg.style.width = (music.playing ? ((i + 1) / lines.length) * 100 : 0) + "%";
  const ln = document.getElementById("ln"); if (ln) ln.textContent = "Line " + (i + 1);
  const pp = document.getElementById("mplay"); if (pp) { pp.innerHTML = I(music.playing ? "pause" : "play"); pp.setAttribute("aria-label", music.playing ? "Pause" : "Play"); }
  const cv = document.querySelector(".player > .cover"); if (cv) cv.classList.toggle("playing", music.playing);
  paintMini();
}
function paintMini() {
  const m = document.getElementById("mini"), sg = song();
  const on = music.playing && cur !== "music";
  m.classList.toggle("on", on); document.documentElement.style.setProperty("--mini", on ? "72px" : "0px");
  if (!on) return;
  m.querySelector(".cv").innerHTML = coverHTML(Math.min(S.songIdx, S.songs.length - 1), "sm");
  m.querySelector(".t").innerHTML = `<b lang="de">${esc(sg.title)}</b><span lang="de">${esc(sg.lines[music.line].de)}</span>`;
}
function scheduleBeat() {
  const ctx = music.ctx, spb = 60 / S.settings.bpm; let n = 0;
  const hit = (time, kick) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    if (kick) { o.frequency.setValueAtTime(120, time); o.frequency.exponentialRampToValueAtTime(40, time + 0.15); g.gain.setValueAtTime(0.5, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.2); }
    else { o.type = "square"; o.frequency.value = 6000; g.gain.setValueAtTime(0.03, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.04); }
    o.connect(g).connect(ctx.destination); o.start(time); o.stop(time + 0.25);
  };
  music.beatTimer = setInterval(() => {
    while (music.start + n * spb / 2 < ctx.currentTime + 0.3) { const t = music.start + n * spb / 2; hit(t, n % 4 === 0 || n % 8 === 5); if (n % 2 === 1) hit(t, false); n++; }
  }, 100);
}
function stopMusic() {
  if (!music.playing && !music.audio && !music.ctx) return;
  music.playing = false; clearInterval(music.loop); clearInterval(music.beatTimer);
  if (music.audio) { music.audio.pause(); URL.revokeObjectURL(music.audio.src); music.audio = null; }
  if (music.ctx) { music.ctx.close(); music.ctx = null; }
  speechSynthesis.cancel(); paintMusic();
}

/* ================= DU ================= */
function renderMe() {
  const st = S.settings, met = metIdx().length, solid = solidCount(), sk = streakInfo();
  const abilities = [
    [met >= 10, "Greet people and say please, thanks and sorry"],
    [met >= 30, "Say where you live and where you come from"],
    [S.labCursor >= 6, "Put the verb in the right place in simple sentences"],
    [met >= 60, "Order a coffee and ask how much something costs"],
    [S.labCursor >= 12, "Use \u201cweil\u201d and \u201cdass\u201d with the verb at the end"],
    [solid >= 80, "Follow Super Easy German at slow speed"],
  ];
  const seg = (id, opts, val) => `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const sw = (id, on) => `<label class="switch"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span></span></label>`;
  const p = h(`<div class="page">
    <div class="head"><div><div class="overline">Du</div><h1 class="title-1">What you can do</h1></div></div>
    <div class="stats">
      <div class="stat"><div class="numeral">${mins(weekSeconds())}</div><div class="caption">minutes this week</div></div>
      <div class="stat"><div class="numeral">${sk.count}</div><div class="caption">day streak</div></div>
      <div class="stat"><div class="numeral">${met}</div><div class="caption">words met</div></div>
      <div class="stat"><div class="numeral">${solid}</div><div class="caption">words that stuck</div></div></div>

    <section class="blk"><div class="sec"><h2 class="title-2">You can\u2026</h2></div>
      <div>${abilities.map(([ok, t]) => `<div class="can ${ok ? "yes" : "no"}"><span class="dot">${ok ? I("check") : ""}</span><span>${t}</span></div>`).join("")}</div></section>

    <section class="blk"><div class="sec"><h2 class="title-2">Daily rhythm</h2></div>
      <div class="list">
        <div class="field"><label>Daily goal</label>${seg("goal", [[3, "3 min"], [5, "5 min"], [10, "10 min"]], st.goal)}</div>
        <div class="set"><div class="tx"><b>Sounds</b><span>A soft note when you get it right</span></div>${sw("sounds", st.sounds)}</div>
        <div class="set"><div class="tx"><b>Haptics</b><span>A light tap on Android</span></div>${sw("haptics", st.haptics)}</div>
        <div class="set"><div class="tx"><b>Read cards aloud</b><span>When a card scrolls into view</span></div>${sw("auto", st.autoSpeak)}</div>
      </div></section>

    <section class="blk"><div class="sec"><h2 class="title-2">Look & voice</h2></div>
      <div class="list">
        <div class="field"><label>Appearance</label>${seg("theme", [["system", "System"], ["light", "Light"], ["dark", "Dark"]], st.theme)}</div>
        <div class="field"><label>German voice</label><select class="input" id="voice">${voices.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${v.lang})</option>`).join("") || "<option>No German voice found \u2014 install one in Android settings</option>"}</select></div>
        <div class="field"><label>Speech speed \u00b7 <span id="rv">${st.rate.toFixed(2)}\u00d7</span></label><input type="range" id="rate" min="0.5" max="1.2" step="0.05" value="${st.rate}"></div>
      </div></section>

    <section class="blk"><div class="sec"><h2 class="title-2">AI (optional)</h2></div>
      <div class="list">
        <div class="field"><label>Google AI Studio API key \u00b7 stays on this phone</label><input class="input" type="password" id="key" value="${esc(st.apiKey)}" placeholder="Paste your key" autocomplete="off"></div>
        <div class="field"><label>Model</label><input class="input" id="model" value="${esc(st.model)}"></div>
        <div class="field"><button class="btn secondary wide" id="more">${I("sparkle")} Make 20 new feed sentences</button><p class="caption" id="moremsg">${S.extra.length} AI sentences in your feed.</p></div>
      </div></section>

    <section class="blk"><div class="sec"><h2 class="title-2">Sources</h2></div>
      <p class="sources">Photos: Wikimedia Commons and Pexels, credited on each card. Sentences: <a href="https://tatoeba.org" target="_blank" rel="noopener">Tatoeba</a> (CC BY 2.0 FR). Meanings: <a href="https://en.wiktionary.org" target="_blank" rel="noopener">Wiktionary</a> (CC BY-SA). Synonyms: <a href="https://www.openthesaurus.de" target="_blank" rel="noopener">OpenThesaurus</a>. Word frequency: <a href="https://www.dwds.de" target="_blank" rel="noopener">DWDS</a>. Checking: <a href="https://languagetool.org" target="_blank" rel="noopener">LanguageTool</a>. Spaced repetition: FSRS (open source). Icons: Phosphor. Fonts: Manrope, Inter.</p>
      <button class="btn quiet wide" id="wipe" style="margin-top:var(--s-5)">${I("arrow-counter-clockwise")} Reset progress</button></section>
  </div>`);
  mount(p);
  const $ = s => p.querySelector(s);
  const segs = (id, fn) => p.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => { tick(); p.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle("on", x === b)); fn(b.dataset.v); });
  segs("goal", v => { st.goal = +v; save(); });
  segs("theme", v => { st.theme = v; save(); applyTheme(); });
  $("#sounds").onchange = e => { st.sounds = e.target.checked; save(); if (st.sounds) plip(); };
  $("#haptics").onchange = e => { st.haptics = e.target.checked; save(); tick(15); };
  $("#auto").onchange = e => { st.autoSpeak = e.target.checked; save(); };
  if (st.voiceURI) $("#voice").value = st.voiceURI;
  $("#voice").onchange = e => { st.voiceURI = e.target.value; save(); speak("Hallo, ich bin deine Stimme."); };
  $("#rate").oninput = e => { st.rate = +e.target.value; $("#rv").textContent = st.rate.toFixed(2) + "\u00d7"; save(); };
  $("#rate").onchange = () => speak("So schnell spreche ich jetzt.");
  $("#key").onchange = e => { st.apiKey = e.target.value.trim(); save(); };
  $("#model").onchange = e => { st.model = e.target.value.trim() || DEFAULTS.settings.model; save(); };
  $("#wipe").onclick = () => { if (confirm("Reset all progress? Your settings, key and songs are kept.")) {
    S = { ...structuredClone(DEFAULTS), settings: st, songs: S.songs }; save(); renderMe(); } };
  $("#more").onclick = async () => {
    const m = $("#moremsg"); m.textContent = "Writing\u2026";
    try {
      const knownW = metIdx().map(i => WORDS[i][0]).join(", ") || WORDS.slice(0, 30).map(w => w[0]).join(", ");
      const out = await ai(`Write 20 short, natural German sentences (A1–A2) for a learner living in Berlin who needs German for work and daily life.
Use mostly these known words: ${knownW}. Vary situations: train, office, café, flatmates, doctor, job interview. Max 10 words each.
Return JSON: {"sentences": [{"de": string, "en": string}]}`);
      S.extra = [...S.extra, ...(out.sentences || [])].slice(-300); save(); m.textContent = `${S.extra.length} AI sentences in your feed.`;
    } catch (err) { m.textContent = "Couldn\u2019t generate: " + err.message; }
  };
}

/* ================= AI (Google Gemini, free tier) ================= */
async function ai(prompt, opts = {}) {
  const st = S.settings;
  if (!st.apiKey) throw new Error("add your API key in Du");
  if (!navigator.onLine) throw new Error("you\u2019re offline \u2014 try again on Wi-Fi");
  const n = S.aiCalls[today()] || 0; if (n >= 300) throw new Error("daily safety limit reached (300)");
  S.aiCalls = { [today()]: n + 1 }; save();
  // If a model is busy (free tier spikes), wait a moment and fall back to lighter models.
  const models = [...new Set([...(opts.models || [st.model, "gemini-flash-latest"]), "gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash-lite"])];
  const contents = Array.isArray(prompt) ? prompt : [{ role: "user", parts: [{ text: prompt }] }];
  let last = "";
  for (let k = 0; k < models.length; k++) {
    if (k) await new Promise(res => setTimeout(res, 1200 * k));
    let r, j;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 35000); // never hang forever
    const gen = { responseMimeType: "application/json", temperature: 0.9 };
    if (/2\.5/.test(models[k])) gen.thinkingConfig = { thinkingBudget: 0 }; // faster answers
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(models[k])}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": st.apiKey }, signal: ctl.signal,
        body: JSON.stringify({ contents, generationConfig: gen, ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}) }),
      });
      j = await r.json();
    } catch (e) { last = e.name === "AbortError" ? "Gemini took too long to answer" : "network problem"; continue; }
    finally { clearTimeout(timer); }
    if (r.ok) {
      const txt = (j.candidates?.[0]?.content?.parts || []).map(x => x.text || "").join("");
      try { return JSON.parse(txt.replace(/^```(json)?|```$/g, "").trim()); } catch { last = "the answer came back incomplete"; continue; }
    }
    last = j.error?.message || "HTTP " + r.status;
    if (![429, 500, 503, 504, 404].includes(r.status)) break; // e.g. a wrong key: no point retrying
  }
  throw new Error(/high demand|overloaded|UNAVAILABLE/i.test(last) ? "Gemini is busy right now. Try again in a minute." : last);
}

/* ================= navigation ================= */
const TABS = [["home", "Lena", "chat-teardrop-text"], ["feed", "Feed", "cards"], ["lab", "Lab", "puzzle-piece"], ["music", "Musik", "music-notes"], ["me", "Du", "user-circle"]];
const RENDER = { home: renderTeacher, today: renderHome, feed: renderFeed, lab: renderLab, music: renderMusic, me: renderMe, shadow: renderShadow, coach: renderCoach };
let cur = "home";
const nav = document.getElementById("tabs");
nav.innerHTML = TABS.map(([id, label, icon]) => `<button data-tab="${id}"><span class="pill">${I(icon)}</span>${label}</button>`).join("");
nav.querySelectorAll("button").forEach(b => b.onclick = () => { tick(6); if (b.dataset.tab === "feed") feed = null; go(b.dataset.tab); });
function go(tab) {
  if (!music.playing) speechSynthesis.cancel();
  document.querySelectorAll(".scrim, .sheet").forEach(x => x.remove());
  cur = tab;
  const map = { shadow: "lab", coach: "home", today: "home" };
  nav.querySelectorAll("button").forEach(x => x.classList.toggle("on", x.dataset.tab === (map[tab] || tab)));
  RENDER[tab](); paintMini();
}
document.getElementById("mini").onclick = e => { if (e.target.closest(".mpp")) return; go("music"); };
document.querySelector("#mini .mpp").onclick = () => stopMusic();
applyTheme();
go("home");

if ("serviceWorker" in navigator) {
  // Updates: check whenever the app comes back to the front, and reload quietly when a new version takes over
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").then(reg => {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && navigator.onLine) reg.update().catch(() => {}); });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadSW || reloading) return;
    const busy = (typeof music !== "undefined" && music.playing) || document.querySelector(".feed .slide");
    if (busy) { toast("New version ready. It loads next time you open Ohrwurm."); return; }
    reloading = true; location.reload();
  });
}
