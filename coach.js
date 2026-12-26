/* Ohrwurm coach — watches how you learn (on this phone), finds patterns, and pushes you.
   Pattern-finding runs offline. With a Google AI Studio key, Gemini writes the report and targeted drills.
   Only learning stats and German practice words are sent to Gemini: no name, no recordings. */
"use strict";

/* ---------- 1. the learning log (stays on this phone) ---------- */
function logEv(k, o = {}) {
  if (!Array.isArray(S.log)) S.log = [];
  S.log.push({ t: Date.now(), k, ...o });
  if (S.log.length > 900) S.log = S.log.slice(-900);
  save();
}

/* ---------- 2. patterns, computed locally ---------- */
const HOURS = [["morning", 5, 12], ["afternoon", 12, 17], ["evening", 17, 22], ["night", 22, 29]];
const bucketOf = t => { const hr = new Date(t).getHours(), x = hr < 5 ? hr + 24 : hr; return (HOURS.find(([, a, b]) => x >= a && x < b) || HOURS[3])[0]; };
const wordType = i => { const [de, en] = WORDS[i]; return /^(der|die|das) /.test(de) ? "nouns" : /^to /.test(en) || /^(können|müssen|wollen|sollen|dürfen|mögen)$/.test(de) ? "verbs" : "small words"; };
const WHEN = { morning: "in the morning", afternoon: "in the afternoon", evening: "in the evening", night: "at night" };
const pct = (a, b) => b ? Math.round((a / b) * 100) : 0;
const uniq = a => [...new Set(a)];

function patterns() {
  const L = S.log || [], since = Date.now() - 21 * 864e5, recent = L.filter(e => e.t > since);
  const R = recent.filter(e => e.k === "r"), B = recent.filter(e => e.k === "b"), T = recent.filter(e => e.k === "t");
  const cards = Object.entries(S.cards).filter(([k]) => k[0] === "w").map(([k, c]) => ({ i: +k.slice(1), c })).filter(x => WORDS[x.i]);
  const missCount = {}; R.filter(e => e.g === 1).forEach(e => { missCount[e.w] = (missCount[e.w] || 0) + 1; });
  const weak = cards.map(x => ({ w: WORDS[x.i][0], i: x.i, score: (missCount[WORDS[x.i][0]] || 0) * 3 + x.c.lapses * 2 + Math.max(0, x.c.d - 5) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8);

  const byType = {}; R.forEach(e => { const i = WI[e.w]; if (i == null) return; const ty = wordType(i); (byType[ty] ||= { n: 0, miss: 0 }); byType[ty].n++; if (e.g <= 2) byType[ty].miss++; });
  const byTime = {}; R.forEach(e => { const b = bucketOf(e.t); (byTime[b] ||= { n: 0, miss: 0 }); byTime[b].n++; if (e.g <= 2) byTime[b].miss++; });

  const hardBuilds = uniq(B.filter(e => e.wrong >= 2 || e.hint).map(e => e.de)).slice(0, 6);
  const endVerb = B.filter(e => /\b(kann|muss|will|soll|darf|möchte|weil|dass|habe|hat|bin|ist)\b/.test(e.de));
  const ls = recent.filter(e => e.k === "ls").length, lshow = recent.filter(e => e.k === "lshow").length;
  const W = recent.filter(e => e.k === "w"), wcats = {}; W.forEach(e => (e.cats || []).forEach(c => { wcats[c] = (wcats[c] || 0) + 1; }));
  const days = Object.entries(S.seconds).filter(([d, s]) => new Date(d + "T12:00:00") > since && s >= 60).length;
  const mins = Math.round(Object.entries(S.seconds).filter(([d]) => new Date(d + "T12:00:00") > since).reduce((a, [, s]) => a + s, 0) / 60);

  return {
    answers: R.length, again: R.filter(e => e.g === 1).length, easy: R.filter(e => e.g === 4).length,
    peeked: R.filter(e => e.peek).length, peekedThenGood: R.filter(e => e.peek && e.g >= 3).length,
    slowUsed: R.filter(e => e.slow).length, weak, byType, byTime,
    builds: B.length, buildWrong: B.reduce((a, e) => a + (e.wrong || 0), 0), buildHints: B.filter(e => e.hint).length, hardBuilds,
    endVerbBuilds: endVerb.length, endVerbMiss: endVerb.filter(e => e.wrong >= 1 || e.hint).length,
    translations: T.length, translationsMissed: T.filter(e => !e.ok).length, missedTranslations: uniq(T.filter(e => !e.ok).map(e => e.de)).slice(0, 5),
    listens: ls, listenShowText: lshow, writes: W.length, writeIssues: W.reduce((a, e) => a + (e.n || 0), 0), writeCats: wcats,
    chats: recent.filter(e => e.k === "chat").length, chatFixed: recent.filter(e => e.k === "chat" && e.fix).length, chatVoice: recent.filter(e => e.k === "chat" && e.voice).length,
    said: recent.filter(e => e.k === "say").length, recorded: recent.filter(e => e.k === "rec").length,
    activeDays21: days, minutes21: mins, sessions: S.sessions, wordsMet: cards.length, solid: solidCount(),
  };
}

/* Plain-language findings, no AI needed. Each: [icon, title, detail] */
function insights(p) {
  const out = [];
  if (p.answers < 15) return [["hourglass", "Still getting to know you", `Patterns show up after about 15 answers. You're at ${p.answers}. A couple of sessions will do it.`]];
  if (p.peeked >= 5 && pct(p.peeked, p.answers) >= 40)
    out.push(["eye", `You peek ${pct(p.peeked, p.answers)}% of the time`, `And then rate ${pct(p.peekedThenGood, Math.max(1, p.peeked))}% of those Good or Easy. Say the meaning in your head first, then look. Otherwise you're grading your eyes, not your memory.`]);
  const types = Object.entries(p.byType).filter(([, v]) => v.n >= 5).map(([k, v]) => [k, pct(v.miss, v.n)]).sort((a, b) => b[1] - a[1]);
  if (types.length >= 2 && types[0][1] - types[types.length - 1][1] >= 15)
    out.push(["shuffle", `${types[0][0][0].toUpperCase() + types[0][0].slice(1)} slip the most`, `You miss ${types[0][1]}% of ${types[0][0]} and only ${types[types.length - 1][1]}% of ${types[types.length - 1][0]}. The tough round loads up on them.`]);
  if (p.endVerbBuilds >= 3 && pct(p.endVerbMiss, p.endVerbBuilds) >= 40)
    out.push(["arrow-line-right", "The verb-at-the-end rule trips you", `${p.endVerbMiss} of ${p.endVerbBuilds} sentences with kann/muss/weil/dass needed a retry or a hint. This is the #1 thing interviewers notice.`]);
  else if (p.builds >= 4 && pct(p.buildWrong + p.buildHints, p.builds) >= 60)
    out.push(["puzzle-piece", "Word order needs more reps", `${p.buildWrong} wrong tries and ${p.buildHints} hints across ${p.builds} sentences.`]);
  const times = Object.entries(p.byTime).filter(([, v]) => v.n >= 6).map(([k, v]) => [k, pct(v.miss, v.n)]).sort((a, b) => a[1] - b[1]);
  if (times.length >= 2 && times[times.length - 1][1] - times[0][1] >= 15)
    out.push(["sun-horizon", `You're sharpest ${WHEN[times[0][0]]}`, `${times[0][1]}% misses ${WHEN[times[0][0]]} vs ${times[times.length - 1][1]}% ${WHEN[times[times.length - 1][0]]}. Do new words ${WHEN[times[0][0]]}, reviews later.`]);
  if (p.listens >= 4 && pct(p.listenShowText, p.listens) >= 60)
    out.push(["ear", "You lean on the text when listening", `You tapped Show text on ${pct(p.listenShowText, p.listens)}% of listening cards. Play it twice before you look. That's the skill a real conversation needs.`]);
  if (p.easy >= 8 && pct(p.easy, p.answers) >= 45)
    out.push(["lightning", "Lots of Easy taps", `${pct(p.easy, p.answers)}% Easy. If that's honest, great. If not, those words vanish for weeks and come back forgotten.`]);
  if (p.chats >= 10 && p.chatVoice === 0)
    out.push(["microphone", "You only type to Lena", `${p.chats} messages, none spoken. Tap the mic and say it out loud. Mistakes are fine, that's the point.`]);
  else if (p.chats >= 10 && pct(p.chatFixed, p.chats) >= 50)
    out.push(["chat-teardrop-text", `Lena corrects ${pct(p.chatFixed, p.chats)}% of your messages`, "Read each “Better” card out loud once before you reply."]);
  if (p.said + p.recorded + p.chatVoice < 2 && p.answers >= 30)
    out.push(["microphone", "You're not speaking yet", "You've barely said anything out loud. Whisper counts. Two phrases a day in Say it out loud."]);
  if (!out.length) out.push(["check-circle", "No weak spot stands out", `${p.answers} answers, ${pct(p.again, p.answers)}% misses. Solid. Time to raise the bar with a tough round.`]);
  return out.slice(0, 4);
}

/* ---------- 3. Gemini: the report and drills ---------- */
const TONE = {
  gentle: "Warm and encouraging, but honest about mistakes.",
  firm: "Direct and honest like a good coach. Name mistakes plainly. No fluff, no empty praise.",
  tough: "Blunt and demanding, like a strict but caring trainer. Call out shortcuts (peeking, easy taps, avoiding speaking) directly. Never insult, and never guilt-trip about missed days.",
};
async function askCoach() {
  const p = patterns(), lvl = S.settings.intensity || "firm";
  const vocab = metIdx().map(i => WORDS[i][0]).slice(0, 80);
  const out = await ai(`You are the personal German coach inside a learning app. Learner: native Punjabi and Hindi speaker, fluent English, lives in Berlin, wants to pass a job interview in German in about 6 months. Loves music, short attention span, nervous about speaking. Level A1 going to A2.
Tone: ${TONE[lvl]}
Here is what the app measured over the last 3 weeks (JSON): ${JSON.stringify({ ...p, weak: p.weak.map(x => x.w) })}
Local findings already shown to the learner: ${JSON.stringify(insights(p).map(x => x[1]))}
Words the learner has met: ${vocab.join(", ")}

Write a short coaching report and targeted drills. Rules:
- Base everything on the data. Find patterns the local findings missed. If there is little data, say so and keep drills basic.
- "message": 2 to 4 sentences, second person, specific numbers.
- "rule": the single grammar point that would help most now, explained simply. "punjabi" compares it to Punjabi or Hindi word order in one sentence (Latin letters).
- "drills": ${lvl === "tough" ? 10 : 8} items mixing "build" (put words in order) and "translate" (English to German). Use the weak words and the rule. Mostly the learner's known vocabulary.${lvl === "tough" ? " Level A2, longer sentences, more verb-at-the-end." : " Level A1 to A2."}
- Each "de" must be correct, natural standard German. For "build": 3 to 9 words, no final punctuation. "note": one short line on why.
Return JSON: {"headline": string (max 8 words), "message": string, "patterns": [{"title": string, "detail": string}] (max 3), "rule": {"title": string, "explain": string, "example_de": string, "example_en": string, "punjabi": string}, "drills": [{"type": "build"|"translate", "en": string, "de": string, "note": string}]}`);
  const str = v => typeof v === "string" ? v.trim() : "";
  const report = {
    headline: str(out.headline) || "Your coach report", message: str(out.message),
    patterns: (out.patterns || []).filter(x => x && str(x.title)).slice(0, 3).map(x => ({ title: str(x.title), detail: str(x.detail) })),
    rule: out.rule && str(out.rule.title) ? { title: str(out.rule.title), explain: str(out.rule.explain), de: str(out.rule.example_de), en: str(out.rule.example_en), pa: str(out.rule.punjabi) } : null,
    drills: (out.drills || []).filter(d => d && str(d.de) && str(d.en) && (d.type === "build" || d.type === "translate"))
      .map(d => ({ type: d.type, de: d.type === "build" ? str(d.de).replace(/[.!?]+$/, "").replace(/\s+/g, " ") : str(d.de), en: str(d.en), note: str(d.note), src: "coach" }))
      .filter(d => d.type !== "build" || d.de.split(" ").length <= 10).slice(0, 12),
  };
  S.coach = { at: Date.now(), lvl, report }; save();
  return report;
}

/* ---------- 4. the tough round ---------- */
function toughQueue() {
  const p = patterns(), lvl = S.settings.intensity || "firm", q = [];
  const aiDrills = S.coach && S.coach.report && Date.now() - S.coach.at < 3 * 864e5 ? S.coach.report.drills : [];
  const weakIdx = p.weak.map(x => x.i);
  // weak words come back as cards, plus their example sentence to translate
  weakIdx.slice(0, lvl === "tough" ? 5 : 4).forEach(i => q.push({ t: "word", i }));
  weakIdx.slice(0, 3).forEach(i => q.push({ t: "drill", d: { type: "translate", de: WORDS[i][3], en: WORDS[i][4], note: `Uses “${WORDS[i][0]}”.`, src: "weak" } }));
  // sentences you struggled to build
  p.hardBuilds.forEach(de => { const it = LAB.find(x => x.de === de); if (it) q.push({ t: "drill", d: { ...it, type: "build", src: "lab" } }); });
  aiDrills.forEach(d => q.push({ t: "drill", d }));
  if (q.length < 6) { // not enough data yet: practise the trickiest Lab rules
    LAB.filter(x => /END|position 2/.test(x.note || "")).slice(0, 6 - q.length).forEach(it => q.push({ t: "drill", d: { ...it, type: lvl === "gentle" ? "build" : "translate", src: "lab" } }));
  }
  const words = q.filter(x => x.t === "word"), drills = shuffle(q.filter(x => x.t === "drill"));
  const mixed = []; while (words.length || drills.length) { if (drills.length) mixed.push(drills.shift()); if (words.length) mixed.push(words.shift()); if (drills.length) mixed.push(drills.shift()); }
  return mixed.slice(0, lvl === "tough" ? 16 : 12);
}
function startTough() {
  const q = toughQueue(); q.push({ t: "end" });
  logEv("tough", { n: q.length - 1 });
  feed = { pack: null, step: 0, tough: true, session: { queue: q, total: q.length - 1, seen: 0, reviewed: 0, fresh: 0, startSec: S.seconds[today()] || 0 } };
  go("feed");
}
function drillSlide(d) {
  if (d.type === "build") {
    const s = h(`<section class="slide"><div class="grow"></div></section>`);
    const tb = tileBuilder(d, () => advance(s, 1600));
    s.dataset.kind = "extra"; s.appendChild(tb); s.appendChild(h(`<div class="grow"></div>`));
    const hard = (S.settings.intensity || "firm") === "tough";
    s.appendChild(h(`<div class="duo">${hard ? "" : `<button class="btn quiet" data-a="hint">${I("lightbulb")} Hint</button>`}<button class="btn quiet" data-a="skip">Skip</button></div>`));
    const hb = s.querySelector('[data-a="hint"]'); if (hb) hb.onclick = () => tb.hint();
    s.querySelector('[data-a="skip"]').onclick = () => { logEv("b", { de: d.de, wrong: 9, hint: true, src: d.src }); advance(s); };
    return s;
  }
  return translateSlide(d);
}
const norm = t => t.toLowerCase().replace(/ß/g, "ss").replace(/[.,!?;:„“”"'’]/g, " ").replace(/\s+/g, " ").trim();
function translateSlide(d) {
  const s = h(`<section class="slide">
    <div class="grow"></div>
    <div class="overline">Say it in German</div>
    <div class="say-text" style="margin-top:var(--s-2)">${esc(d.en)}</div>
    <textarea class="write" lang="de" rows="2" placeholder="Type it in German…" spellcheck="false" autocomplete="off" autocapitalize="sentences" style="margin-top:var(--s-5)"></textarea>
    <div class="tr-out" hidden></div>
    <div class="grow"></div>
    <div class="duo tr-act"><button class="btn quiet" data-a="give">I don’t know</button><button class="btn primary" data-a="check">${I("check")} Check</button></div>
  </section>`);
  s.dataset.kind = "extra";
  const ta = s.querySelector("textarea"), out = s.querySelector(".tr-out"), act = s.querySelector(".tr-act");
  const finish = ok => { logEv("t", { de: d.de, ok, src: d.src }); };
  const show = (mine, ok) => {
    // mark the words that are wrong or in the wrong place (longest common subsequence)
    const want = norm(d.de).split(" "), raw = mine ? mine.split(/\s+/) : [], have = raw.map(norm);
    const m = have.length, n = want.length, T = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let x = m - 1; x >= 0; x--) for (let y = n - 1; y >= 0; y--) T[x][y] = have[x] === want[y] ? T[x + 1][y + 1] + 1 : Math.max(T[x + 1][y], T[x][y + 1]);
    const keep = new Set(); for (let x = 0, y = 0; x < m && y < n;) { if (have[x] === want[y]) { keep.add(x); x++; y++; } else if (T[x + 1][y] >= T[x][y + 1]) x++; else y++; }
    const mineHTML = raw.map((w, k) => keep.has(k) ? esc(w) : `<mark>${esc(w)}</mark>`).join(" ");
    out.innerHTML = `${ok ? `<div class="good">${I("check-circle")} Genau.</div>` : mine ? `<div class="hit"><span class="caption">You wrote</span><div lang="de">${mineHTML}</div></div>` : ""}
      <div class="answer-de"><span class="caption">German</span><div lang="de">${esc(d.de)}</div>${d.note ? `<p class="caption" style="margin-top:4px">${esc(d.note)}</p>` : ""}</div>`;
    out.hidden = false; ta.hidden = true; speak(d.de);
    if (ok) { act.innerHTML = `<button class="btn primary wide" data-a="next">Next ${I("arrow-right")}</button>`; }
    else act.innerHTML = mine ? `<button class="btn quiet" data-a="miss">I missed it</button><button class="btn secondary" data-a="had">I had it</button>`
      : `<button class="btn primary wide" data-a="next">Got it ${I("arrow-right")}</button>`;
    act.querySelectorAll("button").forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === "had") { finish(true); celebrate(b); } else if (a === "miss") { finish(false); tick(10); }
      advance(s, a === "had" ? 600 : 300);
    });
  };
  s.querySelector('[data-a="check"]').onclick = () => {
    const mine = ta.value.trim(); if (!mine) { ta.focus(); return; }
    const ok = norm(mine) === norm(d.de);
    if (ok) { finish(true); celebrate(ta); }
    show(mine, ok);
  };
  s.querySelector('[data-a="give"]').onclick = () => { finish(false); show("", false); };
  return s;
}

/* ---------- 5. the coach screen ---------- */
function coachTeaser() {
  const p = patterns(), ins = insights(p)[0], has = S.coach && S.coach.report;
  const line = has && Date.now() - S.coach.at < 7 * 864e5 ? S.coach.report.headline : ins[1];
  return `<button class="card feature coach-card" data-go="coach"><div class="tile-ic">${I("target", true)}</div>
    <div class="tx"><div class="overline">Your coach</div><div class="title-3" style="margin-top:2px">${esc(line)}</div></div>${I("caret-right")}</button>`;
}
function renderCoach() {
  const st = S.settings, lvl = st.intensity || "firm", p = patterns(), ins = insights(p), rep = S.coach && S.coach.report;
  const ago = S.coach ? Math.round((Date.now() - S.coach.at) / 36e5) : null;
  const n = toughQueue().length;
  const pg = h(`<div class="page coach">
    <div class="head"><div><div class="overline">Coach</div><h1 class="title-1">How you learn</h1>
      <p class="callout muted">Watched on this phone over the last 3 weeks. ${p.answers} answers, ${p.activeDays21} active day${p.activeDays21 === 1 ? "" : "s"}.</p></div>
      <button class="icon-btn quiet sm" data-a="back" aria-label="Back">${I("x")}</button></div>

    <div class="field" style="margin-top:var(--s-2)"><label>How hard should I push?</label>
      <div class="seg" id="lvl">${[["gentle", "Gentle"], ["firm", "Firm"], ["tough", "Tough"]].map(([v, l]) => `<button data-v="${v}" class="${v === lvl ? "on" : ""}">${l}</button>`).join("")}</div></div>

    <button class="btn primary wide" data-a="tough" style="margin-top:var(--s-5)">${I("barbell")} Tough round · ${n} drills</button>
    <p class="caption" style="text-align:center;margin-top:var(--s-2)">Your weak words, the sentences you got wrong${rep ? ", and the coach’s drills" : ""}.</p>

    <section class="blk"><div class="sec"><h2 class="title-2">What I see</h2></div>
      <div class="list">${ins.map(([ic, t, d]) => `<div class="row insight"><div class="tile-ic sm">${I(ic, true)}</div><div class="tx"><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`).join("")}</div>
    </section>

    ${p.weak.length ? `<section class="blk"><div class="sec"><h2 class="title-2">Words that keep slipping</h2></div>
      <div class="syn chips">${p.weak.map(x => `<button data-w="${x.i}" lang="de">${esc(x.w)}</button>`).join("")}</div></section>` : ""}

    <section class="blk" id="ai"><div class="sec"><h2 class="title-2">Coach report</h2>${rep && ago != null ? `<span class="caption">${ago < 1 ? "just now" : ago < 24 ? ago + " h ago" : Math.round(ago / 24) + " d ago"}</span>` : ""}</div>
      <div id="rep"></div></section>
  </div>`);
  const repEl = pg.querySelector("#rep");
  const paint = r => {
    if (!aiOn()) {
      repEl.innerHTML = `<div class="card soft"><div class="title-3">Turn on the AI coach (free)</div>
        <p class="callout" style="margin-top:var(--s-2)">With a free AI key, the coach reads these patterns, explains the one rule you need most (compared with Punjabi), and writes drills just for you.</p>
        <ol class="steps-list callout"><li>Open <b>console.groq.com</b> and sign in with your personal Gmail.</li><li>Go to <b>API Keys</b> → <b>Create API Key</b>, and copy it.</li><li>Paste it in <b>Profile → AI</b>. It stays on this phone.</li></ol>
        <button class="btn secondary" data-a="du" style="margin-top:var(--s-3)">${I("key")} Go to Profile → AI</button></div>`;
      repEl.querySelector('[data-a="du"]').onclick = () => go("me");
      return;
    }
    repEl.innerHTML = (r ? `<div class="card report">
        <div class="title-2">${esc(r.headline)}</div>${r.message ? `<p class="body" style="margin-top:var(--s-2)">${esc(r.message)}</p>` : ""}
        ${r.patterns.map(x => `<div class="pat"><b>${esc(x.title)}</b><span class="callout muted">${esc(x.detail)}</span></div>`).join("")}
      </div>
      ${r.rule ? `<div class="card rule" style="margin-top:var(--s-3)"><div class="overline">The one rule to fix now</div><div class="title-3" style="margin-top:4px">${esc(r.rule.title)}</div>
        <p class="callout" style="margin-top:var(--s-2)">${esc(r.rule.explain)}</p>
        ${r.rule.de ? `<button class="example" data-say="${esc(r.rule.de)}"><div class="de" lang="de">${esc(r.rule.de)}</div><div class="en">${esc(r.rule.en)}</div></button>` : ""}
        ${r.rule.pa ? `<div class="pa"><span class="overline">In Punjabi</span>${esc(r.rule.pa)}</div>` : ""}</div>` : ""}`
      : `<p class="callout muted">Ask the coach to read your patterns. It takes about 10 seconds.</p>`) +
      `<button class="btn ${r ? "quiet" : "secondary"} wide" data-a="ask" style="margin-top:var(--s-3)">${I("sparkle")} ${r ? "Ask again" : "Ask the coach"}</button>
       <p class="caption" style="margin-top:var(--s-2)">Sends your learning stats and practice words to the AI (Groq or Gemini). Nothing personal.</p><div id="askmsg" class="caption"></div>`;
    repEl.querySelectorAll("[data-say]").forEach(b => b.onclick = () => speak(b.dataset.say));
    repEl.querySelector('[data-a="ask"]').onclick = async e => {
      const b = e.currentTarget, m = repEl.querySelector("#askmsg");
      b.disabled = true; m.textContent = "";
      const t0 = Date.now(), paintWait = () => { const sec = Math.round((Date.now() - t0) / 1000); b.innerHTML = `${I("sparkle")} Reading your patterns… ${sec ? sec + " s" : ""}`; };
      paintWait(); const iv = setInterval(paintWait, 1000);
      try { await askCoach(); clearInterval(iv); tick(); if (cur === "coach") renderCoach(); }
      catch (err) { clearInterval(iv); b.disabled = false; b.innerHTML = `${I("sparkle")} Try again`; m.textContent = "Couldn’t reach the coach: " + err.message; }
    };
  };
  paint(rep);
  pg.querySelector('[data-a="back"]').onclick = () => go(prevPage === "coach" ? "me" : prevPage);
  pg.querySelector('[data-a="tough"]').onclick = () => startTough();
  pg.querySelectorAll("#lvl button").forEach(b => b.onclick = () => { tick(); st.intensity = b.dataset.v; save(); renderCoach(); });
  pg.querySelectorAll("[data-w]").forEach(b => b.onclick = () => openWord(+b.dataset.w));
  mount(pg);
}
