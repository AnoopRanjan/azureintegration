/* Main Application Controller */
(() => {
  const state = {
    modules: null,
    questions: [],
    readmeRaw: '',
    activeTab: 'roadmap',
    activeTrack: 'fresher',
    activeSection: 'logic-apps',
    activeDiagram: 'decision-flowchart',
    qSection: 'all',
    qExp: 'all',
    qSearch: '',
    quizMode: false,
    bookmarksOnly: false,
    mastered: new Set(JSON.parse(localStorage.getItem('ais_mastered') || '[]')),
    bookmarks: new Set(JSON.parse(localStorage.getItem('ais_bookmarks') || '[]')),
    activeVideoKey: null
  };

  let hasBooted = false;
  async function bootApp() {
    if (hasBooted) return;
    hasBooted = true;
    initTheme();
    bindNavTabs();
    bindScenarioControls();
    bindDiagramControls();
    bindVideoSearch();

    try {
      const resp = await fetch('/api/bootstrap');
      if (!resp.ok) throw new Error(`Bootstrap HTTP ${resp.status}`);
      const data = await resp.json();
      state.modules = data.modules;
      state.questions = data.questions || [];
      state.readmeRaw = data.readme || '';

      renderTrackSwitcher();
      renderRoadmapPills();
      renderRoadmapDetail();
      renderDiagrams();
      renderPlaylist();
      renderQuestions();
      renderSummary(state.readmeRaw);
      updateCounters();

      if (window.AISBot) {
        window.AISBot.init(data.kb_docs || []);
      }

      // Preload first full-course video when app boots
      const firstFull = state.modules.fullCourses?.[0] || state.modules.sections[0]?.youtubeQueries?.[0];
      if (firstFull) {
        const keySec = state.modules.fullCourses?.[0] ? 'full' : state.modules.sections[0].id;
        loadVideoItem(keySec, 0, firstFull, false);
      }
    } catch (err) {
      document.getElementById('roadmap-detail').innerHTML =
        `<div class="card"><h3>Failed to load application data</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function initTheme() {
    const saved = localStorage.getItem('ais_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
    const btn = document.getElementById('theme-toggle');
    btn.textContent = saved === 'dark' ? '☀️' : '🌙';
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('ais_theme', next);
      btn.textContent = next === 'dark' ? '☀️' : '🌙';
    });
  }

  function bindNavTabs() {
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.nav-tab').forEach(b => {
      const active = b.getAttribute('data-tab') === tabId;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach(p => {
      p.classList.toggle('active', p.id === `tab-${tabId}`);
    });
  }

  function renderTrackSwitcher() {
    const el = document.getElementById('track-switcher');
    el.innerHTML = state.modules.tracks.map(t => `
      <button class="track-card ${state.activeTrack === t.id ? 'active' : ''}" data-track="${t.id}">
        <div class="track-head">
          <span>${escapeHtml(t.label)}</span>
          <span class="track-badge">${escapeHtml(t.badge)}</span>
        </div>
        <p>${escapeHtml(t.description)}</p>
      </button>
    `).join('');
    el.querySelectorAll('.track-card').forEach(card => {
      card.addEventListener('click', () => {
        state.activeTrack = card.getAttribute('data-track');
        renderTrackSwitcher();
        renderRoadmapDetail();
      });
    });
  }

  function renderRoadmapPills() {
    const el = document.getElementById('roadmap-section-pills');
    el.innerHTML = state.modules.sections.map(s => `
      <button class="sec-pill ${state.activeSection === s.id ? 'active' : ''}" data-sec="${s.id}">
        <span class="sec-dot" style="background:${s.color}"></span>
        ${escapeHtml(s.name)}
      </button>
    `).join('');
    el.querySelectorAll('.sec-pill').forEach(p => {
      p.addEventListener('click', () => {
        state.activeSection = p.getAttribute('data-sec');
        renderRoadmapPills();
        renderRoadmapDetail();
      });
    });
  }

  function renderRoadmapDetail() {
    const sec = state.modules.sections.find(s => s.id === state.activeSection) || state.modules.sections[0];
    const container = document.getElementById('roadmap-detail');
    const track = state.activeTrack;

    const skuRows = sec.cheatsheet.skuComparison || [];
    const cols = skuRows.length ? Object.keys(skuRows[0]) : [];
    const skuTableHtml = skuRows.length ? `
      <table class="data-table">
        <thead><tr>${cols.map(c => `<th>${escapeHtml(c.toUpperCase())}</th>`).join('')}</tr></thead>
        <tbody>${skuRows.map(r => `<tr>${cols.map(c => `<td>${escapeHtml(r[c])}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    ` : '';

    const secQuestions = state.questions.filter(q => q.section === sec.id);
    const trackSampleQs = track === 'fresher'
      ? secQuestions.filter(q => q.experience_band === '2-5 yrs').slice(0, 3)
      : track === 'experienced'
        ? secQuestions.filter(q => q.experience_band === '6-10 yrs').slice(0, 3)
        : secQuestions.filter(q => q.experience_band === '11-15 yrs' || q.experience_band === '16-20 yrs').slice(0, 3);

    container.innerHTML = `
      <div class="roadmap-grid">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div>
              <h2 style="margin:0 0 4px;color:${sec.color}">${escapeHtml(sec.name)}</h2>
              <p class="muted" style="margin:0 0 14px;">${escapeHtml(sec.tagline)}</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a href="${sec.officialDocs}" target="_blank" rel="noopener" class="btn-outline">Microsoft Learn ↗</a>
              <button class="btn-primary" id="btn-watch-sec-video">▶ Watch Official Videos</button>
            </div>
          </div>

          <div class="mental-box">
            <strong>First-Principles Mental Model:</strong> ${escapeHtml(sec.fresherGuide.mentalModel)}
          </div>

          <h3>Core Architecture &amp; Building Blocks</h3>
          <ul class="gold-list">
            ${sec.fresherGuide.coreConcepts.map(c => `<li>${escapeHtml(c)}</li>`).join('')}
          </ul>

          <h3>SKU &amp; Hosting Tier Cheatsheet</h3>
          ${skuTableHtml}

          <h3>Starter Reference Snippet</h3>
          <pre class="code-block"><code>${escapeHtml(sec.fresherGuide.starterExample)}</code></pre>
        </div>

        <div style="display:flex;flex-direction:column;gap:20px;">
          <div class="card">
            <h3>🏆 Interview Gold (${track === 'fresher' ? 'Foundation Focus' : track === 'experienced' ? 'Production Focus' : 'Enterprise Architect Focus'})</h3>
            <ul class="gold-list">
              ${sec.cheatsheet.interviewGold.map(g => `<li>${escapeHtml(g)}</li>`).join('')}
            </ul>
            <h3>📏 Limits &amp; Numbers to Memorize</h3>
            <ul class="limit-list">
              ${sec.cheatsheet.limitsToRemember.map(l => `<li>${escapeHtml(l)}</li>`).join('')}
            </ul>
          </div>

          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <h3 style="margin:0;">🎯 Sample ${escapeHtml(sec.shortName)} Scenarios</h3>
              <button class="btn-outline" id="btn-open-all-sec-qs">View All 50 →</button>
            </div>
            <p class="muted-sm" style="margin:6px 0 12px;">Matched to your selected track (${escapeHtml(track)}):</p>
            <div style="display:flex;flex-direction:column;gap:10px;">
              ${trackSampleQs.map(q => `
                <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:10px;padding:12px;">
                  <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:4px;">
                    <span class="q-id">${q.id}</span>
                    <span class="q-exp">${q.experience_band}</span>
                  </div>
                  <strong style="font-size:0.88rem;">${escapeHtml(q.title)}</strong>
                  <p style="margin:4px 0 0;font-size:0.8rem;color:var(--text-secondary);">${escapeHtml(q.scenario)}</p>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-watch-sec-video').addEventListener('click', () => {
      switchTab('videos');
      if (sec.youtubeQueries?.[0]) loadVideoItem(sec.id, 0, sec.youtubeQueries[0], true);
    });

    document.getElementById('btn-open-all-sec-qs').addEventListener('click', () => {
      state.qSection = sec.id;
      syncQuestionFilterUI();
      renderQuestions();
      switchTab('scenarios');
    });
  }

  /* Diagrams */
  function bindDiagramControls() {
    document.querySelectorAll('.diag-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeDiagram = btn.getAttribute('data-diag');
        document.querySelectorAll('.diag-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderDiagrams();
      });
    });
  }

  function renderDiagrams() {
    if (!window.AISDiagrams) return;
    const map = window.AISDiagrams.getDiagrams();
    const canvas = document.getElementById('diagram-canvas');
    const inspector = document.getElementById('diagram-inspector');
    canvas.innerHTML = map[state.activeDiagram] || '';
    window.AISDiagrams.bindInspector(canvas, inspector);
  }

  /* Official Full-Course YouTube Theater */
  function renderPlaylist() {
    const playlistEl = document.getElementById('video-playlist');
    const fullGroupHtml = (state.modules.fullCourses || []).length ? `
      <div>
        <div class="playlist-group-title">🎓 Complete Multi-Hour Courses &amp; Official Playlists</div>
        ${state.modules.fullCourses.map((vq, idx) => `
          <button class="playlist-item" data-vid-key="full-${idx}" data-sec="full" data-idx="${idx}">
            <span class="playlist-item-title">🎓 ${escapeHtml(vq.title)}</span>
            <span class="playlist-item-sub">${escapeHtml(vq.level)} • ${escapeHtml(vq.durationHint)}</span>
          </button>
        `).join('')}
      </div>
    ` : '';

    const sectionsHtml = state.modules.sections.map(sec => `
      <div>
        <div class="playlist-group-title">${escapeHtml(sec.name)}</div>
        ${sec.youtubeQueries.map((vq, idx) => `
          <button class="playlist-item" data-vid-key="${sec.id}-${idx}" data-sec="${sec.id}" data-idx="${idx}">
            <span class="playlist-item-title">▶ ${escapeHtml(vq.title)}</span>
            <span class="playlist-item-sub">${escapeHtml(vq.level)} • ${escapeHtml(vq.durationHint)}</span>
          </button>
        `).join('')}
      </div>
    `).join('');

    playlistEl.innerHTML = fullGroupHtml + sectionsHtml;

    playlistEl.querySelectorAll('.playlist-item').forEach(item => {
      item.addEventListener('click', () => {
        const secId = item.getAttribute('data-sec');
        const idx = parseInt(item.getAttribute('data-idx'), 10);
        if (secId === 'full' && state.modules.fullCourses?.[idx]) {
          loadVideoItem('full', idx, state.modules.fullCourses[idx], true);
          return;
        }
        const sec = state.modules.sections.find(s => s.id === secId);
        if (sec?.youtubeQueries[idx]) {
          loadVideoItem(secId, idx, sec.youtubeQueries[idx], true);
        }
      });
    });
  }

  function bindVideoSearch() {
    const input = document.getElementById('yt-custom-query');
    const btn = document.getElementById('yt-search-btn');
    const plToggle = document.getElementById('yt-playlist-mode');
    const run = () => {
      const q = input.value.trim();
      if (!q) return;
      const preferPlaylist = Boolean(plToggle && plToggle.checked);
      loadVideoItem('custom', 0, {
        title: `Full Course Search: ${q}`,
        query: `${q} full course OR deep dive Microsoft Azure`,
        level: preferPlaylist ? 'Official Playlist' : 'Full Course (20m+)',
        durationHint: 'YouTube',
        minMinutes: 20,
        preferPlaylist
      }, true);
    };
    btn.addEventListener('click', run);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  }

  async function loadVideoItem(secId, idx, vq, autoplay) {
    const key = `${secId}-${idx}`;
    state.activeVideoKey = key;
    document.querySelectorAll('.playlist-item').forEach(el => {
      el.classList.toggle('active', el.getAttribute('data-vid-key') === key);
    });

    const wrap = document.getElementById('player-frame-wrap');
    const titleEl = document.getElementById('active-video-title');
    const descEl = document.getElementById('active-video-desc');
    const extEl = document.getElementById('active-video-ext');

    titleEl.textContent = vq.title;
    descEl.textContent = 'Resolving full-course official YouTube stream (>20m / full playlist) via Python backend...';
    wrap.innerHTML = `<div class="player-placeholder">Resolving full-course official video...</div>`;

    try {
      const params = new URLSearchParams({
        q: vq.query,
        min_minutes: String(vq.minMinutes || 20),
        prefer_playlist: vq.preferPlaylist ? 'true' : 'false'
      });
      if (vq.videoId) params.set('video_id', vq.videoId);
      const resp = await fetch(`/api/youtube/resolve?${params.toString()}`);
      const data = await resp.json();

      if (data.playlist_id) {
        const ap = autoplay ? '&autoplay=1' : '';
        const embedUrl = `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(data.playlist_id)}&rel=0&modestbranding=1${ap}`;
        wrap.innerHTML = `<iframe src="${embedUrl}" title="${escapeHtml(data.title || vq.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
        titleEl.textContent = data.title || vq.title;
        descEl.textContent = `${data.author || 'Microsoft Official'} • ${data.duration || 'Full Playlist'} • ${data.source}`;
        extEl.href = data.watch_url || `https://www.youtube.com/playlist?list=${data.playlist_id}`;
      } else if (data.video_id) {
        const ap = autoplay ? '&autoplay=1' : '';
        const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(data.video_id)}?rel=0&modestbranding=1${ap}`;
        wrap.innerHTML = `<iframe src="${embedUrl}" title="${escapeHtml(data.title || vq.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
        titleEl.textContent = data.title || vq.title;
        const durBadge = data.duration ? ` • ⏱ ${data.duration}` : '';
        descEl.textContent = `${data.author || 'Microsoft Azure Official'}${durBadge} • Verified (${data.source})`;
        extEl.href = data.watch_url || `https://www.youtube.com/watch?v=${data.video_id}`;
      } else {
        const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(vq.query)}&sp=EgIYAg%253D%253D`;
        wrap.innerHTML = `
          <div class="player-placeholder">
            <p><strong>Full-Course YouTube Search Ready:</strong> ${escapeHtml(vq.title)}</p>
            <p class="muted-sm">Live YouTube video resolution was offline or filtered in this environment. Click below to open full-length (>20 min) official courses directly on YouTube.</p>
            <a href="${searchUrl}" target="_blank" rel="noopener" class="btn-primary">Watch Full Course "${escapeHtml(vq.title)}" on YouTube ↗</a>
          </div>`;
        descEl.textContent = data.message || 'Fallback link ready.';
        extEl.href = searchUrl;
      }
    } catch (err) {
      wrap.innerHTML = `<div class="player-placeholder">Could not contact video resolver: ${escapeHtml(err.message)}</div>`;
    }
  }

  /* 300 Scenario Questions */
  function bindScenarioControls() {
    document.getElementById('q-section-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.qSection = btn.getAttribute('data-sec');
      syncQuestionFilterUI();
      renderQuestions();
    });

    document.getElementById('q-exp-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.qExp = btn.getAttribute('data-exp');
      syncQuestionFilterUI();
      renderQuestions();
    });

    document.getElementById('q-search').addEventListener('input', (e) => {
      state.qSearch = e.target.value.trim().toLowerCase();
      renderQuestions();
    });

    const quizBtn = document.getElementById('quiz-mode-btn');
    quizBtn.addEventListener('click', () => {
      state.quizMode = !state.quizMode;
      quizBtn.classList.toggle('active', state.quizMode);
      quizBtn.textContent = state.quizMode ? '📖 Study Mode (Show All)' : '🧪 Quiz Mode (Hide Answers)';
      renderQuestions();
    });

    const bmBtn = document.getElementById('bookmark-filter-btn');
    bmBtn.addEventListener('click', () => {
      state.bookmarksOnly = !state.bookmarksOnly;
      bmBtn.classList.toggle('active', state.bookmarksOnly);
      renderQuestions();
    });
  }

  function syncQuestionFilterUI() {
    document.querySelectorAll('#q-section-filters .chip').forEach(b => b.classList.toggle('active', b.getAttribute('data-sec') === state.qSection));
    document.querySelectorAll('#q-exp-filters .chip').forEach(b => b.classList.toggle('active', b.getAttribute('data-exp') === state.qExp));
  }

  function renderQuestions() {
    const filtered = state.questions.filter(q => {
      if (state.qSection !== 'all' && q.section !== state.qSection) return false;
      if (state.qExp !== 'all' && q.experience_band !== state.qExp) return false;
      if (state.bookmarksOnly && !state.bookmarks.has(q.id)) return false;
      if (state.qSearch) {
        const hay = `${q.id} ${q.title} ${q.scenario} ${q.answer} ${(q.key_concepts || []).join(' ')}`.toLowerCase();
        if (!hay.includes(state.qSearch)) return false;
      }
      return true;
    });

    document.getElementById('q-results-summary').textContent = `Showing ${filtered.length} of ${state.questions.length} scenario-based questions`;

    const listEl = document.getElementById('questions-list');
    listEl.innerHTML = filtered.map(q => {
      const isMastered = state.mastered.has(q.id);
      const isBookmarked = state.bookmarks.has(q.id);
      return `
        <article class="q-card ${isMastered ? 'mastered' : ''}" id="q-${q.id}">
          <div class="q-card-top">
            <div class="q-badges">
              <span class="q-id">${q.id}</span>
              <span class="q-exp">${escapeHtml(q.experience_band)}</span>
              <span class="q-diff">${escapeHtml(q.difficulty)}</span>
            </div>
            <button class="btn-icon bm-btn" data-id="${q.id}" title="Bookmark">${isBookmarked ? '⭐' : '☆'}</button>
          </div>
          <h3 class="q-title">${escapeHtml(q.title)}</h3>
          <p class="q-scenario">${escapeHtml(q.scenario)}</p>
          <div class="q-tags">${(q.key_concepts || []).map(k => `<span class="q-tag">${escapeHtml(k)}</span>`).join('')}</div>

          <div class="q-answer-box ${state.quizMode ? 'hidden' : ''}">
            <strong>Winning Interview Answer:</strong> ${escapeHtml(q.answer)}
            <div class="q-probe"><strong>Follow-up Probe:</strong> ${escapeHtml(q.follow_up_probe)}</div>
            <div class="q-anti"><strong>Anti-Pattern to Avoid:</strong> ${escapeHtml(q.anti_pattern)}</div>
          </div>

          <div class="q-actions">
            ${state.quizMode ? `<button class="btn-outline reveal-btn">👁 Reveal Answer</button>` : '<span></span>'}
            <button class="btn-outline master-btn ${isMastered ? 'active' : ''}" data-id="${q.id}">
              ${isMastered ? '✅ Mastered' : 'Mark Mastered'}
            </button>
          </div>
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('.reveal-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const box = btn.closest('.q-card').querySelector('.q-answer-box');
        box.classList.toggle('hidden');
        btn.textContent = box.classList.contains('hidden') ? '👁 Reveal Answer' : '🙈 Hide Answer';
      });
    });

    listEl.querySelectorAll('.master-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (state.mastered.has(id)) state.mastered.delete(id); else state.mastered.add(id);
        localStorage.setItem('ais_mastered', JSON.stringify([...state.mastered]));
        updateCounters();
        renderQuestions();
      });
    });

    listEl.querySelectorAll('.bm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (state.bookmarks.has(id)) state.bookmarks.delete(id); else state.bookmarks.add(id);
        localStorage.setItem('ais_bookmarks', JSON.stringify([...state.bookmarks]));
        updateCounters();
        renderQuestions();
      });
    });
  }

  function updateCounters() {
    document.getElementById('mastery-count').textContent = `${state.mastered.size} / ${state.questions.length || 300}`;
    document.getElementById('bookmark-filter-btn').textContent = `⭐ Bookmarked (${state.bookmarks.size})`;
  }

  /* Summary (README.md) Renderer */
  function renderSummary(markdown) {
    const bodyEl = document.getElementById('readme-body');
    const tocList = document.getElementById('readme-toc-list');
    const { html, toc } = markdownToHtml(markdown);
    bodyEl.innerHTML = html;
    tocList.innerHTML = toc.map(item => `
      <li style="padding-left:${item.level === 3 ? '12px' : '0'}">
        <a href="#${item.slug}">${escapeHtml(item.text)}</a>
      </li>
    `).join('');

    document.getElementById('readme-search').addEventListener('input', (e) => {
      const term = e.target.value.trim().toLowerCase();
      if (!term) {
        bodyEl.innerHTML = html;
        return;
      }
      const lines = markdown.split('\n');
      const matchedBlocks = [];
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(term)) {
          matchedBlocks.push(lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 3)).join('\n'));
        }
      }
      bodyEl.innerHTML = matchedBlocks.length
        ? markdownToHtml(`## Search Matches for "${term}" (${matchedBlocks.length})\n\n` + matchedBlocks.join('\n\n---\n\n')).html
        : `<p class="muted">No sections matched "${escapeHtml(term)}".</p>`;
    });
  }

  function markdownToHtml(md) {
    const toc = [];
    const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
    let out = [];
    let inCode = false, codeLines = [];
    let inTable = false, tableRows = [];
    let listOpen = false;

    const flushList = () => { if (listOpen) { out.push('</ul>'); listOpen = false; } };
    const flushTable = () => {
      if (!inTable) return;
      const valid = tableRows.filter(r => !/^\s*\|?[\s:-]+\|/.test(r));
      if (valid.length) {
        const parseRow = r => r.replace(/^\||\|$/g, '').split('|').map(c => inlineFmt(c.trim()));
        const head = parseRow(valid[0]);
        const body = valid.slice(1).map(parseRow);
        out.push(`<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map(b => `<tr>${b.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      }
      tableRows = [];
      inTable = false;
    };

    for (const raw of lines) {
      if (raw.trim().startsWith('```')) {
        flushList(); flushTable();
        if (!inCode) { inCode = true; codeLines = []; }
        else { out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`); inCode = false; }
        continue;
      }
      if (inCode) { codeLines.push(raw); continue; }

      if (/^\|.*\|/.test(raw.trim())) {
        flushList();
        inTable = true;
        tableRows.push(raw.trim());
        continue;
      } else if (inTable) {
        flushTable();
      }

      const hMatch = raw.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        flushList();
        const lvl = hMatch[1].length;
        const txt = hMatch[2].trim();
        const slug = txt.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (lvl >= 2) toc.push({ level: lvl, text: txt, slug });
        out.push(`<h${lvl} id="${slug}">${inlineFmt(txt)}</h${lvl}>`);
        continue;
      }

      if (/^---+$/.test(raw.trim())) { flushList(); out.push('<hr/>'); continue; }
      if (raw.startsWith('> ')) { flushList(); out.push(`<blockquote>${inlineFmt(raw.slice(2))}</blockquote>`); continue; }

      const liMatch = raw.match(/^\s*[-*]\s+(.+)$/) || raw.match(/^\s*\d+\.\s+(.+)$/);
      if (liMatch) {
        if (!listOpen) { out.push('<ul>'); listOpen = true; }
        out.push(`<li>${inlineFmt(liMatch[1])}</li>`);
        continue;
      }

      flushList();
      if (raw.trim()) out.push(`<p>${inlineFmt(raw)}</p>`);
    }
    flushList(); flushTable();
    return { html: out.join('\n'), toc };
  }

  function inlineFmt(s) {
    return escapeHtml(s)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--accent-bright)">$1</a>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  window.jumpToScenarioOrSection = (id, section) => {
    if (id && state.questions.some(q => q.id === id)) {
      state.qSection = 'all';
      state.qExp = 'all';
      state.qSearch = '';
      document.getElementById('q-search').value = '';
      syncQuestionFilterUI();
      renderQuestions();
      switchTab('scenarios');
      setTimeout(() => {
        const el = document.getElementById(`q-${id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    } else if (section && state.modules?.sections.some(s => s.id === section)) {
      state.activeSection = section;
      renderRoadmapPills();
      renderRoadmapDetail();
      switchTab('roadmap');
    }
  };

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  document.addEventListener('DOMContentLoaded', bootApp);
})();
