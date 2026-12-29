const $ = id => document.getElementById(id);
const hubNav = $("hubNav");
const card = $("card"), stage = $("stage");
const drawPile = $("drawPile"), usedPile = $("usedPile");
const chooser = $("chooser"), groupList = $("groupList"), note = $("chooserNote");
const continueWrap = $("continueWrap"), filterBar = $("filterBar");
const table = $("table"), controls = $("controls"), modeStage = $("modeStage");
const submodeWrap = $("submodeWrap"), submodeBar = $("submodeBar");
const deckSwitcher = $("deckSwitcher"), deckSwitcherLabel = $("deckSwitcherLabel");
const tabStudy = $("tabStudy"), tabTest = $("tabTest");
const intentStudy = $("intentStudy"), intentTest = $("intentTest");
const mobileDockBar = $("mobileDockBar");
const dockDecks = $("dockDecks"), dockStudy = $("dockStudy"), dockTest = $("dockTest");
const btnDrillUndo = $("btnDrillUndo"), btnDrillFlip = $("btnDrillFlip");
const btnDrillFlipLabel = $("btnDrillFlipLabel");
const btnDrillNext = $("btnDrillNext"), btnDrillNextLabel = $("btnDrillNextLabel");

const LAST_DECK_KEY = "drill-card:last-deck";
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch (e) {} };
const recall = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };

/* Whether a move is flown across the table or simply made. Asked at the start of each
   move rather than settled once at load, because the room has a switch for it and it
   can be thrown between one draw and the next. */
const prefersStill = matchMedia("(prefers-reduced-motion: reduce)");
const still = () => motionNow() === "none";

const kata = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
const okuri = s => s.replace(/^-/, "〜").replace(/\.(.+)$/, "（$1）");
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const settle = ms => new Promise(resolve => setTimeout(resolve, ms));
const escapeHtml = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

let CARDS = [], DECK = null, KIND = "kanji";
let deck = [], used = [], current = -1, busy = false, flipped = false;
/* Which deal is on the table. Reshuffle checks it so an in-flight gather never lands
   after a different deck has been opened. */
let hand = 0;

/* ============ Unified Study Hub Mode Registry ============ */
window.StudyModes = window.StudyModes || {};

const PRIMARY_MODES = {
  study: [
    { id: "drill", mark: "札", label: "Classic Drill", shortLabel: "Drill",
      desc: "Tactile flashcards with stroke order, readings, and discard pile." },
    { id: "srs", mark: "復", label: "Swipe SRS", shortLabel: "SRS",
      desc: "Spaced-repetition review deck with 4-step recall ratings." },
    { id: "atlas", mark: "繋", label: "Atlas", shortLabel: "Atlas",
      desc: "Explore shared radicals, phonetic families, and connected characters." },
    { id: "lookalikes", mark: "似", label: "Lookalikes", shortLabel: "Lookalikes",
      desc: "Compare visually similar characters side by side." },
  ],
  test: [
    { id: "cloze", mark: "読", label: "Cloze Quiz", shortLabel: "Cloze",
      desc: "Context reading quiz built from real example compounds." },
    { id: "blitz", mark: "速", label: "60s Blitz", shortLabel: "Blitz",
      desc: "Timed rapid-fire reading sprint with personal best tracking." },
    { id: "spot", mark: "◎", label: "Spot-Test", shortLabel: "Spot",
      desc: "Distinguish confusable lookalikes under test conditions." },
  ],
};

let primaryMode = "study";
let activeSubMode = "drill";
const lastSubMode = { study: "drill", test: "cloze" };
let activeModeCleanup = null;
let activeModeObj = null;

function findPrimaryForSub(sub) {
  if (PRIMARY_MODES.study.some(m => m.id === sub)) return "study";
  if (PRIMARY_MODES.test.some(m => m.id === sub)) return "test";
  return null;
}

function findModeMeta(sub) {
  return [...PRIMARY_MODES.study, ...PRIMARY_MODES.test].find(m => m.id === sub) || null;
}

/* Two card shapes, kept as templates rather than one live node, because a deck is all
   one kind and the table only ever holds cards from one deck. */
const faces = kind => $(kind === "kana" ? "tplKana" : "tplKanji").content.cloneNode(true);

function cardNode() {
  const el = document.createElement("div");
  el.className = "card";
  el.appendChild(faces(KIND));
  return el;
}

/* One cell of the practice strip: a grey ghost of the finished character with the
   cumulative build painted over it. `tx` places each stroke as (dx, dy, scale), which is
   how a two-kana card draws きゃ as one drawing — き at size beside a small ゃ. */
function cell(paths, tx, n) {
  const d = ss => ss.map((s, i) => {
    const t = tx && tx[i];
    return t
      ? `<path transform="translate(${t[0]},${t[1]}) scale(${t[2]})" style="--s:${t[2]}"`
        + ` d="${s}"/>`
      : `<path d="${s}"/>`;
  }).join("");
  return `<div class="cell"><svg viewBox="0 0 109 109" aria-hidden="true">` +
    `<g class="gh">${d(paths)}</g><g class="dr">${d(paths.slice(0, n))}</g></svg></div>`;
}

/* Paints any card-shaped node, so the table card, the pile tops and the flying card
   are all produced by the same code and can't drift apart visually. */
function paint(root, c) {
  (KIND === "kana" ? paintKana : paintKanji)(root, c);
}

function paintKanji(root, c) {
  const q = s => root.querySelector(s);
  q(".front .no").textContent = c.no;
  q(".glyph").textContent = c.k;
  q(".vocab").innerHTML = c.vocab
    .map((v, i) => `<li><span class="n">${i + 1}.</span>${v.w}</li>`).join("");
  q(".related").innerHTML = c.rel.map(r =>
    `<div class="rel"><span class="rn">${r.no}</span><span class="rk">${r.k}</span>` +
    (r.s ? `<span class="rs">${r.s}</span>` : "") +
    `<span class="rg">${r.g}</span></div>`).join("");
  q(".code").innerHTML =
    `<span>${c.strokes}-${c.radN}-${c.restN}</span><span class="rad">${c.rad}</span>`;
  q(".strip").innerHTML = c.paths.map((_, i) => cell(c.paths, null, i + 1)).join("");

  const on = c.on.map(kata).join("・"), kun = c.kun.map(okuri).join("・");
  q(".back .no").textContent = c.no;
  q(".bk-k").textContent = c.k;
  q(".bk-m").textContent = c.mean;
  const GROUPS = [["on", "音読み", on], ["kun", "訓読み", kun],
                  ["irr", "特別な読み", ""]];
  q(".bk-groups").innerHTML = GROUPS.map(([key, label, reading]) => {
    const rows = c.vocab.filter(v => v.t === key);
    if (!rows.length) return "";
    return `<div><div class="bk-head"><b>${label}</b><span>${reading}</span></div>` +
      rows.map(v => `<div class="bk-row"><span class="r">${v.r}</span>` +
        `<span class="w">${v.w}</span><span class="g">${v.m}</span></div>`).join("") +
    `</div>`;
  }).join("");
}

/* The gojuon table's shape: which of the fifty cells the syllabary actually filled.
   や never took い or え, わ kept only あ and を, and ん sits outside the table. */
const GOJUON = [
  [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 0, 1, 0, 1], [1, 1, 1, 1, 1], [1, 0, 0, 0, 1],
];

function gojuon(c) {
  const S = 3, G = 1;
  let out = "";
  for (let dan = 0; dan < 5; dan++) {
    for (let col = 0; col <= 10; col++) {
      const gyou = 10 - col;
      const there = col === 0 ? dan === 0 : GOJUON[gyou][dan];
      if (!there) continue;
      const here = c.map === "n" ? col === 0 && dan === 0
        : Array.isArray(c.map) && c.map[0] === gyou && c.map[1] === dan;
      out += `<rect class="${here ? "here" : "on"}" width="${S}" height="${S}"` +
        ` x="${col * (S + G)}" y="${dan * (S + G)}"/>`;
    }
  }
  return `<svg class="map" viewBox="0 0 ${11 * (S + G) - G} ${5 * (S + G) - G}"` +
    ` aria-hidden="true">${out}</svg>` +
    (c.mark ? `<span class="mmark">${c.mark}</span>` : "");
}

function paintKana(root, c) {
  const q = s => root.querySelector(s);
  const two = c.c.length > 1;
  q(".front .no").textContent = c.no;
  q(".kn-glyph").className = "kn-glyph" + (two ? " two" : "");
  q(".kn-glyph").textContent = c.c;
  q(".strip").innerHTML = c.paths.map((_, i) => cell(c.paths, c.tx, i + 1)).join("");

  q(".back .no").textContent = c.no;
  q(".kn-c").className = "kn-c" + (two ? " two" : "");
  q(".kn-c").textContent = c.c;
  q(".kn-rom").className = "kn-rom" + (c.hep.length > 4 ? " long" : "");
  q(".kn-rom").textContent = c.hep;
  q(".kn-alt").textContent =
    [c.code, c.kun && `kunrei ${c.kun}`].filter(Boolean).join(" \u00b7 ");
  const sim = c.rel.filter(r => r.l === "似" || r.l === "漢");
  q(".kn-facts").innerHTML = c.facts.map(([label, value, hint]) =>
    `<div class="kn-fact"><b>${label}</b><span class="v">${value}</span>` +
    `<span class="h">${hint}${label === "五十音" && c.map ? gojuon(c) : ""}</span>` +
    `</div>`).join("") +
    (sim.length ? `<div class="kn-fact"><b>似た字</b><span class="v">` +
      sim.map(r => `<span class="sim"><b>${r.c}</b>${r.g}</span>`).join("") +
      `</span><span class="h"></span></div>` : "");
  q(".kn-words").innerHTML = c.vocab.length
    ? `<div class="kn-wh">ことば</div>` + c.vocab.map(v =>
        `<div class="bk-row"><span class="r">${v.w}</span>` +
        `<span class="w">${v.r}</span><span class="g">${v.m}</span></div>`).join("")
    : "";
  q(".kn-note").textContent = c.note || "";
}

function syncDrillThumbBar() {
  if (!btnDrillUndo || !btnDrillFlip || !btnDrillNext) return;
  btnDrillUndo.disabled = !used.length;
  btnDrillUndo.setAttribute("aria-label", used.length
    ? `Undo last card (${used.length} in discard pile)`
    : "Undo unavailable. Discard pile is empty.");
  btnDrillFlip.setAttribute("aria-pressed", flipped ? "true" : "false");
  btnDrillFlipLabel.textContent = flipped ? "Show Front" : "Flip Card";
  btnDrillFlip.setAttribute("aria-label", flipped
    ? "Flip card back to front"
    : "Flip card to see back");
  const empty = deck.length === 0;
  btnDrillNextLabel.textContent = empty ? "Reshuffle" : "Next";
  btnDrillNext.disabled = empty && !used.length;
  btnDrillNext.setAttribute("aria-label", empty
    ? "Reshuffle discard pile and deal next card"
    : `Draw next card (${deck.length} left)`);
}

function setFlipped(next) {
  flipped = next;
  card.classList.toggle("flipped", flipped);
  const back = KIND === "kana"
    ? "Card back: the sound, and where the character sits in the syllabary."
    : "Card back: readings and meanings.";
  card.setAttribute("aria-label", flipped
    ? back + " Activate to turn it back."
    : "Drill card. Activate to turn it over.");
  syncDrillThumbBar();
}

/* A pile's top card is a real face at full size, scaled down — the same object you
   are about to pick up, not a stand-in. */
function miniFace(idx, which) {
  const node = cardNode();
  paint(node, CARDS[idx]);
  const face = node.querySelector(which === "back" ? ".face.back" : ".face.front");
  face.style.transform = "none";
  const wrap = document.createElement("div");
  wrap.className = "mini";
  wrap.appendChild(face);
  return wrap;
}

function renderPile(el, count, topIdx, which) {
  const stack = el.querySelector(".stack");
  stack.innerHTML = "";
  const layers = Math.min(count, 5);
  for (let i = 0; i < layers; i++) {
    const l = document.createElement("div");
    l.className = "layer";
    if (i === layers - 1 && topIdx != null) l.appendChild(miniFace(topIdx, which));
    stack.appendChild(l);
  }
  el.querySelector(".tag b").textContent = count;
  el.classList.toggle("empty", count === 0);
}

function renderPiles() {
  renderPile(drawPile, deck.length, deck.length ? deck[0] : null, "front");
  renderPile(usedPile, used.length, used.length ? used[used.length - 1] : null, "back");
  const empty = deck.length === 0;
  drawPile.setAttribute("aria-label", empty
    ? "Draw pile is empty. Activate to finish with this card, shuffle the discards back"
      + " in and deal the next one."
    : `Draw pile, ${deck.length} cards. Activate to draw.`);
  usedPile.disabled = !used.length;
  usedPile.setAttribute("aria-label", used.length
    ? `Discard pile, ${used.length} cards. Activate to take the last one back.`
    : "Discard pile is empty.");
  $("hint").innerHTML = (empty
    ? "The pile is out — click it to shuffle the discards back in and carry on"
    : "Click the pile or press <kbd>Space</kbd> · <kbd>F</kbd> flips the card") +
    (used.length ? " · <kbd>Z</kbd> takes the last card back" : "");
  syncDrillThumbBar();
}

const flight = (from, to) => ({
  dx: (to.left + to.width / 2) - (from.left + from.width / 2),
  dy: (to.top + to.height / 2) - (from.top + from.height / 2),
  s: to.width / from.width,
});

function makeFlyer(box, idx) {
  const f = cardNode();
  paint(f, CARDS[idx]);
  f.className = "card flyer";
  Object.assign(f.style, {
    left: box.left + "px", top: box.top + "px",
    width: box.width + "px", height: box.height + "px",
  });
  document.body.appendChild(f);
  return f;
}

const P = "perspective(1800px) ";

function drawCard() {
  if (busy) return;
  if (!deck.length) return reshuffle();
  busy = true;

  const box = card.getBoundingClientRect();
  const outgoing = current;
  const incoming = deck.shift();
  const wasFlipped = flipped;

  if (still()) {
    if (outgoing >= 0) used.push(outgoing);
    current = incoming; setFlipped(false); paint(card, CARDS[current]); renderPiles();
    busy = false;
    return;
  }

  if (outgoing >= 0) {
    const g = makeFlyer(box, outgoing);
    const f = flight(box, usedPile.getBoundingClientRect());
    g.animate([
      { transform: P + `translate(0,0) scale(1) rotateY(${wasFlipped ? 180 : 0}deg)` },
      { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotateY(180deg) rotate(5deg)` },
    ], { duration: 460, easing: "cubic-bezier(.4,0,.25,1)", fill: "forwards" })
      .finished.then(() => {
        g.remove();
        used.push(outgoing);
        renderPiles();
      }).catch(() => g.remove());
  }

  setTimeout(() => {
    current = incoming;
    setFlipped(false);
    paint(card, CARDS[current]);
    card.classList.add("hidden");
    renderPiles();

    const g = makeFlyer(box, incoming);
    const f = flight(box, drawPile.getBoundingClientRect());
    g.animate([
      { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotate(-3deg)` },
      { transform: P + "translate(0,0) scale(1) rotate(0deg)" },
    ], { duration: 520, easing: "cubic-bezier(.2,.86,.3,1)", fill: "forwards" })
      .finished.then(() => {
        g.remove();
        card.classList.remove("hidden");
        busy = false;
      }).catch(() => { card.classList.remove("hidden"); busy = false; });
  }, 150);
}

function revertCard() {
  if (busy || !used.length) return;
  busy = true;

  const box = card.getBoundingClientRect();
  const outgoing = current;
  const incoming = used.pop();
  const wasFlipped = flipped;

  if (still()) {
    if (outgoing >= 0) deck.unshift(outgoing);
    current = incoming; setFlipped(true); paint(card, CARDS[current]); renderPiles();
    busy = false;
    return;
  }

  if (outgoing >= 0) {
    const g = makeFlyer(box, outgoing);
    const f = flight(box, drawPile.getBoundingClientRect());
    g.animate([
      { transform: P + `translate(0,0) scale(1) rotateY(${wasFlipped ? 180 : 0}deg)` },
      { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotateY(0deg) rotate(-3deg)` },
    ], { duration: 460, easing: "cubic-bezier(.4,0,.25,1)", fill: "forwards" })
      .finished.then(() => {
        g.remove();
        deck.unshift(outgoing);
        renderPiles();
      }).catch(() => g.remove());
  }

  setTimeout(() => {
    current = incoming;
    setFlipped(true);
    paint(card, CARDS[current]);
    card.classList.add("hidden");
    renderPiles();

    const g = makeFlyer(box, incoming);
    const f = flight(box, usedPile.getBoundingClientRect());
    g.animate([
      { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotateY(180deg) rotate(5deg)` },
      { transform: P + "translate(0,0) scale(1) rotateY(180deg) rotate(0deg)" },
    ], { duration: 520, easing: "cubic-bezier(.2,.86,.3,1)", fill: "forwards" })
      .finished.then(() => {
        g.remove();
        card.classList.remove("hidden");
        busy = false;
      }).catch(() => { card.classList.remove("hidden"); busy = false; });
  }, 150);
}

const GATHER_N = 6, GATHER_GAP = 48;

function gatherFly(dest, f, idx, lean) {
  const g = makeFlyer(dest, idx);
  return g.animate([
    { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s})`
      + ` rotateY(180deg) rotate(${lean}deg)` },
    { transform: P + `translate(${f.dx * .52}px,${f.dy * .52 - 34}px)`
      + ` scale(${(f.s + 1) / 2}) rotateY(14deg) rotate(${lean * .45}deg)`, offset: .46 },
    { transform: P + "translate(0,0) scale(1) rotateY(0deg) rotate(0deg)" },
  ], { duration: 360, easing: "cubic-bezier(.33,.66,.3,1)", fill: "forwards" })
    .finished.catch(() => {}).finally(() => g.remove());
}

function finishLast() {
  const outgoing = current;
  if (outgoing < 0) return Promise.resolve(-1);
  const box = card.getBoundingClientRect(), wasFlipped = flipped;
  const g = makeFlyer(box, outgoing);
  const f = flight(box, usedPile.getBoundingClientRect());
  current = -1;
  card.classList.add("hidden");
  setFlipped(false);
  return g.animate([
    { transform: P + `translate(0,0) scale(1) rotateY(${wasFlipped ? 180 : 0}deg)` },
    { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s})`
      + " rotateY(180deg) rotate(5deg)" },
  ], { duration: 400, easing: "cubic-bezier(.4,0,.25,1)", fill: "forwards" })
    .finished.catch(() => {}).finally(() => g.remove()).then(() => outgoing);
}

function gather(pending, mine) {
  const N = pending.length, n = Math.min(GATHER_N, N);
  const dest = drawPile.getBoundingClientRect();
  const f = flight(dest, usedPile.getBoundingClientRect());
  const share = k => Math.round(N * k / n);

  return Promise.all(Array.from({ length: n }, (_, i) => new Promise(done => {
    setTimeout(() => {
      if (mine !== hand) return done();
      const idx = pending[N - 1 - i], left = N - share(i + 1);
      renderPile(usedPile, left, left ? pending[left - 1] : null, "back");
      gatherFly(dest, f, idx, -6 + i * 2.2).then(() => {
        if (mine === hand) renderPile(drawPile, share(i + 1), idx, "front");
        done();
      });
    }, i * GATHER_GAP);
  })));
}

function riffle(dir, duration, delay) {
  const layers = [...drawPile.querySelectorAll(".layer")];
  if (!layers.length) return Promise.resolve();
  const spread = drawPile.getBoundingClientRect().width * .19;
  const half = Math.ceil(layers.length / 2), last = Math.max(layers.length - 1, 1);
  const rank = i => i < half ? i * 2 : (i - half) * 2 + 1;

  return Promise.all(layers.map((l, i) => {
    const side = (i < half ? -1 : 1) * dir;
    const lean = side * (2.4 + (i % 3) * 1.2);
    const fall = .5 + (rank(i) / last) * .36;
    return l.animate([
      { transform: "translate(0,0) rotate(0deg)" },
      { transform: `translate(${side * spread}px,${-4 - i * 1.4}px) rotate(${lean}deg)`,
        offset: .3, easing: "cubic-bezier(.2,.9,.35,1)" },
      { transform: `translate(${side * spread * .28}px,${-2 - i * .5}px)`
        + ` rotate(${lean * .3}deg)`, offset: fall },
      { transform: "translate(0,0) rotate(0deg)" },
    ], { duration, delay, composite: "add", easing: "cubic-bezier(.4,.05,.25,1)" })
      .finished.catch(() => {});
  }));
}

function squareUp() {
  return drawPile.querySelector(".stack").animate([
    { transform: "translateY(-5px)" }, { transform: "translateY(1.5px)" },
    { transform: "none" },
  ], { duration: 200, easing: "cubic-bezier(.3,.8,.35,1)" }).finished.catch(() => {});
}

function dealOne() {
  const incoming = deck.shift();
  current = incoming;
  setFlipped(false);
  paint(card, CARDS[current]);
  drawPile.classList.remove("shuffling");
  renderPiles();

  const box = card.getBoundingClientRect();
  const g = makeFlyer(box, incoming);
  const f = flight(box, drawPile.getBoundingClientRect());
  return g.animate([
    { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotate(-3deg)` },
    { transform: P + "translate(0,0) scale(1) rotate(0deg)" },
  ], { duration: 460, easing: "cubic-bezier(.2,.86,.3,1)", fill: "forwards" })
    .finished.catch(() => {}).finally(() => {
      g.remove();
      card.classList.remove("hidden");
    });
}

async function reshuffle() {
  if (busy || !used.length) return;
  busy = true;

  if (still()) {
    if (current >= 0) used.push(current);
    deck = shuffle(used); used = [];
    current = deck.shift();
    setFlipped(false); paint(card, CARDS[current]); renderPiles();
    busy = false;
    return;
  }

  const mine = hand;
  try {
    const last = await finishLast();
    if (mine !== hand) return;
    if (last >= 0) { used.push(last); renderPiles(); }
    await settle(50);

    const pending = used;
    used = [];
    await gather(pending, mine);
    if (mine !== hand) return;

    drawPile.classList.add("shuffling");
    await Promise.all([riffle(1, 280, 0), riffle(-1, 240, 280)]);
    if (mine !== hand) return;

    deck = shuffle(pending);
    renderPiles();
    squareUp();
    await settle(90);
    if (mine !== hand) return;
    await dealOne();
  } finally {
    if (mine === hand) {
      drawPile.classList.remove("shuffling");
      card.classList.remove("hidden");
      busy = false;
    }
  }
}

drawPile.addEventListener("click", drawCard);
usedPile.addEventListener("click", revertCard);
card.addEventListener("click", () => setFlipped(!flipped));
if (btnDrillUndo) btnDrillUndo.addEventListener("click", revertCard);
if (btnDrillFlip) btnDrillFlip.addEventListener("click", () => { if (!busy) setFlipped(!flipped); });
if (btnDrillNext) btnDrillNext.addEventListener("click", drawCard);

/* Classic Drill shortcuts fire ONLY when Classic Drill is the active view and focus is
   not inside a form field, leaving Wave 2 modes free to handle their own keys. */
addEventListener("keydown", e => {
  if (!chooser.hidden || activeSubMode !== "drill") return;
  if (e.target && e.target.closest("input,textarea,select,[contenteditable]")) return;
  if (e.key === "f" || e.key === "F") { e.preventDefault(); return setFlipped(!flipped); }
  if (e.key === "z" || e.key === "Z") { e.preventDefault(); return revertCard(); }
  if (e.target && e.target.closest("button")) return;
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); drawCard(); }
});

/* ============ Decks & Static Loader ============ */
const decks = {}, waiting = {};
const GROUP_EN = { "ひらがな": "Hiragana", "カタカナ": "Katakana", "漢字": "Kanji" };
const GROUP_CAT = { "ひらがな": "hiragana", "カタカナ": "katakana", "漢字": "kanji" };

window.KANJI_DECK = (id, cards) => {
  decks[id] = cards;
  (waiting[id] || []).forEach(resolve => resolve(cards));
  delete waiting[id];
};

function loadDeck(id) {
  if (decks[id]) return Promise.resolve(decks[id]);
  if (waiting[id]) return new Promise(resolve => waiting[id].push(resolve));
  return new Promise((resolve, reject) => {
    waiting[id] = [resolve];
    const tag = document.createElement("script");
    tag.src = `data/decks/${id}.js`;
    tag.onerror = () => { delete waiting[id]; reject(new Error(`could not load ${id}`)); };
    document.head.appendChild(tag);
  });
}

const deckName = d => [d.group, d.set !== d.label && d.set, d.label,
  d.set === d.label && d.rom].filter(Boolean).join(" ");

const parts = d => d.parts || [d.id];
const held = d => parts(d).every(id => decks[id]);
const loadCards = d => Promise.all(parts(d).map(loadDeck)).then(lists => lists.flat());

function resolveCardIdx(opts) {
  if (!opts || !CARDS.length) return null;
  if (Number.isInteger(opts.cardIdx) && opts.cardIdx >= 0 && opts.cardIdx < CARDS.length) {
    return opts.cardIdx;
  }
  if (opts.cardNo != null) {
    const idx = CARDS.findIndex(c => c.no === opts.cardNo || String(c.no) === String(opts.cardNo));
    if (idx >= 0) return idx;
  }
  return null;
}

function pinDrillCard(targetIdx) {
  if (!CARDS.length || targetIdx == null || targetIdx < 0 || targetIdx >= CARDS.length) return;
  used = [];
  busy = false;
  hand++;
  current = targetIdx;
  deck = shuffle(CARDS.map((_, i) => i).filter(i => i !== current));
  card.classList.remove("hidden");
  setFlipped(false);
  paint(card, CARDS[current]);
  renderPiles();
}

function prepareDeck(cards, meta, opts) {
  CARDS = cards; DECK = meta; KIND = meta.kind;
  remember(LAST_DECK_KEY, meta.id);
  card.replaceChildren(faces(KIND));
  used = []; busy = false; hand++;
  const pinned = resolveCardIdx(opts);
  current = pinned != null ? pinned : Math.floor(Math.random() * CARDS.length);
  deck = shuffle(CARDS.map((_, i) => i).filter(i => i !== current));
  setFlipped(false);
  paint(card, CARDS[current]);
  renderPiles();
  $("relevel").textContent = `${deckName(meta)} · change deck`;
  document.body.dataset.cat = GROUP_CAT[meta.group] || "";
  document.body.style.setProperty("--ps", `${(1.5 + (meta.vol || 0) * .28).toFixed(2)}cqw`);
}

function deal(cards, meta, opts) {
  teardownActiveMode();
  prepareDeck(cards, meta, opts);
  primaryMode = "study";
  activeSubMode = "drill";
  lastSubMode.study = "drill";
  chooser.hidden = true;
  modeStage.hidden = true;
  table.hidden = false;
  controls.hidden = false;
  syncNavigation();
  window.scrollTo({ top: 0, behavior: "instant" });
  card.focus({ preventScroll: true });
}

const DEAL_N = 6;

function fly(dest, f, idx, lean, duration, delay) {
  const g = makeFlyer(dest, idx);
  return g.animate([
    { transform: P + `translate(${f.dx}px,${f.dy}px) scale(${f.s}) rotate(${lean}deg)`,
      opacity: 0 },
    { opacity: 1, offset: .2 },
    { transform: P + "translate(0,0) scale(1) rotate(0deg)", opacity: 1 },
  ], { duration, delay, easing: "cubic-bezier(.22,.72,.3,1)", fill: "forwards" })
    .finished.catch(() => {}).finally(() => g.remove());
}

function dealFromBox(cards, meta, from) {
  deal(cards, meta);
  if (still()) return;
  busy = true;

  const pileBox = drawPile.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const stack = drawPile.querySelector(".stack");
  stack.style.visibility = "hidden";
  card.classList.add("hidden");
  table.classList.add("dealing");

  const toPile = flight(pileBox, from), toStage = flight(cardBox, from);
  const n = Math.min(DEAL_N, deck.length);

  const piled = Promise.all(Array.from({ length: n },
    (_, i) => fly(pileBox, toPile, deck[n - 1 - i], -7 + i * 2.4, 430, i * 60)));
  const dealt = fly(cardBox, toStage, current, -4, 520, 120);

  piled.finally(() => { stack.style.visibility = ""; });
  dealt.finally(() => { card.classList.remove("hidden"); });
  Promise.all([piled, dealt]).finally(() => {
    table.classList.remove("dealing");
    busy = false;
  });
}

/* ============ Navigation, Mode Switching & Mode Lifecycle ============ */
function teardownActiveMode() {
  if (typeof activeModeCleanup === "function") {
    try { activeModeCleanup(); } catch (e) {}
  }
  if (activeModeObj && typeof activeModeObj.unmount === "function" &&
      activeModeObj.unmount !== activeModeCleanup) {
    try { activeModeObj.unmount(); } catch (e) {}
  }
  activeModeCleanup = null;
  activeModeObj = null;
  delete document.documentElement.dataset.blitzActive;
  modeStage.innerHTML = "";
}

function renderSubmodeBar() {
  const list = PRIMARY_MODES[primaryMode] || PRIMARY_MODES.study;
  submodeBar.setAttribute("aria-label",
    primaryMode === "test" ? "Test modes" : "Study modes");
  submodeBar.innerHTML = list.map(m => {
    const selected = m.id === activeSubMode;
    return `<button class="sub-pill" type="button" role="tab"` +
      ` data-sub="${m.id}" aria-selected="${selected ? "true" : "false"}"` +
      ` tabindex="${selected ? "0" : "-1"}" title="${escapeHtml(m.label)}">` +
      `<span class="sub-pill-mark" aria-hidden="true">${m.mark}</span>` +
      `<span class="sub-pill-full">${escapeHtml(m.label)}</span>` +
      `<span class="sub-pill-short">${escapeHtml(m.shortLabel || m.label)}</span></button>`;
  }).join("");
}

function syncNavigation() {
  document.documentElement.dataset.mode = primaryMode;

  const isStudy = primaryMode === "study";
  tabStudy.setAttribute("aria-selected", isStudy ? "true" : "false");
  tabStudy.tabIndex = isStudy ? 0 : -1;
  tabTest.setAttribute("aria-selected", isStudy ? "false" : "true");
  tabTest.tabIndex = isStudy ? -1 : 0;

  intentStudy.setAttribute("aria-pressed", isStudy ? "true" : "false");
  intentTest.setAttribute("aria-pressed", isStudy ? "false" : "true");

  const deckOpen = Boolean(DECK && chooser.hidden);
  if (hubNav) hubNav.dataset.deckOpen = deckOpen ? "true" : "false";
  submodeWrap.hidden = !deckOpen;
  if (deckOpen) {
    deckSwitcherLabel.textContent = deckName(DECK);
    deckSwitcher.setAttribute("aria-expanded", "false");
    deckSwitcher.setAttribute("aria-label", `Change deck. Current deck: ${deckName(DECK)}`);
    renderSubmodeBar();
  } else {
    deckSwitcherLabel.textContent = "Decks";
    deckSwitcher.setAttribute("aria-expanded", "true");
    deckSwitcher.setAttribute("aria-label",
      DECK ? `Return to ${deckName(DECK)}` : "Deck chooser");
  }

  if (mobileDockBar) {
    const activeDock = deckOpen ? primaryMode : "decks";
    [dockDecks, dockStudy, dockTest].forEach(btn => {
      if (!btn) return;
      const sel = btn.dataset.dock === activeDock;
      btn.setAttribute("aria-selected", sel ? "true" : "false");
      btn.tabIndex = sel ? 0 : -1;
      btn.dataset.intentActive = (!deckOpen && btn.dataset.dock === primaryMode) ? "true" : "false";
    });
  }

  const continuePlay = continueWrap && continueWrap.querySelector(".continue-play");
  if (continuePlay) {
    continuePlay.textContent = `▶ ${isStudy ? "Study" : "Test"}`;
  }
}

function renderModePlaceholder(sub) {
  const meta = findModeMeta(sub) || { mark: "字", label: sub, desc: "" };
  const srsKind = GROUP_CAT[DECK.group] || KIND;
  const stats = window.SRSStore && typeof window.SRSStore.deckStats === "function"
    ? window.SRSStore.deckStats(CARDS, srsKind) : null;
  const badgeHtml = stats
    ? `<span class="badge-blue">${stats.total} cards · ${stats.due} due</span>`
    : `<span class="badge-blue">${CARDS.length} cards in ${escapeHtml(deckName(DECK))}</span>`;

  modeStage.innerHTML =
    `<section class="pocket-card empty-state" aria-live="polite">` +
      `<div class="empty-state-mark" aria-hidden="true">${escapeHtml(meta.mark)}</div>` +
      `<h2>${escapeHtml(meta.label)}</h2>` +
      `<p>${escapeHtml(meta.desc || "This study mode will activate once its module is loaded.")}</p>` +
      badgeHtml +
      `<div class="empty-state-actions">` +
        `<button class="pill-btn primary" type="button" data-action="to-drill">Open Classic Drill</button>` +
        `<button class="pill-btn ghost" type="button" data-action="to-chooser">Browse all 24 decks</button>` +
      `</div>` +
    `</section>`;

  const drillBtn = modeStage.querySelector('[data-action="to-drill"]');
  const chooserBtn = modeStage.querySelector('[data-action="to-chooser"]');
  if (drillBtn) drillBtn.addEventListener("click", () => switchMode("study", "drill"));
  if (chooserBtn) chooserBtn.addEventListener("click", openChooser);
}

function switchMode(primary, sub, opts = {}) {
  const inferred = sub ? findPrimaryForSub(sub) : null;
  const nextPrimary = (primary === "study" || primary === "test")
    ? primary : (inferred || primaryMode);
  const nextSub = sub || lastSubMode[nextPrimary] || PRIMARY_MODES[nextPrimary][0].id;

  primaryMode = nextPrimary;
  activeSubMode = nextSub;
  lastSubMode[nextPrimary] = nextSub;

  if (!DECK || !chooser.hidden) {
    syncNavigation();
    return;
  }

  teardownActiveMode();
  document.body.dataset.cat = GROUP_CAT[DECK.group] || "";
  document.body.style.setProperty("--ps", `${(1.5 + (DECK.vol || 0) * .28).toFixed(2)}cqw`);
  syncNavigation();

  if (nextSub === "drill") {
    modeStage.hidden = true;
    table.hidden = false;
    controls.hidden = false;
    const pinned = resolveCardIdx(opts);
    if (pinned != null) pinDrillCard(pinned);
    return;
  }

  table.hidden = true;
  controls.hidden = true;
  modeStage.hidden = false;

  const srsKind = GROUP_CAT[DECK.group] || KIND;
  const ctx = {
    cards: CARDS,
    deck: DECK,
    kind: KIND,
    srsKind,
    deckName: deckName(DECK),
    decks: DECKS,
    initialCardIdx: resolveCardIdx(opts),
    still,
    themeNow,
    helpers: {
      cell,
      strokeStrip: c => c.paths.map((_, i) => cell(c.paths, c.tx || null, i + 1)).join(""),
      gojuon,
      kata,
      okuri,
      shuffle: arr => shuffle([...arr]),
      escapeHtml,
    },
    openMode: (p, s, o) => switchMode(p, s, o),
    openDeck: (deckId, o) => loadAndOpenDeck(deckId, o),
    openChooser: () => openChooser(),
    refreshStats: () => refreshDueBadges(),
  };

  const mod = window.StudyModes && window.StudyModes[nextSub];
  if (mod && typeof mod.mount === "function") {
    activeModeObj = mod;
    activeModeCleanup = mod.mount(modeStage, ctx) || null;
  } else {
    renderModePlaceholder(nextSub);
  }
}

function setPrimaryMode(nextPrimary) {
  if (nextPrimary !== "study" && nextPrimary !== "test") return;
  primaryMode = nextPrimary;
  if (DECK && chooser.hidden) {
    switchMode(primaryMode, lastSubMode[primaryMode]);
  } else {
    syncNavigation();
  }
}

function loadAndOpenDeck(deckId, opts = {}) {
  const d = DECKS.find(x => x.id === deckId);
  if (!d) return Promise.reject(new Error(`Unknown deck: ${deckId}`));
  return loadCards(d).then(cards => {
    const targetPrimary = opts.primary || primaryMode;
    const targetSub = opts.sub || (targetPrimary === "test" ? "cloze" : "drill");
    if (targetPrimary === "study" && targetSub === "drill" && opts.from) {
      dealFromBox(cards, d, opts.from);
      const pinned = resolveCardIdx(opts);
      if (pinned != null) pinDrillCard(pinned);
      return;
    }
    teardownActiveMode();
    prepareDeck(cards, d, opts);
    chooser.hidden = true;
    switchMode(targetPrimary, targetSub, opts);
  });
}

function openChooser() {
  teardownActiveMode();
  hand++;
  busy = false;
  chooser.hidden = false;
  table.hidden = true;
  controls.hidden = true;
  modeStage.hidden = true;
  delete document.body.dataset.cat;
  document.body.style.removeProperty("--ps");
  note.textContent = "";
  groupList.classList.remove("busy");
  groupList.querySelectorAll(".slot.loading").forEach(el => el.classList.remove("loading"));
  refreshDueBadges();
  syncNavigation();
  window.scrollTo({ top: 0, behavior: "instant" });
}

/* ============ 24-Deck Chooser (Continue Card, Filters & Stacked Tiles) ============ */
const VOLUMES = "一二三四五六七八九";
const DECK_FILTERS = [
  { id: "all", label: "All", jp: "" },
  { id: "kanji", label: "Kanji", jp: "漢字" },
  { id: "hiragana", label: "", jp: "ひらがな" },
  { id: "katakana", label: "", jp: "カタカナ" },
  { id: "due", label: "Due", jp: "" },
];
let activeFilter = "all";

function getLastDeck() {
  const id = recall(LAST_DECK_KEY);
  if (!id) return null;
  return DECKS.find(d => d.id === id) || null;
}

function getDeckDueCount(d) {
  if (!d || !window.SRSStore || typeof window.SRSStore.rangeStats !== "function") return 0;
  const srsKind = GROUP_CAT[d.group] || d.kind;
  const st = window.SRSStore.rangeStats(srsKind, d.lo, d.hi);
  return st && st.due > 0 ? st.due : 0;
}

function openDeckFromChooser(d, from, loadingEl, respectLastSub) {
  if (groupList.classList.contains("busy")) return;
  groupList.classList.add("busy");
  if (loadingEl) loadingEl.classList.add("loading");
  note.textContent = held(d) ? "" : "Loading deck…";
  const targetPrimary = primaryMode;
  const targetSub = respectLastSub
    ? lastSubMode[targetPrimary]
    : (targetPrimary === "test" ? "cloze" : "drill");
  const animateDeal = targetPrimary === "study" && targetSub === "drill" && Boolean(from);

  Promise.all([loadCards(d), settle(still() || !animateDeal ? 0 : 140)])
    .then(([cards]) => {
      groupList.classList.remove("busy");
      if (loadingEl) loadingEl.classList.remove("loading");
      note.textContent = "";
      if (animateDeal) {
        dealFromBox(cards, d, from);
      } else {
        teardownActiveMode();
        prepareDeck(cards, d);
        chooser.hidden = true;
        window.scrollTo({ top: 0, behavior: "instant" });
        switchMode(targetPrimary, targetSub);
      }
    })
    .catch(err => {
      groupList.classList.remove("busy");
      if (loadingEl) loadingEl.classList.remove("loading");
      note.textContent = `${err.message}. Check that frontend/data/decks/ was built.`;
    });
}

function renderContinueCard() {
  if (!continueWrap) return;
  const saved = getLastDeck();
  if (!saved) {
    continueWrap.hidden = true;
    continueWrap.innerHTML = "";
    return;
  }
  const due = getDeckDueCount(saved);
  const cat = GROUP_CAT[saved.group] || "";
  const badgeMark = saved.group === "漢字" ? "漢" : (saved.group === "ひらがな" ? "あ" : "ア");
  const name = deckName(saved);
  const modeAction = primaryMode === "test" ? "Test" : "Study";

  continueWrap.hidden = false;
  continueWrap.innerHTML =
    `<button class="continue-card" id="continueBtn" type="button"` +
      ` data-cat="${escapeHtml(cat)}" data-deck-id="${escapeHtml(saved.id)}"` +
      ` aria-label="Continue ${escapeHtml(name)}${due > 0 ? `, ${due} due` : ""}">` +
      `<span class="continue-badge" aria-hidden="true">${badgeMark}</span>` +
      `<span class="continue-info">` +
        `<span class="continue-title">Continue · ${escapeHtml(name)}</span>` +
        `<span class="continue-meta">` +
          `<span>${saved.n} cards</span>` +
          `<span class="tile-due" data-continue-due${due > 0 ? "" : " hidden"}>${due > 0 ? `${due} due` : ""}</span>` +
        `</span>` +
      `</span>` +
      `<span class="continue-play" aria-hidden="true">▶ ${modeAction}</span>` +
    `</button>`;

  const btn = $("continueBtn");
  if (btn) {
    btn.addEventListener("click", () => {
      openDeckFromChooser(saved, btn.getBoundingClientRect(), btn, true);
    });
  }
}

function renderFilterBar(totalDue) {
  if (!filterBar) return;
  if (activeFilter === "due" && totalDue <= 0) {
    activeFilter = "all";
  }
  filterBar.innerHTML = DECK_FILTERS.map(f => {
    const isDue = f.id === "due";
    const hideBtn = isDue && totalDue <= 0;
    const active = activeFilter === f.id;
    const textHtml =
      (f.jp ? `<span class="filter-pill-jp">${escapeHtml(f.jp)}</span>` : "") +
      (f.label ? `<span>${escapeHtml(f.label)}</span>` : "") +
      (isDue && totalDue > 0 ? `<span class="filter-pill-badge">${totalDue}</span>` : "");
    return `<button class="filter-pill" type="button" data-filter="${f.id}"` +
      ` aria-pressed="${active ? "true" : "false"}"${hideBtn ? " hidden" : ""}>` +
      `${textHtml}</button>`;
  }).join("");
}

function applyDeckFilter() {
  const groups = groupList.querySelectorAll(".group");
  groups.forEach(group => {
    const slots = group.querySelectorAll(".slot");
    if (activeFilter === "all") {
      group.hidden = false;
      slots.forEach(s => { s.hidden = false; });
      return;
    }
    if (activeFilter === "due") {
      let visibleCount = 0;
      slots.forEach(s => {
        const hasDue = Number(s.dataset.due || 0) > 0;
        s.hidden = !hasDue;
        if (hasDue) visibleCount++;
      });
      group.hidden = visibleCount === 0;
      return;
    }
    const match = group.dataset.cat === activeFilter;
    group.hidden = !match;
    if (match) slots.forEach(s => { s.hidden = false; });
  });
}

function refreshDueBadges() {
  const hasRange = window.SRSStore && typeof window.SRSStore.rangeStats === "function";
  let totalDueCards = 0;

  DECKS.forEach(d => {
    const badge = groupList.querySelector(`[data-due-for="${d.id}"]`);
    const slot = groupList.querySelector(`.slot[data-deck-id="${d.id}"]`);
    const due = hasRange ? getDeckDueCount(d) : 0;
    if (!d.parts) totalDueCards += due;
    if (slot) slot.dataset.due = String(due);
    if (!badge) return;
    if (due > 0) {
      badge.textContent = `${due} due`;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  });

  renderFilterBar(totalDueCards);
  applyDeckFilter();
  renderContinueCard();
}

function deckTile(d, vol) {
  const slot = document.createElement("div");
  slot.className = "slot";
  slot.dataset.deckId = d.id;
  slot.dataset.cat = GROUP_CAT[d.group] || "";
  slot.dataset.due = "0";

  const seal = d.parts ? "全" : VOLUMES[vol] || String(vol + 1);
  const subtitle = d.rom || (d.set ? `JLPT ${d.set}` : GROUP_EN[d.group] || "");

  const b = document.createElement("button");
  b.type = "button";
  b.className = "deck-tile";
  b.dataset.deckId = d.id;
  b.setAttribute("aria-label",
    `${d.group}${GROUP_EN[d.group] ? ` ${GROUP_EN[d.group]}` : ""} ` +
    `${d.set && d.set !== d.label ? `${d.set} ` : ""}` +
    `${d.label}${d.rom ? ` (${d.rom})` : ""}, ${d.n} cards, ` +
    `numbers ${d.lo} to ${d.hi}`);

  b.innerHTML =
    `<span class="tile-top">` +
      `<span class="tile-count">${d.n}枚</span>` +
      `<span class="tile-due" data-due-for="${escapeHtml(d.id)}" hidden></span>` +
      `<span class="tile-seal" aria-hidden="true">${seal}</span>` +
    `</span>` +
    `<span class="tile-main">` +
      `<span class="tile-name">${escapeHtml(d.label)}</span>` +
      `<span class="tile-sub">${escapeHtml(subtitle)}</span>` +
    `</span>` +
    `<span class="tile-foot">` +
      `<span>第${d.lo}–${d.hi}番</span>` +
      `<span class="tile-arrow" aria-hidden="true">→</span>` +
    `</span>`;

  b.addEventListener("click", () => {
    openDeckFromChooser(d, b.getBoundingClientRect(), slot, false);
  });

  slot.appendChild(b);
  return slot;
}

function renderChooser() {
  groupList.innerHTML = "";
  const groups = [];
  DECKS.forEach(d => {
    const name = d.set || d.group;
    let g = groups.find(x => x.name === name);
    if (!g) groups.push(g = { name, series: d.group, decks: [] });
    g.decks.push(d);
  });

  groups.forEach(g => {
    const row = document.createElement("section");
    row.className = "group";
    row.dataset.cat = GROUP_CAT[g.series] || "";
    const enLabel = g.series === "漢字" ? "JLPT Kanji" : (GROUP_EN[g.series] || "");
    const totalCards = g.decks.reduce((acc, d) => d.parts ? acc : acc + d.n, 0) ||
      g.decks[g.decks.length - 1].n;
    const deckCountText = g.decks.length > 1 ? `${g.decks.length} decks · ` : "";

    const head = document.createElement("div");
    head.className = "group-head";
    head.innerHTML =
      `<div class="group-title">` +
        `<span class="group-jp">${escapeHtml(g.name)}</span>` +
        `<span class="group-en">${escapeHtml(enLabel)}</span>` +
      `</div>` +
      `<span class="group-meta">${deckCountText}${totalCards} cards</span>`;

    const list = document.createElement("div");
    list.className = "levels";
    g.decks.forEach((d, vol) => {
      d.vol = vol;
      list.appendChild(deckTile(d, vol));
    });

    row.append(head, list);
    groupList.appendChild(row);
  });

  openChooser();
}

/* ============ Top Bar, Sub-Mode, Filter & Mobile Dock Events ============ */
function handleDockAction(target) {
  if (target === "decks") {
    if (chooser.hidden) {
      openChooser();
    } else {
      window.scrollTo({ top: 0, behavior: still() ? "instant" : "smooth" });
    }
    return;
  }
  if (target !== "study" && target !== "test") return;

  if (DECK && chooser.hidden) {
    setPrimaryMode(target);
    return;
  }
  if (DECK) {
    primaryMode = target;
    chooser.hidden = true;
    window.scrollTo({ top: 0, behavior: "instant" });
    switchMode(target, lastSubMode[target]);
    return;
  }
  const saved = getLastDeck();
  if (saved) {
    primaryMode = target;
    syncNavigation();
    loadAndOpenDeck(saved.id, { primary: target, sub: lastSubMode[target] })
      .catch(err => {
        note.textContent = `${err.message}. Check that frontend/data/decks/ was built.`;
      });
    return;
  }
  setPrimaryMode(target);
}

deckSwitcher.addEventListener("click", () => {
  if (chooser.hidden) {
    openChooser();
  } else if (DECK) {
    chooser.hidden = true;
    switchMode(primaryMode, lastSubMode[primaryMode]);
  }
});

tabStudy.addEventListener("click", () => setPrimaryMode("study"));
tabTest.addEventListener("click", () => setPrimaryMode("test"));
intentStudy.addEventListener("click", () => setPrimaryMode("study"));
intentTest.addEventListener("click", () => setPrimaryMode("test"));

submodeBar.addEventListener("click", e => {
  const btn = e.target.closest(".sub-pill[data-sub]");
  if (!btn) return;
  switchMode(primaryMode, btn.dataset.sub);
});

if (filterBar) {
  filterBar.addEventListener("click", e => {
    const btn = e.target.closest(".filter-pill[data-filter]");
    if (!btn || btn.hidden) return;
    activeFilter = btn.dataset.filter;
    filterBar.querySelectorAll(".filter-pill").forEach(el => {
      el.setAttribute("aria-pressed", el.dataset.filter === activeFilter ? "true" : "false");
    });
    applyDeckFilter();
  });
}

if (mobileDockBar) {
  mobileDockBar.addEventListener("click", e => {
    const btn = e.target.closest(".dock-tab[data-dock]");
    if (!btn) return;
    handleDockAction(btn.dataset.dock);
  });
}

/* Arrow-key roving navigation for WCAG tablists */
function wireTablistArrows(container, selector, onActivate) {
  if (!container) return;
  container.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    const tabs = [...container.querySelectorAll(selector)];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    tabs[next].focus();
    onActivate(tabs[next]);
  });
}

wireTablistArrows(hubNav.querySelector(".mode-seg"), ".mode-tab",
  el => setPrimaryMode(el.dataset.primary));
wireTablistArrows(submodeBar, ".sub-pill",
  el => switchMode(primaryMode, el.dataset.sub));
wireTablistArrows(mobileDockBar, ".dock-tab",
  el => handleDockAction(el.dataset.dock));

/* ============ The Lamp (昼 / 夜 Room Switch) ============ */
const THEME_KEY = "drill-card:theme";
const lamp = $("lamp"), prefersDark = matchMedia("(prefers-color-scheme: dark)");

const themeNow = () =>
  document.documentElement.dataset.theme || (prefersDark.matches ? "dark" : "light");

function paintLamp() {
  const other = themeNow() === "dark" ? "light" : "dark";
  $("lampMark").textContent = other === "dark" ? "夜" : "昼";
  $("lampName").textContent = other;
  lamp.setAttribute("aria-label", `Switch to the ${other} theme.`);
  lamp.setAttribute("title", `Switch to ${other} theme`);
  $("themeColor").setAttribute("content",
    getComputedStyle(document.documentElement).getPropertyValue("--desk").trim());
}

lamp.addEventListener("click", () => {
  const next = themeNow() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  remember(THEME_KEY, next);
  paintLamp();
});

prefersDark.addEventListener("change", paintLamp);
paintLamp();

/* ============ Motion Switch (動 / 静) ============ */
const MOTION_KEY = "drill-card:motion";
const motion = $("motion");

function motionNow() {
  return document.documentElement.dataset.motion ||
    (prefersStill.matches ? "none" : "full");
}

function paintMotion() {
  const other = motionNow() === "none" ? "full" : "none";
  $("motionMark").textContent = other === "none" ? "静" : "動";
  $("motionName").textContent = other === "none" ? "no motion" : "motion";
  motion.setAttribute("aria-label", other === "none"
    ? "Turn the card animations off. Cards change without being dealt."
    : "Turn the card animations on. Cards are dealt across the table.");
  motion.setAttribute("title", other === "none" ? "Disable animations" : "Enable animations");
}

motion.addEventListener("click", () => {
  const next = motionNow() === "none" ? "full" : "none";
  document.documentElement.dataset.motion = next;
  remember(MOTION_KEY, next);
  paintMotion();
});

prefersStill.addEventListener("change", paintMotion);
paintMotion();

/* ============ StudyHub Global API ============ */
window.StudyHub = {
  modes: window.StudyModes,
  PRIMARY_MODES,
  openMode: (primary, sub, opts) => switchMode(primary, sub, opts),
  openDeck: (deckId, opts) => loadAndOpenDeck(deckId, opts),
  openChooser,
  getState: () => ({
    primaryMode,
    activeSubMode,
    deck: DECK,
    kind: KIND,
    chooserOpen: !chooser.hidden,
  }),
  refreshStats: () => refreshDueBadges(),
};

$("relevel").addEventListener("click", openChooser);
renderChooser();
