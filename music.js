/* Ohrwurm Musik — a small Spotify for your own German songs.
   Every week Gemini writes 2 new songs from the words you're learning and the music you like.
   Each song plays spoken on the beat, or as a real sung version you add (made with a music app of your choice). */
"use strict";

const music = { playing: false, audio: null, ctx: null, beatTimer: null, start: 0, last: -1, loop: null, line: 0 };
const song = () => S.songs[Math.min(S.songIdx, S.songs.length - 1)];
const GENRES = ["Punjabi pop", "Bollywood", "Hip-hop", "Pop", "R&B", "Lo-fi", "Acoustic", "Rock", "EDM", "Sufi"];
const songId = () => "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}
const thisWeekSongs = () => S.songs.map((s, i) => [s, i]).filter(([s]) => s.week === weekKey());
const needsWeekly = () => thisWeekSongs().length < 2;

function coverSVG(seed) {
  const r = n => { const x = Math.sin(seed * 99.1 + n * 7.3) * 43758.5; return x - Math.floor(x); };
  const cx = 58 + r(1) * 30, cy = 18 + r(2) * 30;
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">${[10, 20, 31, 43, 56, 70, 85].map((rad, k) =>
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad}" stroke-width="${(k < 2 ? 2.2 : 1.1).toFixed(1)}" opacity="${(1 - k * 0.12).toFixed(2)}"/>`).join("")}
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" style="fill:var(--aqua);stroke:none"/></svg>`;
}
const seedOf = s => [...(s.id || s.title)].reduce((a, c) => a + c.charCodeAt(0), 0) % 97 + 1;
const coverHTML = (i, cls = "") => `<div class="cover v${seedOf(S.songs[i]) % 4} ${cls}">${coverSVG(seedOf(S.songs[i]))}<div class="ct" lang="de">${esc(S.songs[i].title)}</div>${S.songs[i].audio ? `<span class="sung">${I("microphone-stage")}</span>` : ""}</div>`;
const songSub = s => [s.vibe, s.audio ? "sung" : "spoken on the beat", `${s.lines.length} lines`].filter(Boolean).join(" · ");

/* ---------- library ---------- */
function renderMusic() {
  S.songs.forEach(s => { if (!s.id) s.id = songId(); });
  const st = S.settings, taste = st.taste || { genres: [], fav: "" }, wk = thisWeekSongs(), si = Math.min(S.songIdx, S.songs.length - 1);
  const p = h(`<div class="page lib">
    <div class="head"><div><div class="overline">Musik</div><h1 class="title-1">Your songs</h1>
      <p class="callout muted">Two new German songs every week, made from the words you're learning.</p></div>
      <button class="icon-btn quiet sm" id="libx" aria-label="Back to feed">${I("x")}</button></div>

    <section class="blk" style="margin-top:var(--s-4)"><div class="sec"><h2 class="title-2">This week</h2><span class="caption">${weekKey().split("-W")[1] ? "Woche " + +weekKey().split("-W")[1] : ""}</span></div>
      <div class="shelf wk">${wk.map(([s, i]) => `<button class="pack song-card" data-open="${i}">${coverHTML(i)}<div class="pt" lang="de">${esc(s.title)}</div><div class="caption">${esc(songSub(s))}</div></button>`).join("")}
        ${wk.length < 2 ? `<div class="pack song-card write-card"><div class="cover empty">${I("sparkle", true)}</div>
          <div class="pt">${wk.length ? "One more this week" : "This week's 2 songs"}</div>
          <button class="btn primary sm" id="weekly">${I("sparkle")} Write ${wk.length ? "it" : "them"}</button></div>` : ""}</div>
      <p class="caption" id="wkmsg" style="margin-top:var(--s-2)"></p>
    </section>

    <section class="blk"><div class="sec"><h2 class="title-2">Your taste</h2></div>
      <div class="chips taste">${GENRES.map(g => `<button class="${taste.genres.includes(g) ? "on" : ""}" data-g="${esc(g)}">${esc(g)}</button>`).join("")}</div>
      <input class="input" id="fav" style="margin-top:var(--s-3)" placeholder="Artists or songs you love, e.g. Diljit, Arijit, The Weeknd" value="${esc(taste.fav)}">
      <p class="caption" style="margin-top:var(--s-2)">Songs copy the feel, never the melody or lyrics of real songs.</p>
    </section>

    <section class="blk"><div class="sec"><h2 class="title-2">All songs</h2><span class="caption">${S.songs.length}</span></div>
      <div class="list">${S.songs.map((s, i) => `<button class="row" data-open="${i}" style="width:100%;text-align:left">${coverHTML(i, "sm")}
        <div class="tx"><b lang="de">${esc(s.title)}</b><span>${esc(songSub(s))}</span></div>${i === si && music.playing ? I("waveform") : I("play")}</button>`).join("")}</div></section>

    <details class="more" style="margin-top:var(--s-5)"><summary><div class="tile-ic" style="width:40px;height:40px;border-radius:12px">${I("pencil-simple-line", true)}</div>Write a song about…${I("caret-down")}</summary><div class="in">
      <div class="field"><label>Topic or words to practise</label><input class="input" id="topic" placeholder="At the doctor, weil + dass, food words"></div>
      <button class="btn secondary wide" id="gen" style="margin-top:var(--s-3)">${I("sparkle")} Write one song</button>
      <p class="caption" id="genmsg" style="margin-top:var(--s-2)"></p></div></details>
  </div>`);
  mount(p);
  const $ = s => p.querySelector(s);
  $("#libx").onclick = () => go("feed");
  const saveTaste = () => { st.taste = taste; save(); };
  p.querySelectorAll("[data-g]").forEach(b => b.onclick = () => { tick(); const g = b.dataset.g; taste.genres = taste.genres.includes(g) ? taste.genres.filter(x => x !== g) : [...taste.genres, g]; b.classList.toggle("on"); saveTaste(); });
  $("#fav").onchange = e => { taste.fav = e.target.value.trim().slice(0, 200); saveTaste(); };
  p.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { const i = +b.dataset.open; if (i !== S.songIdx) { stopMusic(); S.songIdx = i; save(); } go("song"); });
  const wb = $("#weekly");
  if (wb) wb.onclick = async () => {
    const m = $("#wkmsg");
    if (!st.apiKey) { m.textContent = "Add your free Gemini key in Du → AI first."; return; }
    if (!taste.genres.length && !taste.fav) { m.textContent = "Pick a few genres you like under Your taste first."; $(".taste").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    wb.disabled = true; const t0 = Date.now(), iv = setInterval(() => { wb.innerHTML = `${I("sparkle")} Writing… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
    try { const n = await writeSongs(2 - wk.length); clearInterval(iv); tick(); renderMusic(); toast(`${n} new song${n === 1 ? "" : "s"} for this week`); }
    catch (err) { clearInterval(iv); wb.disabled = false; wb.innerHTML = `${I("sparkle")} Try again`; m.textContent = "Couldn’t write songs: " + err.message; }
  };
  $("#gen").onclick = async () => {
    const m = $("#genmsg"); if (!st.apiKey) { m.textContent = "Add your free Gemini key in Du → AI first."; return; }
    m.textContent = "Writing…";
    try { await writeSongs(1, $("#topic").value.trim(), false); renderMusic(); }
    catch (err) { m.textContent = "Couldn’t write the song: " + err.message; }
  };
}

/* ---------- Gemini writes the songs ---------- */
async function writeSongs(n, topic = "", weekly = true) {
  const st = S.settings, taste = st.taste || { genres: [], fav: "" }, p = patterns();
  const since = Date.now() - 7 * 864e5;
  const weekWords = uniq((S.log || []).filter(e => e.k === "r" && e.t > since).map(e => e.w)).slice(0, 25);
  const known = metIdx().map(i => WORDS[i][0]).slice(0, 80);
  const out = await ai(`You write original German songs for a language learner (level A1 to A2; native Punjabi and Hindi, fluent English; lives in Berlin; preparing for a job interview in German).
Write ${n} song${n > 1 ? "s" : ""}. ${topic ? `Topic: ${topic}.` : "Topics from their life: Berlin, work, friends, food, the train, missing home, small wins."}
Music taste: genres ${JSON.stringify(taste.genres)}; loves ${JSON.stringify(taste.fav)}. ${n > 1 ? "Give each song a different genre and mood from their taste." : ""}
Words they met this week (use many): ${JSON.stringify(weekWords)}. Words that keep slipping (use some): ${JSON.stringify(p.weak.map(x => x.w))}. Other known words: ${known.join(", ")}.
Rules:
- 100% original lyrics and title. Never quote or imitate the lyrics of a real song.
- Simple, correct, natural German. Short lines (4 to 9 words). Rhyme where it is easy. A catchy chorus that repeats the key words.
- Structure: [Verse 1] 4 lines, [Chorus] 4 lines, [Verse 2] 4 lines, [Chorus] same 4 lines again.
- "style": a prompt for an AI music generator, max 120 characters: genre, mood, tempo, instruments, voice. Do NOT name any artist or song.
- "vibe": 2 or 3 words in English, e.g. "Punjabi pop, upbeat".
- "words": the 4 to 6 key German words the song teaches, with English.
Return JSON: {"songs": [{"title": string, "vibe": string, "style": string, "sections": [{"name": string, "lines": [{"de": string, "en": string}]}], "words": [{"de": string, "en": string}]}]}`, { models: ["gemini-flash-latest", "gemini-flash-lite-latest"] });
  const str = v => typeof v === "string" ? v.trim() : "";
  let added = 0;
  for (const sg of (out.songs || []).slice(0, n)) {
    const lines = [];
    (sg.sections || []).forEach(sec => (sec.lines || []).forEach((l, k) => { if (str(l.de)) lines.push({ de: str(l.de), en: str(l.en), ...(k === 0 ? { sec: str(sec.name) } : {}) }); }));
    if (lines.length < 4) continue;
    S.songs.push({ id: songId(), title: str(sg.title) || "Neues Lied", vibe: str(sg.vibe), style: str(sg.style).slice(0, 200), lines: lines.slice(0, 24),
      words: (sg.words || []).filter(w => w && str(w.de)).slice(0, 6).map(w => ({ de: str(w.de), en: str(w.en) })), ...(weekly ? { week: weekKey() } : {}), at: Date.now() });
    added++;
  }
  if (!added) throw new Error("the songs came back empty");
  save(); logEv("songs", { n: added });
  return added;
}

/* ---------- now playing ---------- */
function renderSong() {
  const st = S.settings, sg = song(), si = Math.min(S.songIdx, S.songs.length - 1);
  const p = h(`<div class="page player">
    <div class="head" style="margin-bottom:var(--s-4)"><button class="icon-btn quiet sm" id="back" aria-label="Back to songs">${I("caret-down")}</button>
      <div class="overline" style="flex:1;text-align:center">${sg.audio ? "Sung version" : st.backing === "track" && st.trackName ? "Over your track" : "Spoken on the beat"}</div><span style="width:40px"></span></div>
    ${coverHTML(si, music.playing ? "playing" : "")}
    <div class="np"><div><h1 class="title-2" lang="de">${esc(sg.title)}</h1><div class="caption">${esc(songSub(sg))}</div></div></div>
    <div class="prog"><div class="bar"><i id="pg" style="width:0%"></i></div><div class="times"><span class="caption" id="ln">Line 1</span><span class="caption">${sg.lines.length}</span></div></div>
    <div class="ctrls">
      <button class="icon-btn ${st.showEn ? "on" : ""}" id="en" aria-label="Translation">${I("translate")}</button>
      <button class="icon-btn" id="pv" aria-label="Previous song">${I("skip-back")}</button>
      <button class="pp" id="mplay" aria-label="Play">${I(music.playing ? "pause" : "play")}</button>
      <button class="icon-btn" id="nx" aria-label="Next song">${I("skip-forward")}</button>
      <button class="icon-btn ${st.slowSong ? "on" : ""}" id="sl" aria-label="Slower voice" ${sg.audio ? "disabled" : ""}>${I("gauge")}</button></div>
    ${sg.words && sg.words.length ? `<div class="chips song-words">${sg.words.map(w => `<button data-say="${esc(w.de)}" lang="de"><b>${esc(w.de)}</b> ${esc(w.en)}</button>`).join("")}</div>` : ""}
    <div class="lyrics">${sg.lines.map((l, i) => `${l.sec ? `<div class="overline lysec">${esc(l.sec)}</div>` : ""}<div class="ly" data-i="${i}"><div class="de" lang="de">${esc(l.de)}</div>${st.showEn ? `<div class="en">${esc(l.en)}</div>` : ""}</div>`).join("")}</div>
    ${sg.audio && !sg.sync ? `<p class="caption" style="margin-top:var(--s-3)">Lyrics timing is a guess. Tap <b>Sync lyrics</b> below to make it exact.</p>` : ""}

    <details class="more" style="margin-top:var(--s-5)" ${sg.audio ? "" : "open"}><summary><div class="tile-ic" style="width:40px;height:40px;border-radius:12px">${I("microphone-stage", true)}</div>${sg.audio ? "Sung version" : "Make it a real sung song"}${I("caret-down")}</summary><div class="in">
      ${sg.audio ? `<p class="callout">${I("check-circle")} ${esc(sg.audioName || "Audio added")}</p>
        <div class="duo" style="margin-top:var(--s-3)"><button class="btn secondary" id="sync">${I("hand-tap")} Sync lyrics</button><button class="btn quiet" id="rmaudio">Remove</button></div>`
      : `<ol class="steps-list callout">
          <li>Tap <b>Copy lyrics + style</b>.</li>
          <li>Open a music-making app you like (for example Suno, which has a free plan) and paste the style and lyrics into its custom mode.</li>
          <li>Download the song you like best to your phone.</li>
          <li>Tap <b>Add the song file</b> and pick it.</li></ol>
        <div class="duo" style="margin-top:var(--s-3)"><button class="btn secondary" id="copy">${I("copy")} Copy lyrics + style</button>
          <label class="btn primary" for="sfile">${I("upload-simple")} Add the song file</label></div>
        <input type="file" id="sfile" accept="audio/*" hidden>
        <p class="caption" style="margin-top:var(--s-2)">The file stays on this phone. Check the music app's terms: free plans are usually personal use only.</p>`}
    </div></details>

    ${sg.audio ? "" : `<details class="more"><summary><div class="tile-ic" style="width:40px;height:40px;border-radius:12px">${I("music-notes", true)}</div>Backing tune${I("caret-down")}</summary><div class="in">
      <div class="field"><label>Play over</label><select class="input" id="backing"><option value="beat">Built-in beat</option><option value="track">My karaoke / instrumental track</option></select></div>
      <div class="field"><label>Add a track from your phone (stays on this phone)</label><input type="file" id="file" accept="audio/*"></div>
      <div class="grid2" style="margin-top:var(--s-4)"><div class="field"><label>Tempo (BPM)</label><input class="input" type="number" id="bpm" min="50" max="180" value="${st.bpm}"></div>
        <div class="field"><label>Beats per line</label><select class="input" id="beats"><option>4</option><option>8</option><option>16</option></select></div></div>
      <div class="grid2" style="margin-top:var(--s-4)"><div class="field"><label>Vocals start at (s)</label><input class="input" type="number" id="offset" min="0" step="0.5" value="${st.offset}"></div>
        <div class="field"><label>&nbsp;</label><button class="btn quiet" id="tap">Tap tempo</button></div></div></div></details>`}
    <button class="btn text" id="del" style="margin-top:var(--s-4)">${I("trash")} Delete this song</button>
  </div>`);
  mount(p);
  const $ = s => p.querySelector(s);
  const set = (k, v) => { st[k] = v; save(); };
  $("#back").onclick = () => go("music");
  $("#mplay").onclick = () => { tick(); music.playing ? stopMusic() : startMusic(); };
  $("#pv").onclick = () => switchSong(-1);
  $("#nx").onclick = () => switchSong(1);
  $("#en").onclick = () => { set("showEn", !st.showEn); renderSong(); };
  $("#sl").onclick = () => { set("slowSong", !st.slowSong); $("#sl").classList.toggle("on", st.slowSong); };
  p.querySelectorAll(".song-words [data-say]").forEach(b => b.onclick = () => speak(b.dataset.say));
  p.querySelectorAll(".ly").forEach(el => el.onclick = () => { if (!music.playing) speak(sg.lines[+el.dataset.i].de); });
  if ($("#copy")) $("#copy").onclick = async () => {
    const lyr = [], txt = () => `Title: ${sg.title}\nStyle: ${sg.style || sg.vibe || "catchy pop, clear German vocals"}\n\nLyrics:\n${lyr.join("\n")}`;
    sg.lines.forEach(l => { if (l.sec) lyr.push((lyr.length ? "\n" : "") + `[${l.sec}]`); lyr.push(l.de); });
    try { await navigator.clipboard.writeText(txt()); toast("Copied. Paste it into your music app."); tick(); } catch { prompt("Copy this:", txt()); }
  };
  if ($("#sfile")) $("#sfile").onchange = async e => { const f = e.target.files[0]; if (!f) return;
    await idb.put("song-" + sg.id, f); sg.audio = true; sg.audioName = f.name; delete sg.sync; save(); stopMusic(); renderSong(); toast("Sung version added"); };
  if ($("#rmaudio")) $("#rmaudio").onclick = async () => { if (!confirm("Remove the sung version from this song?")) return; await idb.put("song-" + sg.id, null); sg.audio = false; delete sg.sync; delete sg.audioName; save(); stopMusic(); renderSong(); };
  if ($("#sync")) $("#sync").onclick = () => syncLyrics();
  $("#del").onclick = () => { if (S.songs.length < 2) { toast("Keep at least one song."); return; }
    if (!confirm(`Delete “${sg.title}”?`)) return; stopMusic(); idb.put("song-" + sg.id, null); S.songs.splice(si, 1); S.songIdx = 0; save(); go("music"); };
  if ($("#backing")) {
    $("#backing").value = st.backing; $("#beats").value = String(st.beats);
    $("#backing").onchange = e => { set("backing", e.target.value); stopMusic(); renderSong(); };
    $("#bpm").onchange = e => set("bpm", Math.max(50, Math.min(180, +e.target.value || 90)));
    $("#beats").onchange = e => set("beats", +e.target.value);
    $("#offset").onchange = e => set("offset", Math.max(0, +e.target.value || 0));
    $("#file").onchange = async e => { const f = e.target.files[0]; if (!f) return; await idb.put("track", f); set("trackName", f.name); set("backing", "track"); stopMusic(); renderSong(); };
    let taps = [];
    $("#tap").onclick = () => { tick(6); const t = performance.now(); taps = taps.filter(x => t - x < 3000); taps.push(t);
      if (taps.length >= 4) { const bpm = Math.round(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1))); set("bpm", bpm); $("#bpm").value = bpm; } };
  }
  paintMusic();
}

/* Tap along once to time each line of a sung song. */
async function syncLyrics() {
  const sg = song(), blob = await idb.get("song-" + sg.id); if (!blob) return;
  stopMusic();
  const times = [], a = new Audio(URL.createObjectURL(blob));
  const ov = h(`<div class="sync-ov"><div class="overline">Sync lyrics · tap when each line starts</div>
    <div class="sync-line" lang="de"></div><div class="caption sync-next"></div>
    <button class="btn primary wide" id="tapline">${I("hand-tap")} Tap</button><button class="btn quiet wide" id="cancel">Cancel</button></div>`);
  document.body.appendChild(ov);
  const show = () => { ov.querySelector(".sync-line").textContent = sg.lines[times.length] ? sg.lines[times.length].de : "Done!";
    ov.querySelector(".sync-next").textContent = sg.lines[times.length + 1] ? "Next: " + sg.lines[times.length + 1].de : ""; };
  const end = ok => { a.pause(); URL.revokeObjectURL(a.src); ov.remove(); if (ok) { sg.sync = times; save(); toast("Lyrics synced"); renderSong(); } };
  ov.querySelector("#tapline").onclick = () => { tick(6); times.push(Math.max(0, a.currentTime - 0.15)); show(); if (times.length >= sg.lines.length) end(true); };
  ov.querySelector("#cancel").onclick = () => end(false);
  a.onended = () => { if (times.length) { while (times.length < sg.lines.length) times.push(a.duration); end(true); } else end(false); };
  show(); await a.play();
}

/* ---------- engine ---------- */
function switchSong(d) { const was = music.playing; stopMusic(); S.songIdx = (S.songIdx + d + S.songs.length) % S.songs.length; save(); if (cur === "song") renderSong(); else if (cur === "music") renderMusic(); else paintMini(); if (was) startMusic(); }
async function startMusic() {
  const st = S.settings, sg = song(); userGestured = true;
  music.playing = true; music.last = -1; music.line = 0; paintMusic();
  if (sg.audio) {
    const blob = await idb.get("song-" + sg.id);
    if (!blob) { sg.audio = false; save(); toast("The sung version is missing. Add it again."); return stopMusic(); }
    music.audio = new Audio(URL.createObjectURL(blob)); music.audio.volume = 1; music.sung = true;
    music.audio.onended = () => { const more = S.songs.length > 1; stopMusic(); if (more) { switchSong(1); startMusic(); } };
    await music.audio.play();
  } else if (st.backing === "track") {
    music.sung = false;
    const blob = await idb.get("track");
    if (!blob) { toast("Add a track first (Backing tune)."); return stopMusic(); }
    music.audio = new Audio(URL.createObjectURL(blob)); music.audio.loop = true; music.audio.volume = 0.8;
    await music.audio.play();
  } else { music.sung = false; music.ctx = new AudioContext(); music.start = music.ctx.currentTime + 0.1; scheduleBeat(); }
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: sg.title, artist: "Ohrwurm" + (sg.vibe ? " · " + sg.vibe : "") });
    navigator.mediaSession.setActionHandler("pause", stopMusic);
    navigator.mediaSession.setActionHandler("play", startMusic);
    navigator.mediaSession.setActionHandler("nexttrack", () => switchSong(1));
    navigator.mediaSession.setActionHandler("previoustrack", () => switchSong(-1));
  }
  music.loop = setInterval(tickMusic, 50);
}
function now() { return music.audio ? music.audio.currentTime : music.ctx ? music.ctx.currentTime - music.start : 0; }
function tickMusic() {
  const st = S.settings, sg = song(), lines = sg.lines;
  if (music.sung) { // real song: follow the clock, no speaking
    const t = music.audio.currentTime, d = music.audio.duration || 0;
    const times = sg.sync && sg.sync.length === lines.length ? sg.sync : lines.map((_, i) => d * 0.08 + (d * 0.86 * i) / lines.length);
    let idx = 0; times.forEach((x, i) => { if (t >= x) idx = i; });
    if (idx !== music.line || music.last < 0) { music.line = idx; music.last = idx; paintMusic(); }
    const pg = document.getElementById("pg"); if (pg && d) pg.style.width = (t / d) * 100 + "%";
    return;
  }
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
  const nowEl = document.querySelector(".ly.now"); if (nowEl && cur === "song") nowEl.scrollIntoView({ block: "center", behavior: "smooth" });
  const pg = document.getElementById("pg"); if (pg && !music.sung) pg.style.width = (music.playing ? ((i + 1) / lines.length) * 100 : 0) + "%";
  const ln = document.getElementById("ln"); if (ln) ln.textContent = "Line " + (i + 1);
  const pp = document.getElementById("mplay"); if (pp) { pp.innerHTML = I(music.playing ? "pause" : "play"); pp.setAttribute("aria-label", music.playing ? "Pause" : "Play"); }
  const cv = document.querySelector(".player > .cover"); if (cv) cv.classList.toggle("playing", music.playing);
  paintMini();
}
function paintMini() {
  const m = document.getElementById("mini"), sg = song();
  const on = music.playing && cur !== "song";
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
  music.playing = false; music.sung = false; clearInterval(music.loop); clearInterval(music.beatTimer);
  if (music.audio) { music.audio.onended = null; music.audio.pause(); URL.revokeObjectURL(music.audio.src); music.audio = null; }
  if (music.ctx) { music.ctx.close(); music.ctx = null; }
  speechSynthesis.cancel(); paintMusic();
}
