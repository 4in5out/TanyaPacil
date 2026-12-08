/**
 * CodeInputPlugin — Modular frontend plugin for TanyaPacil that enables:
 * 1. Auto-expanding multi-line chat textarea (Shift+Enter newline, Enter send)
 * 2. Smart paste detection (auto-attaches pasted multi-line code with intact indentation)
 * 3. Pixel-art Code Editor Modal with line numbers, Tab indentation, & local file loader
 * 4. Compact Code Attachment Chip above the input bar
 */
class CodeInputPlugin {
  static MAX_CODE_CHARS = 8000;
  static MAX_CODE_LINES = 300;
  static MAX_FILE_BYTES = 50 * 1024;

  static EXT_TO_LANG = {
    py: 'python',
    pyw: 'python',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    hpp: 'cpp',
    js: 'javascript',
    jsx: 'javascript',
    ts: 'javascript',
    tsx: 'javascript',
    html: 'html',
    htm: 'html',
    css: 'css',
    sql: 'sql',
    txt: 'plain',
  };

  constructor(options = {}) {
    this.chatForm = options.chatForm;
    this.chatInput = options.chatInput;
    this.attachBtn = options.attachBtn;
    this.chipBar = options.chipBar;

    this.modal = options.modal;
    this.codeTextarea = options.codeTextarea;
    this.gutter = options.gutter;
    this.langSelect = options.langSelect;
    this.fileInput = options.fileInput;
    this.fileNameEl = options.fileNameEl;
    this.statusEl = options.statusEl;
    this.errorEl = options.errorEl;
    this.saveBtn = options.saveBtn;
    this.clearBtn = options.clearBtn;
    this.closeBtns = options.closeBtns || [];
    this.onSubmitRequest = options.onSubmitRequest || null;

    this.attached = null; // { content, language, filename }
    this.draftFilename = '';

    this._bindChatInput();
    this._bindModal();
    this._renderChip();
    this.resizeChatInput();
  }

  getSnippet() {
    if (!this.attached || !this.attached.content.trim()) return null;
    return {
      content: this.attached.content,
      language: this.attached.language || 'auto',
      filename: this.attached.filename || '',
    };
  }

  hasSnippet() {
    return Boolean(this.attached && this.attached.content.trim());
  }

  clearSnippet() {
    this.attached = null;
    this.draftFilename = '';
    if (this.codeTextarea) this.codeTextarea.value = '';
    if (this.langSelect) this.langSelect.value = 'auto';
    if (this.fileInput) this.fileInput.value = '';
    this._setError('');
    this._updateEditorMeta();
    this._renderChip();
  }

  resizeChatInput() {
    if (!this.chatInput) return;
    this.chatInput.style.height = 'auto';
    const maxHeight = 112;
    const nextHeight = Math.min(this.chatInput.scrollHeight, maxHeight);
    this.chatInput.style.height = `${Math.max(42, nextHeight)}px`;
    this.chatInput.style.overflowY = this.chatInput.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }

  _normalizeNewlines(text) {
    return (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }

  _looksLikeMultiLineCode(text) {
    const normalized = this._normalizeNewlines(text).replace(/^\n+|\n+$/g, '');
    const lines = normalized.split('\n');
    if (lines.length < 2) return false;

    const strongCue =
      /(^\s*(def|class|for|while|if|elif|import|from|return|try|except|#include|public|private|function|const|let|var|SELECT|CREATE)\b|^\s{2,}\S|\t\S|[;{}]|\bprint\s*\(|Traceback \(most recent call last\))/m;
    if (!strongCue.test(normalized)) return false;

    let codeLikeLines = 0;
    let nonEmpty = 0;
    for (const line of lines) {
      if (!line.trim()) continue;
      nonEmpty += 1;
      if (
        /^(\t| {2,})\S/.test(line) ||
        /^\s*(def|class|for|while|if|elif|else|try|except|finally|with|return|import|from|#|\/\/|public|private|int|void|const|let|var|function|print\s*\(|Traceback)/.test(line) ||
        /[;{}]\s*$/.test(line) ||
        /^[a-zA-Z_]\w*\s*[\+\-\*/]?=\s*.+/.test(line.trim())
      ) {
        codeLikeLines += 1;
      }
    }
    return nonEmpty >= 2 && codeLikeLines / nonEmpty >= 0.5;
  }

  _guessLanguage(code, filename = '') {
    if (filename) {
      const ext = filename.split('.').pop()?.toLowerCase() || '';
      if (CodeInputPlugin.EXT_TO_LANG[ext]) {
        return CodeInputPlugin.EXT_TO_LANG[ext];
      }
    }
    if (/^\s*#include\s*[<"]/m.test(code)) {
      return /\b(std::|cout|cin|iostream|vector<)\b/.test(code) ? 'cpp' : 'c';
    }
    if (/\b(public\s+class|public\s+static\s+void\s+main|System\.out\.print)\b/.test(code)) {
      return 'java';
    }
    if (/^\s*(<!DOCTYPE\s+html|<html|<div|<head|<body)/im.test(code)) {
      return 'html';
    }
    if (/^\s*(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/im.test(code)) {
      return 'sql';
    }
    if (/\b(function\s+\w+\s*\(|const\s+\w+\s*=|let\s+\w+\s*=|console\.log\s*\(|=>)\b/.test(code)) {
      return 'javascript';
    }
    return 'python';
  }

  _insertTabAtCursor(textarea) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    textarea.value = `${value.slice(0, start)}    ${value.slice(end)}`;
    textarea.selectionStart = textarea.selectionEnd = start + 4;
  }

  _bindChatInput() {
    if (!this.chatInput) return;

    this.chatInput.addEventListener('input', () => this.resizeChatInput());

    this.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (this.onSubmitRequest) {
          this.onSubmitRequest();
        } else if (this.chatForm) {
          this.chatForm.requestSubmit();
        }
        return;
      }

      if (e.key === 'Tab' && this.chatInput.value.includes('\n')) {
        e.preventDefault();
        this._insertTabAtCursor(this.chatInput);
        this.resizeChatInput();
      }
    });

    // Smart paste: automatically attach pasted multi-line code cleanly
    this.chatInput.addEventListener('paste', (e) => {
      if (this.hasSnippet()) return;
      const pasted = e.clipboardData?.getData('text/plain') || '';
      if (!this._looksLikeMultiLineCode(pasted)) return;

      const normalized = this._normalizeNewlines(pasted).replace(/^\n+|\n+$/g, '');
      const lineCount = normalized.split('\n').length;
      if (normalized.length > CodeInputPlugin.MAX_CODE_CHARS || lineCount > CodeInputPlugin.MAX_CODE_LINES) {
        // Open modal with pasted text so the user can trim it cleanly
        e.preventDefault();
        this.openModal(normalized, 'auto', '');
        return;
      }

      e.preventDefault();
      this.attached = {
        content: normalized,
        language: this._guessLanguage(normalized),
        filename: '',
      };
      this._renderChip();
      this.chatInput.focus();
    });
  }

  _bindModal() {
    if (this.attachBtn) {
      this.attachBtn.addEventListener('click', () => {
        this.openModal();
      });
    }

    if (this.closeBtns.length) {
      this.closeBtns.forEach((btn) => {
        btn.addEventListener('click', () => this.closeModal());
      });
    }

    if (this.modal) {
      this.modal.addEventListener('click', (e) => {
        if (e.target === this.modal) this.closeModal();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.modal && this.modal.classList.contains('open')) {
        this.closeModal();
      }
    });

    if (this.codeTextarea) {
      this.codeTextarea.addEventListener('input', () => this._updateEditorMeta());
      this.codeTextarea.addEventListener('scroll', () => {
        if (this.gutter) {
          this.gutter.scrollTop = this.codeTextarea.scrollTop;
        }
      });
      this.codeTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          this._insertTabAtCursor(this.codeTextarea);
          this._updateEditorMeta();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          this._saveFromModal();
        }
      });
    }

    if (this.fileInput) {
      this.fileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > CodeInputPlugin.MAX_FILE_BYTES) {
          this._setError('File terlalu besar (maksimal 50 KB).');
          this.fileInput.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const text = this._normalizeNewlines(String(reader.result || '')).replace(/^\n+|\n+$/g, '');
          this.draftFilename = file.name;
          if (this.codeTextarea) this.codeTextarea.value = text;
          const guessed = this._guessLanguage(text, file.name);
          if (this.langSelect && guessed) this.langSelect.value = guessed;
          this._setError('');
          this._updateEditorMeta();
        };
        reader.onerror = () => {
          this._setError('Gagal membaca file kode.');
        };
        reader.readAsText(file);
      });
    }

    if (this.clearBtn) {
      this.clearBtn.addEventListener('click', () => {
        this.draftFilename = '';
        if (this.codeTextarea) this.codeTextarea.value = '';
        if (this.fileInput) this.fileInput.value = '';
        if (this.langSelect) this.langSelect.value = 'auto';
        this._setError('');
        this._updateEditorMeta();
        this.codeTextarea?.focus();
      });
    }

    if (this.saveBtn) {
      this.saveBtn.addEventListener('click', () => this._saveFromModal());
    }
  }

  openModal(prefillCode = null, prefillLang = null, prefillFilename = null) {
    if (!this.modal) return;
    const code = prefillCode !== null ? prefillCode : (this.attached?.content || '');
    const lang = prefillLang !== null ? prefillLang : (this.attached?.language || 'auto');
    this.draftFilename = prefillFilename !== null ? prefillFilename : (this.attached?.filename || '');

    if (this.codeTextarea) this.codeTextarea.value = code;
    if (this.langSelect) this.langSelect.value = lang;
    if (this.fileInput) this.fileInput.value = '';
    this._setError('');
    this._updateEditorMeta();

    this.modal.classList.add('open');
    setTimeout(() => this.codeTextarea?.focus(), 20);
  }

  closeModal() {
    if (!this.modal) return;
    this.modal.classList.remove('open');
    this.chatInput?.focus();
  }

  _setError(msg) {
    if (!this.errorEl) return;
    this.errorEl.textContent = msg || '';
    this.errorEl.style.display = msg ? 'block' : 'none';
  }

  _updateEditorMeta() {
    if (!this.codeTextarea) return;
    const value = this._normalizeNewlines(this.codeTextarea.value);
    const lines = value ? value.split('\n').length : 1;
    const chars = value.length;

    if (this.gutter) {
      const nums = [];
      for (let i = 1; i <= lines; i += 1) {
        nums.push(String(i));
      }
      this.gutter.textContent = nums.join('\n');
      this.gutter.scrollTop = this.codeTextarea.scrollTop;
    }

    if (this.fileNameEl) {
      this.fileNameEl.textContent = this.draftFilename ? `File: ${this.draftFilename}` : '';
      this.fileNameEl.style.display = this.draftFilename ? 'inline-flex' : 'none';
    }

    const overChars = chars > CodeInputPlugin.MAX_CODE_CHARS;
    const overLines = lines > CodeInputPlugin.MAX_CODE_LINES;
    if (this.statusEl) {
      this.statusEl.textContent = `${chars} / ${CodeInputPlugin.MAX_CODE_CHARS} chars • ${lines} / ${CodeInputPlugin.MAX_CODE_LINES} lines`;
      this.statusEl.classList.toggle('over-limit', overChars || overLines);
    }

    if (overChars) {
      this._setError(`Kode melebihi batas ${CodeInputPlugin.MAX_CODE_CHARS} karakter.`);
    } else if (overLines) {
      this._setError(`Kode melebihi batas ${CodeInputPlugin.MAX_CODE_LINES} baris.`);
    } else {
      this._setError('');
    }
  }

  _saveFromModal() {
    if (!this.codeTextarea) return;
    const content = this._normalizeNewlines(this.codeTextarea.value).replace(/^\n+|\n+$/g, '');
    if (!content.trim()) {
      this.clearSnippet();
      this.closeModal();
      return;
    }

    const lineCount = content.split('\n').length;
    if (content.length > CodeInputPlugin.MAX_CODE_CHARS) {
      this._setError(`Kode terlalu panjang (maks ${CodeInputPlugin.MAX_CODE_CHARS} karakter).`);
      return;
    }
    if (lineCount > CodeInputPlugin.MAX_CODE_LINES) {
      this._setError(`Kode terlalu banyak baris (maks ${CodeInputPlugin.MAX_CODE_LINES} baris).`);
      return;
    }

    const selectedLang = this.langSelect?.value || 'auto';
    const resolvedLang =
      selectedLang === 'auto' ? this._guessLanguage(content, this.draftFilename) : selectedLang;

    this.attached = {
      content,
      language: resolvedLang,
      filename: this.draftFilename || '',
    };
    this._renderChip();
    this.closeModal();
  }

  _renderChip() {
    if (this.attachBtn) {
      this.attachBtn.classList.toggle('has-code', this.hasSnippet());
    }
    if (!this.chipBar) return;

    this.chipBar.innerHTML = '';
    if (!this.hasSnippet()) {
      this.chipBar.classList.remove('visible');
      return;
    }

    const { content, language, filename } = this.attached;
    const lineCount = content.split('\n').length;
    const langLabel = (language || 'code').toUpperCase();

    const chip = document.createElement('div');
    chip.className = 'code-attach-chip';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'code-chip-main';
    editBtn.title = 'Click to view or edit attached code';
    editBtn.textContent = filename
      ? `</> ${langLabel} • ${lineCount} lines • ${filename}`
      : `</> ${langLabel} • ${lineCount} lines attached`;
    editBtn.addEventListener('click', () => this.openModal());

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'code-chip-remove';
    removeBtn.setAttribute('aria-label', 'Remove attached code');
    removeBtn.title = 'Remove attached code';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => this.clearSnippet());

    chip.appendChild(editBtn);
    chip.appendChild(removeBtn);
    this.chipBar.appendChild(chip);
    this.chipBar.classList.add('visible');
  }
}

window.CodeInputPlugin = CodeInputPlugin;
