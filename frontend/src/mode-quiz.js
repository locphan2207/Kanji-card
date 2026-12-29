/* Test modes: Cloze Quiz (読) and Spot-Test (◎).
 *
 * Registers `window.StudyModes["cloze"]` and `window.StudyModes["spot"]` inside
 * a single IIFE with zero leaked globals so static HTTP and `file://` behave
 * identically. Feeds missed cards straight into `window.SRSStore.markWeak()`
 * keyed by `ctx.srsKind`.
 */
(function () {
  "use strict";

  window.StudyModes = window.StudyModes || {};

  var READING_TYPE_META = {
    on: { label: "音読み", cls: "badge-blue" },
    kun: { label: "訓読み", cls: "badge-emerald" },
    irr: { label: "特別な読み", cls: "badge-amber" }
  };

  function isEditableTarget(target) {
    return Boolean(
      target &&
      typeof target.closest === "function" &&
      target.closest("input,textarea,select,[contenteditable]")
    );
  }

  function shuffleCopy(list, ctx) {
    if (ctx && ctx.helpers && typeof ctx.helpers.shuffle === "function") {
      return ctx.helpers.shuffle(list);
    }
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function esc(ctx, s) {
    if (ctx && ctx.helpers && typeof ctx.helpers.escapeHtml === "function") {
      return ctx.helpers.escapeHtml(s);
    }
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pickDistractors(answer, candidatePool, count, ctx) {
    var answerKey = String(answer).trim().toLowerCase();
    var seen = {};
    seen[answerKey] = true;

    var unique = [];
    for (var i = 0; i < candidatePool.length; i++) {
      var raw = String(candidatePool[i] || "").trim();
      if (!raw) continue;
      var norm = raw.toLowerCase();
      if (seen[norm]) continue;
      seen[norm] = true;
      unique.push(raw);
    }

    var shuffled = shuffleCopy(unique, ctx);
    shuffled.sort(function (a, b) {
      return Math.abs(a.length - answer.length) - Math.abs(b.length - answer.length);
    });

    var nearWindow = shuffled.slice(0, Math.min(shuffled.length, Math.max(count * 3, 9)));
    var picks = shuffleCopy(nearWindow, ctx).slice(0, count);
    if (picks.length < count) {
      var pickedSet = {};
      for (var p = 0; p < picks.length; p++) pickedSet[picks[p].toLowerCase()] = true;
      for (var k = 0; k < shuffled.length && picks.length < count; k++) {
        if (!pickedSet[shuffled[k].toLowerCase()]) {
          picks.push(shuffled[k]);
          pickedSet[shuffled[k].toLowerCase()] = true;
        }
      }
    }
    return picks;
  }

  function formatAccuracy(hits, attempts) {
    if (!attempts) return "—";
    return Math.round((hits / attempts) * 100) + "%";
  }

  function recordWeakCard(ctx, card) {
    if (!card || !window.SRSStore || typeof window.SRSStore.markWeak !== "function") return;
    window.SRSStore.markWeak(ctx.srsKind, card);
    if (typeof ctx.refreshStats === "function") ctx.refreshStats();
  }

  function formatKanjiReadings(card, ctx) {
    if (!card) return "";
    var kata = ctx && ctx.helpers && ctx.helpers.kata ? ctx.helpers.kata : function (s) { return s; };
    var okuri = ctx && ctx.helpers && ctx.helpers.okuri ? ctx.helpers.okuri : function (s) { return s; };
    var on = Array.isArray(card.on) && card.on.length
      ? card.on.slice(0, 2).map(kata).join("・")
      : "";
    var kun = Array.isArray(card.kun) && card.kun.length
      ? card.kun.slice(0, 2).map(okuri).join("・")
      : "";
    if (on && kun) return on + " / " + kun;
    return on || kun;
  }

  function renderHudHtml(state, counterText, compactCounterText) {
    var hot = state.streak >= 2;
    var comboText = hot ? "🔥 ×" + state.streak : "×" + state.streak;
    var shortCounter = compactCounterText || counterText;
    return (
      '<section class="glass-hud quiz-hud" aria-label="Quiz score and stats">' +
        '<div class="quiz-hud-group">' +
          '<span class="quiz-stat quiz-stat-score">' +
            '<span class="quiz-stat-label">Score</span>' +
            '<span class="quiz-stat-val" data-hud="score">' +
              state.score + '<span class="quiz-stat-unit"> pts</span>' +
            '</span>' +
          '</span>' +
          '<span class="quiz-combo' + (hot ? ' is-hot' : '') + '" data-hud="combo">' +
            comboText +
          '</span>' +
          '<span class="quiz-stat quiz-stat-acc">' +
            '<span class="quiz-stat-label">' +
              '<span class="quiz-label-full">Accuracy</span>' +
              '<span class="quiz-label-short" aria-hidden="true">Acc</span>' +
            '</span>' +
            '<span class="quiz-stat-val" data-hud="accuracy">' +
              formatAccuracy(state.hits, state.attempts) +
            '</span>' +
          '</span>' +
        '</div>' +
        '<span class="quiz-counter" data-hud="counter">' +
          '<span class="quiz-label-full">' + counterText + '</span>' +
          '<span class="quiz-label-short" aria-hidden="true">' + shortCounter + '</span>' +
        '</span>' +
      '</section>'
    );
  }

  /* ========================================================================
   * 1. Test -> Cloze Quiz (読)
   * ======================================================================== */
  var activeClozeCleanup = null;

  function buildClozeData(ctx) {
    var cards = Array.isArray(ctx.cards) ? ctx.cards : [];
    var isKanji = ctx.kind === "kanji";
    var vocabItems = [];
    var vocabReadings = [];
    var vocabReadingSet = {};
    var hepPool = [];
    var hepSet = {};
    var glyphFallbackItems = [];

    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c) continue;

      if (!isKanji && c.hep) {
        var hep = String(c.hep).trim();
        if (hep) {
          if (!hepSet[hep.toLowerCase()]) {
            hepSet[hep.toLowerCase()] = true;
            hepPool.push(hep);
          }
        }
      }

      var vList = Array.isArray(c.vocab) ? c.vocab : [];
      var addedForCard = 0;
      for (var j = 0; j < vList.length; j++) {
        var v = vList[j];
        if (!v || !v.w || !v.r) continue;
        var word = String(v.w).trim();
        var reading = String(v.r).trim();
        if (!word || !reading) continue;
        var normR = reading.toLowerCase();
        if (!vocabReadingSet[normR]) {
          vocabReadingSet[normR] = true;
          vocabReadings.push(reading);
        }
        vocabItems.push({
          mode: "vocab",
          card: c,
          cardIdx: i,
          promptWord: word,
          promptMeaning: String(v.m || "").trim(),
          answer: reading,
          readingType: isKanji ? (v.t || "on") : null
        });
        addedForCard++;
      }

      if (!isKanji && addedForCard === 0 && c.c && c.hep) {
        glyphFallbackItems.push({
          mode: "kana-glyph",
          card: c,
          cardIdx: i,
          promptWord: String(c.c).trim(),
          promptMeaning: "",
          answer: String(c.hep).trim(),
          readingType: null
        });
      }
    }

    if (isKanji) {
      return {
        items: vocabItems,
        vocabReadings: vocabReadings,
        hepPool: []
      };
    }

    /* Kana decks: use vocab words when >= 4 distinct readings exist, plus
       seamless single-kana fallback for cards without vocab (e.g. ヵ, ゔ, ゐ)
       or entire decks with fewer than 4 distinct vocab readings. */
    if (vocabReadings.length >= 4) {
      var combined = hepPool.length >= 4
        ? vocabItems.concat(glyphFallbackItems)
        : vocabItems;
      return {
        items: combined,
        vocabReadings: vocabReadings,
        hepPool: hepPool
      };
    }

    var allGlyphItems = [];
    for (var g = 0; g < cards.length; g++) {
      var kc = cards[g];
      if (!kc || !kc.c || !kc.hep) continue;
      allGlyphItems.push({
        mode: "kana-glyph",
        card: kc,
        cardIdx: g,
        promptWord: String(kc.c).trim(),
        promptMeaning: "",
        answer: String(kc.hep).trim(),
        readingType: null
      });
    }
    return {
      items: allGlyphItems,
      vocabReadings: vocabReadings,
      hepPool: hepPool
    };
  }

  function mountCloze(container, ctx) {
    if (activeClozeCleanup) activeClozeCleanup();

    var data = buildClozeData(ctx);
    var isKanji = ctx.kind === "kanji";
    var destroyed = false;

    if (!data.items.length) {
      container.innerHTML =
        '<div class="quiz-shell">' +
          '<section class="pocket-card empty-state" aria-live="polite">' +
            '<div class="empty-state-mark" aria-hidden="true">読</div>' +
            '<h2>No quiz items in this deck</h2>' +
            '<p>This deck does not have enough reading entries for Cloze Quiz.</p>' +
            '<div class="empty-state-actions">' +
              '<button class="pill-btn primary" type="button" data-action="to-drill">Open Classic Drill</button>' +
              '<button class="pill-btn ghost" type="button" data-action="to-chooser">Browse all decks</button>' +
            '</div>' +
          '</section>' +
        '</div>';

      var drillBtn = container.querySelector('[data-action="to-drill"]');
      var chooserBtn = container.querySelector('[data-action="to-chooser"]');
      if (drillBtn) drillBtn.addEventListener("click", function () { ctx.openMode("study", "drill"); });
      if (chooserBtn) chooserBtn.addEventListener("click", function () { ctx.openChooser(); });

      activeClozeCleanup = function () {
        destroyed = true;
        activeClozeCleanup = null;
      };
      return activeClozeCleanup;
    }

    var state = {
      score: 0,
      streak: 0,
      hits: 0,
      attempts: 0,
      qNum: 0,
      queue: [],
      lastPromptWord: null,
      current: null,
      choices: [],
      answered: false,
      pickedIdx: -1
    };

    function refillQueue() {
      var next = shuffleCopy(data.items, ctx);
      if (next.length > 1 && state.lastPromptWord && next[0].promptWord === state.lastPromptWord) {
        var swap = next[0];
        next[0] = next[next.length - 1];
        next[next.length - 1] = swap;
      }
      state.queue = next;
    }

    function nextQuestion() {
      if (!state.queue.length) refillQueue();
      var item = state.queue.shift();
      state.lastPromptWord = item.promptWord;
      state.qNum += 1;
      state.current = item;
      state.answered = false;
      state.pickedIdx = -1;

      var distractorSource = item.mode === "kana-glyph" ? data.hepPool : data.vocabReadings;
      var distractors = pickDistractors(item.answer, distractorSource, 3, ctx);
      var rawChoices = [item.answer].concat(distractors);
      state.choices = shuffleCopy(rawChoices, ctx);
      render();
    }

    function selectChoice(idx) {
      if (destroyed || state.answered) return;
      if (idx < 0 || idx >= state.choices.length) return;

      state.answered = true;
      state.pickedIdx = idx;
      state.attempts += 1;

      var picked = state.choices[idx];
      var correct = picked === state.current.answer;
      var pointsEarned = 0;

      if (correct) {
        state.hits += 1;
        state.streak += 1;
        var bonus = Math.min(state.streak - 1, 5) * 20;
        pointsEarned = 100 + bonus;
        state.score += pointsEarned;
      } else {
        state.streak = 0;
        recordWeakCard(ctx, state.current.card);
      }

      render(pointsEarned);
    }

    function render(pointsEarned) {
      if (destroyed) return;
      var q = state.current;
      var wordLen = q.promptWord.length;
      var wordCls = "cloze-word" + (wordLen >= 7 ? " is-xlong" : (wordLen >= 5 ? " is-long" : ""));
      var askText = isKanji
        ? "Choose the hiragana reading"
        : (q.mode === "kana-glyph"
          ? "Choose the Hepburn romaji for this kana"
          : "Choose the romaji reading");
      var modeLabel = isKanji
        ? "Compound Reading"
        : (q.mode === "kana-glyph" ? "Kana Glyph" : "Kana Word");

      var choicesHtml = state.choices.map(function (choice, i) {
        var isRight = choice === q.answer;
        var isPicked = i === state.pickedIdx;
        var cls = "quiz-choice";
        var mark = "";
        if (state.answered) {
          cls += " is-locked";
          if (isRight) {
            cls += " is-correct";
            mark = "✓";
          } else if (isPicked) {
            cls += " is-wrong";
            mark = "✕";
          } else {
            cls += " is-dimmed";
          }
        }
        return (
          '<button class="' + cls + '" type="button" data-choice-idx="' + i + '"' +
            (state.answered ? ' aria-disabled="true"' : '') + '>' +
            '<span class="quiz-choice-key" aria-hidden="true">' + (i + 1) + '</span>' +
            '<span class="quiz-choice-text' + (isKanji ? ' is-jp' : '') + '">' +
              esc(ctx, choice) +
            '</span>' +
            (mark ? '<span class="quiz-choice-mark" aria-hidden="true">' + mark + '</span>' : '') +
          '</button>'
        );
      }).join("");

      var feedbackHtml = "";
      if (state.answered) {
        var wasCorrect = state.choices[state.pickedIdx] === q.answer;
        var statusText = wasCorrect
          ? "Correct! +" + (pointsEarned || 100) + " pts" +
            (state.streak >= 2 ? " · 🔥 ×" + state.streak : "")
          : "Answer: " + q.answer;

        var sourceGlyph = isKanji ? q.card.k : q.card.c;
        var sourceGlyphCls = "quiz-source-glyph" + (String(sourceGlyph).length > 1 ? " is-two" : "");
        var badgesHtml = "";
        var summaryHtml = "";
        var noteHtml = "";

        if (isKanji) {
          var rt = READING_TYPE_META[q.readingType] || READING_TYPE_META.on;
          badgesHtml =
            '<span class="' + rt.cls + '">' + rt.label + '</span>' +
            '<span class="badge-blue">#' + esc(ctx, q.card.no) + '</span>';
          summaryHtml =
            '<span class="jp">' + esc(ctx, q.card.k) + '</span> · ' + esc(ctx, q.card.mean);
        } else {
          var kindLabel = q.mode === "kana-glyph" ? "かな" : "ことば";
          badgesHtml =
            '<span class="badge-blue">' + kindLabel + '</span>' +
            (q.card.code ? '<span class="badge-emerald">' + esc(ctx, q.card.code) + '</span>' : '');
          summaryHtml =
            '<span class="jp">' + esc(ctx, q.card.c) + '</span> · ' + esc(ctx, q.card.hep);
          if (q.card.note) {
            noteHtml = '<div class="quiz-source-note">' + esc(ctx, q.card.note) + '</div>';
          }
        }

        feedbackHtml =
          '<div class="quiz-feedback">' +
            '<div class="quiz-feedback-row" aria-live="polite">' +
              '<div class="quiz-status-group">' +
                '<span class="quiz-status-pill ' + (wasCorrect ? 'is-correct' : 'is-wrong') + '">' +
                  esc(ctx, statusText) +
                '</span>' +
                (!wasCorrect
                  ? '<span class="quiz-srs-pill" data-srs-feedback="true">' +
                      '<span class="quiz-label-full">Sent to Study → SRS</span>' +
                      '<span class="quiz-label-short" aria-hidden="true">→ SRS</span>' +
                    '</span>'
                  : '') +
              '</div>' +
              (!wasCorrect
                ? '<button class="quiz-srs-jump" type="button" data-action="to-srs">' +
                    '<span class="quiz-label-full">Open Swipe SRS →</span>' +
                    '<span class="quiz-label-short" aria-hidden="true">Swipe SRS →</span>' +
                  '</button>'
                : '') +
            '</div>' +
            '<div class="quiz-source-box">' +
              '<div class="quiz-source-info">' +
                '<div class="' + sourceGlyphCls + '" aria-hidden="true">' + esc(ctx, sourceGlyph) + '</div>' +
                '<div class="quiz-source-meta">' +
                  '<div class="quiz-source-badges">' + badgesHtml + '</div>' +
                  '<div class="quiz-source-summary">' + summaryHtml + '</div>' +
                  noteHtml +
                '</div>' +
              '</div>' +
              '<div class="quiz-actions">' +
                '<button class="pill-btn ghost" type="button" data-action="inspect-card">Inspect Card →</button>' +
                '<button class="pill-btn primary" type="button" data-action="next-q">Next Question →</button>' +
              '</div>' +
            '</div>' +
          '</div>';
      }

      var clozeCounterShort = state.qNum <= data.items.length
        ? state.qNum + "/" + data.items.length
        : "Q " + state.qNum;

      container.innerHTML =
        '<div class="quiz-shell' + (state.answered ? ' is-answered' : '') + '" data-quiz-mode="cloze">' +
          renderHudHtml(state, "Q " + state.qNum, clozeCounterShort) +
          '<section class="pocket-card quiz-card' + (state.answered ? ' is-answered' : '') + '">' +
            '<div class="quiz-card-top">' +
              '<span class="quiz-mode-pill">' +
                '<span class="quiz-mode-pill-mark" aria-hidden="true">読</span>' +
                '<span>' + esc(ctx, modeLabel) + '</span>' +
              '</span>' +
              '<span class="quiz-deck-tag">' + esc(ctx, ctx.deckName) + '</span>' +
            '</div>' +
            '<div class="cloze-prompt">' +
              '<p class="' + wordCls + '">' + esc(ctx, q.promptWord) + '</p>' +
              (q.promptMeaning
                ? '<p class="cloze-meaning">' + esc(ctx, q.promptMeaning) + '</p>'
                : '') +
              '<p class="cloze-ask">' + esc(ctx, askText) + '</p>' +
            '</div>' +
            '<div class="choice-grid cloze-choices" role="group" aria-label="Reading choices">' +
              choicesHtml +
            '</div>' +
            feedbackHtml +
          '</section>' +
          '<p class="quiz-kbd-hint">' +
            'Press <kbd>1</kbd>–<kbd>4</kbd> to answer · <kbd>Space</kbd> or <kbd>Enter</kbd> for next question' +
          '</p>' +
        '</div>';
    }

    function onClick(e) {
      var choiceBtn = e.target.closest(".quiz-choice[data-choice-idx]");
      if (choiceBtn) {
        selectChoice(Number(choiceBtn.dataset.choiceIdx));
        return;
      }
      var actionBtn = e.target.closest("[data-action]");
      if (!actionBtn) return;
      var action = actionBtn.dataset.action;
      if (action === "next-q") {
        nextQuestion();
      } else if (action === "inspect-card" && state.current) {
        ctx.openMode("study", "drill", { cardIdx: state.current.cardIdx });
      } else if (action === "to-srs") {
        ctx.openMode("study", "srs");
      }
    }

    function onKeyDown(e) {
      if (destroyed) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (!state.answered && e.key >= "1" && e.key <= "4") {
        var idx = Number(e.key) - 1;
        if (idx < state.choices.length) {
          e.preventDefault();
          selectChoice(idx);
        }
        return;
      }

      if (state.answered && (e.key === " " || e.key === "Enter")) {
        /* Let focused interactive buttons fire natively without double-triggering,
           except locked choice buttons where pressing Space/Enter should advance. */
        var activeBtn = e.target && typeof e.target.closest === "function"
          ? e.target.closest("button")
          : null;
        if (activeBtn && !activeBtn.classList.contains("quiz-choice")) return;
        e.preventDefault();
        nextQuestion();
      }
    }

    container.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown);
    nextQuestion();

    activeClozeCleanup = function () {
      if (destroyed) return;
      destroyed = true;
      container.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown);
      activeClozeCleanup = null;
    };

    return activeClozeCleanup;
  }

  function unmountCloze() {
    if (typeof activeClozeCleanup === "function") activeClozeCleanup();
  }

  /* ========================================================================
   * 2. Test -> Spot-Test (◎)
   * ======================================================================== */
  var activeSpotCleanup = null;

  function buildSpotGroups(ctx) {
    var cards = Array.isArray(ctx.cards) ? ctx.cards : [];
    var isKanji = ctx.kind === "kanji";
    var groups = [];
    var seenGroupKey = {};

    if (isKanji) {
      var byNo = {};
      var byGlyph = {};
      for (var i = 0; i < cards.length; i++) {
        var kc = cards[i];
        if (!kc) continue;
        byNo[String(kc.no)] = { card: kc, cardIdx: i };
        if (kc.k) byGlyph[kc.k] = { card: kc, cardIdx: i };
      }

      for (var a = 0; a < cards.length; a++) {
        var anchor = cards[a];
        if (!anchor || !anchor.k || !anchor.mean || !Array.isArray(anchor.rel) || !anchor.rel.length) {
          continue;
        }

        var anchorMean = String(anchor.mean).trim();
        if (!anchorMean) continue;

        var usedGlyphs = {};
        var usedPrompts = {};
        usedGlyphs[anchor.k] = true;
        usedPrompts[anchorMean.toLowerCase()] = true;

        var candidates = [{
          glyph: anchor.k,
          promptKind: "kanji",
          promptText: anchorMean,
          meaning: anchorMean,
          reading: formatKanjiReadings(anchor, ctx),
          badge: (anchor.rad ? anchor.rad + " · " : "") + anchor.strokes + "画",
          card: anchor,
          cardIdx: a,
          inDeck: true
        }];

        for (var r = 0; r < anchor.rel.length && candidates.length < 3; r++) {
          var rel = anchor.rel[r];
          if (!rel || !rel.k || usedGlyphs[rel.k]) continue;

          var match = (rel.no != null && byNo[String(rel.no)]) || byGlyph[rel.k] || null;
          var mean = String((match && match.card.mean) || rel.g || "").trim();
          if (!mean) continue;
          var normMean = mean.toLowerCase();
          if (usedPrompts[normMean]) continue;

          usedGlyphs[rel.k] = true;
          usedPrompts[normMean] = true;

          if (match) {
            candidates.push({
              glyph: match.card.k,
              promptKind: "kanji",
              promptText: mean,
              meaning: mean,
              reading: formatKanjiReadings(match.card, ctx),
              badge: (match.card.rad ? match.card.rad + " · " : "") + match.card.strokes + "画",
              card: match.card,
              cardIdx: match.cardIdx,
              inDeck: true
            });
          } else {
            candidates.push({
              glyph: rel.k,
              promptKind: "kanji",
              promptText: mean,
              meaning: mean,
              reading: String(rel.s || "").trim(),
              badge: rel.no != null ? "関連 · #" + rel.no : "関連",
              card: null,
              cardIdx: null,
              inDeck: false
            });
          }
        }

        if (candidates.length >= 2) {
          var key = candidates.map(function (x) { return x.glyph; }).sort().join("|");
          if (!seenGroupKey[key]) {
            seenGroupKey[key] = true;
            groups.push({
              anchorCard: anchor,
              anchorIdx: a,
              candidates: candidates
            });
          }
        }
      }
      return groups;
    }

    /* Kana decks: build lookalike sets from rel entries tagged 似 or 漢. */
    var byChar = {};
    for (var m = 0; m < cards.length; m++) {
      if (cards[m] && cards[m].c) {
        byChar[cards[m].c] = { card: cards[m], cardIdx: m };
      }
    }

    for (var idx = 0; idx < cards.length; idx++) {
      var kAnchor = cards[idx];
      if (!kAnchor || !kAnchor.c || !kAnchor.hep || !Array.isArray(kAnchor.rel)) continue;

      var simRels = kAnchor.rel.filter(function (rel) {
        return rel && (rel.l === "似" || rel.l === "漢") && rel.c && rel.g;
      });
      if (!simRels.length) continue;

      var anchorHep = String(kAnchor.hep).trim();
      if (!anchorHep) continue;

      var usedChars = {};
      var usedKeys = {};
      usedChars[kAnchor.c] = true;
      usedKeys["kana:" + anchorHep.toLowerCase()] = true;

      var anchorRow = Array.isArray(kAnchor.facts) && kAnchor.facts[0]
        ? String(kAnchor.facts[0][1] || "").trim()
        : "";

      var kCandidates = [{
        glyph: kAnchor.c,
        promptKind: "kana",
        promptText: anchorHep,
        meaning: anchorRow || "kana",
        reading: anchorHep,
        badge: kAnchor.code ? "似 · " + kAnchor.code : "似",
        card: kAnchor,
        cardIdx: idx,
        inDeck: true
      }];

      for (var sr = 0; sr < simRels.length && kCandidates.length < 3; sr++) {
        var relItem = simRels[sr];
        if (usedChars[relItem.c]) continue;

        var isHan = relItem.l === "漢";
        var kMatch = !isHan ? (byChar[relItem.c] || null) : null;
        var pText = isHan
          ? String(relItem.g || "").trim()
          : String((kMatch && kMatch.card.hep) || relItem.g || "").trim();
        if (!pText) continue;

        var disambigKey = (isHan ? "han:" : "kana:") + pText.toLowerCase();
        if (usedKeys[disambigKey]) continue;

        usedChars[relItem.c] = true;
        usedKeys[disambigKey] = true;

        if (isHan) {
          kCandidates.push({
            glyph: relItem.c,
            promptKind: "han",
            promptText: pText,
            meaning: pText,
            reading: "Kanji lookalike",
            badge: "漢 · Kanji",
            card: null,
            cardIdx: null,
            inDeck: false
          });
        } else {
          var matchRow = kMatch && Array.isArray(kMatch.card.facts) && kMatch.card.facts[0]
            ? String(kMatch.card.facts[0][1] || "").trim()
            : "";
          kCandidates.push({
            glyph: relItem.c,
            promptKind: "kana",
            promptText: pText,
            meaning: matchRow || "kana",
            reading: pText,
            badge: kMatch && kMatch.card.code ? "似 · " + kMatch.card.code : "似",
            card: kMatch ? kMatch.card : null,
            cardIdx: kMatch ? kMatch.cardIdx : null,
            inDeck: Boolean(kMatch)
          });
        }
      }

      if (kCandidates.length >= 2) {
        var gKey = kCandidates.map(function (x) { return x.glyph; }).sort().join("|");
        if (!seenGroupKey[gKey]) {
          seenGroupKey[gKey] = true;
          groups.push({
            anchorCard: kAnchor,
            anchorIdx: idx,
            candidates: kCandidates
          });
        }
      }
    }

    return groups;
  }

  function spotPromptHtml(target, ctx) {
    var term = '<span class="spot-target-term">&ldquo;' + esc(ctx, target.promptText) + '&rdquo;</span>';
    if (target.promptKind === "kanji") {
      return 'Which kanji means ' + term + '?';
    }
    if (target.promptKind === "han") {
      return 'Which character is the kanji for ' + term + '?';
    }
    return 'Which kana sounds like ' + term + '?';
  }

  function mountSpot(container, ctx) {
    if (activeSpotCleanup) activeSpotCleanup();

    var groups = buildSpotGroups(ctx);
    var destroyed = false;

    if (!groups.length) {
      container.innerHTML =
        '<div class="quiz-shell" data-quiz-mode="spot">' +
          '<section class="pocket-card empty-state" aria-live="polite">' +
            '<div class="empty-state-mark" aria-hidden="true">◎</div>' +
            '<h2>No lookalike pairs in ' + esc(ctx, ctx.deckName) + '</h2>' +
            '<p>This deck has no lookalike cross-references to spot-test. ' +
              'Switch to a full syllabary or JLPT kanji deck, or test these cards in Cloze Quiz.</p>' +
            '<div class="empty-state-actions">' +
              '<button class="pill-btn primary" type="button" data-empty-deck="hira-all">ひらがな 全部</button>' +
              '<button class="pill-btn" type="button" data-empty-deck="n5">漢字 N5</button>' +
              '<button class="pill-btn ghost" type="button" data-empty-action="cloze">Try Cloze Quiz</button>' +
            '</div>' +
          '</section>' +
        '</div>';

      function onEmptyClick(e) {
        var deckBtn = e.target.closest("[data-empty-deck]");
        if (deckBtn) {
          var targetDeckId = deckBtn.dataset.emptyDeck;
          deckBtn.disabled = true;
          Promise.resolve(ctx.openDeck(targetDeckId, { primary: "test", sub: "spot" }))
            .catch(function () {
              if (!destroyed) deckBtn.disabled = false;
            });
          return;
        }
        var actBtn = e.target.closest("[data-empty-action]");
        if (actBtn && actBtn.dataset.emptyAction === "cloze") {
          ctx.openMode("test", "cloze");
        }
      }

      container.addEventListener("click", onEmptyClick);
      activeSpotCleanup = function () {
        if (destroyed) return;
        destroyed = true;
        container.removeEventListener("click", onEmptyClick);
        activeSpotCleanup = null;
      };
      return activeSpotCleanup;
    }

    var state = {
      score: 0,
      streak: 0,
      hits: 0,
      attempts: 0,
      qNum: 0,
      totalGroups: groups.length,
      queue: [],
      lastAnchorNo: null,
      group: null,
      candidates: [],
      targetIdx: 0,
      answered: false,
      pickedIdx: -1
    };

    function refillQueue() {
      var next = shuffleCopy(groups, ctx);
      if (next.length > 1 && state.lastAnchorNo != null && next[0].anchorCard.no === state.lastAnchorNo) {
        var swap = next[0];
        next[0] = next[next.length - 1];
        next[next.length - 1] = swap;
      }
      state.queue = next;
    }

    function nextPair() {
      if (!state.queue.length) refillQueue();
      var grp = state.queue.shift();
      state.lastAnchorNo = grp.anchorCard.no;
      state.qNum += 1;
      state.group = grp;
      state.candidates = shuffleCopy(grp.candidates, ctx);
      state.targetIdx = Math.floor(Math.random() * state.candidates.length);
      state.answered = false;
      state.pickedIdx = -1;
      render();
    }

    function selectCandidate(idx) {
      if (destroyed || state.answered) return;
      if (idx < 0 || idx >= state.candidates.length) return;

      state.answered = true;
      state.pickedIdx = idx;
      state.attempts += 1;

      var correct = idx === state.targetIdx;
      var pointsEarned = 0;

      if (correct) {
        state.hits += 1;
        state.streak += 1;
        var bonus = Math.min(state.streak - 1, 5) * 20;
        pointsEarned = 100 + bonus;
        state.score += pointsEarned;
      } else {
        state.streak = 0;
        var targetCand = state.candidates[state.targetIdx];
        var srsCard = (targetCand && targetCand.card) ? targetCand.card : state.group.anchorCard;
        recordWeakCard(ctx, srsCard);
      }

      render(pointsEarned);
    }

    function render(pointsEarned) {
      if (destroyed) return;
      var target = state.candidates[state.targetIdx];
      var colsCls = state.candidates.length >= 3 ? "cols-3" : "cols-2";

      var cardsHtml = state.candidates.map(function (cand, i) {
        var isTarget = i === state.targetIdx;
        var isPicked = i === state.pickedIdx;
        var cls = "spot-card";
        var verdict = "";

        if (state.answered) {
          cls += " is-locked";
          if (isTarget) {
            cls += " is-correct";
            verdict = '<span aria-hidden="true">✓</span><span class="spot-verdict-label">Target</span>';
          } else if (isPicked) {
            cls += " is-wrong";
            verdict = '<span aria-hidden="true">✕</span><span class="spot-verdict-label">Picked</span>';
          }
        }

        /* Meanings, radicals, and readings are intentionally omitted from the DOM
           until the user taps so nothing leaks visually or to assistive tech. */
        var revealHtml = "";
        if (state.answered) {
          revealHtml =
            '<div class="spot-reveal">' +
              '<span class="spot-meta-badge">' + esc(ctx, cand.badge) + '</span>' +
              '<span class="spot-meta-meaning">' +
                esc(ctx, cand.promptKind === "kana" ? cand.reading : cand.meaning) +
              '</span>' +
              (cand.promptKind === "kana"
                ? (cand.meaning
                  ? '<span class="spot-meta-reading">' + esc(ctx, cand.meaning) + '</span>'
                  : '')
                : (cand.reading
                  ? '<span class="spot-meta-reading">' + esc(ctx, cand.reading) + '</span>'
                  : '')) +
            '</div>';
        }

        var glyphCls = "spot-glyph" + (String(cand.glyph).length > 1 ? " is-two" : "");

        return (
          '<button class="' + cls + '" type="button" data-spot-idx="' + i + '"' +
            (state.answered ? ' aria-disabled="true"' : '') +
            ' aria-label="Option ' + (i + 1) + ': ' + esc(ctx, cand.glyph) + '">' +
            '<div class="spot-card-head' + (verdict ? ' has-verdict' : '') + '">' +
              '<span class="spot-key" aria-hidden="true">' + (i + 1) + '</span>' +
              (verdict ? '<span class="spot-verdict">' + verdict + '</span>' : '') +
            '</div>' +
            '<div class="' + glyphCls + '">' + esc(ctx, cand.glyph) + '</div>' +
            revealHtml +
          '</button>'
        );
      }).join("");

      var footerHtml = "";
      if (state.answered) {
        var wasCorrect = state.pickedIdx === state.targetIdx;
        var statusText = wasCorrect
          ? "Sharp eye! +" + (pointsEarned || 100) + " pts" +
            (state.streak >= 2 ? " · 🔥 ×" + state.streak : "")
          : "Correct character: " + target.glyph + " (" + target.promptText + ")";

        footerHtml =
          '<section class="pocket-card spot-footer-card">' +
            '<div class="quiz-feedback-row" aria-live="polite">' +
              '<div class="quiz-status-group">' +
                '<span class="quiz-status-pill ' + (wasCorrect ? 'is-correct' : 'is-wrong') + '">' +
                  esc(ctx, statusText) +
                '</span>' +
                (!wasCorrect
                  ? '<span class="quiz-srs-pill" data-srs-feedback="true">' +
                      '<span class="quiz-label-full">Sent to Study → SRS</span>' +
                      '<span class="quiz-label-short" aria-hidden="true">→ SRS</span>' +
                    '</span>'
                  : '') +
              '</div>' +
              (!wasCorrect
                ? '<button class="quiz-srs-jump" type="button" data-spot-action="to-srs">' +
                    '<span class="quiz-label-full">Open Swipe SRS →</span>' +
                    '<span class="quiz-label-short" aria-hidden="true">Swipe SRS →</span>' +
                  '</button>'
                : '') +
            '</div>' +
            '<div class="quiz-actions">' +
              '<button class="pill-btn ghost" type="button" data-spot-action="compare">' +
                '<span class="quiz-label-full">Compare in Study → Lookalikes</span>' +
                '<span class="quiz-label-short" aria-hidden="true">Compare 似</span>' +
              '</button>' +
              '<button class="pill-btn primary" type="button" data-spot-action="next-pair">Next Pair →</button>' +
            '</div>' +
          '</section>';
      }

      var counterLabel = "Q " + state.qNum + " · " + state.totalGroups + " pairs";
      var compactCounter = state.qNum <= state.totalGroups
        ? state.qNum + "/" + state.totalGroups
        : "Q " + state.qNum;
      var keyMax = String(state.candidates.length);

      container.innerHTML =
        '<div class="quiz-shell' + (state.answered ? ' is-answered' : '') + '" data-quiz-mode="spot">' +
          renderHudHtml(state, counterLabel, compactCounter) +
          '<section class="pocket-card spot-prompt-card">' +
            '<div class="quiz-card-top">' +
              '<span class="quiz-mode-pill">' +
                '<span class="quiz-mode-pill-mark" aria-hidden="true">◎</span>' +
                '<span>Lookalike Spot-Test</span>' +
              '</span>' +
              '<span class="quiz-deck-tag">' + esc(ctx, ctx.deckName) + '</span>' +
            '</div>' +
            '<h2 class="spot-question">' + spotPromptHtml(target, ctx) + '</h2>' +
            '<p class="spot-sub">' +
              (state.answered
                ? (ctx.kind === "kanji"
                  ? 'Meanings, radicals, and readings revealed below.'
                  : 'Sounds, strokes, and syllabary rows revealed below.')
                : (ctx.kind === "kanji"
                  ? 'Meanings, radicals, and readings stay hidden until you choose.'
                  : 'Sounds and syllabary details stay hidden until you choose.')) +
            '</p>' +
          '</section>' +
          '<div class="spot-grid ' + colsCls + (state.answered ? ' is-answered' : '') + '"' +
            ' role="group" aria-label="Lookalike character choices">' +
            cardsHtml +
          '</div>' +
          footerHtml +
          '<p class="quiz-kbd-hint">' +
            'Press <kbd>1</kbd>–<kbd>' + keyMax + '</kbd> to pick · <kbd>Space</kbd> or <kbd>Enter</kbd> for next pair' +
          '</p>' +
        '</div>';
    }

    function onClick(e) {
      var cardBtn = e.target.closest(".spot-card[data-spot-idx]");
      if (cardBtn) {
        selectCandidate(Number(cardBtn.dataset.spotIdx));
        return;
      }
      var actionBtn = e.target.closest("[data-spot-action]");
      if (!actionBtn) return;
      var action = actionBtn.dataset.spotAction;
      if (action === "next-pair") {
        nextPair();
      } else if (action === "compare" && state.group) {
        var targetCand = state.candidates[state.targetIdx];
        var pinIdx = (targetCand && targetCand.inDeck) ? targetCand.cardIdx : state.group.anchorIdx;
        ctx.openMode("study", "lookalikes", { cardIdx: pinIdx });
      } else if (action === "to-srs") {
        ctx.openMode("study", "srs");
      }
    }

    function onKeyDown(e) {
      if (destroyed) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (!state.answered && e.key >= "1" && e.key <= "3") {
        var idx = Number(e.key) - 1;
        if (idx < state.candidates.length) {
          e.preventDefault();
          selectCandidate(idx);
        }
        return;
      }

      if (state.answered && (e.key === " " || e.key === "Enter")) {
        var activeBtn = e.target && typeof e.target.closest === "function"
          ? e.target.closest("button")
          : null;
        if (activeBtn && !activeBtn.classList.contains("spot-card")) return;
        e.preventDefault();
        nextPair();
      }
    }

    container.addEventListener("click", onClick);
    window.addEventListener("keydown", onKeyDown);
    nextPair();

    activeSpotCleanup = function () {
      if (destroyed) return;
      destroyed = true;
      container.removeEventListener("click", onClick);
      window.removeEventListener("keydown", onKeyDown);
      activeSpotCleanup = null;
    };

    return activeSpotCleanup;
  }

  function unmountSpot() {
    if (typeof activeSpotCleanup === "function") activeSpotCleanup();
  }

  window.StudyModes.cloze = {
    mount: mountCloze,
    unmount: unmountCloze
  };

  window.StudyModes.spot = {
    mount: mountSpot,
    unmount: unmountSpot
  };
})();
