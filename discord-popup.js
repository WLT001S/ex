'use strict';

class DiscordTokenManager {
  constructor() {
    this.tokens           = [];
    this.currentTokenIndex = 0;
    this.autoRotate       = false;
    this.showNotifications = true;
    this.searchQuery      = '';
    this._confirmCb       = null;
    this._pinResolveCb    = null;
    this.init();
  }

  /* ══════════════════════════════
     INIT
  ══════════════════════════════ */
  async init() {
    try {
      await this.loadSettings();
      this.bindEvents();
      this.initTabs();
      await this.renderTokenList();
      this.updateStats();
      this.updateRotateButton();
      this.loadSyncUserId();
    } catch (err) {
      this.showStatus('Lỗi khởi tạo: ' + err.message, 'error');
    }
  }

  /* ══════════════════════════════
     STORAGE
  ══════════════════════════════ */
  async loadSettings() {
    const data = await chrome.storage.local.get([
      'discord_tokens', 'discord_tokenIndex', 'discord_autoRotate', 'discord_showNotifications', 'discord_theme'
    ]);
    this.tokens            = data.discord_tokens         || [];
    this.currentTokenIndex = data.discord_tokenIndex     || 0;
    this.autoRotate        = data.discord_autoRotate     || false;
    this.showNotifications = data.discord_showNotifications !== false;

    const arEl = document.getElementById('autoRotate');
    const snEl = document.getElementById('showNotifications');
    if (arEl) arEl.checked = this.autoRotate;
    if (snEl) snEl.checked = this.showNotifications;

    // Apply saved theme
    const theme = data.discord_theme || 'dark';
    document.body.dataset.theme = theme;
    this._syncThemeBtns(theme);
  }

  async saveSettings() {
    await chrome.storage.local.set({
      discord_tokens:            this.tokens,
      discord_tokenIndex:        this.currentTokenIndex,
      discord_autoRotate:        this.autoRotate,
      discord_showNotifications: this.showNotifications
    });
  }

  /* ══════════════════════════════
     TAB SYSTEM
  ══════════════════════════════ */
  initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });
  }

  switchTab(id) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === id));
    if (id === 'manage') this.updateStats();
  }

  /* ══════════════════════════════
     EVENT BINDING
  ══════════════════════════════ */
  bindEvents() {
    this.on('addTokenBtn',   () => this.addToken());
    this.on('getTokenBtn',   () => this.getCurrentToken());
    this.on('checkTokenBtn', () => this.validateCurrentToken());
    this.on('loginBtn',      () => this.loginWithToken(this.currentTokenIndex));
    this.on('rotateBtn',     () => this.toggleAutoRotate());
    this.on('logoutBtn',     () => this.logoutCurrentAccount());
    this.on('refreshAllBtn', () => this.refreshAllTokens());
    this.on('deleteAllBtn',  () => this.confirmAction('Xóa tất cả token?', () => this.removeAllTokens()));
    this.on('exportBtn',     () => this.exportTokens());
    this.on('importBtn',     () => document.getElementById('importFile')?.click());
    this.on('syncBackupBtn',  () => this.cloudBackup());
    this.on('syncRestoreBtn', () => this.cloudRestore());
    this.on('confirmOk',     () => { this._confirmCb?.(); this.hideModal('confirmModal'); });
    this.on('confirmCancel', () => this.hideModal('confirmModal'));
    this.on('pinModalOk',    () => this.resolvePinModal());
    this.on('pinModalCancel',() => { this._pinResolveCb?.(null); this.hideModal('pinModal'); });

    document.getElementById('importFile')?.addEventListener('change', e => this.importTokens(e));

    this.on('searchInput', e => this.handleSearch(e.target.value), 'input');
    this.on('clearSearch', () => this.clearSearch());

    this.on('tokenInput', e => { if (e.key === 'Enter') this.addToken(); }, 'keypress');
    this.on('pinModalInput', e => { if (e.key === 'Enter') this.resolvePinModal(); }, 'keypress');

    this.on('autoRotate', e => { this.autoRotate = e.target.checked; this.saveSettings(); this.updateRotateButton(); }, 'change');
    this.on('showNotifications', e => { this.showNotifications = e.target.checked; this.saveSettings(); }, 'change');

    // Theme buttons
    document.querySelectorAll('[data-theme-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.themePick;
        document.body.dataset.theme = t;
        chrome.storage.local.set({ discord_theme: t });
        this._syncThemeBtns(t);
      });
    });

    // Token list delegation
    document.getElementById('tokenList')?.addEventListener('click', e => {
      const btn  = e.target.closest('button[data-action]');
      const card = e.target.closest('.token-card');
      if (!btn || !card) return;
      e.preventDefault();
      const idx = parseInt(card.dataset.idx);
      if (isNaN(idx)) return;
      const action = btn.dataset.action;
      if (action === 'login')   this.loginWithToken(idx);
      if (action === 'copy')    this.copyToken(idx);
      if (action === 'refresh') this.refreshToken(idx);
      if (action === 'delete')  this.confirmAction(`Xóa token của "${this.tokens[idx]?.globalName}"?`, () => this.removeToken(idx));
    });
  }

  on(id, handler, event = 'click') {
    document.getElementById(id)?.addEventListener(event, handler);
  }

  /* ══════════════════════════════
     STATUS & MODALS
  ══════════════════════════════ */
  showStatus(msg, type = 'info', ms = 3500) {
    const el = document.getElementById('status');
    if (!el) return;
    el.textContent = msg;
    el.className = `status status-${type}`;
    el.classList.remove('hidden');
    clearTimeout(this._statusTimer);
    this._statusTimer = setTimeout(() => el.classList.add('hidden'), ms);
  }

  confirmAction(msg, cb) {
    document.getElementById('confirmMessage').textContent = msg;
    this._confirmCb = cb;
    this.showModal('confirmModal');
  }

  showModal(id)  { document.getElementById(id)?.classList.remove('hidden'); }
  hideModal(id)  { document.getElementById(id)?.classList.add('hidden'); }

  // Returns Promise<pin|null>
  promptPin() {
    return new Promise(resolve => {
      this._pinResolveCb = resolve;
      document.getElementById('pinModalInput').value = '';
      this.showModal('pinModal');
      setTimeout(() => document.getElementById('pinModalInput')?.focus(), 100);
    });
  }

  resolvePinModal() {
    const pin = document.getElementById('pinModalInput')?.value.trim();
    this._pinResolveCb?.(pin || null);
    this.hideModal('pinModal');
    this._pinResolveCb = null;
  }

  /* ══════════════════════════════
     RENDER TOKENS
  ══════════════════════════════ */
  async renderTokenList() {
    const list = document.getElementById('tokenList');
    if (!list) return;

    document.getElementById('tokenCount').textContent = this.tokens.length;

    if (this.tokens.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>
          </svg>
          <h3>Chưa có token nào</h3>
          <p>Nhấn "Lấy từ Discord" hoặc nhập thủ công</p>
        </div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    this.tokens.forEach((t, i) => {
      const status = t.isActive ? 'active' : (t.error ? 'invalid' : 'unknown');
      const badge  = t.isActive
        ? '<span class="badge badge-active">● Active</span>'
        : t.error
          ? `<span class="badge badge-invalid">✕ ${this.esc(t.error)}</span>`
          : '<span class="badge badge-unknown">○ Offline</span>';

      const card = document.createElement('div');
      card.className = `token-card${t.isActive ? ' is-active' : ''}`;
      card.dataset.idx = i;
      card.style.animationDelay = `${i * 40}ms`;

      const avatarSrc = t.avatar && t.id
        ? `https://cdn.discordapp.com/avatars/${t.id}/${t.avatar}.png`
        : null;

      card.innerHTML = `
        <div class="card-top">
          <div class="avatar-wrap">
            <div class="token-avatar">
              ${avatarSrc
                ? `<img src="${avatarSrc}" alt="av" onerror="this.parentElement.innerHTML='<svg viewBox=\\'0 0 24 24\\' fill=\\'none\\' stroke=\\'currentColor\\' stroke-width=\\'1.5\\' width=\\'22\\' height=\\'22\\'><path d=\\'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2\\'/><circle cx=\\'12\\' cy=\\'7\\' r=\\'4\\'/></svg>'">`
                : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="22" height="22"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`
              }
            </div>
            <span class="status-dot ${status}"></span>
          </div>
          <div class="token-identity">
            <div class="token-name">${this.esc(t.globalName || t.username || 'Unknown User')}</div>
            <div class="token-tag">@${this.esc(t.username || 'unknown')}</div>
          </div>
          ${badge}
        </div>

        <div class="card-info">
          <div class="info-item">
            <span class="info-label">ID</span>
            <span class="info-value" title="${this.esc(t.id || '—')}">${this.esc(t.id || '—')}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Username</span>
            <span class="info-value" title="${this.esc(t.username || '—')}">@${this.esc(t.username || '—')}</span>
          </div>
          <div class="info-item full-width">
            <span class="info-label">Email</span>
            <span class="info-value" title="${this.esc(t.email || 'Chưa có thông tin')}">${this.esc(t.email || '—')}</span>
          </div>
        </div>

        <div class="card-actions">
          <button class="btn btn-brand btn-sm" data-action="login" title="Đăng nhập">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
            Đăng nhập
          </button>
          <button class="btn btn-ghost btn-sm btn-icon-only" data-action="copy" title="Copy token">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <button class="btn btn-ghost btn-sm btn-icon-only" data-action="refresh" title="Refresh">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.5"/></svg>
          </button>
          <button class="btn btn-danger btn-sm btn-icon-only" data-action="delete" title="Xóa">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>`;

      frag.appendChild(card);
    });

    list.innerHTML = '';
    list.appendChild(frag);

    if (this.searchQuery) this.applySearch();
  }

  /* ══════════════════════════════
     STATS
  ══════════════════════════════ */
  updateStats() {
    const total   = this.tokens.length;
    const active  = this.tokens.filter(t => t.isActive).length;
    const invalid = this.tokens.filter(t => t.error).length;

    this._animNum('statTotal',   total);
    this._animNum('statActive',  active);
    this._animNum('statInvalid', invalid);
    document.getElementById('tokenCount').textContent = total;
  }

  _animNum(id, target) {
    const el = document.getElementById(id);
    if (!el) return;
    const start = parseInt(el.textContent) || 0;
    const t0 = performance.now();
    const step = now => {
      const p = Math.min((now - t0) / 400, 1);
      el.textContent = Math.round(start + (target - start) * p);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ══════════════════════════════
     ROTATE BUTTON
  ══════════════════════════════ */
  updateRotateButton() {
    const btn = document.getElementById('rotateBtn');
    if (!btn) return;
    if (this.autoRotate) {
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Stop Rotate`;
      btn.className = 'btn btn-danger';
    } else {
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.5"/></svg> Auto Rotate`;
      btn.className = 'btn btn-ghost';
    }
  }

  /* ══════════════════════════════
     SEARCH
  ══════════════════════════════ */
  handleSearch(q) {
    this.searchQuery = q.toLowerCase().trim();
    const clearBtn = document.getElementById('clearSearch');
    clearBtn?.classList.toggle('visible', this.searchQuery.length > 0);
    this.applySearch();
  }

  applySearch() {
    document.querySelectorAll('.token-card').forEach((card, i) => {
      if (!this.searchQuery) { card.classList.remove('search-hidden'); return; }
      const t = this.tokens[parseInt(card.dataset.idx)];
      if (!t) return;
      const match = [t.username, t.globalName, t.email, t.id, t.token.slice(0, 20)]
        .some(f => f && f.toString().toLowerCase().includes(this.searchQuery));
      card.classList.toggle('search-hidden', !match);
    });
  }

  clearSearch() {
    this.searchQuery = '';
    const si = document.getElementById('searchInput');
    if (si) si.value = '';
    document.getElementById('clearSearch')?.classList.remove('visible');
    document.querySelectorAll('.token-card').forEach(c => c.classList.remove('search-hidden'));
  }

  /* ══════════════════════════════
     DISCORD API
  ══════════════════════════════ */
  async getUserInfo(token) {
    try {
      const tryFetch = async (auth) => {
        const r = await fetch('https://discord.com/api/v9/users/@me', {
          headers: { Authorization: auth, 'Content-Type': 'application/json' }
        });
        return r;
      };

      let res = await tryFetch(token);
      if (!res.ok && res.status === 401) res = await tryFetch(`Bot ${token}`);

      if (res.ok) {
        const d = await res.json();
        return { id: d.id, username: d.username, global_name: d.global_name, email: d.email, avatar: d.avatar, error: null };
      }

      const errs = { 401: 'Token hết hạn', 403: 'Bị cấm', 429: 'Rate limited' };
      return { id: null, username: 'Unknown', global_name: 'Unknown User', email: '', avatar: null, error: errs[res.status] || `Lỗi ${res.status}` };
    } catch {
      return { id: null, username: 'Unknown', global_name: 'Unknown User', email: '', avatar: null, error: 'Mất kết nối' };
    }
  }

  /* ══════════════════════════════
     TOKEN CRUD
  ══════════════════════════════ */
  async getCurrentToken() {
    const btn = document.getElementById('getTokenBtn');
    this.setLoading(btn, true);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url?.includes('discord.com')) {
        this.showStatus('Vui lòng mở trang Discord trước!', 'error'); return;
      }

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        function: () => {
          try {
            let t = localStorage.getItem('token') || sessionStorage.getItem('token');
            if (!t || t === '""' || t === 'null') {
              for (const k of Object.keys(localStorage)) {
                const v = localStorage.getItem(k);
                if (v && v.length > 50 && v.includes('.')) { t = v; break; }
              }
            }
            if (!t && window.webpackChunkdiscord_app) {
              const mods = window.webpackChunkdiscord_app.push([[], {}, e => e]);
              for (const id in mods.c) {
                try {
                  const m = mods.c[id].exports;
                  if (m?.default?.getToken) { t = m.default.getToken(); break; }
                  if (m?.getToken)          { t = m.getToken(); break; }
                } catch {}
              }
            }
            if (t) {
              t = t.replace(/^["']|["']$/g, '').trim();
              if (t.length > 50) return t;
            }
            return null;
          } catch { return null; }
        }
      });

      const token = results[0]?.result;
      if (token) {
        document.getElementById('tokenInput').value = token;
        this.showStatus('Đã lấy token!', 'success');
      } else {
        this.showStatus('Không tìm thấy token. Hãy đăng nhập Discord!', 'error');
      }
    } catch (err) {
      this.showStatus('Lỗi: ' + err.message, 'error');
    } finally {
      this.setLoading(btn, false);
    }
  }

  async validateCurrentToken() {
    const inp = document.getElementById('tokenInput');
    const btn = document.getElementById('checkTokenBtn');
    if (!inp?.value?.trim()) { this.showStatus('Nhập token trước!', 'error'); return; }
    this.setLoading(btn, true);
    try {
      const info = await this.getUserInfo(inp.value.trim().replace(/^["']|["']$/g, ''));
      this.showStatus(info.error ? `Token không hợp lệ: ${info.error}` : `Hợp lệ — @${info.username}`, info.error ? 'error' : 'success');
    } finally {
      this.setLoading(btn, false);
    }
  }

  async addToken() {
    const inp = document.getElementById('tokenInput');
    const btn = document.getElementById('addTokenBtn');
    if (!inp?.value?.trim()) { this.showStatus('Nhập token!', 'error'); return; }

    this.setLoading(btn, true);
    try {
      const raw = inp.value.trim().replace(/^["']|["']$/g, '');
      if (raw.length < 50) { this.showStatus('Token không hợp lệ (quá ngắn)!', 'error'); return; }
      if (this.tokens.find(t => t.token === raw)) { this.showStatus('Token đã tồn tại!', 'error'); return; }

      const info = await this.getUserInfo(raw);
      const t = {
        id:         info.id || Date.now().toString(),
        token:      raw,
        username:   info.username || 'Unknown',
        globalName: info.global_name || info.username || 'Unknown User',
        email:      info.email || '',
        avatar:     info.avatar || null,
        isActive:   this.tokens.length === 0,
        addedAt:    Date.now(),
        error:      info.error || null
      };

      this.tokens.push(t);
      if (t.isActive) this.currentTokenIndex = this.tokens.length - 1;

      await this.saveSettings();
      await this.renderTokenList();
      this.updateStats();
      inp.value = '';
      this.showStatus(`Đã thêm token @${t.username}!`, 'success');
      if (this.showNotifications) this.notify(`Thêm token: ${t.globalName}`);
    } catch (err) {
      this.showStatus('Lỗi: ' + err.message, 'error');
    } finally {
      this.setLoading(btn, false);
    }
  }

  async refreshToken(idx) {
    const t = this.tokens[idx];
    if (!t) return;
    this.showStatus(`Đang refresh @${t.username}...`, 'info', 1500);
    const info = await this.getUserInfo(t.token);
    if (!info.error) {
      Object.assign(t, { username: info.username || t.username, globalName: info.global_name || t.globalName, avatar: info.avatar || t.avatar, error: null });
    } else {
      t.error = info.error;
    }
    await this.saveSettings();
    await this.renderTokenList();
    this.updateStats();
    this.showStatus(info.error ? `Lỗi: ${info.error}` : `Đã refresh @${t.username}`, info.error ? 'error' : 'success');
  }

  async refreshAllTokens() {
    this.showStatus('Đang làm mới tất cả...', 'info', 5000);
    for (let i = 0; i < this.tokens.length; i++) await this.refreshToken(i);
    this.showStatus('Đã làm mới xong!', 'success');
  }

  async removeToken(idx) {
    this.tokens.splice(idx, 1);
    if (this.currentTokenIndex >= idx && this.currentTokenIndex > 0) this.currentTokenIndex--;
    await this.saveSettings();
    await this.renderTokenList();
    this.updateStats();
    this.showStatus('Đã xóa token!', 'success');
  }

  async removeAllTokens() {
    this.tokens = [];
    this.currentTokenIndex = 0;
    await this.saveSettings();
    await this.renderTokenList();
    this.updateStats();
    this.showStatus('Đã xóa tất cả token!', 'success');
  }

  async copyToken(idx) {
    const t = this.tokens[idx];
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t.token);
      this.showStatus(`Đã copy token @${t.username}!`, 'success');
    } catch {
      this.showStatus('Không thể copy!', 'error');
    }
  }

  /* ══════════════════════════════
     LOGIN / LOGOUT
  ══════════════════════════════ */
  async loginWithToken(idx) {
    if (idx >= this.tokens.length || idx < 0) { this.showStatus('Token không tồn tại!', 'error'); return; }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url?.includes('discord.com')) { this.showStatus('Vui lòng mở trang Discord!', 'error'); return; }

      const t = this.tokens[idx];
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [t.token],
        function: tkn => {
          localStorage.removeItem('token');
          sessionStorage.removeItem('token');
          localStorage.setItem('token', `"${tkn}"`);
          setTimeout(() => location.reload(), 500);
        }
      });

      this.tokens.forEach((t2, i) => { t2.isActive = (i === idx); });
      this.currentTokenIndex = idx;
      await this.saveSettings();
      await this.renderTokenList();
      this.showStatus(`Đang đăng nhập @${t.username}...`, 'success');
      if (this.showNotifications) this.notify(`Đăng nhập: ${t.globalName}`);
    } catch (err) {
      this.showStatus('Lỗi đăng nhập: ' + err.message, 'error');
    }
  }

  async logoutCurrentAccount() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url?.includes('discord.com')) { this.showStatus('Vui lòng mở trang Discord!', 'error'); return; }

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        function: () => {
          ['token', 'auth'].forEach(k => localStorage.removeItem(k));
          setTimeout(() => location.reload(), 500);
        }
      });

      this.tokens.forEach(t => t.isActive = false);
      this.currentTokenIndex = 0;
      await this.saveSettings();
      await this.renderTokenList();
      this.showStatus('Đã logout!', 'success');
    } catch (err) {
      this.showStatus('Lỗi logout: ' + err.message, 'error');
    }
  }

  async toggleAutoRotate() {
    this.autoRotate = !this.autoRotate;
    const cb = document.getElementById('autoRotate');
    if (cb) cb.checked = this.autoRotate;
    await this.saveSettings();
    this.updateRotateButton();
    this.showStatus(this.autoRotate ? 'Đã bật Auto Rotate!' : 'Đã tắt Auto Rotate!', 'success');
  }

  /* ══════════════════════════════
     EXPORT / IMPORT
  ══════════════════════════════ */
  exportTokens() {
    if (!this.tokens.length) { this.showStatus('Không có token để xuất!', 'error'); return; }
    const data = JSON.stringify({ tokens: this.tokens, exported: Date.now() }, null, 2);
    const a = document.createElement('a');
    a.href = 'data:application/json,' + encodeURIComponent(data);
    a.download = `discord-tokens-${Date.now()}.json`;
    a.click();
    this.showStatus(`Xuất ${this.tokens.length} token!`, 'success');
  }

  async importTokens(ev) {
    const file = ev.target.files[0];
    if (!file) return;
    const btn = document.getElementById('importBtn');
    this.setLoading(btn, true);
    try {
      const text = await file.text();
      let data;
      if (text.includes('||')) {
        data = { tokens: text.split('\n').filter(l => l.trim()).map(l => {
          const p = l.split('||').map(x => x.trim());
          return { token: p[0], email: p[1] || '', username: p[2] || '', globalName: p[3] || p[2] || '' };
        })};
      } else {
        try { data = JSON.parse(text); }
        catch { data = { tokens: text.split('\n').filter(l => l.trim()).map(t => ({ token: t.trim() })) }; }
      }

      let count = 0;
      for (const td of (data.tokens || [])) {
        const raw = td.token?.trim();
        if (!raw || raw.length < 50 || this.tokens.find(t => t.token === raw)) continue;
        const info = await this.getUserInfo(raw);
        this.tokens.push({
          id: info.id || td.id || Date.now().toString() + Math.random(),
          token: raw,
          username: info.username || td.username || 'Unknown',
          globalName: info.global_name || td.globalName || 'Unknown',
          email: info.email || td.email || '',
          avatar: info.avatar || null,
          isActive: false,
          addedAt: Date.now(),
          error: info.error || null
        });
        count++;
      }

      await this.saveSettings();
      await this.renderTokenList();
      this.updateStats();
      this.showStatus(`Import ${count} token thành công!`, 'success');
    } catch (err) {
      this.showStatus('Lỗi import: ' + err.message, 'error');
    } finally {
      this.setLoading(btn, false);
      ev.target.value = '';
    }
  }

  /* ══════════════════════════════
     CLOUD SYNC (discord_users/)
  ══════════════════════════════ */
  loadSyncUserId() {
    chrome.storage.local.get(['discord_syncUserId', 'discord_syncLastTime'], data => {
      if (data.discord_syncUserId) document.getElementById('syncUserId').value = data.discord_syncUserId;
      if (data.discord_syncLastTime) {
        document.getElementById('syncLastTime').textContent =
          'Lần cuối: ' + new Date(data.discord_syncLastTime).toLocaleString('vi-VN');
      }
    });
  }

  getSyncInputs() {
    const userId = document.getElementById('syncUserId')?.value.trim();
    const pin    = document.getElementById('syncPin')?.value.trim() || null;
    if (!userId) { this.showStatus('Vui lòng nhập User ID!', 'error'); return null; }
    chrome.storage.local.set({ discord_syncUserId: userId });
    return { userId, pin };
  }

  async cloudBackup() {
    const inputs = this.getSyncInputs();
    if (!inputs) return;
    const btn = document.getElementById('syncBackupBtn');
    this.setLoading(btn, true);
    try {
      await DiscordCloudSync.backup(inputs.userId, this.tokens, inputs.pin || null);
      const now = Date.now();
      chrome.storage.local.set({ discord_syncLastTime: now });
      document.getElementById('syncLastTime').textContent = 'Lần cuối: ' + new Date(now).toLocaleString('vi-VN');
      this.showStatus(`Đã backup ${this.tokens.length} token lên Cloud!`, 'success');
    } catch (err) {
      this.showStatus('Backup thất bại: ' + err.message, 'error');
    } finally {
      this.setLoading(btn, false);
    }
  }

  async cloudRestore() {
    const inputs = this.getSyncInputs();
    if (!inputs) return;
    const btn = document.getElementById('syncRestoreBtn');
    this.setLoading(btn, true);
    try {
      let result = await DiscordCloudSync.restore(inputs.userId, inputs.pin || null);

      if (result === 'NEED_PIN' || (result?.tokens === undefined && result === null)) {
        const pin = await this.promptPin();
        if (!pin) { this.showStatus('Đã hủy restore.', 'info'); return; }
        result = await DiscordCloudSync.restore(inputs.userId, pin);
      }

      if (!result?.tokens?.length) { this.showStatus('Cloud không có dữ liệu Discord!', 'info'); return; }

      this.tokens = result.tokens;
      this.currentTokenIndex = 0;
      await this.saveSettings();
      await this.renderTokenList();
      this.updateStats();
      const now = Date.now();
      chrome.storage.local.set({ discord_syncLastTime: now });
      document.getElementById('syncLastTime').textContent = 'Lần cuối: ' + new Date(now).toLocaleString('vi-VN');
      this.showStatus(`Đã restore ${this.tokens.length} token từ Cloud!`, 'success');
    } catch (err) {
      if (err.message === 'NEED_PIN') {
        this.setLoading(btn, false);
        const pin = await this.promptPin();
        if (!pin) { this.showStatus('Đã hủy.', 'info'); return; }
        try {
          const result = await DiscordCloudSync.restore(inputs.userId, pin);
          this.tokens = result.tokens || [];
          this.currentTokenIndex = 0;
          await this.saveSettings();
          await this.renderTokenList();
          this.updateStats();
          this.showStatus(`Restore ${this.tokens.length} token thành công!`, 'success');
        } catch (err2) {
          this.showStatus('Sai PIN hoặc dữ liệu bị hỏng!', 'error');
        }
      } else {
        this.showStatus('Restore thất bại: ' + err.message, 'error');
      }
    } finally {
      this.setLoading(btn, false);
    }
  }

  /* ══════════════════════════════
     HELPERS
  ══════════════════════════════ */
  _syncThemeBtns(theme) {
    document.querySelectorAll('[data-theme-pick]').forEach(b => {
      b.classList.toggle('active', b.dataset.themePick === theme);
    });
  }

  esc(t) {
    if (!t) return '';
    const d = document.createElement('div');
    d.textContent = t;
    return d.innerHTML;
  }

  setLoading(btn, on) {
    if (!btn) return;
    btn.classList.toggle('loading', on);
    btn.disabled = on;
  }

  notify(msg) {
    try {
      chrome.notifications.create({
        type: 'basic', iconUrl: 'icons/icon48.png',
        title: 'Discord Token Manager', message: msg
      });
    } catch {}
  }
}

// Init
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { window.dtm = new DiscordTokenManager(); });
} else {
  window.dtm = new DiscordTokenManager();
}
