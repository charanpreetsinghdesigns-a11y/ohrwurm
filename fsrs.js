/* FSRS-4.5 spaced repetition (open-source algorithm by Jarrett Ye / open-spaced-repetition, MIT).
   A compact re-implementation of the published formulas with the default weights.
   Card: { state: 0 new | 1 learning | 2 review | 3 relearning, s: stability (days), d: difficulty 1..10,
           due: ms timestamp, last: ms timestamp, reps, lapses }
   Rating: 1 Again, 2 Hard, 3 Good, 4 Easy */
"use strict";
const FSRS = (() => {
  const w = [0.4072, 1.1829, 3.1262, 15.4722, 7.2102, 0.5316, 1.0651, 0.0234, 1.616, 0.1544, 1.0824,
             1.9813, 0.0953, 0.2975, 2.2042, 0.2407, 2.9466];
  const RETENTION = 0.9, MAX_IVL = 365, DECAY = -0.5, FACTOR = 19 / 81;
  const MIN = 60e3, DAY = 864e5;
  const clampD = d => Math.min(10, Math.max(1, d));
  const initS = g => Math.max(0.1, w[g - 1]);
  const initD = g => clampD(w[4] - (g - 3) * w[5]);
  const retr = (t, s) => Math.pow(1 + FACTOR * t / s, DECAY);
  const ivl = s => Math.min(MAX_IVL, Math.max(1, Math.round(s / FACTOR * (Math.pow(RETENTION, 1 / DECAY) - 1))));
  const nextD = (d, g) => clampD(w[7] * initD(3) + (1 - w[7]) * (d - w[6] * (g - 3)));
  const recallS = (d, s, r, g) => s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp((1 - r) * w[10]) - 1)
    * (g === 2 ? w[15] : 1) * (g === 4 ? w[16] : 1));
  const forgetS = (d, s, r) => Math.min(s, w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]));
  const shortS = (s, g) => s * Math.exp(0.5425 * (g - 3 + 0.0912)); // FSRS-5 same-day (short-term) stability update

  function empty() { return { state: 0, s: 0, d: 0, due: 0, last: 0, reps: 0, lapses: 0 }; }

  /** Returns the next card for rating g (1..4) at time now (ms). Does not mutate the input. */
  function review(card, g, now = Date.now()) {
    const c = { ...(card || empty()) };
    const elapsed = c.last ? (now - c.last) / DAY : 0;
    c.reps++;
    if (c.state === 0) {                       // brand new
      c.s = initS(g); c.d = initD(g);
      if (g === 1) { c.state = 1; c.due = now + 1 * MIN; }
      else if (g === 2) { c.state = 1; c.due = now + 6 * MIN; }
      else if (g === 3) { c.state = 1; c.due = now + 10 * MIN; }
      else { c.state = 2; c.due = now + ivl(c.s) * DAY; }
    } else if (c.state === 1 || c.state === 3) { // learning steps (same day)
      c.d = nextD(c.d, g); c.s = shortS(c.s, g);
      if (g === 1) c.due = now + 1 * MIN;
      else if (g === 2) c.due = now + 6 * MIN;
      else { c.state = 2; c.due = now + ivl(c.s) * DAY; }
    } else {                                   // review
      const r = retr(elapsed, c.s);
      c.d = nextD(c.d, g);
      if (g === 1) { c.s = forgetS(c.d, c.s, r); c.lapses++; c.state = 3; c.due = now + 10 * MIN; }
      else { c.s = recallS(c.d, c.s, r, g); c.due = now + ivl(c.s) * DAY; }
    }
    c.last = now;
    return c;
  }

  /** Human label for when the card would come back after rating g. */
  function preview(card, g, now = Date.now()) {
    const ms = review(card, g, now).due - now;
    if (ms < 3600e3) return Math.max(1, Math.round(ms / MIN)) + " min";
    if (ms < DAY) return Math.round(ms / 3600e3) + " h";
    const d = Math.round(ms / DAY);
    return d < 31 ? d + (d === 1 ? " day" : " days") : d < 365 ? Math.round(d / 30) + " mo" : Math.round(d / 365) + " y";
  }

  /** Probability (0..1) that you still remember the card now. */
  const recall = (card, now = Date.now()) => card && card.state === 2 ? retr((now - card.last) / DAY, card.s) : 0;

  return { review, preview, recall, empty };
})();
