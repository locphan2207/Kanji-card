/* Study mode: Swipe SRS (復) — stacked pocket-card spaced repetition.
 *
 * Registers `window.StudyModes["srs"] = { mount, unmount }` without leaking
 * any additional globals. Powered by `window.SRSStore` using `ctx.srsKind`.
 */
(function () {
  "use strict";

  var SWIPE_THRESHOLD = 88;
  var RATINGS = [
    { id: "again", label: "Again", key: "1" },
    { id: "hard", label: "Hard", key: "2" },
    { id: "good", label: "Good", key: "3" },
    { id: "easy", label: "Easy", key: "4" }
  ];
  var RATING_LABELS = {
    again: "Again",
    hard: "Hard",
    good: "Good",
    easy: "Easy"
  };

  var activeCleanup = null;

  function cardGlyph(card, kind) {
    return kind === "kana" ? (card.c || "") : (card.k || "");
  }

  function statusBadge(rec, now) {
    if (!rec) {
      return { cls: "badge-blue", text: "New" };
    }
    if (rec.lapses > 0 && rec.due <= now) {
      return { cls: "badge-rose", text: "Lapsed \u00d7" + rec.lapses };
    }
    if (rec.due <= now) {
      return { cls: "badge-amber", text: "Due" };
    }
    if (rec.lapses > 0) {
      return { cls: "badge-rose", text: "Lapsed \u00d7" + rec.lapses };
    }
    return { cls: "badge-emerald", text: "Review" };
  }

  function mount(container, ctx) {
    if (typeof activeCleanup === "function") {
      activeCleanup();
    }

    var esc = ctx.helpers.escapeHtml;
    var store = window.SRSStore;
    var cards = Array.isArray(ctx.cards) ? ctx.cards : [];
    var kind = ctx.kind;
    var srsKind = ctx.srsKind || kind;

    if (!cards.length) {
      container.innerHTML =
        '<section class="pocket-card empty-state" aria-live="polite">' +
          '<div class="empty-state-mark" aria-hidden="true">復</div>' +
          "<h2>No cards in this deck</h2>" +
          "<p>Pick another deck to begin spaced-repetition review.</p>" +
          '<div class="empty-state-actions">' +
            '<button class="pill-btn primary" type="button" data-action="chooser">Browse decks</button>' +
          "</div>" +
        "</section>";
      var emptyBtn = container.querySelector('[data-action="chooser"]');
      if (emptyBtn) {
        emptyBtn.addEventListener("click", function () { ctx.openChooser(); });
      }
      activeCleanup = function () {
        container.innerHTML = "";
        activeCleanup = null;
      };
      return activeCleanup;
    }

    var currentIdx =
      Number.isInteger(ctx.initialCardIdx) &&
      ctx.initialCardIdx >= 0 &&
      ctx.initialCardIdx < cards.length
        ? ctx.initialCardIdx
        : (store ? store.pickNextIndex(cards, srsKind, -1) : 0);
    if (currentIdx < 0 || currentIdx >= cards.length) currentIdx = 0;

    var isFlipped = false;
    var toastTimer = null;
    var suppressClick = false;
    var mounted = true;
    var drag = null;

    container.innerHTML =
      '<div class="srs-wrap">' +
        '<section class="glass-hud srs-hud" aria-label="Study progress">' +
          '<div class="srs-hud-top">' +
            '<div class="srs-hud-pills" data-el="hud-left"></div>' +
            '<div class="srs-hud-pills" data-el="hud-right"></div>' +
          "</div>" +
          '<div class="srs-hud-compact" data-el="hud-compact"></div>' +
          '<div class="srs-hud-progress">' +
            '<div class="srs-bar-track" role="progressbar" aria-label="Deck mastery progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-el="bar-track">' +
              '<div class="srs-bar-mastered" data-el="bar-mastered" style="width:0%"></div>' +
              '<div class="srs-bar-learning" data-el="bar-learning" style="width:0%"></div>' +
            "</div>" +
            '<span class="srs-bar-label" data-el="bar-label"></span>' +
          "</div>" +
        "</section>" +
        '<section class="srs-stage" aria-label="Flashcard">' +
          '<div class="srs-deck-stack">' +
            '<div class="srs-depth srs-depth-2" aria-hidden="true"></div>' +
            '<div class="srs-depth srs-depth-1" aria-hidden="true"></div>' +
            '<div class="srs-perspective">' +
              '<div class="srs-drag-layer" data-el="drag-layer">' +
                '<div class="srs-swipe-badge is-again" data-el="badge-again" aria-hidden="true">Again</div>' +
                '<div class="srs-swipe-badge is-good" data-el="badge-good" aria-hidden="true">Good</div>' +
                '<div class="srs-card" data-el="card" role="button" tabindex="0" aria-pressed="false">' +
                  '<div class="srs-face srs-face-front" data-el="front"></div>' +
                  '<div class="srs-face srs-face-back" data-el="back"></div>' +
                "</div>" +
              "</div>" +
            "</div>" +
          "</div>" +
        "</section>" +
        '<div class="srs-action-slot" data-el="action-slot"></div>' +
        '<div class="srs-toast-slot">' +
          '<div class="toast-live srs-toast" data-el="toast" role="status" aria-live="polite" aria-atomic="true"></div>' +
        "</div>" +
        '<div class="srs-foot-links">' +
          '<button class="pill-btn ghost" type="button" data-action="to-drill">Open in Classic Drill</button>' +
          '<button class="pill-btn ghost" type="button" data-action="to-atlas">Explore in Atlas</button>' +
        "</div>" +
        '<p class="srs-kbd-hint">' +
          "<kbd>Space</kbd> / <kbd>F</kbd> flip \u00b7 " +
          "<kbd>1</kbd>\u2013<kbd>4</kbd> rate after flip \u00b7 " +
          "drag left (Again) or right (Good) when flipped" +
        "</p>" +
      "</div>";

    var q = function (sel) { return container.querySelector('[data-el="' + sel + '"]'); };
    var hudLeft = q("hud-left");
    var hudRight = q("hud-right");
    var hudCompact = q("hud-compact");
    var barTrack = q("bar-track");
    var barMastered = q("bar-mastered");
    var barLearning = q("bar-learning");
    var barLabel = q("bar-label");
    var dragLayer = q("drag-layer");
    var badgeAgain = q("badge-again");
    var badgeGood = q("badge-good");
    var cardEl = q("card");
    var frontEl = q("front");
    var backEl = q("back");
    var actionSlot = q("action-slot");
    var toastEl = q("toast");
    var toDrillBtn = container.querySelector('[data-action="to-drill"]');
    var toAtlasBtn = container.querySelector('[data-action="to-atlas"]');

    function renderHud() {
      var st = store
        ? store.deckStats(cards, srsKind)
        : { due: 0, learning: 0, mastered: 0, unseen: cards.length, total: cards.length, todayCount: 0, streak: 0 };

      var streakCls = st.streak > 0 ? "badge-amber" : "srs-stat-pill is-neutral";
      var dueCls = st.due > 0 ? "badge-rose" : "srs-stat-pill is-neutral";
      var unseenCls = st.unseen > 0 ? "badge-blue" : "srs-stat-pill is-neutral";
      var todayCls = st.todayCount > 0 ? "badge-emerald" : "srs-stat-pill is-neutral";

      hudLeft.innerHTML =
        '<span class="srs-stat-pill ' + streakCls + '" data-stat="streak">\uD83D\uDD25 ' + st.streak + "d streak</span>" +
        '<span class="srs-stat-pill ' + dueCls + '" data-stat="due">' + st.due + " due</span>" +
        '<span class="srs-stat-pill ' + unseenCls + '" data-stat="unseen">' + st.unseen + " unseen</span>";

      hudRight.innerHTML =
        '<span class="srs-stat-pill ' + todayCls + '" data-stat="today">' + st.todayCount + " today</span>";

      hudCompact.innerHTML =
        '<span class="srs-hud-stat is-streak' + (st.streak > 0 ? " is-active" : "") + '" data-stat="streak">' +
          "\uD83D\uDD25 " + st.streak + "d" +
        "</span>" +
        '<span class="srs-hud-sep" aria-hidden="true">\u00b7</span>' +
        '<span class="srs-hud-stat is-due' + (st.due > 0 ? " is-active" : "") + '" data-stat="due">' +
          st.due + " due" +
        "</span>" +
        '<span class="srs-hud-sep" aria-hidden="true">\u00b7</span>' +
        '<span class="srs-hud-stat is-mastery" data-stat="mastery">' +
          "<strong>" + st.mastered + "</strong>/" + st.total +
        "</span>";

      var total = Math.max(1, st.total);
      var masteredPct = Math.min(100, (st.mastered / total) * 100);
      var learningPct = Math.min(100 - masteredPct, (st.learning / total) * 100);
      var seenPct = Math.round(((st.mastered + st.learning) / total) * 100);

      barMastered.style.width = masteredPct.toFixed(2) + "%";
      barLearning.style.width = learningPct.toFixed(2) + "%";
      barTrack.setAttribute("aria-valuenow", String(seenPct));
      barTrack.setAttribute(
        "aria-valuetext",
        st.mastered + " mastered, " + st.learning + " learning out of " + st.total
      );

      barLabel.innerHTML =
        "<strong>" + st.mastered + " / " + st.total + "</strong> mastered" +
        (st.learning > 0 ? " \u00b7 " + st.learning + " learning" : "");
    }

    function renderFront(card) {
      var rec = store ? store.get(srsKind, card) : null;
      var badge = statusBadge(rec, Date.now());
      var glyph = cardGlyph(card, kind);
      var isTwo = kind === "kana" && glyph.length > 1;

      var cluesHtml = "";
      if (kind === "kanji") {
        var clueWords = Array.isArray(card.vocab) ? card.vocab.slice(0, 3) : [];
        cluesHtml = clueWords
          .map(function (v) {
            return '<span class="srs-clue-chip">' + esc(v.w) + "</span>";
          })
          .join("");
      } else {
        var chips = [];
        if (card.code) {
          chips.push('<span class="srs-clue-chip">' + esc(card.code) + "</span>");
        }
        if (ctx.deck && ctx.deck.group && ctx.deck.label) {
          chips.push(
            '<span class="srs-clue-chip">' +
              esc(ctx.deck.group) + " \u00b7 " + esc(ctx.deck.label) +
            "</span>"
          );
        }
        cluesHtml = chips.join("");
      }

      frontEl.innerHTML =
        '<div class="srs-front-inner">' +
          '<div class="srs-face-top">' +
            '<span class="srs-deck-tag">' +
              "<span>" + esc(ctx.deckName) + "</span>" +
              '<span class="srs-num">\u00b7 #' + esc(card.no) + "</span>" +
            "</span>" +
            '<span class="' + badge.cls + '" data-el="status-badge">' + esc(badge.text) + "</span>" +
          "</div>" +
          '<div class="srs-front-center">' +
            '<div class="srs-glyph' + (isTwo ? " is-two" : "") + '" data-el="front-glyph">' +
              esc(glyph) +
            "</div>" +
            (cluesHtml ? '<div class="srs-clues">' + cluesHtml + "</div>" : "") +
          "</div>" +
          '<div class="srs-front-foot">' +
            '<span class="srs-front-foot-desktop">Tap card or press Space / F to reveal</span>' +
            '<span class="srs-front-foot-touch">Tap card to reveal</span>' +
          "</div>" +
        "</div>";
    }

    function renderBack(card) {
      var glyph = cardGlyph(card, kind);
      var isTwo = kind === "kana" && glyph.length > 1;
      var bodyParts = [];

      var headMainHtml = "";
      var headSubHtml = "";

      if (kind === "kanji") {
        headMainHtml = '<div class="srs-back-main">' + esc(card.mean || "") + "</div>";
        var subBits = [];
        if (card.strokes != null) subBits.push(esc(card.strokes) + "画");
        if (card.rad) subBits.push('Radical <span class="srs-rad">' + esc(card.rad) + "</span>");
        headSubHtml = subBits.length
          ? '<div class="srs-back-sub">' + subBits.join(" \u00b7 ") + "</div>"
          : "";

        var onText = Array.isArray(card.on) && card.on.length
          ? card.on.map(ctx.helpers.kata).join("\u30fb")
          : "";
        var kunText = Array.isArray(card.kun) && card.kun.length
          ? card.kun.map(ctx.helpers.okuri).join("\u30fb")
          : "";

        if (onText || kunText) {
          var readingRows = "";
          if (onText) {
            readingRows +=
              '<div class="srs-reading-row">' +
                '<span class="srs-reading-label">音読み</span>' +
                '<span class="srs-reading-val">' + esc(onText) + "</span>" +
              "</div>";
          }
          if (kunText) {
            readingRows +=
              '<div class="srs-reading-row">' +
                '<span class="srs-reading-label">訓読み</span>' +
                '<span class="srs-reading-val">' + esc(kunText) + "</span>" +
              "</div>";
          }
          bodyParts.push('<div class="srs-readings">' + readingRows + "</div>");
        }
      } else {
        var hep = card.hep || "";
        headMainHtml =
          '<div class="srs-back-main is-kana' + (hep.length > 4 ? " is-long" : "") + '">' +
            esc(hep) +
          "</div>";
        var kanaMeta = [];
        if (card.kun) kanaMeta.push("kunrei " + card.kun);
        if (card.code) kanaMeta.push(card.code);
        headSubHtml = kanaMeta.length
          ? '<div class="srs-back-sub">' + esc(kanaMeta.join(" \u00b7 ")) + "</div>"
          : "";

        if (Array.isArray(card.facts) && card.facts.length) {
          var factsHtml = card.facts
            .map(function (f) {
              var label = f[0] || "";
              var val = f[1] || "";
              var hint = f[2] || "";
              var mapHtml = label === "五十音" && card.map ? ctx.helpers.gojuon(card) : "";
              return (
                '<div class="srs-fact-row">' +
                  '<span class="srs-fact-left">' +
                    '<span class="srs-fact-label">' + esc(label) + "</span>" +
                    '<span class="srs-fact-val">' + esc(val) + "</span>" +
                  "</span>" +
                  (hint || mapHtml
                    ? '<span class="srs-fact-right">' +
                        (hint ? "<span>" + esc(hint) + "</span>" : "") +
                        mapHtml +
                      "</span>"
                    : "") +
                "</div>"
              );
            })
            .join("");
          bodyParts.push('<div class="srs-facts">' + factsHtml + "</div>");
        }

        if (card.note) {
          bodyParts.push('<p class="srs-note">' + esc(card.note) + "</p>");
        }
      }

      var vocabList = Array.isArray(card.vocab) ? card.vocab.slice(0, 4) : [];
      if (vocabList.length) {
        var vocabRows = vocabList
          .map(function (v) {
            return (
              '<div class="srs-vocab-row">' +
                '<span class="srs-vocab-w">' + esc(v.w) + "</span>" +
                '<span class="srs-vocab-r' + (kind === "kana" ? " is-kana" : "") + '">' + esc(v.r) + "</span>" +
                '<span class="srs-vocab-m">' + esc(v.m) + "</span>" +
              "</div>"
            );
          })
          .join("");
        bodyParts.push(
          '<div>' +
            '<h3 class="srs-section-label">Examples</h3>' +
            '<div class="srs-vocab-list">' + vocabRows + "</div>" +
          "</div>"
        );
      }

      if (Array.isArray(card.paths) && card.paths.length) {
        var compact = card.paths.length <= 8;
        bodyParts.push(
          '<div class="srs-strokes-block">' +
            '<h3 class="srs-section-label">Stroke Order \u00b7 ' + card.paths.length + "画</h3>" +
            '<div class="srs-strip' + (compact ? " is-compact" : "") + '" aria-label="Stroke order diagram">' +
              ctx.helpers.strokeStrip(card) +
            "</div>" +
          "</div>"
        );
      }

      backEl.innerHTML =
        '<div class="srs-back-inner">' +
          '<div class="srs-back-head">' +
            '<div class="srs-back-glyph' + (isTwo ? " is-two" : "") + '">' + esc(glyph) + "</div>" +
            '<div class="srs-back-title">' + headMainHtml + headSubHtml + "</div>" +
            '<span class="srs-back-no">#' + esc(card.no) + "</span>" +
          "</div>" +
          '<div class="srs-back-scroll">' + bodyParts.join("") + "</div>" +
        "</div>";
    }

    function renderActions() {
      var card = cards[currentIdx];
      if (!isFlipped) {
        actionSlot.innerHTML =
          '<button class="pill-btn primary srs-reveal-btn" type="button" data-action="reveal">' +
            "<span>Show Answer</span>" +
            '<span class="srs-reveal-kbd" aria-hidden="true">Space / F</span>' +
          "</button>";
        return;
      }

      var previews = store
        ? store.previewIntervals(srsKind, card)
        : { again: "1m", hard: "10m", good: "1d", easy: "4d" };

      actionSlot.innerHTML =
        '<div class="srs-rate-grid" role="group" aria-label="Rate your recall">' +
          RATINGS.map(function (r) {
            var iv = previews[r.id] || "";
            return (
              '<button class="srs-rate-btn" type="button" data-rating="' + r.id + '"' +
                ' aria-label="' + r.label + ", next review in " + esc(iv) + ", shortcut " + r.key + '">' +
                '<span class="srs-rate-head">' +
                  "<span>" + r.label + "</span>" +
                  '<span class="srs-rate-key" aria-hidden="true">' + r.key + "</span>" +
                "</span>" +
                '<span class="srs-rate-int">' + esc(iv) + "</span>" +
              "</button>"
            );
          }).join("") +
        "</div>";
    }

    function syncCardAria() {
      var card = cards[currentIdx];
      var glyph = cardGlyph(card, kind);
      cardEl.classList.toggle("is-flipped", isFlipped);
      cardEl.setAttribute("aria-pressed", isFlipped ? "true" : "false");
      cardEl.setAttribute(
        "aria-label",
        isFlipped
          ? "Card back for " + glyph + ". Rate recall below or activate to return to front."
          : "Card front for " + glyph + ". Activate to reveal answer."
      );
    }

    function renderCard(instantReset) {
      var card = cards[currentIdx];
      if (instantReset) {
        cardEl.classList.add("is-instant");
      }
      renderFront(card);
      renderBack(card);
      syncCardAria();
      renderActions();
      if (instantReset) {
        /* Force reflow so rotateY(0deg) commits without revealing the incoming card's back face. */
        void cardEl.offsetWidth;
        cardEl.classList.remove("is-instant");
      }
    }

    function setFlipped(next) {
      if (isFlipped === next) return;
      isFlipped = next;
      syncCardAria();
      renderActions();
    }

    function toggleFlip() {
      setFlipped(!isFlipped);
    }

    function showToast(text, tone) {
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      toastEl.dataset.tone = tone || "";
      toastEl.innerHTML =
        '<span class="srs-toast-dot" aria-hidden="true"></span>' +
        "<span>" + esc(text) + "</span>";
      toastEl.classList.add("is-visible");
      toastTimer = setTimeout(function () {
        if (!mounted) return;
        toastEl.classList.remove("is-visible");
        toastTimer = null;
      }, 3200);
    }

    function resetDragVisuals(snap) {
      badgeAgain.style.opacity = "0";
      badgeGood.style.opacity = "0";
      badgeAgain.classList.remove("is-armed");
      badgeGood.classList.remove("is-armed");
      if (snap && !ctx.still()) {
        dragLayer.classList.add("is-snapping");
      } else {
        dragLayer.classList.remove("is-snapping");
      }
      dragLayer.style.transform = "";
    }

    function playCardEnter() {
      if (ctx.still()) return;
      dragLayer.classList.remove("is-entering");
      void dragLayer.offsetWidth;
      dragLayer.classList.add("is-entering");
    }

    function submitRating(rating) {
      if (!mounted || !isFlipped) return;
      if (!RATING_LABELS[rating]) return;

      var card = cards[currentIdx];
      var glyph = cardGlyph(card, kind);
      var intervalStr = store ? store.previewIntervals(srsKind, card)[rating] : "";

      if (store) {
        store.rate(srsKind, card, rating);
      }
      if (typeof ctx.refreshStats === "function") {
        ctx.refreshStats();
      }

      renderHud();
      showToast(
        'Saved "' + glyph + '" \u2192 ' + RATING_LABELS[rating] +
          (intervalStr ? " (" + intervalStr + ")" : ""),
        rating
      );

      var nextIdx = store
        ? store.pickNextIndex(cards, srsKind, currentIdx)
        : (currentIdx + 1) % cards.length;
      if (nextIdx < 0 || nextIdx >= cards.length) {
        nextIdx = (currentIdx + 1) % cards.length;
      }

      currentIdx = nextIdx;
      isFlipped = false;
      resetDragVisuals(false);
      renderCard(true);
      playCardEnter();
    }

    /* ============ Event Listeners ============ */
    function onActionClick(e) {
      var revealBtn = e.target.closest('[data-action="reveal"]');
      if (revealBtn) {
        setFlipped(true);
        return;
      }
      var rateBtn = e.target.closest("[data-rating]");
      if (rateBtn) {
        submitRating(rateBtn.dataset.rating);
      }
    }

    function onCardClick(e) {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (e.target.closest(".srs-strip")) return;
      var sel = window.getSelection && window.getSelection();
      if (sel && sel.toString().length > 0) return;
      toggleFlip();
    }

    function onCardKeyDown(e) {
      if (e.key === "Enter") {
        e.preventDefault();
        toggleFlip();
      }
    }

    function onPointerDown(e) {
      if (!mounted || !isFlipped || ctx.still()) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target.closest(".srs-strip, button, a")) return;

      dragLayer.classList.remove("is-snapping", "is-entering");
      drag = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        dx: 0,
        locked: null
      };
    }

    function onPointerMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.startX;
      var dy = e.clientY - drag.startY;

      if (drag.locked === null) {
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.25) {
          drag.locked = "h";
          if (typeof dragLayer.setPointerCapture === "function") {
            try { dragLayer.setPointerCapture(e.pointerId); } catch (_) {}
          }
        } else {
          drag.locked = "v";
          return;
        }
      }

      if (drag.locked !== "h") return;

      drag.dx = dx;
      var clampedTilt = Math.max(-12, Math.min(12, dx * 0.04));
      dragLayer.style.transform =
        "translate3d(" + dx.toFixed(1) + "px, 0, 0) rotate(" + clampedTilt.toFixed(2) + "deg)";

      var ratio = Math.min(1, Math.max(0, (Math.abs(dx) - 18) / (SWIPE_THRESHOLD - 18)));
      if (dx < -18) {
        badgeAgain.style.opacity = ratio.toFixed(2);
        badgeGood.style.opacity = "0";
        badgeAgain.classList.toggle("is-armed", dx <= -SWIPE_THRESHOLD);
        badgeGood.classList.remove("is-armed");
      } else if (dx > 18) {
        badgeGood.style.opacity = ratio.toFixed(2);
        badgeAgain.style.opacity = "0";
        badgeGood.classList.toggle("is-armed", dx >= SWIPE_THRESHOLD);
        badgeAgain.classList.remove("is-armed");
      } else {
        badgeAgain.style.opacity = "0";
        badgeGood.style.opacity = "0";
        badgeAgain.classList.remove("is-armed");
        badgeGood.classList.remove("is-armed");
      }
    }

    function onPointerEnd(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var finished = drag;
      drag = null;

      if (typeof dragLayer.hasPointerCapture === "function" &&
          dragLayer.hasPointerCapture(e.pointerId)) {
        try { dragLayer.releasePointerCapture(e.pointerId); } catch (_) {}
      }

      if (finished.locked !== "h") return;

      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 0);

      if (e.type !== "pointercancel" && finished.dx <= -SWIPE_THRESHOLD) {
        submitRating("again");
        return;
      }
      if (e.type !== "pointercancel" && finished.dx >= SWIPE_THRESHOLD) {
        submitRating("good");
        return;
      }
      resetDragVisuals(true);
    }

    function onKeyDown(e) {
      if (!mounted) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target && e.target.closest("input,textarea,select,[contenteditable]")) return;

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFlip();
        return;
      }

      if (e.key === " " || e.code === "Space") {
        var inOtherInteractive =
          e.target &&
          e.target.closest("button, a") &&
          !e.target.closest(".srs-card, .srs-reveal-btn");
        if (inOtherInteractive) return;
        e.preventDefault();
        if (!isFlipped) {
          setFlipped(true);
        }
        return;
      }

      if (!isFlipped) return;

      if (e.key === "1") { e.preventDefault(); submitRating("again"); }
      else if (e.key === "2") { e.preventDefault(); submitRating("hard"); }
      else if (e.key === "3") { e.preventDefault(); submitRating("good"); }
      else if (e.key === "4") { e.preventDefault(); submitRating("easy"); }
    }

    actionSlot.addEventListener("click", onActionClick);
    cardEl.addEventListener("click", onCardClick);
    cardEl.addEventListener("keydown", onCardKeyDown);
    dragLayer.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    window.addEventListener("keydown", onKeyDown);

    toDrillBtn.addEventListener("click", function () {
      ctx.openMode("study", "drill", { cardIdx: currentIdx });
    });
    toAtlasBtn.addEventListener("click", function () {
      ctx.openMode("study", "atlas", { cardIdx: currentIdx });
    });

    renderHud();
    renderCard(true);

    function unmount() {
      if (!mounted) return;
      mounted = false;
      drag = null;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      actionSlot.removeEventListener("click", onActionClick);
      cardEl.removeEventListener("click", onCardClick);
      cardEl.removeEventListener("keydown", onCardKeyDown);
      dragLayer.removeEventListener("pointerdown", onPointerDown);
      container.innerHTML = "";
      activeCleanup = null;
    }

    activeCleanup = unmount;
    return unmount;
  }

  function unmount() {
    if (typeof activeCleanup === "function") {
      activeCleanup();
    }
  }

  window.StudyModes = window.StudyModes || {};
  window.StudyModes["srs"] = {
    mount: mount,
    unmount: unmount
  };
})();
