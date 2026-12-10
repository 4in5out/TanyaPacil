(() => {
  const customAssets = window.TANYAPACIL_ASSETS || {};
  const audio = new window.PakChillAudio(customAssets);

  // DOM elements
  const mascotWrapper = document.getElementById('mascotWrapper');
  const mascotCustomImg = document.getElementById('mascotCustomImg');
  const dialogueScroll = document.getElementById('vnDialogueScroll');
  const dialogueContent = document.getElementById('vnDialogueContent');
  const citationsEl = document.getElementById('vnCitations');
  const vnBox = document.getElementById('vnBox');
  const vnDialogueDock = document.querySelector('.vn-dialogue-dock');
  const expandBtn = document.getElementById('btnToggleExpand');

  const chatForm = document.getElementById('vnChatForm');
  const chatInput = document.getElementById('vnChatInput');
  const sendBtn = document.getElementById('vnSendBtn');
  const skipBtn = document.getElementById('vnSkipBtn');
  const attachCodeBtn = document.getElementById('btnAttachCode');
  const codeChipBar = document.getElementById('vnCodeChipBar');

  const codeEditorModal = document.getElementById('codeEditorModal');
  const codeEditorTextarea = document.getElementById('codeEditorTextarea');
  const codeEditorGutter = document.getElementById('codeEditorGutter');
  const codeLangSelect = document.getElementById('codeLangSelect');
  const codeFileInput = document.getElementById('codeFileInput');
  const codeFileName = document.getElementById('codeFileName');
  const codeEditorStatus = document.getElementById('codeEditorStatus');
  const codeEditorError = document.getElementById('codeEditorError');
  const saveCodeBtn = document.getElementById('btnSaveCode');
  const clearCodeBtn = document.getElementById('btnClearCode');

  const bgmBtn = document.getElementById('btnToggleBgm');
  const splashBgmBtn = document.getElementById('btnSplashBgm');
  const sfxBtn = document.getElementById('btnToggleSfx');
  const backlogBtn = document.getElementById('btnOpenBacklog');
  const resourcesBtn = document.getElementById('btnOpenResources');
  const resetBtn = document.getElementById('btnResetChat');
  const menuDock = document.getElementById('vnMenuDock');
  const menuGroup = document.getElementById('vnMenuGroup');
  const menuToggleBtn = document.getElementById('btnToggleMenu');
  const splashScreen = document.getElementById('vnSplashScreen');
  const splashFlash = document.getElementById('vnSplashFlash');
  const vnViewport = document.querySelector('.vn-viewport');

  const backlogModal = document.getElementById('backlogModal');
  const backlogBody = document.getElementById('backlogBody');
  const resourcesModal = document.getElementById('resourcesModal');
  const resourcesBody = document.getElementById('resourcesBody');
  const resourcesSearchInput = document.getElementById('resourcesSearchInput');
  const resourcesFilterBar = document.getElementById('resourcesFilterBar');
  const resourceViewerModal = document.getElementById('resourceViewerModal');
  const resourceViewerTitle = document.getElementById('resourceViewerTitle');
  const resourceViewerMeta = document.getElementById('resourceViewerMeta');
  const resourceViewerBody = document.getElementById('resourceViewerBody');

  let cachedResources = [];
  let activeResourceFilter = 'all';

  let typingTimer = null;
  let foundTimer = null;
  let fullReplyMarkdown = '';
  let currentCitations = [];
  let isSending = false;

  // Matches found.gif exact duration (8 frames @ 7fps = 1120ms + 30ms buffer)
  const FOUND_ANIMATION_MS = 1150;

  // Preload custom mascot GIFs so state transitions are instant with zero flicker
  ['mascot_idle', 'mascot_thinking', 'mascot_found', 'mascot_answering'].forEach((key) => {
    if (customAssets[key]) {
      const preload = new Image();
      preload.src = customAssets[key];
    }
  });

  // Cache found.gif as an in-memory Blob so one-shot replay starts in 0ms even on hosted servers
  let foundGifBlob = null;
  let activeFoundBlobUrl = null;
  if (customAssets.mascot_found) {
    fetch(customAssets.mascot_found)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob) foundGifBlob = blob;
      })
      .catch(() => {});
  }

  // ===== CSRF HELPER =====
  function getCookie(name) {
    const cookies = document.cookie ? document.cookie.split('; ') : [];
    for (const c of cookies) {
      const [k, ...v] = c.split('=');
      if (k === name) return decodeURIComponent(v.join('='));
    }
    return '';
  }

  // ===== MASCOT STATE CONTROLLER (idle / thinking / found [one-shot] / answering) =====
  function setMascotState(state) {
    const valid = ['idle', 'thinking', 'found', 'answering'].includes(state) ? state : 'idle';
    mascotWrapper.dataset.state = valid;

    if (mascotCustomImg) {
      const customMap = {
        idle: customAssets.mascot_idle,
        thinking: customAssets.mascot_thinking || customAssets.mascot_idle,
        found: customAssets.mascot_found || customAssets.mascot_answering || customAssets.mascot_idle,
        answering: customAssets.mascot_answering || customAssets.mascot_idle,
      };
      if (valid === 'found' && foundGifBlob) {
        // Fresh blob URL plays from RAM in 0ms and always restarts a non-looping GIF at frame 1
        if (activeFoundBlobUrl) URL.revokeObjectURL(activeFoundBlobUrl);
        activeFoundBlobUrl = URL.createObjectURL(foundGifBlob);
        mascotCustomImg.src = activeFoundBlobUrl;
      } else if (customMap[valid]) {
        // Fallback if blob hasn't finished preloading yet
        mascotCustomImg.src = valid === 'found'
          ? `${customMap[valid]}?play=${Date.now()}`
          : customMap[valid];
      }
    }
  }

  function setBoxExpanded(expanded) {
    if (!vnBox) return;
    vnBox.classList.toggle('expanded', expanded);
    if (vnDialogueDock) vnDialogueDock.classList.toggle('expanded', expanded);
    if (expandBtn) expandBtn.textContent = expanded ? 'Shrink' : 'Expand';
  }

  if (expandBtn) {
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setBoxExpanded(!vnBox.classList.contains('expanded'));
    });
  }

  function playFoundThenAnswer(markdownText, citations = []) {
    if (foundTimer) {
      clearTimeout(foundTimer);
      foundTimer = null;
    }

    const startFoundCountdown = () => {
      if (foundTimer) clearTimeout(foundTimer);
      audio.playFoundSfx();
      foundTimer = setTimeout(() => {
        foundTimer = null;
        // Morph the chatbox larger right as Pak Chill starts talking
        setBoxExpanded(true);
        typewriteResponse(markdownText, citations);
      }, FOUND_ANIMATION_MS);
    };

    if (mascotCustomImg && customAssets.mascot_found && !foundGifBlob) {
      // Wait for network image load before starting the 1150ms countdown (with safety cap)
      let started = false;
      const onReady = () => {
        if (started) return;
        started = true;
        mascotCustomImg.removeEventListener('load', onReady);
        mascotCustomImg.removeEventListener('error', onReady);
        startFoundCountdown();
      };
      mascotCustomImg.addEventListener('load', onReady, { once: true });
      mascotCustomImg.addEventListener('error', onReady, { once: true });
      setMascotState('found');
      foundTimer = setTimeout(onReady, 2000);
    } else {
      setMascotState('found');
      startFoundCountdown();
    }
  }

  // ===== SAFE LIGHTWEIGHT MARKDOWN RENDERER =====
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInline(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }

  function renderMarkdown(md) {
    const codeBlocks = [];
    const normalizedMd = (md || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    let working = normalizedMd.replace(/```([a-zA-Z0-9_+#.-]*)[ \t]*\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const safeLang = escapeHtml(lang || 'python');
      const safeCode = escapeHtml(code.replace(/\n$/, ''));
      codeBlocks.push(
        `<div class="code-block-wrap">` +
          `<div class="code-block-header"><span>${safeLang}</span>` +
          `<button type="button" class="copy-code-btn" data-copy-idx="${idx}">Copy</button></div>` +
          `<pre><code>${safeCode}</code></pre></div>`
      );
      return `@@CODEBLOCK_${idx}@@`;
    });

    const lines = escapeHtml(working).split('\n');
    let html = '';
    let inList = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        continue;
      }
      if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        html += trimmed;
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        html += '<hr />';
        continue;
      }
      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        if (inList) {
          html += '</ul>';
          inList = false;
        }
        const level = headingMatch[1].length;
        html += `<h${level}>${formatInline(headingMatch[2])}</h${level}>`;
        continue;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        if (!inList) {
          html += '<ul>';
          inList = true;
        }
        html += `<li>${formatInline(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
        continue;
      }
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      html += `<p>${formatInline(trimmed)}</p>`;
    }
    if (inList) html += '</ul>';

    codeBlocks.forEach((block, idx) => {
      html = html.replace(`@@CODEBLOCK_${idx}@@`, block);
    });
    return html;
  }

  function attachCopyButtons(container) {
    container.querySelectorAll('.copy-code-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const codeEl = btn.closest('.code-block-wrap')?.querySelector('code');
        if (!codeEl) return;
        navigator.clipboard?.writeText(codeEl.textContent || '').then(() => {
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
        });
      });
    });
  }

  function renderCitations(citations) {
    citationsEl.innerHTML = '';
    if (!citations || !citations.length) return;
    citations.forEach((c) => {
      const tag = c.resource_type === 'PDF' ? '[PDF]' : c.resource_type === 'EXTERNAL' ? '[Web]' : '[Note]';
      const href = c.source_url || c.file_url || '';
      if (c.resource_type === 'EXTERNAL' && c.source_url) {
        const a = document.createElement('a');
        a.className = 'citation-chip';
        a.href = c.source_url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${tag} ${c.title}`;
        citationsEl.appendChild(a);
      } else if (c.id) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'citation-chip';
        btn.title = 'Click to view resource';
        btn.textContent = `${tag} ${c.title}`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openResourceViewer(c.id);
        });
        citationsEl.appendChild(btn);
      } else if (href) {
        const a = document.createElement('a');
        a.className = 'citation-chip';
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${tag} ${c.title}`;
        citationsEl.appendChild(a);
      } else {
        const span = document.createElement('span');
        span.className = 'citation-chip';
        span.textContent = `${tag} ${c.title}`;
        citationsEl.appendChild(span);
      }
    });
  }

  // ===== TYPEWRITER + UNDERTALE VOICE BLIP =====
  function finishTypingImmediately() {
    if (typingTimer) {
      clearTimeout(typingTimer);
      typingTimer = null;
    }
    if (foundTimer) {
      clearTimeout(foundTimer);
      foundTimer = null;
    }
    dialogueContent.innerHTML = renderMarkdown(fullReplyMarkdown);
    attachCopyButtons(dialogueContent);
    renderCitations(currentCitations);
    skipBtn.classList.remove('visible');
    setMascotState('idle');
    dialogueScroll.scrollTop = dialogueScroll.scrollHeight;
  }

  function typewriteResponse(markdownText, citations = [], { animateMascot = true } = {}) {
    if (typingTimer) clearTimeout(typingTimer);
    fullReplyMarkdown = markdownText || '';
    currentCitations = citations;
    citationsEl.innerHTML = '';
    if (animateMascot) setMascotState('answering');
    skipBtn.classList.add('visible');

    let index = 0;
    const total = fullReplyMarkdown.length;
    const stepSize = total > 600 ? 4 : total > 300 ? 3 : 2;
    let insideCodeFence = false;

    function tick() {
      index = Math.min(index + stepSize, total);
      const slice = fullReplyMarkdown.slice(0, index);

      // Detect if currently typing inside ``` code block (mute voice blips during code)
      const fenceCount = (slice.match(/```/g) || []).length;
      insideCodeFence = fenceCount % 2 === 1;

      const lastChar = fullReplyMarkdown[index - 1] || '';
      if (!insideCodeFence) {
        audio.playVoiceBlip(lastChar);
      }

      // Render raw escaped preview while typing, full Markdown when finished
      dialogueContent.innerHTML = renderMarkdown(slice);
      dialogueScroll.scrollTop = dialogueScroll.scrollHeight;

      if (index < total) {
        const delay = insideCodeFence ? 8 : 24;
        typingTimer = setTimeout(tick, delay);
      } else {
        finishTypingImmediately();
      }
    }

    tick();
  }

  // ===== CODE INPUT PLUGIN =====
  const codePlugin = window.CodeInputPlugin
    ? new window.CodeInputPlugin({
        chatForm,
        chatInput,
        attachBtn: attachCodeBtn,
        chipBar: codeChipBar,
        modal: codeEditorModal,
        codeTextarea: codeEditorTextarea,
        gutter: codeEditorGutter,
        langSelect: codeLangSelect,
        fileInput: codeFileInput,
        fileNameEl: codeFileName,
        statusEl: codeEditorStatus,
        errorEl: codeEditorError,
        saveBtn: saveCodeBtn,
        clearBtn: clearCodeBtn,
        closeBtns: Array.from(document.querySelectorAll('[data-close-code-modal]')),
        onSubmitRequest: () => sendQuestion(chatInput.value),
      })
    : null;

  // ===== CHAT SUBMISSION =====
  async function sendQuestion(questionText, overrideCodeSnippet = undefined) {
    const message = (questionText || '').trim();
    const codeSnippet =
      overrideCodeSnippet !== undefined
        ? overrideCodeSnippet
        : (codePlugin ? codePlugin.getSnippet() : null);

    if ((!message && !codeSnippet) || isSending) return;

    if (typingTimer) {
      clearTimeout(typingTimer);
      typingTimer = null;
    }
    if (foundTimer) {
      clearTimeout(foundTimer);
      foundTimer = null;
    }

    isSending = true;
    sendBtn.disabled = true;
    chatInput.value = '';
    if (codePlugin) {
      codePlugin.clearSnippet();
      codePlugin.resizeChatInput();
    }

    citationsEl.innerHTML = '';

    setMascotState('thinking');
    dialogueContent.innerHTML = '<p><em>...</em></p>';

    try {
      const payload = { message };
      if (codeSnippet) {
        payload.code_snippet = codeSnippet;
      }
      const resp = await fetch('/api/chat/send/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': getCookie('csrftoken'),
        },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        typewriteResponse(data.error || 'Oops, something went wrong on the server.');
      } else {
        playFoundThenAnswer(data.reply, data.citations || []);
      }
    } catch (err) {
      typewriteResponse('Waduh, koneksi ke server lagi terputus. Coba kirim lagi ya!');
    } finally {
      isSending = false;
      sendBtn.disabled = false;
      chatInput.focus();
    }
  }

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendQuestion(chatInput.value);
  });

  skipBtn.addEventListener('click', () => finishTypingImmediately());
  dialogueScroll.addEventListener('click', () => {
    if (typingTimer) finishTypingImmediately();
  });

  // ===== BOTTOM-LEFT VERTICAL MENU TOGGLE =====
  function setMenuOpen(open) {
    if (!menuGroup || !menuToggleBtn) return;
    menuGroup.classList.toggle('open', open);
    menuGroup.setAttribute('aria-hidden', String(!open));
    menuToggleBtn.classList.toggle('open', open);
    menuToggleBtn.setAttribute('aria-expanded', String(open));
    menuToggleBtn.querySelector('.btn-label').textContent = open ? 'Close' : 'Menu';
  }

  if (menuToggleBtn) {
    menuToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenuOpen(!menuGroup.classList.contains('open'));
    });

    document.addEventListener('click', (e) => {
      if (menuGroup.classList.contains('open') && menuDock && !menuDock.contains(e.target)) {
        setMenuOpen(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menuGroup.classList.contains('open')) {
        setMenuOpen(false);
      }
    });
  }

  // ===== AUDIO HUD CONTROLS =====
  function syncBgmUi() {
    const status = audio.getBgmStatus();

    if (bgmBtn) {
      bgmBtn.classList.toggle('active', status.playing);
      bgmBtn.setAttribute('aria-pressed', String(status.playing));
      const label = bgmBtn.querySelector('.btn-label');
      if (label) {
        label.textContent = status.playing ? 'BGM: On' : 'BGM: Off';
      }
    }

    if (splashBgmBtn) {
      splashBgmBtn.classList.toggle('active', status.playing);
      splashBgmBtn.classList.toggle('blocked', status.blocked && !status.muted);
      splashBgmBtn.setAttribute('aria-pressed', String(status.playing));
      const label = splashBgmBtn.querySelector('.btn-label');
      if (label) {
        if (status.playing) {
          label.textContent = 'BGM: On';
        } else if (status.blocked && !status.muted) {
          label.textContent = 'BGM: Click';
        } else {
          label.textContent = 'BGM: Off';
        }
      }
    }
  }

  bgmBtn.addEventListener('click', async () => {
    await audio.toggleBgm();
    syncBgmUi();
  });

  if (splashBgmBtn) {
    splashBgmBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await audio.toggleBgm();
      syncBgmUi();
      splashBgmBtn.blur();
    });
  }

  sfxBtn.addEventListener('click', () => {
    const on = audio.toggleSfx();
    sfxBtn.classList.toggle('active', on);
    sfxBtn.querySelector('.btn-label').textContent = on ? 'Voice: On' : 'Voice: Off';
  });

  // ===== BACKLOG MODAL =====
  async function openBacklog() {
    backlogModal.classList.add('open');
    backlogBody.innerHTML = '<p style="color: var(--vn-muted);">Loading classroom backlog...</p>';
    try {
      const resp = await fetch('/api/chat/history/');
      const data = await resp.json();
      if (!data.messages || !data.messages.length) {
        backlogBody.innerHTML = '<p style="color: var(--vn-muted);">No messages yet. Ask Pak Chill your first question!</p>';
        return;
      }
      backlogBody.innerHTML = data.messages
        .map((m) => {
          const who = m.sender === 'user' ? 'You' : 'Pak Chill';
          return (
            `<div class="backlog-item ${m.sender}">` +
              `<div class="backlog-meta"><strong>${who}</strong><span>${escapeHtml(m.created_at)}</span></div>` +
              `<div class="backlog-content">${renderMarkdown(m.content)}</div>` +
            `</div>`
          );
        })
        .join('');
      attachCopyButtons(backlogBody);
    } catch {
      backlogBody.innerHTML = '<p style="color: var(--vn-muted);">Failed to load backlog.</p>';
    }
  }

  // ===== IN-APP RESOURCE VIEWER MODAL =====
  async function openResourceViewer(resourceId) {
    if (!resourceViewerModal || !resourceViewerBody) return;
    resourceViewerModal.classList.add('open');
    if (resourceViewerTitle) resourceViewerTitle.textContent = 'Loading resource...';
    if (resourceViewerMeta) resourceViewerMeta.innerHTML = '';
    resourceViewerBody.innerHTML = '<p style="color: var(--vn-muted);">Loading content...</p>';

    try {
      const resp = await fetch(`/api/resources/${encodeURIComponent(resourceId)}/`);
      if (!resp.ok) {
        resourceViewerBody.innerHTML = '<p style="color: var(--vn-muted);">Resource not found.</p>';
        return;
      }
      const r = await resp.json();
      const cat = r.category || 'General';
      const isExam = cat.toLowerCase().includes('bank soal');
      const badge = r.resource_type === 'PDF' ? 'PDF' : r.resource_type === 'EXTERNAL' ? 'Web' : 'Note';
      const hasPdf = Boolean(r.has_original_file && r.view_file_url);
      const openLink = r.source_url || (hasPdf ? r.view_file_url : r.file_url);

      if (resourceViewerTitle) resourceViewerTitle.textContent = r.title;
      if (resourceViewerMeta) {
        const linkBtn = openLink
          ? `<a class="mini-btn" href="${escapeHtml(openLink)}" target="_blank" rel="noopener">Open Original</a>`
          : '';
        const dlBtn = `<a class="mini-btn" href="/api/resources/${encodeURIComponent(r.id)}/download/" download>Download PDF</a>`;
        resourceViewerMeta.innerHTML =
          `<div class="resource-viewer-meta-left">` +
            `<span class="resource-category-tag${isExam ? ' exam' : ''}">${escapeHtml(cat)}</span>` +
            `<span style="font-size:0.78rem;color:var(--vn-accent-2);">(${badge})</span>` +
          `</div>` +
          `<div class="resource-viewer-meta-actions">` +
            `${dlBtn}` +
            `${linkBtn}` +
            `<button type="button" id="btnViewerAskPakChill" class="mini-btn">Ask Pak Chill</button>` +
          `</div>`;

        const askBtn = document.getElementById('btnViewerAskPakChill');
        if (askBtn) {
          askBtn.addEventListener('click', () => {
            resourceViewerModal.classList.remove('open');
            resourcesModal.classList.remove('open');
            const prompt = isExam
              ? `Tampilkan daftar soal dari "${r.title}" dan bantu bahas soal yang aku pilih dong, Pak Chill!`
              : `Jelasin materi dari "${r.title}" secara singkat dan jelas dong, Pak Chill!`;
            sendQuestion(prompt, null);
          });
        }
      }

      if (hasPdf) {
        resourceViewerBody.classList.add('pdf-mode');
        resourceViewerBody.innerHTML =
          `<iframe class="resource-pdf-frame" src="${escapeHtml(r.view_file_url)}" title="${escapeHtml(r.title)}"></iframe>`;
      } else {
        resourceViewerBody.classList.remove('pdf-mode');
        resourceViewerBody.innerHTML = renderMarkdown(r.content || 'No indexed content available yet.');
        attachCopyButtons(resourceViewerBody);
      }
      resourceViewerBody.scrollTop = 0;
    } catch {
      resourceViewerBody.innerHTML = '<p style="color: var(--vn-muted);">Failed to load resource content.</p>';
    }
  }

  document.querySelectorAll('[data-close-viewer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      resourceViewerModal?.classList.remove('open');
    });
  });

  if (resourceViewerModal) {
    resourceViewerModal.addEventListener('click', (e) => {
      if (e.target === resourceViewerModal) resourceViewerModal.classList.remove('open');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && resourceViewerModal.classList.contains('open')) {
        resourceViewerModal.classList.remove('open');
      }
    });
  }

  // ===== RESOURCES MODAL =====
  function matchesResourceFilter(r, filterKey, query) {
    const cat = (r.category || '').toLowerCase();
    const isExam = cat.includes('bank soal') || cat.includes('uts') || cat.includes('uas');
    const isWeek = cat.startsWith('week ');

    if (filterKey === 'exams' && !isExam) return false;
    if (filterKey === 'weeks' && !isWeek) return false;
    if (filterKey === 'other' && (isExam || isWeek)) return false;

    if (query) {
      const hay = `${r.title || ''} ${r.category || ''} ${r.summary || ''}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  }

  function renderResourcesList() {
    const query = (resourcesSearchInput?.value || '').trim().toLowerCase();
    const filtered = cachedResources.filter((r) =>
      matchesResourceFilter(r, activeResourceFilter, query)
    );

    if (!filtered.length) {
      resourcesBody.innerHTML =
        '<p style="color: var(--vn-muted);">No matching resources found. Try another keyword or filter tab.</p>';
      return;
    }

    resourcesBody.innerHTML = filtered
      .map((r) => {
        const badge = r.resource_type === 'PDF' ? 'PDF' : r.resource_type === 'EXTERNAL' ? 'Web' : 'Note';
        const cat = r.category || 'General';
        const isExam = cat.toLowerCase().includes('bank soal');
        const openLink = r.source_url || r.file_url;
        const linkBtn = openLink
          ? `<a class="mini-btn" href="${escapeHtml(openLink)}" target="_blank" rel="noopener">Open</a>`
          : '';
        return (
          `<div class="resource-card">` +
            `<div>` +
              `<div class="resource-category-tag${isExam ? ' exam' : ''}">${escapeHtml(cat)}</div>` +
              `<div class="resource-title">` +
                `<button type="button" class="resource-title-btn view-resource-btn" data-id="${r.id}">${escapeHtml(r.title)}</button> ` +
                `<span style="font-size:0.74rem;color:var(--vn-accent-2);font-weight:500;">(${badge})</span>` +
              `</div>` +
              `<div class="resource-summary">${escapeHtml(r.summary || 'Indexed faculty study material.')}</div>` +
            `</div>` +
            `<div class="resource-actions">` +
              `<a class="mini-btn" href="/api/resources/${r.id}/download/" download>PDF</a>` +
              `<button type="button" class="mini-btn view-resource-btn" data-id="${r.id}">View</button>` +
              `${linkBtn}` +
              `<button type="button" class="mini-btn ask-resource-btn" data-title="${escapeHtml(r.title)}" data-is-exam="${isExam ? '1' : '0'}">Ask Pak Chill</button>` +
            `</div>` +
          `</div>`
        );
      })
      .join('');

    resourcesBody.querySelectorAll('.view-resource-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openResourceViewer(btn.dataset.id);
      });
    });

    resourcesBody.querySelectorAll('.ask-resource-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        resourcesModal.classList.remove('open');
        const isExam = btn.dataset.isExam === '1';
        const prompt = isExam
          ? `Tampilkan daftar soal dari "${btn.dataset.title}" dan bantu bahas soal yang aku pilih dong, Pak Chill!`
          : `Jelasin materi dari "${btn.dataset.title}" secara singkat dan jelas dong, Pak Chill!`;
        sendQuestion(prompt, null);
      });
    });
  }

  if (resourcesSearchInput) {
    resourcesSearchInput.addEventListener('input', () => renderResourcesList());
  }

  if (resourcesFilterBar) {
    resourcesFilterBar.querySelectorAll('.resource-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeResourceFilter = btn.dataset.filter || 'all';
        resourcesFilterBar.querySelectorAll('.resource-filter-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderResourcesList();
      });
    });
  }

  async function openResources() {
    resourcesModal.classList.add('open');
    resourcesBody.innerHTML = '<p style="color: var(--vn-muted);">Loading faculty coding resources...</p>';
    try {
      const resp = await fetch('/api/resources/');
      const data = await resp.json();
      if (!data.resources || !data.resources.length) {
        cachedResources = [];
        resourcesBody.innerHTML =
          '<p style="color: var(--vn-muted);">No resources uploaded yet. Add PDFs or GFG/W3Schools links in <a href="/admin/" target="_blank" style="color: var(--vn-accent);">Django Admin</a>!</p>';
        return;
      }
      cachedResources = data.resources;
      renderResourcesList();
    } catch {
      resourcesBody.innerHTML = '<p style="color: var(--vn-muted);">Failed to load resources.</p>';
    }
  }

  backlogBtn.addEventListener('click', () => {
    setMenuOpen(false);
    openBacklog();
  });
  resourcesBtn.addEventListener('click', () => {
    setMenuOpen(false);
    openResources();
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      backlogModal.classList.remove('open');
      resourcesModal.classList.remove('open');
    });
  });

  [backlogModal, resourcesModal].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
  });

  // ===== RESET SESSION =====
  resetBtn.addEventListener('click', async () => {
    setMenuOpen(false);
    if (typingTimer) clearTimeout(typingTimer);
    await fetch('/api/chat/reset/', {
      method: 'POST',
      headers: { 'X-CSRFToken': getCookie('csrftoken') },
    });
    citationsEl.innerHTML = '';
    setBoxExpanded(false);
    typewriteResponse("Ada yang mau ditanyain lagi?");
  });

  // ===== RANDOM SHORT GREETINGS (5 VARIATIONS) =====
  const GREETINGS = [
    "Yo! **Pak Chill** di sini. Mau bahas materi DDP1 apa hari ini?",
    "Santai dulu, tarik napas — ada kodingan Python yang lagi bikin bingung?",
    "Halo! Duduk santai aja. Lagi mau review slide week berapa nih?",
    "Hey! **Pak Chill** siap bantu. Tanya soal Python, error, atau modul DDP1 ya.",
    "Selamat datang di kelas! Lagi stuck di lab atau mau belajar santai? Tanya aja.",
  ];

  function getRandomGreeting() {
    return GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
  }

  // ===== SPLASH SCREEN: CHECKERBOARD -> WHITE FLASH -> ZOOM INTO CLASSROOM =====
  let splashEntered = false;
  if (splashScreen && vnViewport) {
    vnViewport.classList.add('pre-enter');
  }

  function enterClassroom() {
    if (splashEntered || !splashScreen) return;
    splashEntered = true;

    audio.playDoorEnterSfx();
    audio.switchBgm('classroom', 450).then(() => syncBgmUi());
    syncBgmUi();
    splashScreen.classList.add('opening');

    // Trigger bright white flash right as the checker card pops out
    setTimeout(() => {
      if (splashFlash) splashFlash.classList.add('flash-in');
    }, 140);

    // Hide splash behind the white flash, start classroom zoom-in, and fade flash out
    setTimeout(() => {
      splashScreen.classList.add('hidden');
      if (vnViewport) {
        vnViewport.classList.add('entering');
      }
      if (splashFlash) {
        splashFlash.classList.remove('flash-in');
        splashFlash.classList.add('flash-out');
      }
      chatInput.focus();
    }, 400);

    // Typewrite Pak Chill's random short greeting right as the HUD settles in (keep idle animation)
    setTimeout(() => {
      typewriteResponse(getRandomGreeting(), [], { animateMascot: false });
    }, 780);

    setTimeout(() => {
      if (splashFlash) splashFlash.classList.remove('flash-out');
      if (vnViewport) vnViewport.classList.remove('pre-enter');
    }, 1500);
  }

  if (splashScreen) {
    splashScreen.addEventListener('click', enterClassroom);
    document.addEventListener('keydown', (e) => {
      if (!splashEntered && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        enterClassroom();
      }
    });
  }

  // ===== INITIAL GREETING & MENU BGM =====
  setMascotState('idle');
  dialogueContent.innerHTML = splashScreen ? '' : renderMarkdown(getRandomGreeting());
  if (splashScreen) {
    audio.tryStartBgm('menu', 350).then(() => syncBgmUi());
    syncBgmUi();
  }
})();
