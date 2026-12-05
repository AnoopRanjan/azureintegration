/* Bottom-Right Dynamic ML/RAG/LLM + Invisible Web Search Proxy Bot */
window.AISBot = (() => {
  let localKbDocs = [];
  let isPinned = false;
  let hoverCooldownUntil = 0;

  function init(kbDocs) {
    localKbDocs = Array.isArray(kbDocs) ? kbDocs : [];
    const root = document.getElementById('rag-bot-root');
    const launcher = document.getElementById('bot-launcher');
    const minBtn = document.getElementById('bot-minimize-btn');
    const pinBtn = document.getElementById('bot-pin-btn');
    const settingsBtn = document.getElementById('bot-settings-btn');
    const settingsDrawer = document.getElementById('bot-settings-drawer');
    const providerSelect = document.getElementById('bot-llm-provider');
    const apiKeyRow = document.getElementById('bot-apikey-row');
    const downloadBtn = document.getElementById('bot-download-kb');
    const uploadInput = document.getElementById('bot-upload-kb');
    const form = document.getElementById('bot-form');
    const input = document.getElementById('bot-input');

    const openBot = () => {
      if (Date.now() < hoverCooldownUntil) return;
      root.classList.remove('minimized');
    };

    const closeBot = (cooldownMs = 700) => {
      hoverCooldownUntil = Date.now() + cooldownMs;
      root.classList.add('minimized');
    };

    // Opens on hover OR click; starts minimized on page load
    launcher.addEventListener('mouseenter', openBot);
    launcher.addEventListener('click', () => {
      hoverCooldownUntil = 0;
      openBot();
      setTimeout(() => input.focus(), 80);
    });

    minBtn.addEventListener('click', () => closeBot(900));
    pinBtn.addEventListener('click', () => {
      isPinned = !isPinned;
      pinBtn.classList.toggle('active', isPinned);
      pinBtn.title = isPinned ? 'Pinned open' : 'Pin open';
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !root.classList.contains('minimized') && !isPinned) {
        closeBot(500);
      }
    });

    settingsBtn.addEventListener('click', () => {
      settingsDrawer.classList.toggle('hidden');
    });

    providerSelect.addEventListener('change', () => {
      apiKeyRow.style.display = providerSelect.value === 'built-in' ? 'none' : 'flex';
    });

    downloadBtn.addEventListener('click', () => {
      window.location.href = '/api/kb/download';
    });

    uploadInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const docs = Array.isArray(parsed) ? parsed : (parsed.documents || []);
        if (docs.length) {
          localKbDocs = docs;
          appendMessage('assistant', `Loaded <strong>${docs.length}</strong> records from <code>${escapeHtml(file.name)}</code> into client RAG memory.`, ['JSON DB Updated']);
        }
      } catch (err) {
        appendMessage('assistant', `Failed to parse uploaded JSON DB: ${escapeHtml(err.message)}`, ['Error']);
      }
    });

    document.querySelectorAll('.quick-q').forEach(btn => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-q');
        input.value = q;
        submitQuery(q);
      });
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      input.value = '';
      submitQuery(q);
    });
  }

  function setLocalDocs(docs) {
    if (Array.isArray(docs) && docs.length) localKbDocs = docs;
  }

  function tokenize(str) {
    return (str || '').toLowerCase().replace(/[^a-z0-9_.\- ]+/g, ' ').split(/\s+/).filter(w => w.length > 1);
  }

  function clientRagFallback(query, topK = 3) {
    const qTokens = tokenize(query);
    if (!qTokens.length || !localKbDocs.length) return [];
    const scored = localKbDocs.map(doc => {
      const hay = `${doc.title || ''} ${doc.section || ''} ${(doc.tags || []).join(' ')} ${doc.scenario || ''} ${doc.content || ''}`.toLowerCase();
      let hits = 0;
      qTokens.forEach(t => {
        if (hay.includes(t)) hits += (doc.title || '').toLowerCase().includes(t) ? 2.2 : 1.0;
      });
      const score = hits / Math.max(2.5, Math.sqrt(qTokens.length * 4));
      return { doc, score: Math.min(0.99, score) };
    }).filter(x => x.score > 0.15).sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  async function submitQuery(query) {
    appendMessage('user', escapeHtml(query));
    const thinkingId = appendMessage('assistant', '<em>Running TF-IDF RAG over JSON DB &amp; checking invisible search proxy if needed...</em>', ['Thinking...']);

    const provider = document.getElementById('bot-llm-provider').value;
    const apiKey = document.getElementById('bot-api-key').value.trim();
    const allowWebProxy = document.getElementById('bot-web-proxy').checked;

    try {
      const resp = await fetch('/api/bot/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, provider, api_key: apiKey, allow_web_proxy: allowWebProxy })
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      replaceMessage(thinkingId, formatBotResponse(data));
    } catch (_) {
      const hits = clientRagFallback(query, 3);
      if (hits.length) {
        const best = hits[0].doc;
        replaceMessage(thinkingId, {
          html: `<strong>${escapeHtml(best.title)}</strong><br/>${escapeHtml(best.content || best.answer || '')}`,
          badges: [`Local JSON DB RAG · ${Math.round(hits[0].score * 100)}%`],
          citations: hits.map(h => ({ id: h.doc.id, title: h.doc.title, section: h.doc.section }))
        });
      } else {
        replaceMessage(thinkingId, {
          html: 'No local match found and backend proxy unavailable.',
          badges: ['Offline Fallback']
        });
      }
    }
  }

  function formatBotResponse(data) {
    const badges = [];
    if (data.mode === 'rag_json_db') badges.push(`JSON DB RAG · ${Math.round((data.confidence || 0) * 100)}%`);
    if (data.mode === 'web_proxy_rag') badges.push('Invisible Web Search Proxy');
    if (data.mode === 'hybrid_rag_web') badges.push(`JSON DB (${Math.round((data.confidence || 0) * 100)}%) + Web Proxy`);
    if (data.llm_used && data.llm_used !== 'built-in') badges.push(`LLM: ${data.llm_used}`);
    else badges.push('Smart RAG Synthesizer');

    let html = (data.answer || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br/>');

    if (data.web_results && data.web_results.length) {
      html += '<div style="margin-top:8px;font-size:0.75rem;color:#fbbf24;"><strong>Proxy Web Snippets:</strong><ul style="padding-left:16px;margin:4px 0;">';
      data.web_results.forEach(w => {
        html += `<li><a href="${escapeAttr(w.url)}" target="_blank" rel="noopener" style="color:#38bdf8;">${escapeHtml(w.title)}</a> — ${escapeHtml(w.snippet || '')}</li>`;
      });
      html += '</ul></div>';
    }

    return { html, badges, citations: data.citations || [] };
  }

  function appendMessage(role, html, badges = []) {
    const container = document.getElementById('bot-messages');
    const id = 'msg-' + Math.random().toString(36).slice(2, 9);
    const div = document.createElement('div');
    div.className = `bot-msg ${role}`;
    div.id = id;
    div.innerHTML = buildMsgInner({ html, badges });
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
    return id;
  }

  function replaceMessage(id, payload) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = buildMsgInner(payload);
    bindCitationClicks(el);
    const container = document.getElementById('bot-messages');
    container.scrollTop = container.scrollHeight;
  }

  function buildMsgInner({ html, badges = [], citations = [] }) {
    const meta = badges.length
      ? `<div class="msg-meta">${badges.map(b => {
          const cls = b.includes('Proxy') ? 'badge-proxy' : b.includes('LLM:') ? 'badge-llm' : 'badge-rag';
          return `<span class="${cls}">${escapeHtml(b)}</span>`;
        }).join('')}</div>`
      : '';
    const cites = citations.length
      ? `<div class="bot-citations">${citations.map(c => `<button class="cite-pill" data-cite-id="${escapeAttr(c.id || '')}" data-cite-sec="${escapeAttr(c.section || '')}">📎 ${escapeHtml(c.id || c.title)}</button>`).join('')}</div>`
      : '';
    return `${meta}<div>${html}</div>${cites}`;
  }

  function bindCitationClicks(el) {
    el.querySelectorAll('.cite-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-cite-id');
        if (window.jumpToScenarioOrSection) window.jumpToScenarioOrSection(cid, btn.getAttribute('data-cite-sec'));
      });
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;');
  }

  return { init, setLocalDocs };
})();
