// popup.js — Chỉ làm UI. Mọi tải xuống chạy trong tab downloader.html

let currentClientId = null;
let currentMode = 'auto';
let currentResolvedData = null;

const $ = id => document.getElementById(id);

// ======= INIT =======
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  await initClientId();
  await detectCurrentPage();
  renderHistory();
  setupEventListeners();
});

// ======= SETTINGS =======
async function loadSettings() {
  const data = await storageGet(['theme', 'saveHistory', 'autoDetect', 'openAfterDownload']);
  const theme = data.theme || 'dark';
  document.body.dataset.theme = theme;
  updateThemePills(theme);
  if (data.saveHistory !== undefined) $('saveHistoryToggle').checked = data.saveHistory;
  if (data.autoDetect !== undefined) $('autoDetectToggle').checked = data.autoDetect;
  if (data.openAfterDownload !== undefined) $('openAfterDownload').checked = data.openAfterDownload;
}

function updateThemePills(theme) {
  document.querySelectorAll('.theme-pill').forEach(p => p.classList.remove('active'));
  document.querySelector(`[data-theme="${theme}"]`)?.classList.add('active');
}

// ======= CLIENT ID =======
async function initClientId() {
  setStatus('loading', 'Đang lấy Client ID...');
  const data = await storageGet('clientId');
  if (data.clientId) {
    currentClientId = data.clientId;
    $('clientIdInput').value = currentClientId;
    setStatus('ok', 'Đã kết nối', currentClientId.slice(0, 12) + '...');
    return;
  }
  await autoFetchClientId();
}

async function autoFetchClientId() {
  setStatus('loading', 'Tìm Client ID...');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url?.includes('soundcloud.com')) {
      const r = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_CLIENT_ID' }).catch(() => null);
      if (r?.clientId) {
        currentClientId = r.clientId;
        chrome.storage.local.set({ clientId: currentClientId });
        $('clientIdInput').value = currentClientId;
        setStatus('ok', 'Client ID tìm thấy!', currentClientId.slice(0, 12) + '...');
        showToast('✅ Client ID đã được tự động lấy!');
        return;
      }
    }
  } catch (e) {}

  const res = await sendBg({ type: 'GET_CLIENT_ID' });
  if (res?.clientId) {
    currentClientId = res.clientId;
    $('clientIdInput').value = currentClientId;
    setStatus('ok', 'Đã kết nối', currentClientId.slice(0, 12) + '...');
    return;
  }

  for (const id of ['cmgIawgsU6miJDulrCqmIYSIcnJUZeYQ', 'a3e059563d7fd3372b49b37f00a00bcf']) {
    try {
      const r = await sendBg({ type: 'FETCH', url: `https://api-v2.soundcloud.com/tracks/21087220?client_id=${id}` });
      if (r.success && r.data?.id) {
        currentClientId = id;
        chrome.storage.local.set({ clientId: id });
        $('clientIdInput').value = id;
        setStatus('ok', 'Đã kết nối (fallback)', id.slice(0, 12) + '...');
        return;
      }
    } catch (e) {}
  }

  setStatus('error', 'Không tìm thấy Client ID');
  addLog('Mở SoundCloud.com rồi nhấn "Tự lấy" để cập nhật Client ID', 'warn');
}

// ======= DETECT PAGE =======
async function detectCurrentPage() {
  const { autoDetect } = await storageGet('autoDetect');
  if (autoDetect === false) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.includes('soundcloud.com')) return;
    const info = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_INFO' }).catch(() => null);
    if (!info || info.type === 'unknown') return;

    $('currentPageSection').style.display = 'block';
    $('pageCardTitle').textContent = info.title || 'SoundCloud';
    $('pageCardUrl').textContent = info.url;
    $('pageCardType').textContent = { track: '🎵 Track', playlist: '🎵 Playlist', user: '👤 User' }[info.type] || '🔗 Link';
    $('urlInput').value = info.url;
    setMode({ track: 'single', playlist: 'playlist', user: 'user' }[info.type] || 'auto');
    $('currentPageCard').onclick = () => { $('urlInput').value = info.url; fetchInfo(); };
  } catch (e) {}
}

// ======= MODE =======
function setMode(mode) {
  currentMode = mode;
  document.querySelectorAll('.option-card').forEach(c => c.classList.remove('active'));
  document.querySelector(`[data-mode="${mode}"]`)?.classList.add('active');
}

// ======= FETCH INFO =======
async function fetchInfo() {
  const url = $('urlInput').value.trim();
  if (!url) { showToast('⚠️ Vui lòng nhập URL!'); return; }

  const data = await storageGet('clientId');
  currentClientId = data.clientId || currentClientId;
  if (!currentClientId) { showToast('❌ Chưa có Client ID!'); return; }

  $('fetchInfoBtn').disabled = true;
  $('fetchInfoBtn').innerHTML = `<span class="spinner"></span> Đang lấy thông tin<span class="loading-dots"></span>`;
  $('resultCard').classList.remove('visible');
  clearLog();
  addLog(`Resolving: ${url}`, 'info');

  const res = await sendBg({ type: 'RESOLVE_URL', url });
  $('fetchInfoBtn').disabled = false;
  $('fetchInfoBtn').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg> Lấy thông tin`;

  if (!res.success) {
    showToast('❌ ' + (res.error || 'Không thể resolve URL'));
    addLog('Lỗi: ' + (res.error || 'Không resolve được'), 'error');
    return;
  }

  currentResolvedData = res.data;
  displayResult(res.data);
  addLog(`Loại: ${res.data.kind} | ID: ${res.data.id}`, 'info');
  const modeMap = { track: 'single', playlist: 'playlist', user: 'user' };
  if (modeMap[res.data.kind]) setMode(modeMap[res.data.kind]);
}

// ======= DISPLAY RESULT =======
function displayResult(data) {
  $('resultCard').classList.add('visible');
  $('logSection').classList.add('visible');

  const thumb = (data.artwork_url || data.avatar_url || data.user?.avatar_url || '')
    .replace('-large', '-t200x200').replace('-crop', '-t200x200');
  $('resultThumb').src = thumb;
  $('resultThumb').onerror = () => { $('resultThumb').style.display = 'none'; };

  if (data.kind === 'track') {
    $('resultBadge').textContent = 'TRACK';
    $('resultTitle').textContent = data.title || 'Unknown Track';
    $('resultArtist').textContent = data.user?.username || '';
    $('resultDuration').innerHTML = `⏱ ${formatDuration(data.duration)}`;
    $('resultPlays').innerHTML = `👁 ${(data.playback_count || 0).toLocaleString()}`;
    $('resultCount').style.display = 'none';
    $('downloadBtn').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download MP3`;
  } else if (data.kind === 'playlist') {
    $('resultBadge').textContent = 'PLAYLIST';
    $('resultTitle').textContent = data.title || 'Unknown Playlist';
    $('resultArtist').textContent = data.user?.username || '';
    $('resultDuration').innerHTML = `⏱ ${formatDuration(data.duration)}`;
    $('resultPlays').style.display = 'none';
    $('resultCount').innerHTML = `🎵 ${data.track_count || data.tracks?.length || 0} tracks`;
    $('downloadBtn').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download ZIP`;
  } else if (data.kind === 'user') {
    $('resultBadge').textContent = 'USER';
    $('resultTitle').textContent = data.username || 'Unknown';
    $('resultArtist').textContent = `${(data.followers_count || 0).toLocaleString()} followers`;
    $('resultDuration').style.display = 'none';
    $('resultPlays').style.display = 'none';
    $('resultCount').innerHTML = `🎵 ${(data.track_count || 0).toLocaleString()} tracks`;
    $('downloadBtn').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download ZIP`;
  }

  // Station
  if (data.kind === 'station') {
    $('resultBadge').textContent = 'STATION';
    $('resultTitle').textContent = data.title || 'Mixed For You';
    $('resultArtist').textContent = data.user?.username || 'SoundCloud';
    $('resultDuration').style.display = 'none';
    $('resultPlays').style.display = 'none';
    $('resultCount').innerHTML = '🎵 ' + (data.track_count || '?') + ' tracks';
    $('downloadBtn').innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download ZIP';
  }

  if (data.kind === 'station') {
    $('resultBadge').textContent = 'STATION';
    $('resultTitle').textContent = data.title || 'Mixed For You';
    $('resultArtist').textContent = 'SoundCloud Station';
    $('resultDuration').style.display = 'none';
    $('resultPlays').style.display = 'none';
    $('resultCount').innerHTML = '🎵 ' + (data.track_count || '?') + ' tracks';
    $('downloadBtn').innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download ZIP';
  }

  $('openSCBtn').onclick = () => chrome.tabs.create({ url: data.permalink_url || $('urlInput').value });
}

// ======= START DOWNLOAD =======
async function startDownload() {
  if (!currentResolvedData) { showToast('⚠️ Chưa lấy thông tin!'); return; }
  const data = await storageGet('clientId');
  currentClientId = data.clientId || currentClientId;
  if (!currentClientId) { showToast('❌ Chưa có Client ID!'); return; }

  const d = currentResolvedData;

  // Single track: tải thẳng bằng chrome.downloads, không mở tab
  if (d.kind === 'track' && !d._stationUrn) {
    await downloadSingleTrack(d);
    return;
  }

  // Playlist / User / Station: mở tab downloader
  const job = { kind: d.kind, title: d.title || d.username || 'Unknown', data: d };
  const res = await sendBg({ type: 'OPEN_DOWNLOADER', job });
  if (!res.success) { showToast('❌ ' + (res.error || 'Không mở được tab')); return; }
  showToast('🚀 Đã mở tab tải xuống!');
}

async function downloadSingleTrack(trackData) {
  $('downloadBtn').disabled = true;
  $('downloadBtn').innerHTML = '<span class="spinner"></span> Đang tải...';
  $('logSection').classList.add('visible');
  addLog('Lấy stream URL...', 'info');

  try {
    const v2res = await sendBg({ type: 'FETCH',
      url: 'https://api-v2.soundcloud.com/tracks/' + trackData.id + '?client_id=' + currentClientId });
    if (!v2res.success || !v2res.data?.id) throw new Error('Không lấy được track data');
    const v2 = v2res.data;

    const tc = v2.media?.transcodings?.find(t => t.format?.protocol === 'progressive');
    if (!tc?.url) throw new Error('Không có stream (track bị private?)');

    const sdRes = await sendBg({ type: 'FETCH', url: tc.url + '?client_id=' + currentClientId });
    if (!sdRes.success || !sdRes.data?.url) throw new Error('Không lấy được CDN URL');

    const filename = 'SoundCloud/' + sanitize(v2.title || trackData.title) + '.mp3';
    addLog('Đang tải: ' + v2.title, 'info');

    await sendBg({ type: 'DOWNLOAD_URL', url: sdRes.data.url, filename });
    addLog('✅ Đã tải: ' + v2.title, 'success');
    showToast('✅ Đang tải: ' + v2.title);

    chrome.storage.local.get('downloadHistory', (hdata) => {
      const h = hdata.downloadHistory || [];
      h.unshift({ title: v2.title, type: 'track', done: 1, failed: 0, timestamp: Date.now() });
      if (h.length > 50) h.splice(50);
      chrome.storage.local.set({ downloadHistory: h });
    });
  } catch(e) {
    addLog('❌ ' + e.message, 'error');
    showToast('❌ ' + e.message);
  } finally {
    $('downloadBtn').disabled = false;
    $('downloadBtn').innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download MP3';
  }
}

function sanitize(n) {
  if (!n) return 'Unknown';
  return n.replace(/[<>":\/|?* -]/g, '').replace(/\s+/g, ' ').trim().substring(0, 100) || 'Unknown';
}
// ======= HISTORY =======
async function renderHistory() {
  const { downloadHistory: history = [] } = await storageGet('downloadHistory');
  const container = $('historyList');
  if (!history.length) {
    container.innerHTML = `<div class="empty-state">
      <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor" opacity=".3"><path d="M13 3a9 9 0 100 18A9 9 0 0013 3zm0 16c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7zm.5-11H12v6l5.25 3.15.75-1.23-4.5-2.67V8z"/></svg>
      <p>Chưa có lịch sử tải</p>
    </div>`;
    return;
  }
  const icons = {
    track: `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v9.28a4.39 4.39 0 00-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z"/></svg>`,
    playlist: `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2z"/></svg>`,
    user: `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`
  };
  container.innerHTML = history.slice(0, 30).map(item => `
    <div class="history-item">
      <div class="history-icon">${icons[item.type] || icons.track}</div>
      <div class="history-info">
        <div class="history-title">${escHtml(item.title || 'Unknown')}</div>
        <div class="history-time">${timeAgo(item.timestamp)} · ${item.done || 0} tracks</div>
      </div>
      <span class="history-status ${item.done > 0 ? 'done' : 'fail'}">${item.done > 0 ? 'Done' : 'Fail'}</span>
    </div>
  `).join('');
}

// ======= UI HELPERS =======
function setStatus(type, text, id = '') {
  $('statusDot').className = 'status-dot' + (type === 'loading' ? ' warning' : type === 'error' ? ' error' : '');
  $('statusText').textContent = text;
  $('statusId').textContent = id;
  $('footerStatus').textContent = text;
}

function addLog(msg, level = 'info') {
  const logSection = $('logSection');
  logSection.classList.add('visible');
  const line = document.createElement('div');
  line.className = `log-line ${level}`;
  const now = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  line.innerHTML = `<span class="log-time">[${now}]</span><span class="log-msg">${escHtml(msg)}</span>`;
  logSection.appendChild(line);
  logSection.scrollTop = logSection.scrollHeight;
}

function clearLog() { $('logSection').innerHTML = ''; }

function showToast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

function formatDuration(ms) {
  if (!ms) return '--:--';
  const s = Math.floor(ms/1000), m = Math.floor(s/60), h = Math.floor(m/60);
  return h > 0 ? `${h}:${pad(m%60)}:${pad(s%60)}` : `${m}:${pad(s%60)}`;
}
function pad(n) { return String(n).padStart(2, '0'); }
function timeAgo(ts) {
  const m = Math.floor((Date.now()-ts)/60000), h = Math.floor(m/60), d = Math.floor(h/24);
  return d > 0 ? `${d} ngày trước` : h > 0 ? `${h} giờ trước` : m > 0 ? `${m} phút trước` : 'Vừa xong';
}
function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function sendBg(msg) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(msg, r => {
      if (chrome.runtime.lastError) resolve({ success: false, error: chrome.runtime.lastError.message });
      else resolve(r || { success: false });
    });
  });
}
function storageGet(keys) { return new Promise(r => chrome.storage.local.get(keys, r)); }

// ======= EVENT LISTENERS =======
function setupEventListeners() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      $(`tab-${tab.dataset.tab}`).classList.add('active');
      if (tab.dataset.tab === 'history') renderHistory();
    });
  });

  document.querySelectorAll('.option-card').forEach(c => {
    c.addEventListener('click', () => setMode(c.dataset.mode));
  });

  $('fetchInfoBtn').addEventListener('click', fetchInfo);
  $('urlInput').addEventListener('keydown', e => { if (e.key === 'Enter') fetchInfo(); });
  $('downloadBtn').addEventListener('click', startDownload);

  // Xóa cancelBtn khỏi popup vì cancel nằm trong tab downloader
  const cancelBtn = $('cancelBtn');
  if (cancelBtn) cancelBtn.style.display = 'none';

  $('pasteBtn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      $('urlInput').value = text.trim();
      showToast('📋 Đã dán!');
      if (text.includes('soundcloud.com') || text.includes('snd.sc')) fetchInfo();
    } catch (e) { showToast('❌ Không thể đọc clipboard'); }
  });

  document.querySelectorAll('.theme-pill').forEach(p => {
    p.addEventListener('click', () => {
      const theme = p.dataset.theme;
      document.body.dataset.theme = theme;
      chrome.storage.local.set({ theme });
      updateThemePills(theme);
      showToast(`🎨 ${theme}`);
    });
  });

  $('themeToggleBtn').addEventListener('click', () => {
    const themes = ['dark', 'light', 'ocean', 'forest', 'rose'];
    const cur = document.body.dataset.theme || 'dark';
    const next = themes[(themes.indexOf(cur) + 1) % themes.length];
    document.body.dataset.theme = next;
    chrome.storage.local.set({ theme: next });
    updateThemePills(next);
    showToast(`🎨 ${next}`);
  });

  $('autoGetIdBtn').addEventListener('click', async () => {
    await chrome.storage.local.remove('clientId');
    currentClientId = null;
    await autoFetchClientId();
  });
  $('saveIdBtn').addEventListener('click', async () => {
    const id = $('clientIdInput').value.trim();
    if (!id) { showToast('❌ Nhập Client ID!'); return; }
    currentClientId = id;
    chrome.storage.local.set({ clientId: id });
    setStatus('ok', 'Đã lưu', id.slice(0, 12) + '...');
    showToast('✅ Đã lưu Client ID!');
  });

  $('saveHistoryToggle').addEventListener('change', e => chrome.storage.local.set({ saveHistory: e.target.checked }));
  $('autoDetectToggle').addEventListener('change', e => chrome.storage.local.set({ autoDetect: e.target.checked }));
  $('openAfterDownload').addEventListener('change', e => chrome.storage.local.set({ openAfterDownload: e.target.checked }));

  $('clearHistoryBtn').addEventListener('click', async () => {
    await chrome.storage.local.remove('downloadHistory');
    renderHistory();
    showToast('🗑️ Đã xóa lịch sử!');
  });
  $('historyBtn').addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelector('[data-tab="history"]').classList.add('active');
    $('tab-history').classList.add('active');
    renderHistory();
  });
  $('refreshBtn').addEventListener('click', async () => {
    await detectCurrentPage();
    showToast('🔄 Đã làm mới!');
  });
  $('openDownloadsBtn').addEventListener('click', () => chrome.downloads.showDefaultFolder());
  $('creditsBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('credits.html') });
  });
}
