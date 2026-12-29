/* Test → 60s Dojo Blitz (速)
 *
 * Registers `window.StudyModes["blitz"]` as a classic IIFE script (100% static
 * & `file://` compatible). Tracks per-deck Personal Bests via `window.SRSStore`
 * and hands missed weak cards directly to Study → Swipe SRS.
 */
(function (root) {
  "use strict";

  var DEFAULT_DURATION_MS = 60000;
  var TICK_MS = 100;
  var URGENT_SECONDS = 10;
  var BASE_POINTS = 10;
  var MAX_COMBO_BONUS_STEPS = 2; /* +10, +20, +30 per hit */

  root.StudyModes = root.StudyModes || {};

  var activeUnmount = null;

  function fallbackEscape(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fallbackShuffle(list) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function normalizeLabel(text) {
    return String(text == null ? "" : text).trim().toLowerCase();
  }

  function cardGlyph(card, kind) {
    if (!card) return "";
    return kind === "kana" ? String(card.c || "") : String(card.k || "");
  }

  function cardAnswer(card, kind) {
    if (!card) return "";
    return kind === "kana" ? String(card.hep || "").trim() : String(card.mean || "").trim();
  }

  function setBlitzFocusActive(active) {
    if (typeof document === "undefined" || !document.documentElement) return;
    if (active) {
      document.documentElement.dataset.blitzActive = "true";
    } else {
      delete document.documentElement.dataset.blitzActive;
    }
  }

  function scrollTopInstant() {
    if (typeof root.scrollTo !== "function") return;
    try {
      root.scrollTo({ top: 0, behavior: "instant" });
    } catch (e) {
      root.scrollTo(0, 0);
    }
  }

  function readPersonalBest(deckId) {
    if (root.SRSStore && typeof root.SRSStore.getBlitzBest === "function") {
      return root.SRSStore.getBlitzBest(deckId);
    }
    return 0;
  }

  function savePersonalBest(deckId, score) {
    if (score > 0 && root.SRSStore && typeof root.SRSStore.saveBlitzBest === "function") {
      return Boolean(root.SRSStore.saveBlitzBest(deckId, score));
    }
    return false;
  }

  function mount(container, ctx) {
    if (typeof activeUnmount === "function") {
      activeUnmount();
    }

    var cards = Array.isArray(ctx && ctx.cards) ? ctx.cards : [];
    var deck = (ctx && ctx.deck) || { id: "" };
    var kind = (ctx && ctx.kind) || "kanji";
    var srsKind = (ctx && ctx.srsKind) || kind;
    var deckLabel = (ctx && ctx.deckName) || deck.label || "Deck";
    var durationMs = (ctx && typeof ctx.durationMs === "number" && ctx.durationMs > 0)
      ? ctx.durationMs
      : DEFAULT_DURATION_MS;
    var totalSeconds = Math.max(1, Math.ceil(durationMs / 1000));

    var helpers = (ctx && ctx.helpers) || {};
    var esc = typeof helpers.escapeHtml === "function" ? helpers.escapeHtml : fallbackEscape;
    var shuffle = typeof helpers.shuffle === "function" ? helpers.shuffle : fallbackShuffle;

    var unmounted = false;
    var phase = "launch"; /* "launch" | "active" | "summary" */

    /* Timer handles — always cleared via clearTimers() on summary or unmount */
    var tickIntervalId = null;
    var feedbackTimeoutId = null;
    var flashTimeoutId = null;

    /* Run state */
    var endTime = 0;
    var score = 0;
    var hits = 0;
    var attempts = 0;
    var combo = 0;
    var maxCombo = 0;
    var blitzMissed = [];
    var missedByNo = {};
    var bag = [];
    var currentCard = null;
    var lastCardNo = null;
    var currentChoices = [];

    /* Active run DOM references for zero-thrash updates */
    var ui = {};

    function clearTimers() {
      if (tickIntervalId !== null) {
        root.clearInterval(tickIntervalId);
        tickIntervalId = null;
      }
      if (feedbackTimeoutId !== null) {
        root.clearTimeout(feedbackTimeoutId);
        feedbackTimeoutId = null;
      }
      if (flashTimeoutId !== null) {
        root.clearTimeout(flashTimeoutId);
        flashTimeoutId = null;
      }
    }

    function nextCardFromBag() {
      if (!cards.length) return null;
      if (cards.length === 1) return cards[0];

      if (!bag.length) {
        bag = shuffle(cards);
        /* Prevent immediate back-to-back repeat across bag boundary */
        if (lastCardNo !== null && bag.length > 1 && bag[bag.length - 1].no === lastCardNo) {
          var swapIdx = Math.floor(Math.random() * (bag.length - 1));
          var tmp = bag[bag.length - 1];
          bag[bag.length - 1] = bag[swapIdx];
          bag[swapIdx] = tmp;
        }
      }

      var picked = bag.pop();
      if (lastCardNo !== null && picked.no === lastCardNo && bag.length > 0) {
        var alt = bag.pop();
        bag.unshift(picked);
        picked = alt;
      }
      lastCardNo = picked.no;
      return picked;
    }

    function buildChoices(target) {
      var targetAnswer = cardAnswer(target, kind);
      var targetNorm = normalizeLabel(targetAnswer);
      var seen = {};
      seen[targetNorm] = true;

      var distractorPool = [];
      for (var i = 0; i < cards.length; i++) {
        var ans = cardAnswer(cards[i], kind);
        var norm = normalizeLabel(ans);
        if (!norm || seen[norm]) continue;
        seen[norm] = true;
        distractorPool.push(ans);
      }

      var pickedDistractors = shuffle(distractorPool).slice(0, 3);
      var options = [{ label: targetAnswer, correct: true }];
      for (var j = 0; j < pickedDistractors.length; j++) {
        options.push({ label: pickedDistractors[j], correct: false });
      }
      return shuffle(options);
    }

    function renderLaunch() {
      if (unmounted) return;
      phase = "launch";
      clearTimers();
      setBlitzFocusActive(false);

      var best = readPersonalBest(deck.id);
      var promptMode = kind === "kana" ? "sound" : "meaning";

      container.innerHTML =
        '<div class="blitz-root">' +
          '<section class="pocket-card blitz-launch" aria-labelledby="blitzLaunchTitle">' +
            '<div class="blitz-hero-mark" aria-hidden="true">速</div>' +
            '<p class="blitz-kicker">60s Dojo Blitz</p>' +
            '<h2 class="blitz-title" id="blitzLaunchTitle">' + esc(deckLabel) + '</h2>' +
            '<p class="blitz-desc">Match each ' + (kind === "kana" ? "kana" : "kanji") +
              ' to its ' + promptMode + ' as fast as you can in ' + totalSeconds +
              ' seconds. Chain streaks for combo points — every missed card is collected so you can send it straight to Swipe SRS.</p>' +
            '<div class="blitz-launch-stats">' +
              '<div class="blitz-stat-tile">' +
                '<span class="blitz-stat-label">Deck</span>' +
                '<span class="blitz-stat-value">' + cards.length + '</span>' +
              '</div>' +
              '<div class="blitz-stat-tile">' +
                '<span class="blitz-stat-label">Sprint</span>' +
                '<span class="blitz-stat-value">' + totalSeconds + 's</span>' +
              '</div>' +
              '<div class="blitz-stat-tile' + (best > 0 ? ' is-highlight' : '') + '">' +
                '<span class="blitz-stat-label">Personal Best</span>' +
                '<span class="blitz-stat-value" data-blitz-best>' + best + '</span>' +
              '</div>' +
            '</div>' +
            '<button class="pill-btn primary blitz-start-btn" type="button" data-action="start">' +
              'Start ' + totalSeconds + 's Blitz ▶' +
            '</button>' +
            '<p class="blitz-kbd-hint">Press <kbd>Space</kbd> or <kbd>Enter</kbd> to start · Keys <kbd>1</kbd>–<kbd>4</kbd> pick answers</p>' +
          '</section>' +
        '</div>';

      var startBtn = container.querySelector('[data-action="start"]');
      if (startBtn) {
        startBtn.addEventListener("click", startRun);
      }
    }

    function updateHudTimer() {
      if (unmounted || phase !== "active") return;

      var remainingMs = Math.max(0, endTime - Date.now());
      var remainingSec = Math.ceil(remainingMs / 1000);
      var ratio = Math.max(0, Math.min(1, remainingMs / durationMs));
      var urgent = remainingSec <= URGENT_SECONDS;

      if (ui.timer) {
        ui.timer.textContent = "⏱ " + remainingSec + "s";
        ui.timer.classList.toggle("is-urgent", urgent);
      }
      if (ui.progressBar) {
        ui.progressBar.setAttribute("aria-valuenow", String(remainingSec));
      }
      if (ui.progressFill) {
        ui.progressFill.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
        ui.progressFill.classList.toggle("is-urgent", urgent);
      }

      if (remainingMs <= 0) {
        finishRun();
      }
    }

    function updateHudStats() {
      if (ui.scoreVal) {
        ui.scoreVal.textContent = String(score);
      }
      if (ui.combo) {
        ui.combo.textContent = "×" + combo;
        ui.combo.classList.toggle("is-warm", combo >= 2 && combo < 5);
        ui.combo.classList.toggle("is-hot", combo >= 5);
      }
      if (ui.tally) {
        ui.tally.textContent = hits + " / " + attempts + " correct";
      }
    }

    function showFeedback(isHit, textHtml) {
      if (unmounted || !ui.feedback) return;
      if (feedbackTimeoutId !== null) {
        root.clearTimeout(feedbackTimeoutId);
        feedbackTimeoutId = null;
      }
      if (flashTimeoutId !== null) {
        root.clearTimeout(flashTimeoutId);
        flashTimeoutId = null;
      }

      ui.feedback.className = "blitz-feedback is-visible " + (isHit ? "is-hit" : "is-miss");
      ui.feedback.innerHTML = textHtml;

      if (ui.promptCard) {
        ui.promptCard.classList.remove("flash-hit", "flash-miss");
        ui.promptCard.classList.add(isHit ? "flash-hit" : "flash-miss");
        flashTimeoutId = root.setTimeout(function () {
          flashTimeoutId = null;
          if (!unmounted && ui.promptCard) {
            ui.promptCard.classList.remove("flash-hit", "flash-miss");
          }
        }, 260);
      }

      feedbackTimeoutId = root.setTimeout(function () {
        feedbackTimeoutId = null;
        if (!unmounted && ui.feedback) {
          ui.feedback.classList.remove("is-visible");
        }
      }, 1400);
    }

    function paintQuestion() {
      if (unmounted || phase !== "active") return;
      currentCard = nextCardFromBag();
      if (!currentCard) {
        finishRun();
        return;
      }

      currentChoices = buildChoices(currentCard);
      var glyph = cardGlyph(currentCard, kind);

      if (ui.glyph) {
        ui.glyph.textContent = glyph;
        ui.glyph.classList.toggle("is-two", glyph.length > 1);
      }

      if (ui.choices) {
        ui.choices.innerHTML = currentChoices.map(function (opt, idx) {
          return '<button class="blitz-choice" type="button" data-choice="' + idx + '">' +
            '<span class="blitz-key" aria-hidden="true">' + (idx + 1) + '</span>' +
            '<span class="blitz-choice-label">' + esc(opt.label) + '</span>' +
          '</button>';
        }).join("");
      }
    }

    function handleChoice(choiceIdx) {
      if (unmounted || phase !== "active" || !currentCard) return;
      var chosen = currentChoices[choiceIdx];
      if (!chosen) return;

      attempts += 1;

      if (chosen.correct) {
        hits += 1;
        combo += 1;
        if (combo > maxCombo) maxCombo = combo;
        var bonusSteps = Math.min(combo - 1, MAX_COMBO_BONUS_STEPS);
        var points = BASE_POINTS + bonusSteps * 10;
        score += points;
        updateHudStats();
        showFeedback(true,
          '<span class="blitz-feedback-text">✓ +' + points + (combo >= 2 ? " · ×" + combo : "") + '</span>');
      } else {
        combo = 0;
        var key = String(currentCard.no);
        if (!missedByNo[key]) {
          missedByNo[key] = true;
          blitzMissed.push(currentCard);
        }
        var glyph = cardGlyph(currentCard, kind);
        var ans = cardAnswer(currentCard, kind);
        updateHudStats();
        showFeedback(false,
          '<span class="blitz-feedback-mark">✕</span>' +
          '<span class="blitz-feedback-glyph">' + esc(glyph) + '</span>' +
          '<span class="blitz-feedback-text">= ' + esc(ans) + '</span>');
      }

      paintQuestion();
    }

    function startRun() {
      if (unmounted || !cards.length) return;

      clearTimers();
      phase = "active";
      setBlitzFocusActive(true);
      score = 0;
      hits = 0;
      attempts = 0;
      combo = 0;
      maxCombo = 0;
      blitzMissed = [];
      missedByNo = {};
      bag = [];
      currentCard = null;
      lastCardNo = null;
      currentChoices = [];
      endTime = Date.now() + durationMs;

      var promptLabel = kind === "kana" ? "Pick the Hepburn sound" : "Pick the English meaning";

      container.innerHTML =
        '<div class="blitz-root">' +
          '<div class="glass-hud blitz-hud" aria-label="Blitz run status">' +
            '<div class="blitz-hud-row">' +
              '<div class="blitz-hud-metrics">' +
                '<span class="blitz-timer" data-blitz-timer aria-label="Time remaining">⏱ ' + totalSeconds + 's</span>' +
                '<span class="blitz-score-pill" aria-label="Current score">' +
                  '<span class="blitz-score-label">Score</span>' +
                  '<span data-blitz-score>0</span>' +
                '</span>' +
                '<span class="blitz-combo-pill" data-blitz-combo aria-label="Current combo">×0</span>' +
              '</div>' +
              '<button class="pill-btn ghost blitz-end-btn" type="button" data-action="end-early" aria-label="End Blitz run early">' +
                '<span class="blitz-end-full">End Early</span>' +
                '<span class="blitz-end-short" aria-hidden="true">End</span>' +
              '</button>' +
            '</div>' +
            '<div class="blitz-progress-track" role="progressbar" aria-label="Time remaining" aria-valuemin="0" aria-valuemax="' + totalSeconds + '" aria-valuenow="' + totalSeconds + '" data-blitz-progress>' +
              '<div class="blitz-progress-fill" data-blitz-progress-fill></div>' +
            '</div>' +
          '</div>' +
          '<section class="pocket-card blitz-prompt-card" data-blitz-card>' +
            '<div class="blitz-card-head">' +
              '<span class="blitz-prompt-tag">' + esc(promptLabel) + '</span>' +
              '<span class="blitz-tally" data-blitz-tally>0 / 0 correct</span>' +
            '</div>' +
            '<div class="blitz-glyph-wrap">' +
              '<div class="blitz-glyph" data-blitz-glyph></div>' +
            '</div>' +
            '<div class="blitz-feedback-slot">' +
              '<div class="blitz-feedback" role="status" aria-live="polite" data-blitz-feedback></div>' +
            '</div>' +
            '<div class="choice-grid blitz-choices' + (kind === "kana" ? ' is-kana' : '') + '" data-blitz-choices></div>' +
          '</section>' +
        '</div>';

      ui = {
        timer: container.querySelector("[data-blitz-timer]"),
        scoreVal: container.querySelector("[data-blitz-score]"),
        combo: container.querySelector("[data-blitz-combo]"),
        progressBar: container.querySelector("[data-blitz-progress]"),
        progressFill: container.querySelector("[data-blitz-progress-fill]"),
        promptCard: container.querySelector("[data-blitz-card]"),
        tally: container.querySelector("[data-blitz-tally]"),
        glyph: container.querySelector("[data-blitz-glyph]"),
        feedback: container.querySelector("[data-blitz-feedback]"),
        choices: container.querySelector("[data-blitz-choices]")
      };

      var endBtn = container.querySelector('[data-action="end-early"]');
      if (endBtn) {
        endBtn.addEventListener("click", finishRun);
      }

      if (ui.choices) {
        ui.choices.addEventListener("click", function (e) {
          var btn = e.target.closest("[data-choice]");
          if (!btn) return;
          var idx = Number(btn.getAttribute("data-choice"));
          if (Number.isInteger(idx)) {
            handleChoice(idx);
          }
        });
      }

      paintQuestion();
      updateHudTimer();
      scrollTopInstant();
      if (!unmounted && phase === "active") {
        tickIntervalId = root.setInterval(updateHudTimer, TICK_MS);
      }
    }

    function finishRun() {
      if (unmounted || phase !== "active") return;
      phase = "summary";
      clearTimers();
      setBlitzFocusActive(false);

      var accuracy = attempts > 0 ? Math.round((hits / attempts) * 100) : 0;
      var isNewBest = savePersonalBest(deck.id, score);
      var personalBest = readPersonalBest(deck.id);

      var missedHtml;
      var actionsHtml;

      if (blitzMissed.length > 0) {
        var chips = blitzMissed.map(function (c) {
          return '<span class="blitz-missed-chip">' +
            '<span class="blitz-missed-glyph">' + esc(cardGlyph(c, kind)) + '</span>' +
            '<span class="blitz-missed-ans">' + esc(cardAnswer(c, kind)) + '</span>' +
          '</span>';
        }).join("");

        missedHtml =
          '<div class="blitz-missed-box">' +
            '<div class="blitz-missed-head">' +
              '<h3 class="blitz-missed-title">Missed Cards (' + blitzMissed.length + ')</h3>' +
              '<span class="badge-rose">Ready for SRS</span>' +
            '</div>' +
            '<div class="blitz-missed-list">' + chips + '</div>' +
          '</div>';

        actionsHtml =
          '<button class="pill-btn primary blitz-srs-btn" type="button" data-action="send-srs">' +
            'Send ' + blitzMissed.length + ' Missed to Study → SRS' +
          '</button>' +
          '<button class="pill-btn ghost blitz-again-btn" type="button" data-action="play-again">' +
            'Play Again ▶' +
          '</button>';
      } else {
        var spotlessText = attempts > 0
          ? "Zero misses — spotless run!"
          : "Zero misses — ready for another 60s sprint!";
        missedHtml = '<div class="blitz-spotless">' + esc(spotlessText) + '</div>';
        actionsHtml =
          '<button class="pill-btn primary blitz-again-btn" type="button" data-action="play-again">' +
            'Play Again ▶' +
          '</button>';
      }

      container.innerHTML =
        '<div class="blitz-root">' +
          '<section class="pocket-card blitz-summary" aria-labelledby="blitzSummaryTitle">' +
            '<div class="blitz-summary-head">' +
              '<p class="blitz-kicker">60s Blitz Complete</p>' +
              '<h2 class="blitz-summary-deck" id="blitzSummaryTitle">' + esc(deckLabel) + '</h2>' +
            '</div>' +
            '<p class="blitz-final-score" data-blitz-final-score>' +
              score + '<span class="blitz-score-unit">pts</span>' +
            '</p>' +
            '<div class="blitz-best-row">' +
              (isNewBest
                ? '<span class="badge-amber blitz-new-best" data-blitz-new-best>🏆 New Personal Best!</span>'
                : '') +
              '<span class="badge-blue" data-blitz-summary-best>Personal Best: ' + personalBest + '</span>' +
            '</div>' +
            '<div class="blitz-summary-metrics">' +
              '<div class="blitz-stat-tile">' +
                '<span class="blitz-stat-label">Accuracy</span>' +
                '<span class="blitz-stat-value" data-blitz-accuracy>' + accuracy + '%</span>' +
              '</div>' +
              '<div class="blitz-stat-tile">' +
                '<span class="blitz-stat-label">Hits / Tries</span>' +
                '<span class="blitz-stat-value" data-blitz-hits>' + hits + ' / ' + attempts + '</span>' +
              '</div>' +
              '<div class="blitz-stat-tile">' +
                '<span class="blitz-stat-label">Max Combo</span>' +
                '<span class="blitz-stat-value" data-blitz-max-combo>×' + maxCombo + '</span>' +
              '</div>' +
            '</div>' +
            missedHtml +
            '<div class="blitz-summary-actions">' + actionsHtml + '</div>' +
          '</section>' +
        '</div>';

      var srsBtn = container.querySelector('[data-action="send-srs"]');
      if (srsBtn) {
        srsBtn.addEventListener("click", function () {
          if (unmounted) return;
          if (root.SRSStore && typeof root.SRSStore.markWeak === "function") {
            for (var i = 0; i < blitzMissed.length; i++) {
              root.SRSStore.markWeak(srsKind, blitzMissed[i]);
            }
          }
          if (ctx && typeof ctx.refreshStats === "function") {
            ctx.refreshStats();
          }
          if (ctx && typeof ctx.openMode === "function") {
            ctx.openMode("study", "srs");
          }
        });
      }

      var againBtn = container.querySelector('[data-action="play-again"]');
      if (againBtn) {
        againBtn.addEventListener("click", startRun);
      }
    }

    function onKeyDown(e) {
      if (unmounted) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var target = e.target;
      if (target && target.closest && target.closest("input,textarea,select,[contenteditable]")) {
        return;
      }

      if (phase === "launch") {
        if (e.key === " " || e.key === "Enter") {
          if (target && target.closest && target.closest("button")) {
            return;
          }
          e.preventDefault();
          startRun();
        }
        return;
      }

      if (phase === "active") {
        if (e.key >= "1" && e.key <= "4") {
          var idx = Number(e.key) - 1;
          if (idx < currentChoices.length) {
            e.preventDefault();
            handleChoice(idx);
          }
        }
      }
    }

    root.addEventListener("keydown", onKeyDown);
    renderLaunch();

    function cleanup() {
      if (unmounted) return;
      unmounted = true;
      clearTimers();
      setBlitzFocusActive(false);
      root.removeEventListener("keydown", onKeyDown);
      ui = {};
      if (activeUnmount === cleanup) {
        activeUnmount = null;
      }
    }

    activeUnmount = cleanup;
    return cleanup;
  }

  function unmount() {
    if (typeof activeUnmount === "function") {
      activeUnmount();
    }
    setBlitzFocusActive(false);
  }

  root.StudyModes.blitz = {
    mount: mount,
    unmount: unmount
  };
})(typeof window !== "undefined" ? window : this);
