/* Study -> Atlas (繋) and Study -> Lookalikes (似)
   Built purely from each deck's existing rel, rad, facts, paths, and vocab metadata. */
(function () {
  "use strict";

  window.StudyModes = window.StudyModes || {};

  const SVG_NS = "http://www.w3.org/2000/svg";
  const CHIP_CAP = 48;

  const KANA_REL_LABELS = {
    "似": "似 Lookalike",
    "漢": "漢 Kanji",
    "元": "元 Base",
    "小": "小 Small",
    "同": "同 Same sound",
    "濁": "濁 Dakuten",
    "半": "半 Handaku",
  };

  function glyphOf(c, kind) {
    return kind === "kana" ? c.c : c.k;
  }

  function truncate(str, max) {
    const s = String(str == null ? "" : str).trim();
    if (s.length <= max) return s;
    return s.slice(0, Math.max(1, max - 1)).trimEnd() + "…";
  }

  function kanaRelLabel(code) {
    return KANA_REL_LABELS[code] || (code ? `${code} Related` : "Related");
  }

  function findJlptDeckForNo(decks, no) {
    if (!Array.isArray(decks) || !Number.isFinite(no)) return "";
    const hit = decks.find(d => d.kind === "kanji" && !d.parts && no >= d.lo && no <= d.hi);
    return hit ? (hit.set || hit.label || "") : "";
  }

  function formatOn(c, helpers) {
    if (!c.on || !c.on.length) return "—";
    return c.on.map(helpers.kata).join("・");
  }

  function formatKun(c, helpers) {
    if (!c.kun || !c.kun.length) return "—";
    return c.kun.map(helpers.okuri).join("・");
  }

  function matchesQuery(card, kind, rawQuery, helpers) {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    const numQ = q.startsWith("#") ? q.slice(1) : q;
    if (String(card.no) === numQ || (`#${card.no}`).includes(q)) return true;

    const g = glyphOf(card, kind);
    if (g && g.toLowerCase().includes(q)) return true;

    if (kind === "kana") {
      if ((card.hep || "").toLowerCase().includes(q)) return true;
      if ((card.kun || "").toLowerCase().includes(q)) return true;
      if (Array.isArray(card.facts)) {
        for (let i = 0; i < card.facts.length; i++) {
          const row = card.facts[i];
          if (row && row.some(part => String(part || "").toLowerCase().includes(q))) return true;
        }
      }
      return false;
    }

    if ((card.mean || "").toLowerCase().includes(q)) return true;
    if ((card.rad || "").toLowerCase().includes(q)) return true;
    if (Array.isArray(card.on)) {
      for (let i = 0; i < card.on.length; i++) {
        const r = card.on[i];
        if (r.toLowerCase().includes(q) || helpers.kata(r).toLowerCase().includes(q)) return true;
      }
    }
    if (Array.isArray(card.kun)) {
      for (let i = 0; i < card.kun.length; i++) {
        const r = card.kun[i];
        const plain = r.replace(/[.-]/g, "");
        if (r.toLowerCase().includes(q) || plain.toLowerCase().includes(q)) return true;
      }
    }
    return false;
  }

  function getKanaOriginSummary(card) {
    const facts = Array.isArray(card.facts) ? card.facts : [];
    const preferred = ["字源", "なりたち", "カタカナ", "ひらがな", "五十音"];
    for (let i = 0; i < preferred.length; i++) {
      const f = facts.find(row => row && row[0] === preferred[i] && row[1]);
      if (f) {
        return {
          kicker: f[0],
          main: f[1],
          sub: f[2] || card.code || "",
        };
      }
    }
    return {
      kicker: "STROKES",
      main: card.code || `${(card.paths || []).length}画`,
      sub: card.hep || "",
    };
  }

  /* ============ Mode 1: Study -> Atlas (繋) ============ */
  function buildAtlasSvg(card, ctx, glyphToIdx) {
    const esc = ctx.helpers.escapeHtml;
    const kind = ctx.kind;
    const mainGlyph = glyphOf(card, kind);
    const twoChar = mainGlyph.length > 1;
    const hubSub = kind === "kana"
      ? truncate((card.hep || "").toUpperCase(), 14)
      : truncate(card.mean || "", 15);

    const cx = 260;
    const cy = 232;

    const rels = Array.isArray(card.rel) ? card.rel.slice(0, 2) : [];
    const vocabs = Array.isArray(card.vocab) ? card.vocab.slice(0, 2) : [];

    const lines = [];
    const nodes = [];

    /* Top-Center: Radical (Kanji) or Origin / Fact (Kana) */
    const radPos = { x: 260, y: 62, w: 204, h: 80 };
    lines.push(`<line class="atlas-link atlas-link--rad" x1="${cx}" y1="${cy}" x2="${radPos.x}" y2="${radPos.y}"/>`);
    if (kind === "kanji") {
      const split = `${card.strokes}-${card.radN}-${card.restN}`;
      const rx = radPos.x - radPos.w / 2;
      const ry = radPos.y - radPos.h / 2;
      nodes.push(
        `<g class="atlas-node atlas-node--rad" aria-label="Radical ${esc(card.rad)}, stroke split ${esc(split)}">` +
          `<rect class="atlas-node-box" x="${rx}" y="${ry}" width="${radPos.w}" height="${radPos.h}" rx="18"/>` +
          `<rect class="atlas-node-pill atlas-node-pill--rad" x="${radPos.x - 48}" y="${ry + 8}" width="96" height="20" rx="10"/>` +
          `<text class="atlas-node-kicker atlas-node-kicker--rad" x="${radPos.x}" y="${ry + 18}" font-size="11.5">RADICAL</text>` +
          `<text class="atlas-node-glyph" x="${radPos.x - 42}" y="${ry + 54}" font-size="27">${esc(card.rad)}</text>` +
          `<text class="atlas-node-sub" x="${radPos.x + 28}" y="${ry + 59}" font-size="15.5">${esc(split)}</text>` +
        `</g>`
      );
    } else {
      const info = getKanaOriginSummary(card);
      const rx = radPos.x - radPos.w / 2;
      const ry = radPos.y - radPos.h / 2;
      const valFont = info.main.length > 5 ? 15 : 21;
      nodes.push(
        `<g class="atlas-node atlas-node--rad" aria-label="${esc(info.kicker)}: ${esc(info.main)} ${esc(info.sub)}">` +
          `<rect class="atlas-node-box" x="${rx}" y="${ry}" width="${radPos.w}" height="${radPos.h}" rx="18"/>` +
          `<rect class="atlas-node-pill atlas-node-pill--rad" x="${radPos.x - 52}" y="${ry + 8}" width="104" height="20" rx="10"/>` +
          `<text class="atlas-node-kicker atlas-node-kicker--rad" x="${radPos.x}" y="${ry + 18}" font-size="11.5">${esc(truncate(info.kicker, 10))}</text>` +
          `<text class="atlas-node-word" x="${radPos.x}" y="${ry + 49}" font-size="${valFont}">${esc(truncate(info.main, 12))}</text>` +
          (info.sub ? `<text class="atlas-node-sub" x="${radPos.x}" y="${ry + 68}" font-size="12">${esc(truncate(info.sub, 20))}</text>` : "") +
        `</g>`
      );
    }

    /* Mid-Left & Mid-Right: Up to 2 Related / Lookalike Characters */
    const relSlots = [
      { x: 92, y: 188, w: 156, h: 116 },
      { x: 428, y: 188, w: 156, h: 116 },
    ];
    rels.forEach((r, idx) => {
      const slot = relSlots[idx];
      if (!slot) return;
      const relGlyph = kind === "kana" ? r.c : r.k;
      const targetIdx = glyphToIdx.has(relGlyph) ? glyphToIdx.get(relGlyph) : -1;
      const inDeck = targetIdx >= 0;
      const rx = slot.x - slot.w / 2;
      const ry = slot.y - slot.h / 2;

      lines.push(`<line class="atlas-link atlas-link--rel" x1="${cx}" y1="${cy}" x2="${slot.x}" y2="${slot.y}"/>`);

      let topLabel = "";
      if (kind === "kanji") {
        if (inDeck) {
          topLabel = `#${r.no} · Jump ↗`;
        } else {
          const jlpt = findJlptDeckForNo(ctx.decks, r.no);
          topLabel = jlpt ? `#${r.no} · ${jlpt}` : `#${r.no} · Ext`;
        }
      } else {
        const tag = r.l || "似";
        topLabel = inDeck ? `${tag} · Jump ↗` : truncate(kanaRelLabel(tag), 12);
      }

      const hasPhon = kind === "kanji" && Boolean(r.s);
      const pillClass = inDeck ? "atlas-node-pill" : "atlas-node-pill atlas-node-pill--ext";
      const kickerClass = inDeck ? "atlas-node-kicker" : "atlas-node-kicker atlas-node-kicker--ext";
      const glyphSize = hasPhon ? 33 : (relGlyph.length > 1 ? 29 : 38);
      const glyphY = hasPhon ? ry + 53 : ry + 62;
      const glossY = hasPhon ? ry + 107 : ry + 99;
      const glossText = truncate(r.g || "", 15);
      const ariaDesc = inDeck
        ? `Jump to ${relGlyph} (${r.g || ""}) in this deck`
        : `${relGlyph} (${r.g || ""}), outside current deck${r.no ? `, card #${r.no}` : ""}`;

      const interactiveAttrs = inDeck
        ? ` role="button" tabindex="0" data-jump-idx="${targetIdx}"`
        : "";
      const nodeClasses = `atlas-node atlas-node--rel ${inDeck ? "is-interactive" : "is-external"}`;

      nodes.push(
        `<g class="${nodeClasses}"${interactiveAttrs} aria-label="${esc(ariaDesc)}">` +
          (inDeck
            ? `<rect class="atlas-focus-halo" x="${rx - 3}" y="${ry - 3}" width="${slot.w + 6}" height="${slot.h + 6}" rx="20"/>` +
              `<rect class="atlas-focus-ring" x="${rx - 3}" y="${ry - 3}" width="${slot.w + 6}" height="${slot.h + 6}" rx="20"/>`
            : "") +
          `<rect class="atlas-node-box" x="${rx}" y="${ry}" width="${slot.w}" height="${slot.h}" rx="18"/>` +
          `<rect class="${pillClass}" x="${rx + 12}" y="${ry + 8}" width="${slot.w - 24}" height="21" rx="10.5"/>` +
          `<text class="${kickerClass}" x="${slot.x}" y="${ry + 18.5}" font-size="11.5">${esc(topLabel)}</text>` +
          `<text class="atlas-node-glyph" x="${slot.x}" y="${glyphY}" font-size="${glyphSize}">${esc(relGlyph)}</text>` +
          (hasPhon
            ? `<rect class="atlas-node-pill atlas-node-pill--phon" x="${rx + 16}" y="${ry + 73}" width="${slot.w - 32}" height="19" rx="9.5"/>` +
              `<text class="atlas-node-kicker atlas-node-kicker--phon" x="${slot.x}" y="${ry + 82.5}" font-size="11.5">${esc("音 " + truncate(r.s, 8))}</text>`
            : "") +
          `<text class="atlas-node-sub" x="${slot.x}" y="${glossY}" font-size="12.5">${esc(glossText)}</text>` +
        `</g>`
      );
    });

    /* Bottom-Left & Bottom-Right: Up to 2 Vocab Compounds */
    const vocSlots = vocabs.length === 1
      ? [{ x: 260, y: 386, w: 224, h: 86 }]
      : [
          { x: 132, y: 386, w: 208, h: 86 },
          { x: 388, y: 386, w: 208, h: 86 },
        ];
    vocabs.forEach((v, idx) => {
      const slot = vocSlots[idx];
      const rx = slot.x - slot.w / 2;
      const ry = slot.y - slot.h / 2;
      lines.push(`<line class="atlas-link atlas-link--voc" x1="${cx}" y1="${cy}" x2="${slot.x}" y2="${slot.y}"/>`);
      const wordText = truncate(v.w || "", 8);
      const wordFont = wordText.length > 5 ? 17 : 21;
      const readingText = truncate(v.r || "", 11);
      const meanText = truncate(v.m || "", 14);
      const subLine = [readingText, meanText].filter(Boolean).join(" · ");

      nodes.push(
        `<g class="atlas-node atlas-node--voc" aria-label="Compound ${esc(v.w)}, ${esc(v.r)}, ${esc(v.m)}">` +
          `<rect class="atlas-node-box" x="${rx}" y="${ry}" width="${slot.w}" height="${slot.h}" rx="18"/>` +
          `<rect class="atlas-node-pill atlas-node-pill--voc" x="${slot.x - 46}" y="${ry + 8}" width="92" height="19" rx="9.5"/>` +
          `<text class="atlas-node-kicker atlas-node-kicker--voc" x="${slot.x}" y="${ry + 17.5}" font-size="11">${kind === "kana" ? "EXAMPLE" : "COMPOUND"}</text>` +
          `<text class="atlas-node-word" x="${slot.x}" y="${ry + 50}" font-size="${wordFont}">${esc(wordText)}</text>` +
          `<text class="atlas-node-sub" x="${slot.x}" y="${ry + 71}" font-size="12">${esc(truncate(subLine, 24))}</text>` +
        `</g>`
      );
    });

    /* Center Active Hub */
    const hubGlyphFont = twoChar ? 44 : 62;
    const hub =
      `<g class="atlas-hub" aria-label="Active character ${esc(mainGlyph)}: ${esc(hubSub)}">` +
        `<circle class="atlas-hub-halo" cx="${cx}" cy="${cy}" r="73"/>` +
        `<circle class="atlas-hub-circle" cx="${cx}" cy="${cy}" r="64"/>` +
        `<text class="atlas-hub-glyph" x="${cx}" y="${cy - 10}" font-size="${hubGlyphFont}">${esc(mainGlyph)}</text>` +
        `<text class="atlas-hub-sub" x="${cx}" y="${cy + 38}" font-size="14.5">${esc(hubSub)}</text>` +
      `</g>`;

    return (
      `<svg class="atlas-svg" xmlns="${SVG_NS}" viewBox="0 0 520 460" role="img"` +
      ` aria-label="Character constellation for ${esc(mainGlyph)}">` +
        `<ellipse class="atlas-orbit-ring" cx="${cx}" cy="${cy}" rx="166" ry="150"/>` +
        `<g class="atlas-links">${lines.join("")}</g>` +
        `<g class="atlas-nodes">${nodes.join("")}</g>` +
        hub +
      `</svg>`
    );
  }

  function renderInspectorHtml(card, activeIdx, ctx) {
    const esc = ctx.helpers.escapeHtml;
    const kind = ctx.kind;
    const mainGlyph = glyphOf(card, kind);
    const twoChar = mainGlyph.length > 1;

    let headTitle = "";
    let headAlt = "";
    let detailSection = "";

    if (kind === "kanji") {
      headTitle = card.mean || "";
      headAlt = `Radical ${card.rad} · ${card.strokes} strokes (${card.strokes}-${card.radN}-${card.restN})`;
      detailSection =
        `<div class="atlas-section">` +
          `<div class="atlas-sec-head"><span>Readings</span><span>#${card.no}</span></div>` +
          `<div class="atlas-readings">` +
            `<div class="atlas-reading-row"><span class="atlas-reading-tag">音読み</span><span class="atlas-reading-val">${esc(formatOn(card, ctx.helpers))}</span></div>` +
            `<div class="atlas-reading-row"><span class="atlas-reading-tag">訓読み</span><span class="atlas-reading-val">${esc(formatKun(card, ctx.helpers))}</span></div>` +
          `</div>` +
        `</div>`;
    } else {
      headTitle = (card.hep || "").toUpperCase();
      headAlt = [card.code, card.kun && `kunrei ${card.kun}`].filter(Boolean).join(" · ");
      const facts = Array.isArray(card.facts) ? card.facts : [];
      const factRows = facts.map(([label, value, hint]) => {
        const showMap = label === "五十音" && card.map;
        return (
          `<div class="atlas-fact-row">` +
            `<div class="atlas-fact-left">` +
              `<span class="atlas-fact-lbl">${esc(label)}</span>` +
              `<span class="atlas-fact-val">${esc(value)}</span>` +
            `</div>` +
            `<div class="atlas-fact-right">` +
              (hint ? `<span>${esc(hint)}</span>` : "") +
              (showMap ? ctx.helpers.gojuon(card) : "") +
            `</div>` +
          `</div>`
        );
      }).join("");
      detailSection = (factRows || card.note)
        ? `<div class="atlas-section">` +
            `<div class="atlas-sec-head"><span>Character Facts</span><span>${esc(card.code || "")}</span></div>` +
            (factRows ? `<div class="atlas-facts">${factRows}</div>` : "") +
            (card.note ? `<p class="atlas-note">${esc(card.note)}</p>` : "") +
          `</div>`
        : "";
    }

    const strokeHtml = Array.isArray(card.paths) && card.paths.length
      ? `<div class="atlas-section">` +
          `<div class="atlas-sec-head"><span>Stroke Order</span><span>${card.paths.length}画</span></div>` +
          `<div class="atlas-strip" aria-label="Cumulative stroke order for ${esc(mainGlyph)}">${ctx.helpers.strokeStrip(card)}</div>` +
        `</div>`
      : "";

    const vocabItems = Array.isArray(card.vocab) ? card.vocab.slice(0, 6) : [];
    const vocabHtml = vocabItems.length
      ? `<div class="atlas-section">` +
          `<div class="atlas-sec-head"><span>Example Words</span><span>${vocabItems.length}</span></div>` +
          `<ul class="atlas-vocab-list">` +
            vocabItems.map(v =>
              `<li class="atlas-vocab-item">` +
                `<span class="atlas-vocab-w">${esc(v.w)}</span>` +
                `<span class="atlas-vocab-meta">` +
                  `<span class="atlas-vocab-r">${esc(v.r)}</span>` +
                  `<span class="atlas-vocab-m">${esc(v.m)}</span>` +
                `</span>` +
              `</li>`
            ).join("") +
          `</ul>` +
        `</div>`
      : "";

    return (
      `<div class="atlas-insp-head">` +
        `<div class="atlas-insp-glyph${twoChar ? " two" : ""}" aria-hidden="true">${esc(mainGlyph)}</div>` +
        `<div class="atlas-insp-title-wrap">` +
          `<div class="atlas-insp-badges">` +
            `<span class="badge-blue">#${card.no}</span>` +
            `<span class="badge-amber">${esc(ctx.deckName)}</span>` +
          `</div>` +
          `<h2 class="atlas-insp-mean">${esc(headTitle)}</h2>` +
          (headAlt ? `<div class="atlas-insp-alt">${esc(headAlt)}</div>` : "") +
        `</div>` +
      `</div>` +
      detailSection +
      strokeHtml +
      vocabHtml +
      `<div class="atlas-actions">` +
        `<button class="pill-btn primary" type="button" data-action="to-drill" data-card-idx="${activeIdx}">Study in Drill →</button>` +
        `<button class="pill-btn ghost" type="button" data-action="to-spot">Take Spot-Test →</button>` +
      `</div>`
    );
  }

  window.StudyModes["atlas"] = {
    mount(container, ctx) {
      const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
      const esc = ctx.helpers.escapeHtml;

      if (!cards.length) {
        container.innerHTML =
          `<div class="explore-wide"><section class="pocket-card empty-state">` +
            `<div class="empty-state-mark" aria-hidden="true">繋</div>` +
            `<h2>No cards in this deck</h2>` +
            `<p>Choose another deck to explore character relationships.</p>` +
            `<div class="empty-state-actions"><button class="pill-btn primary" type="button" data-action="chooser">Browse decks</button></div>` +
          `</section></div>`;
        const btn = container.querySelector('[data-action="chooser"]');
        if (btn) btn.addEventListener("click", () => ctx.openChooser());
        return () => {};
      }

      const glyphToIdx = new Map();
      cards.forEach((c, i) => {
        const g = glyphOf(c, ctx.kind);
        if (g && !glyphToIdx.has(g)) glyphToIdx.set(g, i);
      });

      let activeIdx = Number.isInteger(ctx.initialCardIdx) &&
        ctx.initialCardIdx >= 0 && ctx.initialCardIdx < cards.length
        ? ctx.initialCardIdx
        : 0;
      let query = "";
      let showAllChips = false;

      container.innerHTML =
        `<div class="explore-wide atlas-shell">` +
          `<section class="glass-hud atlas-hud" aria-label="Quick-jump deck navigation">` +
            `<div class="atlas-hud-top">` +
              `<div class="atlas-search-wrap">` +
                `<label class="explore-sr-only" for="atlasSearchInput">Search characters in ${esc(ctx.deckName)}</label>` +
                `<span class="atlas-search-icon" aria-hidden="true">⌕</span>` +
                `<input id="atlasSearchInput" class="atlas-search" type="search"` +
                  ` placeholder="Search glyph, reading, #no…"` +
                  ` autocomplete="off" spellcheck="false">` +
              `</div>` +
              `<div class="atlas-hud-meta">` +
                `<span class="atlas-count-pill" id="atlasCountPill"></span>` +
                `<div class="atlas-nav-btns">` +
                  `<button class="atlas-step-btn" type="button" id="atlasPrevBtn" aria-label="Previous character">←</button>` +
                  `<button class="atlas-step-btn" type="button" id="atlasNextBtn" aria-label="Next character">→</button>` +
                `</div>` +
              `</div>` +
            `</div>` +
            `<div class="atlas-chips-row" id="atlasChipsRow" role="group" aria-label="Deck characters" data-fade="none"></div>` +
          `</section>` +
          `<div class="atlas-grid">` +
            `<section class="pocket-card atlas-graph-card" aria-label="Interactive character constellation">` +
              `<div class="atlas-graph-head">` +
                `<div class="atlas-graph-head-row">` +
                  `<h2 class="atlas-graph-title"><span class="atlas-mark" aria-hidden="true">繋</span><span>Character Atlas</span></h2>` +
                  `<span class="atlas-head-count" id="atlasHeadCount" aria-hidden="true"></span>` +
                `</div>` +
                `<div class="atlas-legend" aria-hidden="true">` +
                  `<span class="atlas-legend-item"><span class="atlas-dot atlas-dot--rel"></span>Related</span>` +
                  `<span class="atlas-legend-item"><span class="atlas-dot atlas-dot--rad"></span>${ctx.kind === "kana" ? "Origin" : "Radical"}</span>` +
                  `<span class="atlas-legend-item"><span class="atlas-dot atlas-dot--voc"></span>Compounds</span>` +
                `</div>` +
              `</div>` +
              `<div class="atlas-svg-wrap" id="atlasSvgWrap"></div>` +
              `<div class="atlas-graph-foot">` +
                `<span id="atlasGraphHint"></span>` +
                `<span>${esc(ctx.deckName)}</span>` +
              `</div>` +
            `</section>` +
            `<aside class="pocket-card atlas-inspector" id="atlasInspector" aria-label="Selected character details"></aside>` +
          `</div>` +
          `<div class="explore-sr-only" id="atlasLive" aria-live="polite"></div>` +
        `</div>`;

      const searchInput = container.querySelector("#atlasSearchInput");
      const countPill = container.querySelector("#atlasCountPill");
      const headCount = container.querySelector("#atlasHeadCount");
      const chipsRow = container.querySelector("#atlasChipsRow");
      const svgWrap = container.querySelector("#atlasSvgWrap");
      const graphHint = container.querySelector("#atlasGraphHint");
      const inspector = container.querySelector("#atlasInspector");
      const liveRegion = container.querySelector("#atlasLive");
      const prevBtn = container.querySelector("#atlasPrevBtn");
      const nextBtn = container.querySelector("#atlasNextBtn");

      let chipsFadeRaf = 0;
      function updateChipsFade() {
        const maxScroll = chipsRow.scrollWidth - chipsRow.clientWidth;
        if (maxScroll <= 4) {
          chipsRow.dataset.fade = "none";
          return;
        }
        const atStart = chipsRow.scrollLeft <= 4;
        const atEnd = chipsRow.scrollLeft >= maxScroll - 4;
        if (atStart && atEnd) chipsRow.dataset.fade = "none";
        else if (atStart) chipsRow.dataset.fade = "right";
        else if (atEnd) chipsRow.dataset.fade = "left";
        else chipsRow.dataset.fade = "both";
      }

      function scheduleChipsFade() {
        if (chipsFadeRaf) cancelAnimationFrame(chipsFadeRaf);
        chipsFadeRaf = requestAnimationFrame(() => {
          chipsFadeRaf = 0;
          updateChipsFade();
        });
      }

      function getFilteredIndices() {
        const out = [];
        for (let i = 0; i < cards.length; i++) {
          if (matchesQuery(cards[i], ctx.kind, query, ctx.helpers)) out.push(i);
        }
        return out;
      }

      function renderChips(scrollActive) {
        const filtered = getFilteredIndices();
        const trimmed = query.trim();

        countPill.textContent = trimmed
          ? `${filtered.length} / ${cards.length} matches`
          : `${activeIdx + 1} / ${cards.length} cards`;

        if (headCount) {
          headCount.textContent = trimmed
            ? `${filtered.length} / ${cards.length} match`
            : `${activeIdx + 1} / ${cards.length}`;
        }

        if (!filtered.length) {
          chipsRow.innerHTML =
            `<div class="atlas-empty-search">` +
              `<span>No characters match “${esc(trimmed)}”.</span>` +
              `<button class="pill-btn ghost" type="button" data-action="clear-search">Clear search</button>` +
            `</div>`;
          scheduleChipsFade();
          return;
        }

        const cap = trimmed ? 80 : CHIP_CAP;
        let visible = filtered;
        let truncatedCount = 0;

        if (!showAllChips && filtered.length > cap) {
          const activePos = filtered.indexOf(activeIdx);
          let start = 0;
          if (activePos >= cap) {
            start = Math.max(0, Math.min(filtered.length - cap, activePos - Math.floor(cap / 2)));
          }
          visible = filtered.slice(start, start + cap);
          truncatedCount = filtered.length - visible.length;
        }

        const chipsHtml = visible.map(idx => {
          const c = cards[idx];
          const g = glyphOf(c, ctx.kind);
          const isCurrent = idx === activeIdx;
          const label = ctx.kind === "kana"
            ? `${g} (${c.hep}), #${c.no}`
            : `${g} (${c.mean}), #${c.no}`;
          return (
            `<button class="atlas-chip" type="button" data-chip-idx="${idx}"` +
            ` aria-pressed="${isCurrent ? "true" : "false"}" aria-label="${esc(label)}">` +
              `<span class="atlas-chip-glyph">${esc(g)}</span>` +
              `<span class="atlas-chip-no">#${c.no}</span>` +
            `</button>`
          );
        }).join("");

        const moreHtml = truncatedCount > 0
          ? `<button class="atlas-chip-more" type="button" data-action="show-all-chips">Show all ${filtered.length}</button>`
          : "";

        chipsRow.innerHTML = chipsHtml + moreHtml;

        if (scrollActive) {
          const activeChip = chipsRow.querySelector(`.atlas-chip[data-chip-idx="${activeIdx}"]`);
          if (activeChip) {
            const targetLeft = activeChip.offsetLeft - Math.max(0, (chipsRow.clientWidth - activeChip.offsetWidth) / 2);
            const maxScroll = Math.max(0, chipsRow.scrollWidth - chipsRow.clientWidth);
            chipsRow.scrollLeft = Math.max(0, Math.min(maxScroll, targetLeft));
          }
        }
        scheduleChipsFade();
      }

      function renderActiveCard(announce) {
        const card = cards[activeIdx];
        const g = glyphOf(card, ctx.kind);
        svgWrap.innerHTML = buildAtlasSvg(card, ctx, glyphToIdx);
        inspector.innerHTML = renderInspectorHtml(card, activeIdx, ctx);

        const rels = Array.isArray(card.rel) ? card.rel.slice(0, 2) : [];
        const inDeckRelCount = rels.filter(r => glyphToIdx.has(ctx.kind === "kana" ? r.c : r.k)).length;
        graphHint.textContent = inDeckRelCount > 0
          ? "Tap or press Enter on any glowing node to recenter the atlas."
          : (rels.length > 0
            ? "Dashed nodes belong to another deck or script; use the chips above to jump."
            : "Use the quick-jump chips above to inspect another character.");

        if (announce) {
          const desc = ctx.kind === "kana" ? card.hep : card.mean;
          liveRegion.textContent = `Atlas centered on ${g}, ${desc}, card #${card.no}.`;
        }
      }

      function selectCard(idx, opts = {}) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= cards.length) return;
        activeIdx = idx;
        renderActiveCard(Boolean(opts.announce));
        renderChips(true);
      }

      function stepCard(delta) {
        const filtered = getFilteredIndices();
        const pool = filtered.length ? filtered : cards.map((_, i) => i);
        const pos = pool.indexOf(activeIdx);
        const nextPos = pos < 0 ? 0 : (pos + delta + pool.length) % pool.length;
        selectCard(pool[nextPos], { announce: true });
      }

      searchInput.addEventListener("input", () => {
        query = searchInput.value;
        showAllChips = false;
        renderChips(false);
      });

      prevBtn.addEventListener("click", () => stepCard(-1));
      nextBtn.addEventListener("click", () => stepCard(1));
      chipsRow.addEventListener("scroll", scheduleChipsFade, { passive: true });
      window.addEventListener("resize", scheduleChipsFade);

      chipsRow.addEventListener("click", e => {
        const clearBtn = e.target.closest('[data-action="clear-search"]');
        if (clearBtn) {
          query = "";
          searchInput.value = "";
          showAllChips = false;
          renderChips(true);
          searchInput.focus();
          return;
        }
        const moreBtn = e.target.closest('[data-action="show-all-chips"]');
        if (moreBtn) {
          showAllChips = true;
          renderChips(false);
          return;
        }
        const chip = e.target.closest("[data-chip-idx]");
        if (!chip) return;
        selectCard(Number(chip.dataset.chipIdx), { announce: true });
      });

      function handleNodeActivate(target) {
        const node = target && target.closest("[data-jump-idx]");
        if (!node) return false;
        const nextIdx = Number(node.getAttribute("data-jump-idx"));
        if (Number.isInteger(nextIdx) && nextIdx >= 0 && nextIdx < cards.length) {
          selectCard(nextIdx, { announce: true });
          return true;
        }
        return false;
      }

      svgWrap.addEventListener("click", e => {
        handleNodeActivate(e.target);
      });

      svgWrap.addEventListener("keydown", e => {
        if (e.key !== "Enter" && e.key !== " ") return;
        if (handleNodeActivate(e.target)) {
          e.preventDefault();
        }
      });

      inspector.addEventListener("click", e => {
        const drillBtn = e.target.closest('[data-action="to-drill"]');
        if (drillBtn) {
          ctx.openMode("study", "drill", { cardIdx: activeIdx });
          return;
        }
        const spotBtn = e.target.closest('[data-action="to-spot"]');
        if (spotBtn) {
          ctx.openMode("test", "spot");
        }
      });

      renderActiveCard(false);
      renderChips(true);

      return function cleanup() {
        window.removeEventListener("resize", scheduleChipsFade);
        if (chipsFadeRaf) {
          cancelAnimationFrame(chipsFadeRaf);
          chipsFadeRaf = 0;
        }
      };
    },
    unmount() {},
  };

  /* ============ Mode 2: Study -> Lookalikes (似) ============ */
  function pairKey(a, b) {
    return a < b ? `${a}||${b}` : `${b}||${a}`;
  }

  function buildLookalikeGroups(ctx) {
    const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
    const kind = ctx.kind;
    const glyphToIdx = new Map();
    cards.forEach((c, i) => {
      const g = glyphOf(c, kind);
      if (g && !glyphToIdx.has(g)) glyphToIdx.set(g, i);
    });

    const candidates = [];
    cards.forEach((c, idx) => {
      const rawRels = Array.isArray(c.rel) ? c.rel : [];
      const rels = kind === "kana"
        ? rawRels.filter(r => r && (r.l === "似" || r.l === "漢"))
        : rawRels.filter(r => r && r.k);
      if (!rels.length) return;

      const hasInDeckS = kind === "kanji" && rels.some(r => glyphToIdx.has(r.k) && Boolean(r.s));
      const hasInDeck = rels.some(r => glyphToIdx.has(kind === "kana" ? r.c : r.k));
      const hasS = kind === "kanji" && rels.some(r => Boolean(r.s));
      candidates.push({
        idx,
        card: c,
        rels,
        priority: (hasInDeckS ? 0 : 4) + (hasInDeck ? 0 : 2) + (hasS ? 0 : 1),
      });
    });

    candidates.sort((a, b) => (a.priority - b.priority) || (a.card.no - b.card.no));

    const seenPairs = new Set();
    const groups = [];

    candidates.forEach(cand => {
      const anchorGlyph = glyphOf(cand.card, kind);
      const sortedRels = [...cand.rels].sort((a, b) => {
        const aIn = glyphToIdx.has(kind === "kana" ? a.c : a.k) ? 0 : 1;
        const bIn = glyphToIdx.has(kind === "kana" ? b.c : b.k) ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
        const aS = a.s ? 0 : 1;
        const bS = b.s ? 0 : 1;
        return aS - bS;
      });

      const picked = [];
      for (let i = 0; i < sortedRels.length; i++) {
        const r = sortedRels[i];
        const rg = kind === "kana" ? r.c : r.k;
        if (!rg || rg === anchorGlyph) continue;
        const key = pairKey(anchorGlyph, rg);
        if (seenPairs.has(key)) continue;
        picked.push(r);
        if (picked.length === 2) break;
      }

      if (!picked.length) return;
      picked.forEach(r => seenPairs.add(pairKey(anchorGlyph, kind === "kana" ? r.c : r.k)));

      const items = picked.map(r => {
        const rg = kind === "kana" ? r.c : r.k;
        const cardIdx = glyphToIdx.has(rg) ? glyphToIdx.get(rg) : -1;
        return {
          glyph: rg,
          rel: r,
          cardIdx,
          card: cardIdx >= 0 ? cards[cardIdx] : null,
        };
      });

      const inDeckCount = items.filter(it => it.cardIdx >= 0).length;
      const sharedSCount = items.filter(it => Boolean(it.rel.s)).length;

      groups.push({
        anchorIdx: cand.idx,
        anchorCard: cand.card,
        items,
        rank: (inDeckCount > 0 && sharedSCount > 0 ? 0 : 8) +
          (inDeckCount > 0 ? 0 : 4) +
          (items.length === 2 ? 0 : 2) +
          (sharedSCount > 0 ? 0 : 1),
      });
    });

    /* Keep rich multi-card / in-deck comparisons at the front so reduced residual pairs
       never appear back-to-back with the group that already showed their anchor. */
    groups.sort((a, b) => (a.rank - b.rank) || (a.anchorCard.no - b.anchorCard.no));
    return groups;
  }

  function renderInDeckCompareCard(card, cardIdx, opts, ctx) {
    const esc = ctx.helpers.escapeHtml;
    const kind = ctx.kind;
    const glyph = glyphOf(card, kind);
    const twoChar = glyph.length > 1;
    const rel = opts.rel || null;
    const sharedPhonetic = kind === "kanji" && rel && rel.s ? rel.s : (opts.anchorShared || "");

    const badges = [];
    if (opts.isAnchor) {
      badges.push(`<span class="badge-blue">Anchor · #${card.no}</span>`);
    } else {
      badges.push(`<span class="badge-emerald">In Deck · #${card.no}</span>`);
    }
    if (kind === "kana" && rel) {
      badges.push(`<span class="${rel.l === "漢" ? "badge-amber" : "badge-blue"}">${esc(kanaRelLabel(rel.l))}</span>`);
    }
    if (sharedPhonetic) {
      badges.push(
        `<span class="look-shared-pill"><span>Shared 音</span><span class="jp">${esc(sharedPhonetic)}</span></span>`
      );
    }

    let heroTitle = "";
    let heroSub = "";
    let metaRows = "";

    if (kind === "kanji") {
      heroTitle = card.mean || "";
      heroSub = `${card.strokes}-${card.radN}-${card.restN} · Radical ${card.rad}`;
      metaRows =
        `<div class="look-meta-row"><span class="look-meta-key">音読み</span><span class="look-meta-val">${esc(formatOn(card, ctx.helpers))}</span></div>` +
        `<div class="look-meta-row"><span class="look-meta-key">訓読み</span><span class="look-meta-val">${esc(formatKun(card, ctx.helpers))}</span></div>` +
        `<div class="look-meta-row"><span class="look-meta-key">Radical</span><span class="look-meta-val">${esc(card.rad)} (${card.strokes}画)</span></div>`;
    } else {
      heroTitle = (card.hep || "").toUpperCase();
      heroSub = [card.code, card.kun && `kunrei ${card.kun}`].filter(Boolean).join(" · ");
      const facts = Array.isArray(card.facts) ? card.facts.slice(0, 3) : [];
      metaRows = facts.map(([label, value, hint]) =>
        `<div class="look-meta-row">` +
          `<span class="look-meta-key">${esc(label)}</span>` +
          `<span class="look-meta-val">${esc(value)}${hint ? ` · ${esc(hint)}` : ""}</span>` +
        `</div>`
      ).join("");
    }

    const vocabs = Array.isArray(card.vocab) ? card.vocab.slice(0, 3) : [];
    const vocabHtml = vocabs.length
      ? `<div class="look-vocab">` +
          `<div class="look-vocab-head">Example Words</div>` +
          vocabs.map(v =>
            `<div class="look-vocab-row">` +
              `<span class="look-vocab-w">${esc(v.w)}</span>` +
              `<span class="look-vocab-r">${esc(v.r)}</span>` +
              `<span class="look-vocab-m">${esc(v.m)}</span>` +
            `</div>`
          ).join("") +
        `</div>`
      : "";

    return (
      `<article class="pocket-card look-card${opts.isAnchor ? " is-anchor" : ""}">` +
        `<div class="look-card-badges">${badges.join("")}</div>` +
        `<div class="look-hero">` +
          `<div class="look-glyph${twoChar ? " two" : ""}">${esc(glyph)}</div>` +
          `<div class="look-mean">${esc(heroTitle)}</div>` +
          (heroSub ? `<div class="look-subline">${esc(heroSub)}</div>` : "") +
        `</div>` +
        (metaRows ? `<div class="look-meta-list">${metaRows}</div>` : "") +
        vocabHtml +
        `<div class="look-card-foot">` +
          `<button class="look-atlas-link" type="button" data-open-atlas="${cardIdx}">Inspect in Atlas 繋</button>` +
        `</div>` +
      `</article>`
    );
  }

  function renderExternalCompareCard(item, ctx) {
    const esc = ctx.helpers.escapeHtml;
    const kind = ctx.kind;
    const r = item.rel;
    const glyph = item.glyph;
    const twoChar = glyph.length > 1;
    const badges = [];

    if (kind === "kanji") {
      const jlpt = findJlptDeckForNo(ctx.decks, r.no);
      badges.push(`<span class="badge-blue">#${r.no} · ${esc(jlpt ? `JLPT ${jlpt}` : "Other JLPT deck")}</span>`);
      if (r.s) {
        badges.push(
          `<span class="look-shared-pill"><span>Shared 音</span><span class="jp">${esc(r.s)}</span></span>`
        );
      }
    } else {
      const isHan = r.l === "漢";
      badges.push(`<span class="${isHan ? "badge-amber" : "badge-blue"}">${esc(kanaRelLabel(r.l))}</span>`);
      badges.push(`<span class="badge-emerald">${isHan ? "Kanji" : "Other deck"}</span>`);
    }

    const metaRows = kind === "kanji"
      ? `<div class="look-meta-row"><span class="look-meta-key">Deck Ref</span><span class="look-meta-val latin">#${r.no}${findJlptDeckForNo(ctx.decks, r.no) ? ` (JLPT ${esc(findJlptDeckForNo(ctx.decks, r.no))})` : " (Other JLPT deck)"}</span></div>` +
        `<div class="look-meta-row"><span class="look-meta-key">Gloss</span><span class="look-meta-val latin">${esc(r.g || "—")}</span></div>` +
        (r.s ? `<div class="look-meta-row"><span class="look-meta-key">Shared 音</span><span class="look-meta-val">${esc(r.s)}</span></div>` : "")
      : `<div class="look-meta-row"><span class="look-meta-key">Relation</span><span class="look-meta-val latin">${esc(kanaRelLabel(r.l))}</span></div>` +
        `<div class="look-meta-row"><span class="look-meta-key">${r.l === "漢" ? "Meaning" : "Reading"}</span><span class="look-meta-val latin">${esc(r.g || "—")}</span></div>`;

    const noteText = kind === "kanji"
      ? "Referenced from another JLPT level. Compare its shape and shared phonetic cue side by side."
      : (r.l === "漢"
        ? "A kanji that closely resembles this kana in silhouette — watch the stroke endings carefully."
        : "Lives in another kana set. Compare stroke balance and curve direction side by side.");

    return (
      `<article class="pocket-card look-card is-external">` +
        `<div class="look-card-badges">${badges.join("")}</div>` +
        `<div class="look-hero">` +
          `<div class="look-glyph${twoChar ? " two" : ""}">${esc(glyph)}</div>` +
          `<div class="look-mean">${esc(r.g || "")}</div>` +
          `<div class="look-subline">${kind === "kanji" ? "Cross-deck lookalike" : (r.l === "漢" ? "Kanji lookalike" : "Cross-deck kana")}</div>` +
        `</div>` +
        `<div class="look-meta-list">${metaRows}</div>` +
        `<p class="look-ext-note">${esc(noteText)}</p>` +
      `</article>`
    );
  }

  function prefersReducedMotion() {
    const rootMotion = document.documentElement.dataset.motion;
    if (rootMotion === "none") return true;
    if (rootMotion === "full") return false;
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function renderCompareStripHtml(group, sharedReadings, activeSlideIdx, ctx) {
    const esc = ctx.helpers.escapeHtml;
    const kind = ctx.kind;
    const entries = [
      {
        glyph: glyphOf(group.anchorCard, kind),
        shortLabel: kind === "kana"
          ? (group.anchorCard.hep || "").toUpperCase()
          : truncate(group.anchorCard.mean || "", 12),
        cue: kind === "kanji"
          ? `#${group.anchorCard.no}`
          : "Anchor",
        isAnchor: true,
        isExternal: false,
      },
    ];

    group.items.forEach(item => {
      if (item.card && item.cardIdx >= 0) {
        entries.push({
          glyph: glyphOf(item.card, kind),
          shortLabel: kind === "kana"
            ? (item.card.hep || "").toUpperCase()
            : truncate(item.card.mean || "", 12),
          cue: kind === "kanji"
            ? (item.rel && item.rel.s ? `音 ${truncate(item.rel.s, 6)}` : `#${item.card.no}`)
            : (item.rel && item.rel.l ? item.rel.l : "似"),
          isAnchor: false,
          isExternal: false,
        });
      } else {
        const r = item.rel || {};
        entries.push({
          glyph: item.glyph,
          shortLabel: truncate(r.g || "", 12),
          cue: kind === "kanji"
            ? (r.s ? `音 ${truncate(r.s, 6)}` : (r.no ? `#${r.no}` : "Ext"))
            : (r.l || "似"),
          isAnchor: false,
          isExternal: true,
        });
      }
    });

    const colCount = Math.min(3, entries.length);
    const sharedHead = sharedReadings.length
      ? `<div class="look-compare-head">` +
          `<span class="look-shared-pill"><span>Shared 音</span><span class="jp">${esc(sharedReadings.join("・"))}</span></span>` +
          `<span class="look-compare-hint">Tap glyph · Swipe cards</span>` +
        `</div>`
      : `<div class="look-compare-head">` +
          `<span class="look-compare-kicker">Side-by-Side Compare</span>` +
          `<span class="look-compare-hint">Tap glyph · Swipe cards</span>` +
        `</div>`;

    const itemsHtml = entries.map((entry, idx) => {
      const twoChar = entry.glyph.length > 1;
      const isSelected = idx === activeSlideIdx;
      const label = `${entry.glyph}, ${entry.shortLabel}, card ${idx + 1} of ${entries.length}`;
      return (
        `<button class="look-compare-item${entry.isExternal ? " is-external" : ""}" type="button"` +
        ` data-compare-idx="${idx}" aria-pressed="${isSelected ? "true" : "false"}" aria-label="${esc(label)}">` +
          `<span class="look-compare-cue">${esc(entry.cue)}</span>` +
          `<span class="look-compare-glyph${twoChar ? " two" : ""}">${esc(entry.glyph)}</span>` +
          `<span class="look-compare-sub">${esc(entry.shortLabel)}</span>` +
        `</button>`
      );
    }).join("");

    return `${sharedHead}<div class="look-compare-grid cols-${colCount}" role="group" aria-label="Confusable characters in this pair">${itemsHtml}</div>`;
  }

  let activeLookKeyHandler = null;

  window.StudyModes["lookalikes"] = {
    mount(container, ctx) {
      const esc = ctx.helpers.escapeHtml;
      const groups = buildLookalikeGroups(ctx);

      if (activeLookKeyHandler) {
        window.removeEventListener("keydown", activeLookKeyHandler);
        activeLookKeyHandler = null;
      }

      if (!groups.length) {
        const extraKataBtn = ctx.srsKind === "katakana"
          ? `<button class="pill-btn ghost" type="button" data-switch-deck="kata-all">Switch to カタカナ 全部</button>`
          : "";
        container.innerHTML =
          `<div class="explore-wide">` +
            `<section class="pocket-card empty-state" aria-live="polite">` +
              `<div class="empty-state-mark" aria-hidden="true">似</div>` +
              `<h2>No lookalike pairs in ${esc(ctx.deckName)}</h2>` +
              `<p>This specialized deck focuses on modified or small kana and has no 似 / 漢 lookalike cross-references. Jump straight into a full syllabary or JLPT Kanji deck to compare lookalikes side by side.</p>` +
              `<div class="empty-state-actions">` +
                `<button class="pill-btn primary" type="button" data-switch-deck="hira-all">Switch to ひらがな 全部</button>` +
                `<button class="pill-btn ghost" type="button" data-switch-deck="n5">Switch to 漢字 N5</button>` +
                extraKataBtn +
              `</div>` +
            `</section>` +
          `</div>`;

        container.addEventListener("click", e => {
          const btn = e.target.closest("[data-switch-deck]");
          if (!btn) return;
          const targetDeckId = btn.dataset.switchDeck;
          if (!targetDeckId) return;
          btn.disabled = true;
          ctx.openDeck(targetDeckId, { primary: "study", sub: "lookalikes" });
        });

        return () => {};
      }

      let order = groups.map((_, i) => i);
      let pos = 0;
      let activeSlideIdx = 0;
      let slideScrollRaf = 0;
      let lockTimer = 0;
      let scrollLocked = false;

      if (Number.isInteger(ctx.initialCardIdx) && ctx.initialCardIdx >= 0) {
        const match = groups.findIndex(g =>
          g.anchorIdx === ctx.initialCardIdx ||
          g.items.some(it => it.cardIdx === ctx.initialCardIdx)
        );
        if (match >= 0) pos = match;
      }

      container.innerHTML =
        `<div class="explore-wide look-shell">` +
          `<section class="glass-hud look-hud" aria-label="Lookalike pair controls">` +
            `<div class="look-hud-left">` +
              `<span class="look-title"><span class="look-title-mark" aria-hidden="true">似</span><span>Lookalikes Compare</span></span>` +
              `<span class="look-counter" id="lookCounter" aria-live="polite"></span>` +
            `</div>` +
            `<div class="look-controls">` +
              `<button class="pill-btn look-step-btn" type="button" id="lookPrevBtn" aria-label="Previous lookalike pair"><span aria-hidden="true">←</span><span class="look-btn-label"> Prev</span></button>` +
              `<button class="pill-btn ghost look-shuffle-btn" type="button" id="lookShuffleBtn">Shuffle</button>` +
              `<button class="pill-btn primary look-step-btn" type="button" id="lookNextBtn" aria-label="Next lookalike pair"><span class="look-btn-label">Next Pair </span><span aria-hidden="true">→</span></button>` +
            `</div>` +
          `</section>` +
          `<section class="pocket-card look-compare-strip" id="lookCompareStrip" aria-label="Side-by-side glyph comparison"></section>` +
          `<section class="look-grid" id="lookGrid" aria-label="Side-by-side character comparison"></section>` +
          `<section class="glass-hud look-cta-bar" aria-label="Switch to Spot-Test">` +
            `<div class="look-cta-copy">` +
              `<strong>Spotted the key differences?</strong>` +
              `<span>Test your recall with meanings hidden in Spot-Test mode.</span>` +
            `</div>` +
            `<button class="pill-btn primary" type="button" id="lookSpotBtn">Ready? Switch to Test → Spot-Test</button>` +
          `</section>` +
        `</div>`;

      const counterEl = container.querySelector("#lookCounter");
      const compareStripEl = container.querySelector("#lookCompareStrip");
      const gridEl = container.querySelector("#lookGrid");
      const prevBtn = container.querySelector("#lookPrevBtn");
      const shuffleBtn = container.querySelector("#lookShuffleBtn");
      const nextBtn = container.querySelector("#lookNextBtn");
      const spotBtn = container.querySelector("#lookSpotBtn");

      function setActiveSlide(idx) {
        const cardsInGrid = gridEl.querySelectorAll(".look-card");
        if (!cardsInGrid.length) return;
        const clamped = Math.max(0, Math.min(cardsInGrid.length - 1, idx));
        activeSlideIdx = clamped;

        const stripBtns = compareStripEl.querySelectorAll("[data-compare-idx]");
        stripBtns.forEach((btn, i) => {
          btn.setAttribute("aria-pressed", i === clamped ? "true" : "false");
        });
        cardsInGrid.forEach((cardEl, i) => {
          cardEl.classList.toggle("is-active-slide", i === clamped);
        });
      }

      function scrollToSlide(idx) {
        const cardsInGrid = gridEl.querySelectorAll(".look-card");
        const target = cardsInGrid[idx];
        if (!target) return;
        setActiveSlide(idx);

        const maxScroll = Math.max(0, gridEl.scrollWidth - gridEl.clientWidth);
        if (maxScroll <= 2) return;

        const targetLeft = Math.max(0, Math.min(maxScroll, target.offsetLeft - 4));
        if (lockTimer) clearTimeout(lockTimer);
        scrollLocked = true;
        gridEl.scrollTo({
          left: targetLeft,
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
        lockTimer = setTimeout(() => {
          scrollLocked = false;
          lockTimer = 0;
        }, prefersReducedMotion() ? 60 : 380);
      }

      function syncSlideFromScroll() {
        if (scrollLocked) return;
        const cardsInGrid = gridEl.querySelectorAll(".look-card");
        if (!cardsInGrid.length) return;
        const maxScroll = gridEl.scrollWidth - gridEl.clientWidth;
        if (maxScroll <= 2) return;

        if (gridEl.scrollLeft <= 6) {
          if (activeSlideIdx !== 0) setActiveSlide(0);
          return;
        }
        if (maxScroll - gridEl.scrollLeft <= 6) {
          const lastIdx = cardsInGrid.length - 1;
          if (activeSlideIdx !== lastIdx) setActiveSlide(lastIdx);
          return;
        }

        const viewCenter = gridEl.scrollLeft + gridEl.clientWidth / 2;
        let bestIdx = 0;
        let bestDist = Infinity;
        cardsInGrid.forEach((cardEl, i) => {
          const cardCenter = cardEl.offsetLeft + cardEl.offsetWidth / 2;
          const dist = Math.abs(cardCenter - viewCenter);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        });
        if (bestIdx !== activeSlideIdx) setActiveSlide(bestIdx);
      }

      function renderPair() {
        const group = groups[order[pos]];
        const colCount = Math.min(3, 1 + group.items.length);
        activeSlideIdx = 0;
        scrollLocked = false;
        if (lockTimer) {
          clearTimeout(lockTimer);
          lockTimer = 0;
        }

        counterEl.textContent = `Pair ${pos + 1} / ${order.length}`;
        gridEl.className = `look-grid cols-${colCount}`;

        const sharedReadings = [...new Set(group.items.map(it => it.rel.s).filter(Boolean))];
        const anchorShared = sharedReadings.length ? sharedReadings[0] : "";

        compareStripEl.innerHTML = renderCompareStripHtml(group, sharedReadings, 0, ctx);

        const htmlParts = [
          renderInDeckCompareCard(group.anchorCard, group.anchorIdx, {
            isAnchor: true,
            anchorShared,
          }, ctx),
        ];

        group.items.forEach(item => {
          if (item.card && item.cardIdx >= 0) {
            htmlParts.push(renderInDeckCompareCard(item.card, item.cardIdx, {
              isAnchor: false,
              rel: item.rel,
            }, ctx));
          } else {
            htmlParts.push(renderExternalCompareCard(item, ctx));
          }
        });

        gridEl.innerHTML = htmlParts.join("");
        gridEl.scrollLeft = 0;
        setActiveSlide(0);
      }

      function step(delta) {
        pos = (pos + delta + order.length) % order.length;
        renderPair();
      }

      prevBtn.addEventListener("click", () => step(-1));
      nextBtn.addEventListener("click", () => step(1));
      shuffleBtn.addEventListener("click", () => {
        const currentGroupIdx = order[pos];
        order = ctx.helpers.shuffle(order);
        if (order.length > 1 && order[0] === currentGroupIdx) {
          const tmp = order[0];
          order[0] = order[1];
          order[1] = tmp;
        }
        pos = 0;
        renderPair();
      });

      compareStripEl.addEventListener("click", e => {
        const btn = e.target.closest("[data-compare-idx]");
        if (!btn) return;
        const idx = Number(btn.dataset.compareIdx);
        if (Number.isInteger(idx)) {
          scrollToSlide(idx);
        }
      });

      gridEl.addEventListener("scroll", () => {
        if (slideScrollRaf) cancelAnimationFrame(slideScrollRaf);
        slideScrollRaf = requestAnimationFrame(() => {
          slideScrollRaf = 0;
          syncSlideFromScroll();
        });
      }, { passive: true });

      spotBtn.addEventListener("click", () => {
        ctx.openMode("test", "spot");
      });

      gridEl.addEventListener("click", e => {
        const btn = e.target.closest("[data-open-atlas]");
        if (!btn) return;
        const targetIdx = Number(btn.dataset.openAtlas);
        if (Number.isInteger(targetIdx)) {
          ctx.openMode("study", "atlas", { cardIdx: targetIdx });
        }
      });

      activeLookKeyHandler = e => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target && e.target.closest("input,textarea,select,[contenteditable],[role='tablist']")) return;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          step(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          step(1);
        }
      };
      window.addEventListener("keydown", activeLookKeyHandler);

      renderPair();

      return function cleanup() {
        if (activeLookKeyHandler) {
          window.removeEventListener("keydown", activeLookKeyHandler);
          activeLookKeyHandler = null;
        }
        if (slideScrollRaf) {
          cancelAnimationFrame(slideScrollRaf);
          slideScrollRaf = 0;
        }
        if (lockTimer) {
          clearTimeout(lockTimer);
          lockTimer = 0;
        }
      };
    },
    unmount() {
      if (activeLookKeyHandler) {
        window.removeEventListener("keydown", activeLookKeyHandler);
        activeLookKeyHandler = null;
      }
    },
  };
})();
