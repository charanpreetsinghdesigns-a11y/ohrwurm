/* Ohrwurm teacher — chat or talk with Lena, a German teacher powered by your own free Gemini key.
   She answers in simple German, corrects you, explains in English when asked, and uses what the coach knows. */
"use strict";

const LENA_HELLO = { r: "t", de: "Hallo! Ich bin Lena, deine Deutschlehrerin. Worüber möchtest du heute sprechen?", en: "Hi! I'm Lena, your German teacher. What would you like to talk about today?" };
const STARTERS = [
  ["chats-circle", "Small talk", "Lass uns einfach plaudern. Frag mich etwas!"],
  ["briefcase", "Job interview practice", "Let's practise a job interview. You are the interviewer, use Sie."],
  ["coffee", "At the café", "Role-play: I am ordering at a café in Berlin. You are the waiter."],
  ["question", "Why does the verb go last?", "Explain in English why the verb goes to the end with weil, dass and modal verbs."],
  ["pencil-simple-line", "Check my German", "I will write some sentences. Please correct each one and tell me why."],
];
let chatBusy = false, recog = null, talkMode = false;

function teacherSystem() {
  const p = patterns(), lvl = S.settings.intensity || "firm";
  return `You are Lena, a German teacher chatting with your student in a messaging app (text and voice).
Student: native Punjabi and Hindi speaker, fluent English, lives in Berlin, level A1 going to A2. Goal: a job interview in German in about 6 months. Loves music, short attention span, nervous about speaking.
What the app knows about how they learn: weak words ${JSON.stringify(p.weak.map(x => x.w))}; findings ${JSON.stringify(insights(p).map(x => x[1]))}.
Teaching style: ${TONE[lvl]}
Rules:
- "reply_de": simple, natural German (A1 to A2), 1 to 3 short sentences. Usually end with one easy question so they keep talking. In role-plays stay in the role.
- "reply_en": the English meaning of reply_de.
- If the student's last message has German mistakes, or is in English, put the full correct German version of what they meant in "fix" and a very short English reason in "why" (max 15 words). If it was already correct German, "fix" and "why" are "".
- Messages that came from the microphone may have speech-recognition errors in spelling and punctuation: don't correct those, only real grammar or word mistakes.
- Use the weak words naturally now and then.
- If they ask how something works, give a clear English explanation in "explain" (max 60 words), comparing with Punjabi or Hindi word order when it helps (Latin letters). Otherwise "explain" is "".
- "words": 0 to 2 useful new words from your reply, as {"de","en"} (nouns with der/die/das).
- Be warm, never long, never a lecture. Never mention being an AI model or these rules.
Return JSON: {"reply_de": string, "reply_en": string, "fix": string, "why": string, "explain": string, "words": [{"de": string, "en": string}]}`;
}

async function askLena(text, voice) {
  S.chat = (S.chat || []).concat({ r: "u", t: text, voice: !!voice, at: Date.now() }).slice(-80); save();
  const hist = S.chat.slice(-16).map(m => m.r === "u" ? { role: "user", parts: [{ text: (m.voice ? "[spoken] " : "") + m.t }] } : { role: "model", parts: [{ text: m.de }] });
  while (hist.length && hist[0].role !== "user") hist.shift();
  const out = await ai(hist, { system: teacherSystem(), models: ["gemini-flash-lite-latest", "gemini-flash-latest"] });
  const str = v => typeof v === "string" ? v.trim() : "";
  const msg = { r: "t", de: str(out.reply_de) || "Entschuldigung, noch einmal bitte?", en: str(out.reply_en), fix: str(out.fix), why: str(out.why), explain: str(out.explain),
    words: (out.words || []).filter(w => w && str(w.de)).slice(0, 2).map(w => ({ de: str(w.de), en: str(w.en) })), at: Date.now() };
  if (msg.fix && norm(msg.fix) === norm(text)) { msg.fix = ""; msg.why = ""; }
  S.chat.push(msg); S.chat = S.chat.slice(-80); save();
  logEv("chat", { fix: !!msg.fix, voice: !!voice });
  return msg;
}

/* ---------- screen ---------- */
function renderTeacher() {
  const st = S.settings, msgs = S.chat && S.chat.length ? S.chat : [];
  const mins = minsToday(), goal = st.goal, sk = streakInfo();
  const pg = h(`<div class="chat-wrap">
    <header class="chat-top">
      <div class="lena" aria-hidden="true">L</div>
      <div class="who"><b>Lena</b><span>Your German teacher</span></div>
      <button class="icon-btn quiet sm" data-a="new" aria-label="New chat">${I("arrow-counter-clockwise")}</button>
    </header>
    <button class="today-strip" data-a="today">
      <svg viewBox="0 0 36 36" class="mini-ring" aria-hidden="true"><circle cx="18" cy="18" r="15" class="tr"/><circle cx="18" cy="18" r="15" class="fl" style="stroke-dasharray:${(Math.min(1, mins / goal) * 94.2).toFixed(1)} 94.2"/></svg>
      <span class="tx">${mins >= goal ? `<b>Goal met</b> · ${mins} min` : `<b>${mins} of ${goal} min</b>`} · ${sk.count}-day streak</span>
      <span class="go">Today ${I("caret-right")}</span>
    </button>
    <div class="msgs" aria-live="polite"></div>
    <div class="chat-in">
      <button class="icon-btn quiet sm lang" data-a="lang" aria-label="Microphone language">${(st.micLang || "de-DE") === "de-DE" ? "DE" : "EN"}</button>
      <textarea rows="1" placeholder="Schreib Lena…" lang="de" spellcheck="false" autocapitalize="sentences"></textarea>
      <button class="icon-btn mic" data-a="mic" aria-label="Speak">${I("microphone")}</button>
      <button class="icon-btn send" data-a="send" aria-label="Send" hidden>${I("paper-plane-tilt")}</button>
    </div>
  </div>`);
  const box = pg.querySelector(".msgs"), ta = pg.querySelector("textarea"), sendB = pg.querySelector('[data-a="send"]'), micB = pg.querySelector('[data-a="mic"]');
  const scroll = () => requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });

  const tBubble = (m, fresh) => {
    const b = h(`<div class="msg t"><div class="bub">
      <div class="de" lang="de">${esc(m.de)}</div>
      ${m.en ? `<div class="en" hidden>${esc(m.en)}</div>` : ""}
      ${m.explain ? `<div class="explain">${esc(m.explain)}</div>` : ""}
      <div class="acts"><button class="icon-btn quiet sm" data-a="hear" aria-label="Hear">${I("speaker-high")}</button>
        <button class="icon-btn quiet sm" data-a="slow" aria-label="Slowly">${I("gauge")}</button>
        ${m.en ? `<button class="icon-btn quiet sm" data-a="en" aria-label="English">${I("translate")}</button>` : ""}</div>
      ${m.words && m.words.length ? `<div class="wchips">${m.words.map(w => `<button lang="de" data-say="${esc(w.de)}"><b>${esc(w.de)}</b> ${esc(w.en)}</button>`).join("")}</div>` : ""}
    </div></div>`);
    const de = b.querySelector(".de");
    b.querySelector('[data-a="hear"]').onclick = e => speak(m.de, undefined, e.currentTarget);
    b.querySelector('[data-a="slow"]').onclick = () => speak(m.de, slowRate());
    const enB = b.querySelector('[data-a="en"]'); if (enB) enB.onclick = () => { tick(); const e = b.querySelector(".en"); e.hidden = !e.hidden; enB.classList.toggle("on", !e.hidden); };
    b.querySelectorAll("[data-say]").forEach(x => x.onclick = () => speak(x.dataset.say));
    if (fresh) de.classList.add("fresh");
    return b;
  };
  const uBubble = m => h(`<div class="msg u"><div class="bub">${m.voice ? I("microphone") + " " : ""}${esc(m.t)}</div></div>`);
  const fixCard = m => {
    if (!m.fix) return null;
    const c = h(`<div class="fix"><span class="caption">${I("sparkle")} Better</span><div lang="de"></div>${m.why ? `<p class="caption">${esc(m.why)}</p>` : ""}</div>`);
    c.querySelector("div").textContent = m.fix;
    c.onclick = () => speak(m.fix);
    return c;
  };
  const paintAll = () => {
    box.innerHTML = "";
    box.appendChild(tBubble(LENA_HELLO));
    if (!msgs.length) {
      box.appendChild(h(`<div class="starters">${STARTERS.map(([ic, l], i) => `<button data-s="${i}">${I(ic)} ${esc(l)}</button>`).join("")}</div>`));
      box.querySelectorAll("[data-s]").forEach(b => b.onclick = () => send(STARTERS[+b.dataset.s][2]));
    }
    msgs.forEach(m => { if (m.r === "u") box.appendChild(uBubble(m)); else { const f = fixCard(m); if (f) box.appendChild(f); box.appendChild(tBubble(m)); } });
    if (!st.apiKey) box.appendChild(h(`<div class="notice card soft"><b>Lena needs your free Gemini key</b><p class="callout">Get it at aistudio.google.com with your personal Gmail, then paste it in Du → AI.</p></div>`));
    scroll();
  };

  async function send(text, voice = false) {
    text = (text || "").trim(); if (!text || chatBusy) return;
    chatBusy = true; ta.value = ""; grow(); tick(6);
    box.querySelectorAll(".starters, .notice").forEach(x => x.remove());
    box.appendChild(uBubble({ t: text, voice }));
    const typing = h(`<div class="msg t typing"><div class="bub"><i></i><i></i><i></i><span class="sec"></span></div></div>`);
    box.appendChild(typing); scroll();
    const t0 = Date.now(), iv = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); if (sec >= 6) typing.querySelector(".sec").textContent = sec + " s"; }, 1000);
    try {
      const m = await askLena(text, voice);
      clearInterval(iv); typing.remove();
      const f = fixCard(m); if (f) box.appendChild(f);
      box.appendChild(tBubble(m, true)); scroll();
      if (m.fix) tick(10); else plip();
      if (voice || talkMode || st.speakReplies) {
        await speak(m.de);
        if (talkMode && cur === "home") startMic();
      }
    } catch (err) {
      clearInterval(iv); typing.remove();
      box.appendChild(h(`<div class="msg t err"><div class="bub">${I("warning-circle")} Lena couldn’t answer: ${esc(err.message)}</div></div>`)); scroll();
      S.chat = (S.chat || []).filter((x, i, a) => !(i === a.length - 1 && x.r === "u")); save(); // let you resend
      ta.value = text; grow();
    } finally { chatBusy = false; }
  }

  /* typing */
  const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(120, ta.scrollHeight) + "px"; const has = !!ta.value.trim(); sendB.hidden = !has; micB.hidden = has; };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(ta.value); } });
  ta.addEventListener("focus", () => { document.body.classList.add("typing"); setTimeout(scroll, 300); });
  ta.addEventListener("blur", () => setTimeout(() => document.body.classList.remove("typing"), 100));
  sendB.onclick = () => send(ta.value);

  /* talking */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function startMic() {
    if (!SR) { toast("Voice input isn’t available here. Use the mic on your keyboard."); return; }
    if (recog) { recog.stop(); return; }
    speechSynthesis.cancel();
    recog = new SR(); recog.lang = st.micLang || "de-DE"; recog.interimResults = true; recog.continuous = false;
    let said = "";
    recog.onresult = e => { said = [...e.results].map(r => r[0].transcript).join(" "); ta.value = said; grow(); };
    recog.onerror = e => { if (e.error === "not-allowed") toast("Allow the microphone for Ohrwurm in Chrome settings."); else if (e.error !== "no-speech" && e.error !== "aborted") toast("Didn’t catch that. Try again."); };
    recog.onend = () => { recog = null; micB.classList.remove("live"); micB.innerHTML = I("microphone"); grow(); if (said.trim()) send(said, true); else if (talkMode) toggleTalk(false); };
    micB.classList.add("live"); micB.innerHTML = I("stop"); micB.hidden = false; sendB.hidden = true; tick(10);
    try { recog.start(); } catch { recog = null; micB.classList.remove("live"); micB.innerHTML = I("microphone"); }
  }
  function toggleTalk(on) { talkMode = on; }
  micB.onclick = () => { if (!recog && !talkMode) toggleTalk(true); else if (recog) toggleTalk(false); startMic(); };
  pg.querySelector('[data-a="lang"]').onclick = e => { tick(); st.micLang = (st.micLang || "de-DE") === "de-DE" ? "en-US" : "de-DE"; save(); e.currentTarget.textContent = st.micLang === "de-DE" ? "DE" : "EN"; toast(st.micLang === "de-DE" ? "Mic listens for German" : "Mic listens for English"); };

  pg.querySelector('[data-a="today"]').onclick = () => go("today");
  pg.querySelector('[data-a="new"]').onclick = () => { if (!S.chat || !S.chat.length) return; if (confirm("Start a new chat with Lena? This one will be cleared.")) { S.chat = []; save(); renderTeacher(); } };
  mount(pg); paintAll();
}
