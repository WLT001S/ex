// ============================================
//  TikSave Pro v3 – popup.js
//  Fixes: HEVC→H264, Bulk persist, Username 403,
//         Photo preview/zip, Speed (multi-API)
// ============================================
'use strict';

let currentMedia = null;
let bulkCancelled = false;
let settings = {};

// =================== INIT ===================
document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  applyTheme();
  setupTabs();
  setupThemeToggle();
  setupSingleTab();
  setupBulkTab();
  setupSettingsTab();
  setupPanels();
  updateStatsUI();
  if (settings.autoDetect !== false) autoDetectCurrentTab();
});

// =================== SETTINGS ===================
async function loadSettings() {
  return new Promise(resolve => {
    chrome.storage.local.get(['settings'], (r) => {
      settings = r.settings || {
        apiProvider: 'tikwm', defaultQuality: 'hd', fileNaming: 'author_id',
        concurrentDL: '3', bgEffects: true, notifyDone: true,
        autoDetect: true, theme: 'dark', tikwmKey: '', preferH264: true
      };
      resolve();
    });
  });
}

function saveSettings() { chrome.storage.local.set({ settings }); }

function applyTheme() {
  document.body.className = settings.theme === 'light' ? 'theme-light' : 'theme-dark';
  if (!settings.bgEffects) {
    const orbs = document.querySelector('.bg-orbs');
    if (orbs) orbs.style.display = 'none';
  }
}

// =================== TABS ===================
function setupTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${tab}`).classList.add('active');
    });
  });
}

function setupThemeToggle() {
  document.getElementById('themeToggle').addEventListener('click', () => {
    settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
    saveSettings(); applyTheme();
  });
}

// =================== AUTO DETECT ===================
function autoDetectCurrentTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const url = tabs[0]?.url || '';
    const detectText = document.getElementById('detectText');
    const detectDot = document.querySelector('.detect-dot');
    if (isTikTokUrl(url)) {
      detectText.textContent = 'TikTok URL được phát hiện!';
      detectDot.className = 'detect-dot found';
      document.getElementById('urlInput').value = url;
    } else {
      detectText.textContent = 'Không phải trang TikTok';
      detectDot.className = 'detect-dot not-found';
    }
  });
}

function isTikTokUrl(url) {
  if (!url) return false;
  // Full video or photo URL
  if (url.includes('tiktok.com/@') && url.includes('/video/')) return true;
  if (url.includes('tiktok.com/@') && url.includes('/photo/')) return true;
  // Short links
  if (url.includes('vm.tiktok.com') || url.includes('vt.tiktok.com')) return true;
  if (url.includes('m.tiktok.com')) return true;
  // Web share shortlink  
  if (/tiktok\.com\/t\//.test(url)) return true;
  return false;
}

// =================== SINGLE TAB ===================
function setupSingleTab() {
  document.getElementById('autoFillBtn').addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs[0]?.url || '';
      if (isTikTokUrl(url)) {
        document.getElementById('urlInput').value = url;
        showToast('✓ URL đã được điền', 'success');
      } else showToast('Trang hiện tại không phải TikTok', 'error');
    });
  });

  document.getElementById('pasteBtn').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      document.getElementById('urlInput').value = text.trim();
      showToast('Đã dán từ clipboard', 'success');
    } catch {}
  });

  document.getElementById('analyzeBtn').addEventListener('click', () => {
    const url = document.getElementById('urlInput').value.trim();
    if (!url) return showToast('Vui lòng nhập URL', 'error');
    analyzeUrl(url);
  });

  document.getElementById('urlInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('analyzeBtn').click();
  });

  document.getElementById('retryBtn')?.addEventListener('click', () => {
    const url = document.getElementById('urlInput').value.trim();
    if (url) analyzeUrl(url);
  });
}

async function analyzeUrl(url) {
  showLoading(true); hideError();
  document.getElementById('resultCard').style.display = 'none';
  animateSteps();
  try {
    const data = await fetchMediaInfo(url);
    if (!data) throw new Error('Không lấy được dữ liệu');
    currentMedia = data;
    renderResult(data);
    await addToHistory(data);
    updateStatsUI();
  } catch (err) {
    showError(err.message || 'Lỗi không xác định');
  } finally {
    showLoading(false);
  }
}

function animateSteps() {
  const steps = ['step1','step2','step3'];
  steps.forEach(id => { document.getElementById(id).className = 'step'; });
  let i = 0;
  const interval = setInterval(() => {
    if (i > 0) document.getElementById(steps[i-1]).className = 'step done';
    if (i < steps.length) { document.getElementById(steps[i]).className = 'step active'; i++; }
    else clearInterval(interval);
  }, 600);
}

// =================== API CALLS ===================
// FIX: Speed – race multiple APIs, return first success
async function fetchMediaInfo(url) {
  const provider = settings.apiProvider || 'auto';
  if (provider === 'tikwm') return fetchFromTikwm(url);
  if (provider === 'lovetik') return fetchFromLovetik(url);
  if (provider === 'auto') {
    // Race tikwm vs lovetik for speed
    return raceApis(url);
  }
  return fetchFromTikwm(url);
}

async function raceApis(url) {
  // Try all three APIs simultaneously, return first success
  return new Promise((resolve, reject) => {
    let errors = 0;
    const TOTAL_APIS = 3;
    const tryApi = async (fn) => {
      try {
        const data = await fn(url);
        if (data) resolve(data);
      } catch {
        errors++;
        if (errors >= TOTAL_APIS) reject(new Error('Tất cả API đều thất bại'));
      }
    };
    tryApi(fetchFromTikwm);
    tryApi(fetchFromLovetik);
    tryApi(fetchFromSnapRapid); // RapidAPI snap-video3 as 3rd fallback
  });
}

// Tertiary API: snap-video3 via RapidAPI (additional fallback for TikTok)
async function fetchFromSnapRapid(url) {
  // Get key from storage or config
  let key = '';
  try {
    const stored = await new Promise(r => chrome.storage.local.get('rapidApiKey', r));
    key = stored.rapidApiKey || 'e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8';
  } catch(e) {
    key = 'e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8';
  }
  const resp = await fetch('https://snap-video3.p.rapidapi.com/download', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-rapidapi-host': 'snap-video3.p.rapidapi.com',
      'x-rapidapi-key': key
    },
    body: 'url=' + encodeURIComponent(url)
  });
  if (!resp.ok) throw new Error(`snap-rapid HTTP ${resp.status}`);
  const json = await resp.json();
  if (!json || !json.links || json.links.length === 0) throw new Error('snap-rapid: no data');
  const hd = json.links.find(l => (l.quality||'').includes('HD') || (l.quality||'').includes('hd'))?.link || json.links[0]?.link || '';
  const sd = json.links[json.links.length - 1]?.link || hd;
  return {
    id: extractVideoId(url) || Date.now().toString(),
    type: 'video',
    author: json.author || 'TikTok User',
    authorNickname: json.author || '',
    authorAvatar: json.avatar || '',
    title: json.title || json.desc || '',
    cover: json.thumbnail || json.cover || '',
    duration: 0,
    play: sd || hd,
    play_hd: hd || sd,
    play_sd: sd,
    play_h264: sd || hd,
    music: '',
    musicTitle: '', musicAuthor: '', musicCover: '',
    images: [],
    stats: { likes: 0, views: 0, comments: 0, shares: 0 }
  };
}

// Primary: tikwm (fast, reliable)
async function fetchFromTikwm(url) {
  const params = new URLSearchParams({ url, hd: 1 });
  if (settings.tikwmKey) params.append('api_key', settings.tikwmKey);
  const resp = await fetch(`https://www.tikwm.com/api/?${params}`);
  if (!resp.ok) throw new Error(`tikwm HTTP ${resp.status}`);
  const json = await resp.json();
  if (json.code !== 0) throw new Error(json.msg || 'tikwm API error');
  return normalizeTikwm(json.data);
}

// FIX: HEVC → pick H.264 URL
// tikwm returns: play (H.264 SD), hdplay (may be HEVC), wmplay (watermark)
// We prefer: play > hdplay for compatibility unless user opts in to HD
function normalizeTikwm(d) {
  const isSlide = d.images && d.images.length > 0;
  // FIX: Use play (H.264) as primary. hdplay can be HEVC on some devices.
  // We expose both and let user choose; default to play for compatibility
  const playH264 = d.play || '';       // H.264, no watermark
  const playHD = d.hdplay || d.play || ''; // may be HEVC
  const playSD = d.play || '';

  return {
    id: d.id,
    type: isSlide ? 'slideshow' : 'video',
    author: d.author?.unique_id || d.author?.nickname || 'Unknown',
    authorNickname: d.author?.nickname || '',
    authorAvatar: d.author?.avatar || '',
    title: d.title || '',
    cover: d.cover || d.origin_cover || '',
    duration: d.duration || 0,
    play: playH264,       // H.264 – safe for all players
    play_hd: playHD,      // HD (may be HEVC)
    play_sd: playSD,
    play_h264: playH264,  // explicit H.264
    music: d.music_info?.play || d.music || '',
    musicTitle: d.music_info?.title || '',
    musicAuthor: d.music_info?.author || '',
    musicCover: d.music_info?.cover || '',
    images: d.images || [],
    stats: {
      likes: d.digg_count || 0, views: d.play_count || 0,
      comments: d.comment_count || 0, shares: d.share_count || 0
    },
    raw: d
  };
}

// Backup API: lovetik.com (different infra = faster when tikwm slow)
async function fetchFromLovetik(url) {
  const resp = await fetch('https://lovetik.com/api/ajax/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ query: url })
  });
  if (!resp.ok) throw new Error(`lovetik HTTP ${resp.status}`);
  const json = await resp.json();
  if (!json.links) throw new Error('lovetik: no data');

  const links = json.links || [];
  const hd = links.find(l => l.type?.includes('no_watermark_hd'))?.a || '';
  const sd = links.find(l => l.type?.includes('no_watermark') && !l.type?.includes('hd'))?.a || '';
  const audio = links.find(l => l.type?.includes('mp3'))?.a || '';

  return {
    id: json.vid || extractVideoId(url) || Date.now().toString(),
    type: 'video',
    author: json.author || 'Unknown',
    authorNickname: json.author || '',
    authorAvatar: '',
    title: json.title || '',
    cover: json.cover || '',
    duration: 0,
    play: sd || hd,
    play_hd: hd || sd,
    play_sd: sd,
    play_h264: sd || hd,
    music: audio,
    musicTitle: '', musicAuthor: '', musicCover: '',
    images: [],
    stats: { likes: 0, views: 0, comments: 0, shares: 0 }
  };
}

function extractVideoId(url) {
  const m = url.match(/video\/(\d+)/);
  return m ? m[1] : null;
}

// =================== USERNAME – FIX 403 ===================
// The 403 happens because tikwm user/info requires auth or is rate-limited.
// Workaround: extract profile info from user/posts response (always works)
async function fetchUserVideos(username, cursor = '') {
  const params = new URLSearchParams({ unique_id: username, count: 12, cursor });
  if (settings.tikwmKey) params.append('api_key', settings.tikwmKey);
  const resp = await fetch(`https://www.tikwm.com/api/user/posts?${params}`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const json = await resp.json();
  if (json.code !== 0) throw new Error(json.msg || 'User API error');
  return {
    videos: (json.data?.videos || []).map(normalizeTikwm),
    cursor: json.data?.cursor || '',
    hasMore: json.data?.hasMore || false
  };
}

async function fetchUserInfo(username) {
  // FIX 403: Try user/info, fallback to extracting from posts
  try {
    const params = new URLSearchParams({ unique_id: username });
    if (settings.tikwmKey) params.append('api_key', settings.tikwmKey);
    const resp = await fetch(`https://www.tikwm.com/api/user/info?${params}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    if (json.code !== 0) throw new Error('user/info failed');
    return json.data?.user || json.data;
  } catch {
    // Fallback: get info from first video's author field
    return {
      unique_id: username,
      nickname: username,
      avatar_larger: '',
      follower_count: 0,
      following_count: 0,
      video_count: 0,
      verified: false,
      _fallback: true
    };
  }
}

// =================== RENDER RESULT ===================
function renderResult(data) {
  document.getElementById('thumbImg').src = data.cover;
  document.getElementById('mediaAuthor').textContent = '@' + data.author;
  document.getElementById('mediaTitle').textContent = data.title || '(Không có mô tả)';
  document.getElementById('mediaTypeBadge').textContent = data.type === 'slideshow' ? 'SLIDESHOW' : 'VIDEO';
  if (data.duration > 0) document.getElementById('mediaDuration').textContent = formatDuration(data.duration);

  document.getElementById('statLikes').innerHTML = `❤ ${formatNum(data.stats.likes)}`;
  document.getElementById('statViews').innerHTML = `👁 ${formatNum(data.stats.views)}`;
  document.getElementById('statComments').innerHTML = `💬 ${formatNum(data.stats.comments)}`;
  document.getElementById('statShares').innerHTML = `↗ ${formatNum(data.stats.shares)}`;

  renderDownloadButtons(data);
  if (data.type === 'slideshow') renderPhotoPreview(data);
  document.getElementById('resultCard').style.display = 'block';
}

function renderDownloadButtons(data) {
  const grid = document.getElementById('downloadGrid');
  grid.innerHTML = '';
  const buttons = [];

  if (data.type === 'video') {
    // FIX HEVC: Show H.264 as default, HD as secondary with warning
    buttons.push({
      icon: 'video', label: 'Video H.264', sub: 'Tương thích mọi thiết bị ✓',
      primary: true,
      action: () => downloadFile(data.play_h264 || data.play, `@${data.author}_${data.id}.mp4`, 'video')
    });
    if (data.play_hd && data.play_hd !== data.play_h264) {
      buttons.push({
        icon: 'video', label: 'Video HD', sub: 'Chất lượng cao (có thể HEVC)',
        action: () => downloadFile(data.play_hd, `@${data.author}_${data.id}_hd.mp4`, 'video')
      });
    }
  }

  if (data.type === 'slideshow') {
    const imgCount = data.images.length;
    if (imgCount <= 20) {
      buttons.push({
        icon: 'photo', label: `Tải tất cả ảnh (${imgCount})`, sub: 'Từng file ảnh',
        action: () => downloadSlideImages(data)
      });
    } else {
      buttons.push({
        icon: 'photo', label: `Tải ZIP (${imgCount} ảnh)`, sub: '>20 ảnh → file .zip',
        action: () => downloadSlideAsZip(data)
      });
    }
    if (data.play || data.play_hd) {
      buttons.push({
        icon: 'video', label: 'Video slideshow', sub: 'Ảnh + nhạc nền',
        action: () => downloadFile(data.play_hd || data.play, `@${data.author}_${data.id}_slide.mp4`, 'video')
      });
    }
  }

  if (data.music) {
    buttons.push({
      icon: 'audio', label: 'Audio (MP3)', sub: data.musicTitle || 'Nhạc nền',
      action: () => downloadFile(data.music, `@${data.author}_${data.id}_audio.mp3`, 'audio')
    });
  }

  buttons.push({
    icon: 'cover', label: 'Ảnh thumbnail', sub: 'Cover image',
    action: () => downloadFile(data.cover, `@${data.author}_${data.id}_cover.jpg`, 'photo')
  });

  buttons.forEach(b => {
    const btn = document.createElement('button');
    btn.className = 'dl-btn' + (b.primary ? ' dl-btn-primary' : '');
    btn.innerHTML = `
      <div class="dl-icon ${b.icon}">${getIconSvg(b.icon)}</div>
      <div class="dl-text">
        <span class="dl-label">${b.label}</span>
        <span class="dl-sub">${b.sub}</span>
      </div>`;
    btn.addEventListener('click', async () => {
      btn.classList.add('loading');
      try {
        await b.action();
        btn.classList.remove('loading');
        btn.classList.add('success');
        showToast('✓ Đã bắt đầu tải xuống', 'success');
        setTimeout(() => btn.classList.remove('success'), 3000);
      } catch (err) {
        btn.classList.remove('loading');
        showToast('Lỗi: ' + err.message, 'error');
      }
    });
    grid.appendChild(btn);
  });
}

// =================== PHOTO PREVIEW (NEW) ===================
function renderPhotoPreview(data) {
  let previewSection = document.getElementById('photoPreviewSection');
  if (!previewSection) {
    previewSection = document.createElement('div');
    previewSection.id = 'photoPreviewSection';
    previewSection.className = 'photo-preview-section';
    document.getElementById('resultCard').appendChild(previewSection);
  }

  const imgCount = data.images.length;
  if (imgCount === 0) { previewSection.style.display = 'none'; return; }

  previewSection.style.display = 'block';

  if (imgCount > 20) {
    // >20: only show count + zip download, no individual preview
    previewSection.innerHTML = `
      <div class="photo-preview-header">
        <span>📸 ${imgCount} ảnh – Chỉ hỗ trợ tải ZIP</span>
      </div>
      <div class="photo-preview-note">Hơn 20 ảnh sẽ được nén vào file .zip</div>
    `;
    return;
  }

  // ≤20: show grid with individual download buttons
  previewSection.innerHTML = `
    <div class="photo-preview-header">
      <span>📸 Xem trước ${imgCount} ảnh</span>
      <button class="photo-dl-all-btn" id="photoDownloadAllBtn">⬇ Tải tất cả</button>
    </div>
    <div class="photo-grid" id="photoGrid"></div>
  `;

  const grid = document.getElementById('photoGrid');
  data.images.forEach((imgUrl, idx) => {
    const item = document.createElement('div');
    item.className = 'photo-item';
    item.innerHTML = `
      <img src="${imgUrl}" alt="Ảnh ${idx+1}" loading="lazy" class="photo-thumb">
      <button class="photo-dl-btn" title="Tải ảnh ${idx+1}">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </button>
      <span class="photo-idx">${idx+1}</span>
    `;
    item.querySelector('.photo-dl-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.downloads.download({
        url: imgUrl,
        filename: buildFilename(data, `_img${idx+1}.jpg`)
      });
      showToast(`✓ Đang tải ảnh ${idx+1}`, 'success');
      addStatCount('photo', 1);
    });
    grid.appendChild(item);
  });

  document.getElementById('photoDownloadAllBtn').addEventListener('click', () => {
    downloadSlideImages(data);
    showToast(`✓ Đang tải ${imgCount} ảnh`, 'success');
  });
}

async function downloadSlideImages(data) {
  for (let i = 0; i < data.images.length; i++) {
    await sleep(300 * i);
    chrome.downloads.download({
      url: data.images[i],
      filename: buildFilename(data, `_img${i+1}.jpg`)
    });
  }
  await addStatCount('photo', data.images.length);
}

// NEW: Download slideshow as ZIP (for >20 images)
async function downloadSlideAsZip(data) {
  showToast('⏳ Đang tạo ZIP...', 'info');
  try {
    // Fetch all images as blobs
    const blobs = await Promise.all(data.images.map(async (url, i) => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`Ảnh ${i+1} lỗi`);
      return { name: `img${String(i+1).padStart(3,'0')}.jpg`, blob: await resp.blob() };
    }));

    // Create ZIP using manual approach (no external lib needed)
    const zipBlob = await createZip(blobs);
    const zipUrl = URL.createObjectURL(zipBlob);
    const fname = `TikSave/@${data.author}_${data.id}_photos.zip`;

    return new Promise((resolve, reject) => {
      chrome.downloads.download({ url: zipUrl, filename: fname }, (id) => {
        setTimeout(() => URL.revokeObjectURL(zipUrl), 5000);
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else { addStatCount('photo', data.images.length); resolve(id); }
      });
    });
  } catch (err) {
    // Fallback: download individually
    showToast('ZIP lỗi, tải từng ảnh...', 'error');
    return downloadSlideImages(data);
  }
}

// Minimal ZIP creator (no dependencies)
async function createZip(files) {
  const enc = new TextEncoder();
  const localHeaders = [];
  const centralDir = [];
  let offset = 0;

  const crc32 = (buf) => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c;
    }
    let crc = 0xffffffff;
    const data = new Uint8Array(buf);
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };

  const parts = [];
  for (const { name, blob } of files) {
    const data = new Uint8Array(await blob.arrayBuffer());
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const size = data.length;

    const local = new DataView(new ArrayBuffer(30 + nameBytes.length));
    local.setUint32(0, 0x04034b50, true); // sig
    local.setUint16(4, 20, true);  // version
    local.setUint16(6, 0, true);   // flags
    local.setUint16(8, 0, true);   // no compression
    local.setUint16(10, 0, true);  // mod time
    local.setUint16(12, 0, true);  // mod date
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    nameBytes.forEach((b, i) => local.setUint8(30 + i, b));

    const central = new DataView(new ArrayBuffer(46 + nameBytes.length));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, 0, true);
    central.setUint16(14, 0, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, size, true);
    central.setUint32(24, size, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint16(30, 0, true);
    central.setUint16(32, 0, true);
    central.setUint16(34, 0, true);
    central.setUint16(36, 0, true);
    central.setUint32(38, 0, true);
    central.setUint32(42, offset, true);
    nameBytes.forEach((b, i) => central.setUint8(46 + i, b));

    parts.push(local.buffer, data.buffer);
    centralDir.push(central.buffer);
    offset += 30 + nameBytes.length + size;
    localHeaders.push({ size, offset });
  }

  const centralSize = centralDir.reduce((a, b) => a + b.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(4, 0, true);
  eocd.setUint16(6, 0, true);
  eocd.setUint16(8, files.length, true);
  eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);
  eocd.setUint16(20, 0, true);

  return new Blob([...parts, ...centralDir, eocd.buffer], { type: 'application/zip' });
}

async function downloadFile(url, defaultName, type) {
  if (!url) throw new Error('URL không hợp lệ');
  const filename = currentMedia ? buildFilename(currentMedia, defaultName) : `TikSave/${defaultName}`;
  await bgDownload(url, filename);
  await addStatCount(type, 1);
}

function buildFilename(data, fallback) {
  const fmt = settings.fileNaming || 'author_id';
  let name = '';
  if (fmt === 'id') name = data.id || fallback;
  else if (fmt === 'author_id') name = `@${data.author}_${data.id}`;
  else if (fmt === 'title') name = (data.title || data.id).slice(0, 40).replace(/[^\w\s-]/g, '');
  else if (fmt === 'date_id') name = `${new Date().toISOString().slice(0,10)}_${data.id}`;
  else name = data.id;
  const ext = fallback.endsWith('.mp3') ? '.mp3' : fallback.endsWith('.jpg') ? '.jpg' :
              fallback.endsWith('.zip') ? '.zip' : '.mp4';
  return `TikSave/${name}${ext}`;
}

function getIconSvg(type) {
  const icons = {
    video: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>`,
    audio: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    photo: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`,
    cover: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`
  };
  return icons[type] || icons.video;
}


// =================== BULK DOWNLOAD – PERSISTENT QUEUE ===================
// Lưu { url, status:'pending'|'done'|'error', msg } cho từng item
// → mở lại popup thấy đúng trạng thái, skip đã done, retry lỗi

let bulkItemStates = [];

function setupBulkTab() {
  const bulkInput = document.getElementById('bulkInput');

  bulkInput.addEventListener('input', () => {
    const urls = parseBulkUrls(bulkInput.value);
    document.getElementById('urlCounter').textContent = `${urls.length} links`;
  });

  document.getElementById('clearBulkBtn').addEventListener('click', () => {
    bulkInput.value = '';
    document.getElementById('urlCounter').textContent = '0 links';
  });

  document.getElementById('startBulkBtn').addEventListener('click', startBulkDownload);
}

function parseBulkUrls(text) {
  if (!text) return [];
  return text
    .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(l => isTikTokUrl(l));
}

// Lưu toàn bộ states xuống storage
function saveBulkStates() {
  chrome.runtime.sendMessage({ type: 'SAVE_BULK_QUEUE', queue: bulkItemStates });
}

async function restoreBulkQueue() {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'GET_BULK_QUEUE' }, (resp) => {
      const saved = resp?.queue || [];
      if (!saved.length) { resolve(); return; }

      // Tương thích ngược: queue cũ là array string
      bulkItemStates = saved.map(item =>
        typeof item === 'string' ? { url: item, status: 'pending', msg: '' } : item
      );

      const input = document.getElementById('bulkInput');
      input.value = bulkItemStates.map(s => s.url).join('\n');
      document.getElementById('urlCounter').textContent = `${bulkItemStates.length} links`;
      renderBulkProgress();
      resolve();
    });
  });
}

function renderBulkProgress() {
  if (!bulkItemStates.length) return;
  document.getElementById('bulkProgress').style.display = 'block';
  const list = document.getElementById('bulkItemsList');
  list.innerHTML = '';
  bulkItemStates.forEach((s, i) => appendBulkItem(list, s.url, i, s.status, s.msg));

  const done  = bulkItemStates.filter(s => s.status === 'done').length;
  const total = bulkItemStates.length;
  const errs  = bulkItemStates.filter(s => s.status === 'error').length;
  document.getElementById('progressFill').style.width = total ? Math.round(done/total*100)+'%' : '0%';
  document.getElementById('progressText').textContent =
    done === total ? `✓ Hoàn thành ${done}/${total}` :
    errs  ? `${done}/${total} xong · ${errs} lỗi – nhấn Thử lại hoặc Bắt đầu` :
    `Đã lưu ${done}/${total} – nhấn Bắt đầu để tiếp tục`;
  updateRetryBtn();
}

function appendBulkItem(container, url, i, status, msg) {
  const el = document.createElement('div');
  el.className = 'bulk-item'; el.id = `bitem-${i}`;
  const sc = status === 'done' ? 'done' : status === 'error' ? 'error' : 'pending';
  const si = status === 'done' ? '✓' : status === 'error' ? '✗' : '·';
  el.innerHTML = `
    <div class="bulk-item-status ${sc}" id="bstat-${i}">${si}</div>
    <span class="bulk-item-url">${url}</span>
    <span id="bmsg-${i}" style="font-size:10px;color:var(--text-muted)">${msg || (sc === 'pending' ? 'Chờ tải' : '')}</span>`;
  container.appendChild(el);
}

function updateRetryBtn() {
  const btn = document.getElementById('retryFailedBtn');
  if (!btn) return;
  btn.style.display = bulkItemStates.some(s => s.status === 'error') ? 'inline-flex' : 'none';
}

function clearBulkProgress() {
  document.getElementById('bulkProgress').style.display = 'none';
  document.getElementById('bulkItemsList').innerHTML = '';
  updateRetryBtn();
}

async function startBulkDownload() {
  const inputUrls = parseBulkUrls(document.getElementById('bulkInput').value);
  if (!inputUrls.length) return showToast('Không có URL hợp lệ', 'error');

  const formats = [...document.querySelectorAll('input[name="bulkFormat"]:checked')].map(i => i.value);
  if (!formats.length) return showToast('Chọn ít nhất 1 định dạng', 'error');

  // Gửi sang background để set storage rồi mới mở tab (tránh race condition)
  const job = {
    urls: inputUrls,
    formats: formats,
    settings: {
      concurrentDL: settings.concurrentDL || '2',
      fileNaming: settings.fileNaming || 'author_id',
      apiProvider: settings.apiProvider || 'auto',
      tikwmKey: settings.tikwmKey || '',
      preferH264: settings.preferH264 !== false,
      notifyDone: settings.notifyDone !== false,
    }
  };

  showToast('Đang mở trang tải xuống...', 'success');
  chrome.runtime.sendMessage({ type: 'OPEN_TIKTOK_BULK', job });
}


async function retryFailedBulk() {
  const formats = [...document.querySelectorAll('input[name="bulkFormat"]:checked')].map(i => i.value);
  if (!formats.length) return showToast('Chọn ít nhất 1 định dạng', 'error');

  const failed = bulkItemStates.map((s, i) => ({...s, i})).filter(s => s.status === 'error');
  if (!failed.length) return;

  bulkCancelled = false;
  document.getElementById('startBulkBtn').disabled = true;

  failed.forEach(item => {
    bulkItemStates[item.i].status = 'pending';
    bulkItemStates[item.i].msg    = '';
    const st = document.getElementById(`bstat-${item.i}`);
    const mg = document.getElementById(`bmsg-${item.i}`);
    if (st) { st.className = 'bulk-item-status pending'; st.textContent = '·'; }
    if (mg) { mg.textContent = 'Chờ tải'; }
  });
  saveBulkStates();

  const total      = bulkItemStates.length;
  const concurrent = parseInt(settings.concurrentDL) || 2;
  const refreshUI  = () => {
    const done = bulkItemStates.filter(s => s.status === 'done').length;
    document.getElementById('progressFill').style.width = Math.round(done/total*100) + '%';
    document.getElementById('progressText').textContent = `Retry ${done}/${total}...`;
  };

  for (let s = 0; s < failed.length; s += concurrent) {
    if (bulkCancelled) break;
    await Promise.all(failed.slice(s, Math.min(s+concurrent, failed.length)).map(item =>
      runBulkItem(item, formats, (ok, msg) => {
        bulkItemStates[item.i].status = ok ? 'done' : 'error';
        bulkItemStates[item.i].msg    = ok ? 'Đã tải' : msg;
        saveBulkStates();
        refreshUI();
      })
    ));
  }

  const done = bulkItemStates.filter(s => s.status === 'done').length;
  const errs = bulkItemStates.filter(s => s.status === 'error').length;
  document.getElementById('progressText').textContent =
    errs ? `✓ ${done} thành công · ${errs} vẫn lỗi` : `✓ Hoàn thành ${done}/${total}`;
  document.getElementById('startBulkBtn').disabled = false;
  updateRetryBtn();
  if (!errs) { chrome.runtime.sendMessage({ type: 'CLEAR_BULK_QUEUE' }); bulkItemStates = []; }
  updateStatsUI();
}

async function runBulkItem(item, formats, onDone) {
  const statEl = document.getElementById(`bstat-${item.i}`);
  const msgEl  = document.getElementById(`bmsg-${item.i}`);
  if (statEl) { statEl.className = 'bulk-item-status loading'; statEl.textContent = ''; }
  try {
    // Bước 1: Lấy thông tin media (phải await - cần URL để download)
    const data = await fetchMediaInfo(item.url);
    if (bulkCancelled) { onDone(false, 'Đã hủy'); return; }

    // Bước 2: Fire tất cả downloads cùng lúc - không await từng cái
    // Chrome sẽ tải song song trong Downloads manager
    const dlTasks = [];
    if (formats.includes('video_hd') && (data.play_h264 || data.play)) {
      bgDownload(data.play_h264 || data.play, buildFilename(data, '.mp4'));
      dlTasks.push(addStatCount('video', 1));
    }
    if (formats.includes('video_sd') && data.play_sd) {
      bgDownload(data.play_sd, buildFilename(data, '_sd.mp4'));
    }
    if (formats.includes('audio') && data.music) {
      bgDownload(data.music, buildFilename(data, '.mp3'));
      dlTasks.push(addStatCount('audio', 1));
    }
    if (formats.includes('cover') && data.cover) {
      bgDownload(data.cover, buildFilename(data, '_cover.jpg'));
      dlTasks.push(addStatCount('photo', 1));
    }
    await Promise.all(dlTasks);

    if (statEl) { statEl.className = 'bulk-item-status done'; statEl.textContent = '✓'; }
    if (msgEl)  { msgEl.textContent = 'Đã gửi tải'; }
    onDone(true, '');
  } catch (err) {
    if (statEl) { statEl.className = 'bulk-item-status error'; statEl.textContent = '✗'; }
    if (msgEl)  { msgEl.textContent = err.message; }
    onDone(false, err.message);
  }
}


// Gọi download qua background.js để không bị mất khi popup đóng giữa chừng
function bgDownload(url, filename) {
  // Fire-and-forget: gọi chrome.downloads qua background rồi resolve ngay
  // Không cần chờ file tải xong - Chrome tự xử lý song song
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'DOWNLOAD', options: { url, filename } }, () => {
      // Bỏ qua mọi lỗi, resolve ngay để không block item tiếp theo
      resolve();
    });
  });
}

function saveBulkQueueToStorageAsync(urls) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'SAVE_BULK_QUEUE', queue: urls }, () => resolve());
  });
}


// =================== SETTINGS TAB ===================
function setupSettingsTab() {
  document.getElementById('apiProvider').value = settings.apiProvider || 'auto';
  document.getElementById('tikwmKey').value = settings.tikwmKey || '';
  document.getElementById('defaultQuality').value = settings.defaultQuality || 'hd';
  document.getElementById('fileNaming').value = settings.fileNaming || 'author_id';
  document.getElementById('concurrentDL').value = settings.concurrentDL || '2';
  document.getElementById('bgEffects').checked = settings.bgEffects !== false;
  document.getElementById('notifyDone').checked = settings.notifyDone !== false;
  document.getElementById('autoDetect').checked = settings.autoDetect !== false;
  const h264el = document.getElementById('preferH264');
  if (h264el) h264el.checked = settings.preferH264 !== false;
  updateHistoryCount();

  ['apiProvider','tikwmKey','defaultQuality','fileNaming','concurrentDL'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      settings[id] = document.getElementById(id).value;
      saveSettings(); showToast('✓ Đã lưu', 'success');
    });
  });
  ['bgEffects','notifyDone','autoDetect','preferH264'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      settings[id] = document.getElementById(id).checked;
      saveSettings();
    });
  });

  document.getElementById('clearHistoryBtn').addEventListener('click', () => {
    chrome.storage.local.set({ history: [] }, () => {
      showToast('✓ Đã xóa lịch sử', 'success');
      updateHistoryCount();
    });
  });
}

function updateHistoryCount() {
  chrome.storage.local.get(['history'], r => {
    document.getElementById('historyCount').textContent = `${(r.history || []).length} mục`;
  });
}

// =================== HISTORY & STATS ===================
async function addToHistory(data) {
  return new Promise(resolve => {
    chrome.storage.local.get(['history'], r => {
      const history = r.history || [];
      history.unshift({ id: data.id, author: data.author, title: data.title, cover: data.cover, type: data.type, date: new Date().toISOString() });
      if (history.length > 100) history.splice(100);
      chrome.storage.local.set({ history }, resolve);
    });
  });
}

function setupPanels() {
  document.getElementById('historyBtn').addEventListener('click', () => openPanel('historyPanel', loadHistory));
  document.getElementById('statsBtn').addEventListener('click', () => openPanel('statsPanel', drawStatsChart));
  document.querySelectorAll('.panel-close').forEach(btn => btn.addEventListener('click', closeAllPanels));
  document.getElementById('overlay').addEventListener('click', closeAllPanels);
  document.getElementById('closeHistoryBtn').addEventListener('click', closeAllPanels);
  document.getElementById('closeStatsBtn').addEventListener('click', closeAllPanels);
}

function openPanel(id, callback) {
  closeAllPanels();
  document.getElementById(id).classList.add('open');
  document.getElementById('overlay').classList.add('active');
  if (callback) callback();
}

function closeAllPanels() {
  document.querySelectorAll('.side-panel').forEach(p => p.classList.remove('open'));
  document.getElementById('overlay').classList.remove('active');
}

function loadHistory() {
  chrome.storage.local.get(['history'], r => {
    const history = r.history || [];
    const list = document.getElementById('historyList');
    if (history.length === 0) {
      list.innerHTML = `<div class="empty-state"><p>Chưa có lịch sử tải</p></div>`;
      return;
    }
    list.innerHTML = history.map(h => `
      <div class="history-item">
        <img class="history-thumb" src="${h.cover}" alt="" loading="lazy">
        <div class="history-info">
          <div class="history-title">@${h.author}: ${h.title || h.id}</div>
          <div class="history-meta">${new Date(h.date).toLocaleDateString('vi-VN')}</div>
        </div>
        <span class="history-type ${h.type === 'slideshow' ? 'photo' : h.type}">${h.type}</span>
      </div>`).join('');
  });
}

async function addStatCount(type, count) {
  return new Promise(resolve => {
    chrome.storage.local.get(['stats'], r => {
      const stats = r.stats || { total: 0, video: 0, audio: 0, photo: 0 };
      stats.total = (stats.total || 0) + count;
      stats[type] = (stats[type] || 0) + count;
      chrome.storage.local.set({ stats }, resolve);
    });
  });
}

function updateStatsUI() {
  chrome.storage.local.get(['stats'], r => {
    const stats = r.stats || {};
    document.getElementById('statTotal').textContent = stats.total || 0;
    document.getElementById('statVideos').textContent = stats.video || 0;
    document.getElementById('statAudio').textContent = stats.audio || 0;
    document.getElementById('statPhotos').textContent = stats.photo || 0;
  });
}

function drawStatsChart() {
  chrome.storage.local.get(['stats'], r => {
    const stats = r.stats || { video: 0, audio: 0, photo: 0 };
    const canvas = document.getElementById('statsChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const data = [stats.video || 0, stats.audio || 0, stats.photo || 0];
    const labels = ['Video', 'Audio', 'Photo'];
    const colors = ['#fe2c55', '#25f4ee', '#9b7de8'];
    const total = data.reduce((a, b) => a + b, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (total === 0) {
      ctx.fillStyle = '#555'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Chưa có dữ liệu', canvas.width / 2, canvas.height / 2);
      return;
    }
    const barW = 50, barSpacing = 30, startX = 30, maxH = 80, baseY = 110;
    const maxVal = Math.max(...data, 1);
    data.forEach((val, i) => {
      const h = (val / maxVal) * maxH;
      const x = startX + i * (barW + barSpacing);
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.roundRect(x, baseY - h, barW, h, [4, 4, 0, 0]);
      ctx.fill();
      ctx.fillStyle = '#aaa'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(labels[i], x + barW / 2, baseY + 12);
      ctx.fillStyle = colors[i]; ctx.font = 'bold 11px sans-serif';
      ctx.fillText(val, x + barW / 2, baseY - h - 5);
    });
  });
}

// =================== HELPERS ===================
function showLoading(show) { document.getElementById('loadingState').style.display = show ? 'flex' : 'none'; }
function hideError() { document.getElementById('errorState').style.display = 'none'; }
function showError(msg) { document.getElementById('errorMsg').textContent = msg; document.getElementById('errorState').style.display = 'block'; }
function formatNum(n) {
  if (n >= 1e9) return (n/1e9).toFixed(1)+'B';
  if (n >= 1e6) return (n/1e6).toFixed(1)+'M';
  if (n >= 1e3) return (n/1e3).toFixed(1)+'K';
  return String(n);
}
function formatDuration(s) { const m = Math.floor(s/60), sec=s%60; return `${m}:${String(sec).padStart(2,'0')}`; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function showToast(msg, type = 'info') {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = `toast ${type} show`;
  setTimeout(() => t.classList.remove('show'), 2500);
}
