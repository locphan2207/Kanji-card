/* Local Spaced Repetition (SRS) and study stats store.
 *
 * Exposes a single global `window.SRSStore` (zero other globals) so classic
 * `<script src="src/srs.js"></script>` tags work identically over static HTTP
 * and `file://` without a bundler or backend.
 *
 * Persistence:
 *   Stored as JSON in `localStorage` under `"drill-card:srs:v1"`, with a
 *   transparent in-memory fallback whenever `localStorage` is unavailable,
 *   blocked (SecurityError / QuotaExceededError), or holds corrupted JSON.
 *
 * Units & Mastery:
 *   Card `interval` is stored in minutes (integer) and `due` / `updatedAt` in
 *   epoch milliseconds. A seen card is considered `mastered` once it reaches
 *   `reps >= 3` and `interval >= 14 days` (20,160 minutes); any other seen
 *   card is counted as `learning`.
 */
(function (root) {
  "use strict";

  var STORAGE_KEY = "drill-card:srs:v1";
  var MINUTE_MS = 60 * 1000;
  var DAY_MINUTES = 24 * 60;
  var DEFAULT_EASE = 2.5;
  var MIN_EASE = 1.3;
  var MAX_EASE = 3.0;
  var MASTERED_MIN_REPS = 3;
  var MASTERED_MIN_INTERVAL = 14 * DAY_MINUTES;

  function isPlainObject(val) {
    return val !== null && typeof val === "object" && !Array.isArray(val);
  }

  function resolveNow(now) {
    return typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  }

  function clampEase(ease) {
    var clamped = Math.min(MAX_EASE, Math.max(MIN_EASE, ease));
    return Math.round(clamped * 10000) / 10000;
  }

  function emptyState() {
    return {
      version: 1,
      cards: {},
      stats: {
        lastDate: null,
        todayCount: 0,
        streak: 0
      },
      blitzBest: {}
    };
  }

  function getStorage() {
    try {
      if (typeof root !== "undefined" && root && root.localStorage) {
        return root.localStorage;
      }
    } catch (e) {
      /* Restricted origins or private browsing may deny localStorage access. */
    }
    return null;
  }

  function sanitizeRecord(raw) {
    if (!isPlainObject(raw)) return null;
    if (typeof raw.due !== "number" || !Number.isFinite(raw.due)) return null;
    var interval = typeof raw.interval === "number" && Number.isFinite(raw.interval) && raw.interval >= 0
      ? raw.interval
      : 0;
    var ease = typeof raw.ease === "number" && Number.isFinite(raw.ease)
      ? clampEase(raw.ease)
      : DEFAULT_EASE;
    var reps = typeof raw.reps === "number" && Number.isFinite(raw.reps) && raw.reps >= 0
      ? Math.floor(raw.reps)
      : 0;
    var lapses = typeof raw.lapses === "number" && Number.isFinite(raw.lapses) && raw.lapses >= 0
      ? Math.floor(raw.lapses)
      : 0;
    var lastRating = typeof raw.lastRating === "string" ? raw.lastRating : null;
    var updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : raw.due;

    return {
      due: raw.due,
      interval: interval,
      ease: ease,
      reps: reps,
      lapses: lapses,
      lastRating: lastRating,
      updatedAt: updatedAt
    };
  }

  function sanitizeState(raw) {
    var clean = emptyState();
    if (!isPlainObject(raw)) return clean;

    if (isPlainObject(raw.cards)) {
      var keys = Object.keys(raw.cards);
      for (var i = 0; i < keys.length; i++) {
        var rec = sanitizeRecord(raw.cards[keys[i]]);
        if (rec) clean.cards[keys[i]] = rec;
      }
    }

    if (isPlainObject(raw.stats)) {
      if (typeof raw.stats.lastDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.stats.lastDate)) {
        clean.stats.lastDate = raw.stats.lastDate;
      }
      if (typeof raw.stats.todayCount === "number" && Number.isFinite(raw.stats.todayCount) && raw.stats.todayCount >= 0) {
        clean.stats.todayCount = Math.floor(raw.stats.todayCount);
      }
      if (typeof raw.stats.streak === "number" && Number.isFinite(raw.stats.streak) && raw.stats.streak >= 0) {
        clean.stats.streak = Math.floor(raw.stats.streak);
      }
    }

    if (isPlainObject(raw.blitzBest)) {
      var deckIds = Object.keys(raw.blitzBest);
      for (var j = 0; j < deckIds.length; j++) {
        var score = raw.blitzBest[deckIds[j]];
        if (typeof score === "number" && Number.isFinite(score) && score > 0) {
          clean.blitzBest[deckIds[j]] = Math.floor(score);
        }
      }
    }

    return clean;
  }

  function loadState() {
    var storage = getStorage();
    if (!storage) return emptyState();
    try {
      var raw = storage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      return sanitizeState(JSON.parse(raw));
    } catch (e) {
      return emptyState();
    }
  }

  var state = loadState();

  function persist() {
    var storage = getStorage();
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* Keep in-memory state working even when storage writes fail. */
    }
  }

  function cardKey(kind, card) {
    if (kind == null || kind === "") return null;
    var no = card != null && typeof card === "object" ? card.no : card;
    if (no == null || no === "") return null;
    return String(kind) + ":" + String(no);
  }

  function cloneRecord(rec) {
    return {
      due: rec.due,
      interval: rec.interval,
      ease: rec.ease,
      reps: rec.reps,
      lapses: rec.lapses,
      lastRating: rec.lastRating,
      updatedAt: rec.updatedAt
    };
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function localDateString(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function yesterdayDateString(ms) {
    var d = new Date(ms);
    /* Shift to local noon before stepping back a day so DST transitions never skip a date. */
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - 1);
    return localDateString(d.getTime());
  }

  function readDailyStats(now) {
    var today = localDateString(now);
    var yesterday = yesterdayDateString(now);
    var last = state.stats.lastDate;

    if (last === today) {
      return {
        todayCount: state.stats.todayCount,
        streak: state.stats.streak
      };
    }
    if (last === yesterday) {
      return {
        todayCount: 0,
        streak: state.stats.streak
      };
    }
    return {
      todayCount: 0,
      streak: 0
    };
  }

  function recordDailyReview(now) {
    var today = localDateString(now);
    var yesterday = yesterdayDateString(now);
    var stats = state.stats;

    if (stats.lastDate === today) {
      stats.todayCount = (stats.todayCount || 0) + 1;
      stats.streak = Math.max(1, stats.streak || 0);
    } else if (stats.lastDate === yesterday) {
      stats.streak = Math.max(1, (stats.streak || 0) + 1);
      stats.todayCount = 1;
      stats.lastDate = today;
    } else {
      stats.streak = 1;
      stats.todayCount = 1;
      stats.lastDate = today;
    }
  }

  function computeSchedule(prev, rating, now) {
    var ease = prev ? prev.ease : DEFAULT_EASE;
    var reps = prev ? prev.reps : 0;
    var lapses = prev ? prev.lapses : 0;
    var prevInterval = prev ? prev.interval : 0;
    var interval;

    if (rating === "again") {
      reps = 0;
      interval = 1;
      ease = clampEase(ease - 0.2);
      lapses += 1;
    } else if (rating === "hard") {
      interval = reps === 0 || prevInterval < 15
        ? 10
        : Math.max(15, Math.round(prevInterval * 0.8));
      ease = clampEase(ease - 0.15);
    } else if (rating === "good") {
      if (reps === 0) {
        interval = DAY_MINUTES;
      } else if (reps === 1) {
        interval = 3 * DAY_MINUTES;
      } else {
        interval = Math.max(DAY_MINUTES, Math.round(prevInterval * ease));
      }
      reps += 1;
    } else if (rating === "easy") {
      if (reps === 0) {
        interval = 4 * DAY_MINUTES;
      } else {
        interval = Math.max(4 * DAY_MINUTES, Math.round(prevInterval * ease * 1.25));
      }
      ease = clampEase(ease + 0.15);
      reps += 1;
    } else {
      return null;
    }

    return {
      due: now + interval * MINUTE_MS,
      interval: interval,
      ease: ease,
      reps: reps,
      lapses: lapses,
      lastRating: rating,
      updatedAt: now
    };
  }

  function formatInterval(minutes) {
    if (minutes < 60) {
      return Math.max(1, Math.round(minutes)) + "m";
    }
    if (minutes < DAY_MINUTES) {
      var hours = Math.round(minutes / 60);
      if (hours >= 24) return "1d";
      return hours + "h";
    }
    var days = Math.round(minutes / DAY_MINUTES);
    if (days < 30) {
      return days + "d";
    }
    if (minutes < 365 * DAY_MINUTES) {
      var months = Math.round(minutes / (30 * DAY_MINUTES));
      if (months >= 12) return "1y";
      return months + "mo";
    }
    var years = Math.round((minutes / (365 * DAY_MINUTES)) * 10) / 10;
    return (years === Math.floor(years) ? String(years) : years.toFixed(1)) + "y";
  }

  function isMastered(rec) {
    return rec.reps >= MASTERED_MIN_REPS && rec.interval >= MASTERED_MIN_INTERVAL;
  }

  function get(kind, card) {
    var key = cardKey(kind, card);
    if (!key) return null;
    var rec = state.cards[key];
    return rec ? cloneRecord(rec) : null;
  }

  function rate(kind, card, rating, now) {
    var key = cardKey(kind, card);
    if (!key) return null;
    var ts = resolveNow(now);
    var next = computeSchedule(state.cards[key] || null, rating, ts);
    if (!next) return null;

    state.cards[key] = next;
    recordDailyReview(ts);
    persist();
    return cloneRecord(next);
  }

  function previewIntervals(kind, card) {
    var key = cardKey(kind, card);
    var existing = key ? state.cards[key] || null : null;
    var now = 0;
    return {
      again: formatInterval(computeSchedule(existing, "again", now).interval),
      hard: formatInterval(computeSchedule(existing, "hard", now).interval),
      good: formatInterval(computeSchedule(existing, "good", now).interval),
      easy: formatInterval(computeSchedule(existing, "easy", now).interval)
    };
  }

  function markWeak(kind, card, now) {
    var key = cardKey(kind, card);
    if (!key) return null;
    var ts = resolveNow(now);
    var prev = state.cards[key] || null;
    var rec = {
      due: ts,
      interval: 0,
      ease: prev ? prev.ease : DEFAULT_EASE,
      reps: 0,
      lapses: (prev ? prev.lapses : 0) + 1,
      lastRating: "weak",
      updatedAt: ts
    };
    state.cards[key] = rec;
    persist();
    return cloneRecord(rec);
  }

  function pickNextIndex(cards, kind, excludeIdx, now) {
    if (!Array.isArray(cards) || cards.length === 0) return -1;
    if (cards.length === 1) return 0;

    var ts = resolveNow(now);
    var hasExclude = typeof excludeIdx === "number" && excludeIdx >= 0 && excludeIdx < cards.length;
    var dueList = [];
    var unseenList = [];
    var upcomingList = [];

    for (var i = 0; i < cards.length; i++) {
      if (hasExclude && i === excludeIdx) continue;
      var key = cardKey(kind, cards[i]);
      var rec = key ? state.cards[key] : null;
      if (!rec) {
        unseenList.push(i);
      } else if (rec.due <= ts) {
        dueList.push({ idx: i, lapses: rec.lapses, due: rec.due });
      } else {
        upcomingList.push({ idx: i, lapses: rec.lapses, due: rec.due });
      }
    }

    if (dueList.length > 0) {
      dueList.sort(function (a, b) {
        if (b.lapses !== a.lapses) return b.lapses - a.lapses;
        if (a.due !== b.due) return a.due - b.due;
        return a.idx - b.idx;
      });
      return dueList[0].idx;
    }

    if (unseenList.length > 0) {
      return unseenList[Math.floor(Math.random() * unseenList.length)];
    }

    if (upcomingList.length > 0) {
      upcomingList.sort(function (a, b) {
        if (a.due !== b.due) return a.due - b.due;
        if (b.lapses !== a.lapses) return b.lapses - a.lapses;
        return a.idx - b.idx;
      });
      return upcomingList[0].idx;
    }

    return hasExclude ? excludeIdx : 0;
  }

  function deckStats(cards, kind, now) {
    var ts = resolveNow(now);
    var daily = readDailyStats(ts);
    var due = 0;
    var learning = 0;
    var mastered = 0;
    var unseen = 0;
    var list = Array.isArray(cards) ? cards : [];

    for (var i = 0; i < list.length; i++) {
      var key = cardKey(kind, list[i]);
      var rec = key ? state.cards[key] : null;
      if (!rec) {
        unseen += 1;
      } else {
        if (rec.due <= ts) due += 1;
        if (isMastered(rec)) {
          mastered += 1;
        } else {
          learning += 1;
        }
      }
    }

    return {
      due: due,
      learning: learning,
      mastered: mastered,
      unseen: unseen,
      total: list.length,
      todayCount: daily.todayCount,
      streak: daily.streak
    };
  }

  function rangeStats(kind, lo, hi, now) {
    var ts = resolveNow(now);
    var daily = readDailyStats(ts);
    var due = 0;
    var learning = 0;
    var mastered = 0;
    var unseen = 0;
    var total = 0;

    if (
      typeof lo === "number" &&
      typeof hi === "number" &&
      Number.isFinite(lo) &&
      Number.isFinite(hi) &&
      lo <= hi
    ) {
      var start = Math.floor(lo);
      var end = Math.floor(hi);
      for (var no = start; no <= end; no++) {
        total += 1;
        var key = cardKey(kind, no);
        var rec = key ? state.cards[key] : null;
        if (!rec) {
          unseen += 1;
        } else {
          if (rec.due <= ts) due += 1;
          if (isMastered(rec)) {
            mastered += 1;
          } else {
            learning += 1;
          }
        }
      }
    }

    return {
      due: due,
      learning: learning,
      mastered: mastered,
      unseen: unseen,
      total: total,
      todayCount: daily.todayCount,
      streak: daily.streak
    };
  }

  function getBlitzBest(deckId) {
    if (deckId == null || deckId === "") return 0;
    var best = state.blitzBest[String(deckId)];
    return typeof best === "number" && Number.isFinite(best) && best > 0 ? best : 0;
  }

  function saveBlitzBest(deckId, score) {
    if (deckId == null || deckId === "") return false;
    var n = Math.floor(Number(score));
    if (!Number.isFinite(n) || n <= 0) return false;
    var id = String(deckId);
    var current = getBlitzBest(id);
    if (n > current) {
      state.blitzBest[id] = n;
      persist();
      return true;
    }
    return false;
  }

  root.SRSStore = Object.freeze({
    get: get,
    rate: rate,
    previewIntervals: previewIntervals,
    markWeak: markWeak,
    pickNextIndex: pickNextIndex,
    deckStats: deckStats,
    rangeStats: rangeStats,
    getBlitzBest: getBlitzBest,
    saveBlitzBest: saveBlitzBest
  });
})(typeof window !== "undefined" ? window : this);
