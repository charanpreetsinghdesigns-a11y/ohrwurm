/* Extra feed cards so the Feed covers every skill:
   gap = fill the blank (reading + grammar), pick = listen and choose (listening),
   say-in-German = translate (writing, from coach.js), song = a bit of this week's song (listening + music). */
"use strict";

/* Sentences with a word we can blank out: [wordIndex, before, answer, after] */
let GAPS = null;
function gapPool() {
  if (GAPS) return GAPS;
  GAPS = [];
  WORDS.forEach(([de, , , ex], i) => {
    const [, noun] = splitArticle(de), forms = noun.split(/\s*\/\s*/).filter(f => f.length > 1);
    for (const f of forms) {
      const re = new RegExp(`(^|[^\\p{L}])(${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=[^\\p{L}]|$)`, "iu");
      const m = ex.match(re);
      if (m) { const at = m.index + m[1].length; GAPS.push([i, ex.slice(0, at), ex.slice(at, at + m[2].length), ex.slice(at + m[2].length)]); break; }
    }
  });
  return GAPS;
}
const sameKind = (a, b) => !!splitArticle(WORDS[a][0])[0] === !!splitArticle(WORDS[b][0])[0];

function gapSlide() {
  const pool = gapPool(), met = new Set(metIdx());
  const mine = pool.filter(g => met.has(g[0]));
  const [i, before, answer, after] = pick(mine.length >= 3 ? mine : pool);
  const others = shuffle(pool.filter(g => g[0] !== i && sameKind(g[0], i) && g[2].toLowerCase() !== answer.toLowerCase())).slice(0, 3).map(g => g[2]);
  const fit = w => /^[A-ZÄÖÜ]/.test(answer) && !/^[A-ZÄÖÜ]/.test(w) && before.trim() === "" ? w[0].toUpperCase() + w.slice(1) : w;
  const opts = shuffle([answer, ...others.map(fit)]);
  const s = h(`<section class="slide">
    <div class="grow"></div>
    <div class="overline">Fill the gap</div>
    <div class="gap-sent" lang="de">${esc(before)}<button class="blank" aria-label="Gap">&nbsp;</button>${esc(after)}</div>
    <p class="callout muted veil" style="margin-top:var(--s-2)">${esc(WORDS[i][4])}</p>
    <div class="pool opts">${opts.map(o => `<button class="tile" lang="de">${esc(o)}</button>`).join("")}</div>
    <div class="grow"></div>
    <div class="duo"><button class="btn quiet" data-a="hint">${I("eye")} Meaning</button><button class="btn quiet" data-a="skip">Skip</button></div>
  </section>`);
  s.dataset.kind = "extra";
  const blank = s.querySelector(".blank");
  let tries = 0, done = false;
  const choose = (b) => {
    if (done) return;
    const w = b.textContent;
    if (w.toLowerCase() === answer.toLowerCase()) {
      done = true; blank.textContent = answer; blank.classList.add("ok"); b.classList.add("ok");
      s.querySelectorAll(".veil").forEach(v => v.classList.add("open"));
      celebrate(blank); speak(before + answer + after); logEv("gap", { w: WORDS[i][0], tries });
      advance(s, 1700);
    } else {
      tries++; tick(12); b.classList.add("no"); b.disabled = true;
      blank.classList.remove("shake"); void blank.offsetWidth; blank.classList.add("shake");
    }
  };
  s.querySelectorAll(".opts .tile").forEach(b => {
    b.onclick = () => choose(b);
    // drag a word onto the gap works too
    b.draggable = true;
    b.addEventListener("dragstart", e => e.dataTransfer.setData("text/plain", b.textContent));
  });
  blank.addEventListener("dragover", e => e.preventDefault());
  blank.addEventListener("drop", e => { e.preventDefault(); const w = e.dataTransfer.getData("text/plain"); const b = [...s.querySelectorAll(".opts .tile")].find(x => x.textContent === w); if (b) choose(b); });
  s.querySelector('[data-a="hint"]').onclick = () => { tick(); s.querySelectorAll(".veil").forEach(v => v.classList.add("open")); };
  s.querySelector('[data-a="skip"]').onclick = () => advance(s);
  return s;
}

/* Listen, then pick what it means. No text until you answer. */
function pickSlide() {
  const met = metIdx(), pool = (met.length >= 4 ? met : WORDS.map((_, k) => k).slice(0, 20));
  const i = pick(pool), right = WORDS[i][4];
  const wrong = shuffle(WORDS.map((w, k) => k).filter(k => k !== i && WORDS[k][4] !== right)).slice(0, 2).map(k => WORDS[k][4]);
  const opts = shuffle([right, ...wrong]);
  const s = h(`<section class="slide">
    <div class="overline">Listen and choose</div><p class="callout muted" style="margin-top:var(--s-1)">No reading. Just your ears.</p>
    <div class="listen-stage"><button class="big-play" aria-label="Play">${I("ear")}</button></div>
    <div class="say-text veil" lang="de">${esc(WORDS[i][3])}</div>
    <div class="pick-opts">${opts.map(o => `<button class="pick">${esc(o)}</button>`).join("")}</div>
    <div class="duo" style="margin-top:var(--s-3)"><button class="btn quiet" data-a="slow">${I("gauge")} Slower</button><button class="btn quiet" data-a="again">${I("arrow-counter-clockwise")} Again</button></div>
  </section>`);
  s.dataset.kind = "extra"; s.dataset.say = WORDS[i][3]; s.dataset.speakEl = ".big-play"; s.dataset.logSeen = "ls";
  const bp = s.querySelector(".big-play");
  bp.onclick = () => speak(WORDS[i][3], undefined, bp);
  s.querySelector('[data-a="again"]').onclick = () => speak(WORDS[i][3], undefined, bp);
  s.querySelector('[data-a="slow"]').onclick = () => speak(WORDS[i][3], slowRate(), bp);
  let tries = 0, done = false;
  s.querySelectorAll(".pick").forEach(b => b.onclick = () => {
    if (done) return;
    if (b.textContent === right) {
      done = true; b.classList.add("ok"); s.querySelectorAll(".veil").forEach(v => v.classList.add("open"));
      celebrate(b); logEv("pick", { w: WORDS[i][0], tries }); advance(s, 1500);
    } else { tries++; b.classList.add("no"); b.disabled = true; tick(12); speak(WORDS[i][3], slowRate(), bp); }
  });
  return s;
}

/* Say it in German: one of your words' example sentences, typed. */
function writeSlide() {
  const met = metIdx(), i = met.length ? pick(met) : pick([0, 1, 2, 3, 5, 6]);
  return translateSlide({ type: "translate", de: WORDS[i][3], en: WORDS[i][4], note: `Uses “${WORDS[i][0]}”.`, src: "feed" });
}

/* A bit of music: the chorus of a song, with play. */
function songSlide() {
  const wk = typeof thisWeekSongs === "function" ? thisWeekSongs() : [];
  const si = wk.length ? pick(wk)[1] : Math.floor(Math.random() * S.songs.length), sg = S.songs[si];
  const start = Math.max(0, sg.lines.findIndex(l => /chorus|refrain/i.test(l.sec || "")));
  const lines = sg.lines.slice(start, start + 4);
  const s = h(`<section class="slide song-slide">
    <div class="overline">${wk.length ? "Song of the week" : "Your song"}</div>
    <div class="song-head">${coverHTML(si, "sm")}<div><b lang="de">${esc(sg.title)}</b><span class="caption">${esc(sg.vibe || (sg.audio ? "sung" : "spoken on the beat"))}</span></div></div>
    <div class="grow"></div>
    <div class="lyrics">${lines.map(l => `<div class="ly now"><div class="de" lang="de">${esc(l.de)}</div><div class="en veil">${esc(l.en)}</div></div>`).join("")}</div>
    <div class="grow"></div>
    <div class="duo"><button class="btn secondary" data-a="sing">${I("speaker-high")} Chorus</button><button class="btn primary" data-a="play">${I("play")} Play</button></div>
  </section>`);
  s.dataset.kind = "extra";
  s.querySelectorAll(".veil").forEach(v => v.onclick = () => s.querySelectorAll(".veil").forEach(x => x.classList.add("open")));
  s.querySelector('[data-a="sing"]').onclick = async e => { const b = e.currentTarget; for (const l of lines) { await speak(l.de, undefined, b); } };
  s.querySelector('[data-a="play"]').onclick = () => { stopMusic(); S.songIdx = si; save(); startMusic(); toast("Playing. It keeps going while you scroll."); };
  return s;
}
