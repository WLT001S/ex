// ============================================================
//  social-popup.js  — FB / IG / YT / Threads downloader logic
// ============================================================

// ── Helpers ──────────────────────────────────────────────────

function getRapidKey() {
  return (typeof RAPIDAPI_CONFIG !== 'undefined') ? RAPIDAPI_CONFIG.key : '';
}

function pasteURL(inputId) {
  navigator.clipboard.readText().then(t => {
    document.getElementById(inputId).value = t.trim();
  }).catch(() => {});
}

function setStatus(prefix, type, msg) {
  var el = document.getElementById(prefix + '-status');
  el.className = 'status-box active ' + type;
  el.innerHTML = (type === 'loading')
    ? '<div class="spin"></div><span>' + msg + '</span>'
    : '<span>' + msg + '</span>';
}

function clearStatus(prefix) {
  var el = document.getElementById(prefix + '-status');
  el.className = 'status-box';
  el.innerHTML = '';
}

function setLoading(prefix, loading) {
  var btn = document.getElementById(prefix + '-go');
  btn.disabled = loading;
  if (!loading) btn.style.opacity = '1';
}

function triggerDownload(url, filename) {
  if (typeof chrome !== 'undefined' && chrome.runtime) {
    // Thử background trước
    chrome.runtime.sendMessage(
      { type: 'FETCH_AND_DOWNLOAD', url: url, filename: filename },
      function(res) {
        if (!res || !res.success) {
          // Fallback: chrome.downloads trực tiếp từ popup
          chrome.downloads.download({ url: url, filename: filename, saveAs: false, conflictAction: 'uniquify' });
        }
      }
    );
  } else {
    // Non-extension context
    chrome.downloads && chrome.downloads.download({ url: url, filename: filename, saveAs: false });
  }
}

function renderMediaCards(prefix, items) {
  var container = document.getElementById(prefix + '-results');
  container.innerHTML = '';
  items.forEach(function(item, i) {
    var card = document.createElement('div');
    card.className = 'media-card';

    // Thumbnail
    if (item.thumbnail) {
      var img = document.createElement('img');
      img.className = 'media-thumb';
      img.src = item.thumbnail;
      img.addEventListener('error', function() { this.style.display = 'none'; });
      card.appendChild(img);
    }

    // Body
    var body = document.createElement('div');
    body.className = 'media-body';

    if (item.title) {
      var titleEl = document.createElement('div');
      titleEl.className = 'media-title';
      titleEl.textContent = item.title;
      body.appendChild(titleEl);
    }

    var meta = document.createElement('div');
    meta.className = 'media-meta';
    if (item.author) {
      var authorSpan = document.createElement('span');
      authorSpan.textContent = '👤 ' + item.author;
      meta.appendChild(authorSpan);
    }
    if (item.duration) {
      var durSpan = document.createElement('span');
      durSpan.textContent = '⏱ ' + item.duration;
      meta.appendChild(durSpan);
    }
    (item.qualities || []).forEach(function(q) {
      var badge = document.createElement('span');
      badge.className = 'quality-badge';
      badge.textContent = q.label;
      meta.appendChild(badge);
    });
    body.appendChild(meta);

    // Download buttons — dùng addEventListener thay vì onclick (CSP MV3)
    var dlBtnsDiv = document.createElement('div');
    dlBtnsDiv.className = 'dl-btns';

    if (item.qualities && item.qualities.length > 0) {
      item.qualities.forEach(function(q, qi) {
        var btn = document.createElement('button');
        btn.className = 'dl-btn ' + (qi === 0 ? 'dl-btn-primary' : 'dl-btn-secondary');
        btn.textContent = '↓ ' + q.label;
        (function(url, filename) {
          btn.addEventListener('click', function() { triggerDownload(url, filename); });
        })(q.url, (prefix + '_' + (i + 1) + '_' + q.label).replace(/[^a-z0-9_]/gi, '_'));
        dlBtnsDiv.appendChild(btn);
      });
    } else if (item.url) {
      var btn = document.createElement('button');
      btn.className = 'dl-btn dl-btn-primary';
      btn.textContent = '↓ Tải xuống';
      (function(url, filename) {
        btn.addEventListener('click', function() { triggerDownload(url, filename); });
      })(item.url, prefix + '_' + (i + 1));
      dlBtnsDiv.appendChild(btn);
    }

    body.appendChild(dlBtnsDiv);
    card.appendChild(body);
    container.appendChild(card);
  });
}

function escapeHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Snap Video 3 API (FB, YT, TH) ───────────────────────────

async function callSnapAPI(url) {
  var key = getRapidKey();
  var response = await fetch('https://snap-video3.p.rapidapi.com/download', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-rapidapi-host': 'snap-video3.p.rapidapi.com',
      'x-rapidapi-key': key
    },
    body: 'url=' + encodeURIComponent(url)
  });
  if (!response.ok) throw new Error('API lỗi: HTTP ' + response.status);
  return await response.json();
}

// ── Instagram API (instagram120) ─────────────────────────────

async function callIGAPI(url) {
  var key = getRapidKey();
  var response = await fetch('https://instagram120.p.rapidapi.com/api/instagram/links', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-rapidapi-host': 'instagram120.p.rapidapi.com',
      'x-rapidapi-key': key
    },
    body: JSON.stringify({ url: url })
  });
  if (!response.ok) throw new Error('API lỗi: HTTP ' + response.status);
  return await response.json();
}

// ── Parse snap-video3 response ───────────────────────────────

function parseSnapResponse(data, platform) {
  var items = [];
  // data.links is array of { quality, link, ... }
  if (data && data.links && data.links.length > 0) {
    var qualities = data.links.map(function(l) {
      return { label: l.quality || l.label || 'Video', url: l.link || l.url };
    }).filter(function(q) { return q.url; });

    items.push({
      title: data.title || data.desc || '',
      author: data.author || data.uploader || '',
      thumbnail: data.thumbnail || data.thumb || data.cover || '',
      duration: data.duration ? formatDuration(data.duration) : '',
      qualities: qualities
    });
  } else if (data && data.url) {
    items.push({
      title: data.title || '',
      thumbnail: data.thumbnail || '',
      url: data.url
    });
  }
  return items;
}

function formatDuration(seconds) {
  if (!seconds || isNaN(seconds)) return '';
  var s = parseInt(seconds);
  var m = Math.floor(s / 60);
  var h = Math.floor(m / 60);
  if (h > 0) return h + ':' + pad(m % 60) + ':' + pad(s % 60);
  return m + ':' + pad(s % 60);
}
function pad(n) { return n < 10 ? '0' + n : String(n); }

// ── Parse Instagram response (instagram120 API) ──────────────
// Response format: Array of { urls:[{url,name,extension}], meta:{...}, pictureUrl, service }

function parseIGResponse(data) {
  var items = [];
  // instagram120 returns an array
  var arr = Array.isArray(data) ? data : (data ? [data] : []);
  arr.forEach(function(entry, idx) {
    var meta = entry.meta || {};
    var title = meta.title || ('Instagram Media ' + (idx + 1));
    var author = meta.username || '';
    var thumbnail = entry.pictureUrl || '';
    var urls = entry.urls || [];

    if (urls.length === 1) {
      // Single file (video or image)
      var u = urls[0];
      items.push({
        title: title,
        author: author,
        thumbnail: thumbnail,
        likeCount: meta.likeCount || 0,
        commentCount: meta.commentCount || 0,
        url: u.url,
        filename: (meta.shortcode || ('ig_' + (idx+1))) + '.' + (u.extension || u.name || 'mp4'),
        mediaType: u.extension || 'mp4'
      });
    } else if (urls.length > 1) {
      // Multiple qualities for same video
      var qualities = urls.map(function(u) {
        return { label: u.name || u.extension || 'Download', url: u.url, ext: u.extension || 'mp4' };
      });
      items.push({
        title: title,
        author: author,
        thumbnail: thumbnail,
        likeCount: meta.likeCount || 0,
        commentCount: meta.commentCount || 0,
        qualities: qualities,
        mediaType: (urls[0] && urls[0].extension) || 'mp4'
      });
    }
  });

  // If multiple items and they are all images → mark as carousel for ZIP
  if (items.length > 1) {
    var allImages = items.every(function(it) {
      var t = (it.mediaType || '').toLowerCase();
      return t === 'jpg' || t === 'jpeg' || t === 'png' || t === 'webp' || t === 'image';
    });
    if (allImages) {
      items._isCarousel = true;
      items._carouselTitle = (arr[0] && arr[0].meta && arr[0].meta.shortcode) || 'instagram_carousel';
    }
  }

  return items;
}

// ── Download Functions ────────────────────────────────────────

async function downloadFB() {
  var url = document.getElementById('fb-url').value.trim();
  if (!url) { setStatus('fb', 'err', '❌ Vui lòng nhập URL Facebook'); return; }
  if (!/facebook\.com|fb\.watch|fb\.com/i.test(url)) { setStatus('fb', 'err', '❌ URL không phải Facebook'); return; }
  setLoading('fb', true);
  setStatus('fb', 'loading', 'Đang lấy thông tin video...');
  document.getElementById('fb-results').innerHTML = '';
  try {
    var data = await callSnapAPI(url);
    var items = parseSnapResponse(data, 'fb');
    if (items.length === 0) throw new Error('Không tìm thấy media trong bài viết này');
    clearStatus('fb');
    renderMediaCards('fb', items);
  } catch (e) {
    setStatus('fb', 'err', '❌ ' + (e.message || 'Lỗi không xác định'));
  } finally {
    setLoading('fb', false);
  }
}

async function downloadIG() {
  var url = document.getElementById('ig-url').value.trim();
  if (!url) { setStatus('ig', 'err', '❌ Vui lòng nhập URL Instagram'); return; }
  if (!/instagram\.com/i.test(url)) { setStatus('ig', 'err', '❌ URL không phải Instagram'); return; }
  setLoading('ig', true);
  setStatus('ig', 'loading', 'Đang lấy thông tin media...');
  document.getElementById('ig-results').innerHTML = '';
  try {
    var data = await callIGAPI(url);
    var items = parseIGResponse(data);
    if (items.length === 0) {
      var snapData = await callSnapAPI(url);
      items = parseSnapResponse(snapData, 'ig');
    }
    if (items.length === 0) throw new Error('Không tìm thấy media. Kiểm tra lại URL hoặc tài khoản public.');
    clearStatus('ig');
    // Render preview cards
    renderIGMediaCards(items);
  } catch (e) {
    setStatus('ig', 'err', '❌ ' + (e.message || 'Lỗi không xác định'));
  } finally {
    setLoading('ig', false);
  }
}

// ── Render IG media cards with preview + carousel ZIP ─────────

function renderIGMediaCards(items) {
  var container = document.getElementById('ig-results');
  container.innerHTML = '';
  var isCarousel = items._isCarousel;
  var carouselTitle = items._carouselTitle || 'instagram_carousel';

  if (isCarousel && items.length > 1) {
    // Show ZIP download banner first
    var banner = document.createElement('div');
    banner.className = 'media-card ig-carousel-banner';
    banner.innerHTML =
      '<div class="media-body" style="width:100%">' +
        '<div class="media-title">📁 Bài đăng nhiều ảnh (' + items.length + ' ảnh)</div>' +
        '<div class="media-meta"><span>Tải tất cả dưới dạng ZIP hoặc từng ảnh bên dưới</span></div>' +
        '<div class="dl-btns">' +
          '<button class="dl-btn dl-btn-primary" id="ig-zip-btn">⬇ Tải ZIP (' + items.length + ' ảnh)</button>' +
        '</div>' +
      '</div>';
    container.appendChild(banner);
    document.getElementById('ig-zip-btn').addEventListener('click', function() {
      downloadIGCarouselZip(items, carouselTitle);
    });
  }

  items.forEach(function(item, i) {
    var card = document.createElement('div');
    card.className = 'media-card';

    // Preview area
    var previewDiv = document.createElement('div');
    previewDiv.className = 'ig-preview-wrap';

    var isVideo = ['mp4','mov','webm','video'].indexOf((item.mediaType||'').toLowerCase()) !== -1;
    var isImage = ['jpg','jpeg','png','webp','image'].indexOf((item.mediaType||'').toLowerCase()) !== -1;

    if (item.thumbnail && !isVideo) {
      // Image preview – click to view full
      var img = document.createElement('img');
      img.className = 'media-thumb ig-preview-img';
      img.src = item.thumbnail;
      img.title = 'Click để xem ảnh đầy đủ';
      (function(src) {
        img.addEventListener('click', function() { openIGPreviewModal(src); });
      })(item.url || item.thumbnail);
      img.addEventListener('error', function() { this.style.display='none'; });
      previewDiv.appendChild(img);
    } else if (isVideo && item.thumbnail) {
      // Video preview with thumbnail + play icon
      var vThumb = document.createElement('div');
      vThumb.className = 'ig-video-thumb';
      vThumb.style.cssText = 'position:relative;display:inline-block;cursor:pointer;';
      var vImg = document.createElement('img');
      vImg.className = 'media-thumb';
      vImg.src = item.thumbnail;
      vImg.addEventListener('error', function() { this.style.display='none'; });
      var playIcon = document.createElement('div');
      playIcon.className = 'ig-play-icon';
      playIcon.innerHTML = '▶';
      playIcon.style.cssText = 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:28px;color:#fff;text-shadow:0 0 8px #000;pointer-events:none;';
      vThumb.appendChild(vImg);
      vThumb.appendChild(playIcon);
      previewDiv.appendChild(vThumb);
    } else if (item.thumbnail) {
      var img2 = document.createElement('img');
      img2.className = 'media-thumb';
      img2.src = item.thumbnail;
      img2.addEventListener('error', function() { this.style.display='none'; });
      previewDiv.appendChild(img2);
    }
    card.appendChild(previewDiv);

    // Body
    var body = document.createElement('div');
    body.className = 'media-body';

    var titleEl = document.createElement('div');
    titleEl.className = 'media-title';
    titleEl.textContent = item.title || ('Media ' + (i+1));
    body.appendChild(titleEl);

    var meta = document.createElement('div');
    meta.className = 'media-meta';
    if (item.author) { var a = document.createElement('span'); a.textContent = '👤 @' + item.author; meta.appendChild(a); }
    if (item.likeCount) { var l = document.createElement('span'); l.textContent = '❤️ ' + item.likeCount; meta.appendChild(l); }
    if (item.commentCount) { var c = document.createElement('span'); c.textContent = '💬 ' + item.commentCount; meta.appendChild(c); }
    body.appendChild(meta);

    var dlBtnsDiv = document.createElement('div');
    dlBtnsDiv.className = 'dl-btns';

    if (item.qualities && item.qualities.length > 0) {
      item.qualities.forEach(function(q, qi) {
        var btn = document.createElement('button');
        btn.className = 'dl-btn ' + (qi === 0 ? 'dl-btn-primary' : 'dl-btn-secondary');
        btn.textContent = '↓ ' + q.label;
        (function(u, fname) {
          btn.addEventListener('click', function() { triggerDownload(u, fname); });
        })(q.url, ('ig_' + (i+1) + '_' + q.label).replace(/[^a-z0-9_]/gi,'_') + '.' + (q.ext||'mp4'));
        dlBtnsDiv.appendChild(btn);
      });
    } else if (item.url) {
      var btn2 = document.createElement('button');
      btn2.className = 'dl-btn dl-btn-primary';
      btn2.textContent = '↓ Tải xuống';
      (function(u, fname) {
        btn2.addEventListener('click', function() { triggerDownload(u, fname); });
      })(item.url, item.filename || ('ig_' + (i+1) + '.' + (item.mediaType||'mp4')));
      dlBtnsDiv.appendChild(btn2);
    }

    body.appendChild(dlBtnsDiv);
    card.appendChild(body);
    container.appendChild(card);
  });

  // Create preview modal if not exists
  ensureIGPreviewModal();
}

// ── IG image preview modal ────────────────────────────────────

function ensureIGPreviewModal() {
  if (document.getElementById('ig-modal')) return;
  var modal = document.createElement('div');
  modal.id = 'ig-modal';
  modal.style.cssText = 'display:none;position:fixed;z-index:9999;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.85);align-items:center;justify-content:center;';
  modal.innerHTML =
    '<div style="position:relative;max-width:90vw;max-height:90vh;">' +
      '<img id="ig-modal-img" style="max-width:90vw;max-height:85vh;border-radius:8px;object-fit:contain;" />' +
      '<button id="ig-modal-close" style="position:absolute;top:-12px;right:-12px;background:#e53;color:#fff;border:none;border-radius:50%;width:28px;height:28px;font-size:16px;cursor:pointer;line-height:28px;text-align:center;">✕</button>' +
      '<a id="ig-modal-dl" style="display:block;margin-top:8px;text-align:center;background:var(--acc,#4da6ff);color:#fff;padding:6px 16px;border-radius:6px;text-decoration:none;font-size:13px;">↓ Tải ảnh này</a>' +
    '</div>';
  document.body.appendChild(modal);
  document.getElementById('ig-modal-close').addEventListener('click', function() { modal.style.display='none'; });
  modal.addEventListener('click', function(e) { if (e.target === modal) modal.style.display='none'; });
}

function openIGPreviewModal(src) {
  ensureIGPreviewModal();
  var modal = document.getElementById('ig-modal');
  document.getElementById('ig-modal-img').src = src;
  var dlA = document.getElementById('ig-modal-dl');
  dlA.href = src;
  dlA.download = src.split('/').pop().split('?')[0] || 'instagram_image.jpg';
  dlA.onclick = function(e) {
    e.preventDefault();
    triggerDownload(src, dlA.download);
  };
  modal.style.display = 'flex';
}

// ── Carousel ZIP downloader ───────────────────────────────────

async function downloadIGCarouselZip(items, title) {
  var btn = document.getElementById('ig-zip-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang tải & nén...'; }
  setStatus('ig', 'loading', '⏳ Đang tạo ZIP (' + items.length + ' ảnh)...');
  try {
    var blobs = await Promise.all(items.map(async function(item, i) {
      var url = item.url || (item.qualities && item.qualities[0] && item.qualities[0].url);
      if (!url) throw new Error('Ảnh ' + (i+1) + ' không có URL');
      var resp = await fetch(url);
      if (!resp.ok) throw new Error('Ảnh ' + (i+1) + ' lỗi tải');
      var ext = item.mediaType || 'jpg';
      return { name: 'img' + String(i+1).padStart(3,'0') + '.' + ext, blob: await resp.blob() };
    }));
    var zipBlob = await createZipBlob(blobs);
    var zipUrl = URL.createObjectURL(zipBlob);
    var fname = 'instagram_' + title + '_' + items.length + 'photos.zip';
    triggerDownload(zipUrl, fname);
    setTimeout(function() { URL.revokeObjectURL(zipUrl); }, 8000);
    clearStatus('ig');
    if (btn) { btn.disabled = false; btn.textContent = '✅ ZIP đã tải!'; }
  } catch (err) {
    setStatus('ig', 'err', '❌ ZIP lỗi: ' + err.message + ' — thử tải từng ảnh bên dưới');
    if (btn) { btn.disabled = false; btn.textContent = '⬇ Tải ZIP'; }
  }
}

// ── Minimal ZIP creator (no external deps) ───────────────────

async function createZipBlob(files) {
  var enc = new TextEncoder();
  var parts = [], centralDir = [];
  var offset = 0;
  var crc32 = function(buf) {
    var table = new Uint32Array(256);
    for (var i = 0; i < 256; i++) { var c = i; for (var j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); table[i] = c; }
    var crc = 0xffffffff;
    var data = new Uint8Array(buf);
    for (var k = 0; k < data.length; k++) crc = table[(crc ^ data[k]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  for (var fi = 0; fi < files.length; fi++) {
    var f = files[fi];
    var data = new Uint8Array(await f.blob.arrayBuffer());
    var nameBytes = enc.encode(f.name);
    var crc = crc32(data.buffer);
    var size = data.length;
    var local = new DataView(new ArrayBuffer(30 + nameBytes.length));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0, true);
    local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    nameBytes.forEach(function(b, idx) { local.setUint8(30 + idx, b); });
    var central = new DataView(new ArrayBuffer(46 + nameBytes.length));
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(8, 0, true); central.setUint16(10, 0, true); central.setUint16(12, 0, true); central.setUint16(14, 0, true);
    central.setUint32(16, crc, true); central.setUint32(20, size, true); central.setUint32(24, size, true);
    central.setUint16(28, nameBytes.length, true); central.setUint16(30, 0, true); central.setUint16(32, 0, true);
    central.setUint16(34, 0, true); central.setUint16(36, 0, true); central.setUint32(38, 0, true); central.setUint32(42, offset, true);
    nameBytes.forEach(function(b, idx) { central.setUint8(46 + idx, b); });
    parts.push(local.buffer, data.buffer);
    centralDir.push(central.buffer);
    offset += 30 + nameBytes.length + size;
  }
  var centralSize = centralDir.reduce(function(a, b) { return a + b.byteLength; }, 0);
  var eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(4, 0, true); eocd.setUint16(6, 0, true);
  eocd.setUint16(8, files.length, true); eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, centralSize, true); eocd.setUint32(16, offset, true); eocd.setUint16(20, 0, true);
  return new Blob(parts.concat(centralDir).concat([eocd.buffer]), { type: 'application/zip' });
}

// ── YouTube: extract video ID ────────────────────────────────

function extractYTVideoId(url) {
  var patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/
  ];
  for (var i = 0; i < patterns.length; i++) {
    var m = url.match(patterns[i]);
    if (m) return m[1];
  }
  return null;
}

// ── Fetch với timeout (tránh treo vô hạn) ────────────────────

function fetchWithTimeout(url, options, timeoutMs) {
  timeoutMs = timeoutMs || 15000;
  return new Promise(function(resolve, reject) {
    var timer = setTimeout(function() {
      reject(new Error('Request timeout sau ' + (timeoutMs/1000) + 's'));
    }, timeoutMs);
    fetch(url, options).then(function(res) {
      clearTimeout(timer);
      resolve(res);
    }).catch(function(err) {
      clearTimeout(timer);
      reject(err);
    });
  });
}

// ── YouTube API: ytstream-download-youtube-videos ────────────
// Endpoint: GET /dl?id={videoId}
// Response chứa: title, channelTitle, lengthSeconds, thumbnail[],
//                formats[] (muxed video+audio), adaptiveFormats[] (video/audio riêng)

async function ytStream_getInfo(videoId) {
  var key  = getRapidKey();
  var host = RAPIDAPI_CONFIG.hosts.ytStream;
  var res  = await fetchWithTimeout(
    'https://' + host + '/dl?id=' + videoId,
    { method: 'GET', headers: { 'Content-Type': 'application/json', 'x-rapidapi-host': host, 'x-rapidapi-key': key } },
    20000
  );
  if (!res.ok) throw new Error('ytStream HTTP ' + res.status);
  var data = await res.json();
  if (data.status !== 'OK') throw new Error('API lỗi: ' + (data.status || 'Unknown'));
  return data;
}

// Parse meta từ response ytStream
function parseYTStreamMeta(data) {
  var thumb = '';
  var thumbs = data.thumbnail || [];
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    // Lấy thumbnail có độ phân giải cao nhất (cuối mảng)
    thumb = thumbs[thumbs.length - 1].url || thumbs[0].url || '';
  }
  return {
    title:    data.title || '',
    author:   data.channelTitle || '',
    duration: parseInt(data.lengthSeconds) || 0,
    thumbnail: thumb
  };
}

// Parse danh sách quality từ formats + adaptiveFormats
// formats = muxed (video+audio cùng 1 file) — ưu tiên hiển thị
// adaptiveFormats = video riêng hoặc audio riêng
function parseYTStreamQualities(data) {
  var videos = [];
  var audios  = [];
  var seen    = {};

  // 1. Muxed formats (video + audio) — dùng được ngay
  (data.formats || []).forEach(function(f) {
    if (!f.url) return;
    var label = f.qualityLabel || f.quality || 'Video';
    var key   = 'mux_' + label;
    if (seen[key]) return;
    seen[key] = true;
    var sizeMB = f.contentLength ? (parseInt(f.contentLength)/1024/1024).toFixed(0) + ' MB' : '';
    videos.push({
      url:   f.url,
      label: label + (sizeMB ? ' · ' + sizeMB : '') + ' (Video+Audio)',
      ext:   'mp4',
      type:  'muxed',
      bitrate: f.bitrate || f.averageBitrate || 0
    });
  });

  // 2. Adaptive video-only (avc1 ưu tiên — tương thích tốt hơn)
  (data.adaptiveFormats || []).forEach(function(f) {
    if (!f.url) return;
    var mime  = f.mimeType || '';
    var isVid = mime.startsWith('video');
    var isAud = mime.startsWith('audio');
    var isAV1 = mime.indexOf('av01') !== -1;
    var isVP9 = mime.indexOf('vp9') !== -1;

    if (isVid && !isAV1 && !isVP9) {
      var label = f.qualityLabel || f.quality || 'Video';
      var key   = 'vid_' + label;
      if (seen[key]) return;
      seen[key] = true;
      var sizeMB = f.contentLength ? (parseInt(f.contentLength)/1024/1024).toFixed(0) + ' MB' : '';
      videos.push({
        url:   f.url,
        label: label + (sizeMB ? ' · ' + sizeMB : '') + ' (Video only)',
        ext:   'mp4',
        type:  'video',
        bitrate: f.bitrate || f.averageBitrate || 0
      });
    }

    if (isAud && mime.indexOf('mp4a') !== -1) {
      var bitrateKbps = f.bitrate ? Math.round(f.bitrate / 1000) + 'kbps' : '';
      var sizeMB2 = f.contentLength ? (parseInt(f.contentLength)/1024/1024).toFixed(1) + ' MB' : '';
      audios.push({
        url:   f.url,
        label: '🎵 Audio M4A' + (bitrateKbps ? ' (' + bitrateKbps + ')' : '') + (sizeMB2 ? ' · ' + sizeMB2 : ''),
        ext:   'm4a',
        type:  'audio',
        bitrate: f.bitrate || f.averageBitrate || 0
      });
    }
  });

  // Sắp xếp video cao → thấp, lấy audio tốt nhất
  videos.sort(function(a, b) { return b.bitrate - a.bitrate; });
  audios.sort(function(a, b) { return b.bitrate - a.bitrate; });

  // Chỉ lấy 1 audio tốt nhất
  var bestAudio = audios.length ? [audios[0]] : [];
  return videos.concat(bestAudio);
}


// ── YouTube: render custom card ───────────────────────────────

function renderYTCard(meta, qualities, videoId) {
  var container = document.getElementById('yt-results');
  container.innerHTML = '';

  var card = document.createElement('div');
  card.className = 'media-card';

  // Thumbnail with play overlay
  if (meta.thumbnail) {
    var thumbWrap = document.createElement('div');
    thumbWrap.style.cssText = 'position:relative;cursor:pointer;';
    var img = document.createElement('img');
    img.className = 'media-thumb';
    img.src = meta.thumbnail;
    img.addEventListener('error', function() { this.style.display='none'; });
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.28);';
    overlay.innerHTML = '<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="21" fill="rgba(255,0,0,.9)"/><polygon points="18,14 34,22 18,30" fill="#fff"/></svg>';
    thumbWrap.addEventListener('click', function() {
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.create({ url: 'https://www.youtube.com/watch?v=' + videoId });
      }
    });
    thumbWrap.appendChild(img);
    thumbWrap.appendChild(overlay);
    card.appendChild(thumbWrap);
  }

  var body = document.createElement('div');
  body.className = 'media-body';

  if (meta.title) {
    var titleEl = document.createElement('div');
    titleEl.className = 'media-title';
    titleEl.textContent = meta.title;
    body.appendChild(titleEl);
  }

  var metaRow = document.createElement('div');
  metaRow.className = 'media-meta';
  if (meta.author) {
    var aSpan = document.createElement('span');
    aSpan.textContent = '📺 ' + meta.author;
    metaRow.appendChild(aSpan);
  }
  if (meta.duration) {
    var dSpan = document.createElement('span');
    dSpan.textContent = '⏱ ' + formatDuration(meta.duration);
    metaRow.appendChild(dSpan);
  }
  body.appendChild(metaRow);

  if (qualities.length > 0) {
    var secLabel = document.createElement('div');
    secLabel.style.cssText = 'font-size:9px;font-weight:700;color:var(--ac);text-transform:uppercase;letter-spacing:.06em;margin:6px 0 6px;';
    secLabel.textContent = 'Chọn định dạng tải xuống:';
    body.appendChild(secLabel);

    var dlBtnsDiv = document.createElement('div');
    dlBtnsDiv.className = 'dl-btns';

    qualities.forEach(function(q, qi) {
      var btn = document.createElement('button');
      btn.className = 'dl-btn ' + (qi === 0 ? 'dl-btn-primary' : 'dl-btn-secondary');
      btn.textContent = '↓ ' + q.label;
      var safeName = ('yt_' + videoId + '_' + (q.label || qi)).replace(/[^a-z0-9_\-]/gi,'_') + '.' + (q.ext || 'mp4');

      // URL đã có sẵn từ API — tải trực tiếp, không cần gọi thêm
      (function(dlUrl, filename, btnEl) {
        btnEl.addEventListener('click', function() {
          triggerDownload(dlUrl, filename);
        });
      })(q.url, safeName, btn);

      dlBtnsDiv.appendChild(btn);
    });

    body.appendChild(dlBtnsDiv);
  } else {
    var noLinks = document.createElement('div');
    noLinks.style.cssText = 'font-size:11px;color:var(--tx3);margin-top:4px;';
    noLinks.textContent = 'Lấy được thông tin video nhưng không có link tải trực tiếp. Thử lại sau hoặc kiểm tra quota API.';
    body.appendChild(noLinks);
  }

  card.appendChild(body);
  container.appendChild(card);
}

// ── YouTube: main download function ─────────────────────────

async function downloadYT() {
  var url = document.getElementById('yt-url').value.trim();
  if (!url) { setStatus('yt', 'err', '❌ Vui lòng nhập URL YouTube'); return; }
  if (!/youtube\.com|youtu\.be/i.test(url)) { setStatus('yt', 'err', '❌ URL không phải YouTube'); return; }

  var videoId = extractYTVideoId(url);
  if (!videoId) { setStatus('yt', 'err', '❌ Không thể lấy Video ID từ URL này'); return; }

  setLoading('yt', true);
  setStatus('yt', 'loading', 'Đang lấy thông tin video...');
  document.getElementById('yt-results').innerHTML = '';

  try {
    // Gọi 1 lần duy nhất — response đã chứa cả meta + tất cả URL tải
    var data = await ytStream_getInfo(videoId);

    var meta      = parseYTStreamMeta(data);
    var qualities = parseYTStreamQualities(data);

    if (!meta.title && qualities.length === 0) {
      throw new Error('Không lấy được thông tin video. Video có thể private, bị xóa hoặc region lock.');
    }

    clearStatus('yt');
    renderYTCard(meta, qualities, videoId);

  } catch (e) {
    setStatus('yt', 'err', '❌ ' + (e.message || 'Lỗi không xác định'));
  } finally {
    setLoading('yt', false);
  }
}

async function downloadTH() {
  var url = document.getElementById('th-url').value.trim();
  if (!url) { setStatus('th', 'err', '❌ Vui lòng nhập URL Threads'); return; }
  if (!/threads\.net/i.test(url)) { setStatus('th', 'err', '❌ URL không phải Threads'); return; }
  setLoading('th', true);
  setStatus('th', 'loading', 'Đang lấy media từ Threads...');
  document.getElementById('th-results').innerHTML = '';
  try {
    var data = await callSnapAPI(url);
    // Also try IG API as Threads is from Meta
    var items = parseSnapResponse(data, 'th');
    if (items.length === 0) {
      var igData = await callIGAPI(url);
      items = parseIGResponse(igData);
    }
    if (items.length === 0) throw new Error('Không tìm thấy media trong post này.');
    clearStatus('th');
    renderMediaCards('th', items);
  } catch (e) {
    setStatus('th', 'err', '❌ ' + (e.message || 'Lỗi không xác định'));
  } finally {
    setLoading('th', false);
  }
}

// ── Twitter/X — open external page ───────────────────────────

function openTwitterDownloader() {
  var url = chrome.runtime.getURL('twitter-downloader.html');
  chrome.tabs.create({ url: url });
}

// ── API Key Management ────────────────────────────────────────

function renderApiLinks() {
  var list = document.getElementById('apiLinksList');
  if (!list) return;
  var links = (typeof RAPIDAPI_CONFIG !== 'undefined' && RAPIDAPI_CONFIG.rapidapiLinks) ? RAPIDAPI_CONFIG.rapidapiLinks : [];
  list.innerHTML = '';
  links.forEach(function(api) {
    var a = document.createElement('a');
    a.className = 'api-link-item';
    a.href = api.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML =
      '<div class="api-link-dot"></div>' +
      '<div class="api-link-info">' +
        '<div class="api-link-name">' + escapeHtml(api.name) + '</div>' +
        '<div class="api-link-desc">' + escapeHtml(api.desc) + '</div>' +
      '</div>' +
      '<div class="api-link-arrow">↗</div>';
    a.addEventListener('click', function(e) {
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        e.preventDefault();
        chrome.tabs.create({ url: api.url });
      }
    });
    list.appendChild(a);
  });
}

function openKeyOverlay() {
  document.getElementById('keyOverlay').classList.add('open');
  updateKeyDisplay();
  renderApiLinks();
}

function closeKeyOverlay() {
  document.getElementById('keyOverlay').classList.remove('open');
}

function saveKey() {
  var newKey = document.getElementById('keyInput').value.trim();
  if (!newKey) { alert('Vui lòng nhập key'); return; }
  RAPIDAPI_CONFIG.key = newKey;
  if (typeof chrome !== 'undefined' && chrome.storage) {
    chrome.storage.local.set({ rapidApiKey: newKey });
  }
  updateKeyDisplay();
  closeKeyOverlay();
}

function updateKeyDisplay() {
  var el = document.getElementById('keyCurrent');
  if (el) {
    var k = getRapidKey();
    var masked = k ? k.substring(0, 8) + '••••••••' + k.slice(-4) : '(chưa có key)';
    el.textContent = 'Key hiện tại: ' + masked;
  }
}

// ── Platform Tab Switching + All Button Bindings ──────────────

document.addEventListener('DOMContentLoaded', function() {
  var cards = document.querySelectorAll('.platform-card');
  var panels = document.querySelectorAll('.plat-panel');
  var grid = document.getElementById('platformGrid');
  var backBtn = document.getElementById('gridBackBtn');
  var backBar = document.getElementById('gridBackBar');
  var backBarName = document.getElementById('backBarName');
  var platNames = { fb:'Facebook', ig:'Instagram', yt:'YouTube', th:'Threads', tiktok:'TikTok', douyin:'Douyin', sc:'SoundCloud', tw:'Twitter / X' };

  function showGrid() {
    grid.style.display = 'grid';
    backBar.classList.remove('visible');
    panels.forEach(function(p){ p.classList.remove('active'); });
    cards.forEach(function(c){ c.classList.remove('active'); });
  }

  // Pre-load tất cả iframe panels ngay khi trang mở (ẩn trong nền)
  panels.forEach(function(panel) {
    var iframeSrc = panel.dataset.iframeSrc;
    if (iframeSrc && !panel.dataset.loaded) {
      var iframe = document.createElement('iframe');
      iframe.src = iframeSrc;
      iframe.frameBorder = '0';
      iframe.style.cssText = 'flex:1;width:100%;height:100%;border:none;';
      panel.appendChild(iframe);
      panel.dataset.loaded = '1';
    }
  });

  function showPanel(plat) {
    if (plat === 'tw') {
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.create({ url: chrome.runtime.getURL('twitter-downloader.html') });
      } else {
        window.open('twitter-downloader.html', '_blank');
      }
      return;
    }

    var panel = document.getElementById('panel-' + plat);
    if (!panel) return;

    grid.style.display = 'none';
    backBar.classList.add('visible');
    if (backBarName) backBarName.textContent = platNames[plat] || plat;
    panels.forEach(function(p){ p.classList.remove('active'); });
    cards.forEach(function(c){ c.classList.remove('active'); });
    panel.classList.add('active');
    var cardItem = document.querySelector('.platform-card[data-plat="' + plat + '"]');
    if (cardItem) cardItem.classList.add('active');
  }

  cards.forEach(function(card) {
    card.addEventListener('click', function() {
      var p = card.dataset.plat;
      showPanel(p);
    });
  });

  backBtn.addEventListener('click', showGrid);

  showGrid();

  // Paste buttons
  var pasteMap = { 'fb-paste': 'fb-url', 'ig-paste': 'ig-url', 'yt-paste': 'yt-url', 'th-paste': 'th-url' };
  Object.keys(pasteMap).forEach(function(btnId) {
    var btn = document.getElementById(btnId);
    if (btn) btn.addEventListener('click', function() { pasteURL(pasteMap[btnId]); });
  });

  // Download (Go) buttons
  var dlMap = { 'fb-go': downloadFB, 'ig-go': downloadIG, 'yt-go': downloadYT, 'th-go': downloadTH };
  Object.keys(dlMap).forEach(function(btnId) {
    var btn = document.getElementById(btnId);
    if (btn) btn.addEventListener('click', dlMap[btnId]);
  });

  // Twitter open button
  var twBtn = document.getElementById('tw-open-btn');
  if (twBtn) twBtn.addEventListener('click', openTwitterDownloader);

  // Key overlay buttons
  document.getElementById('keyBtn').addEventListener('click', openKeyOverlay);
  document.getElementById('keySaveBtn').addEventListener('click', saveKey);
  document.getElementById('keyCancelBtn').addEventListener('click', closeKeyOverlay);
  document.getElementById('keyOverlay').addEventListener('click', function(e) {
    if (e.target === this) closeKeyOverlay();
  });

  // Enter key support
  ['fb','ig','yt','th'].forEach(function(p) {
    var inp = document.getElementById(p + '-url');
    if (inp) {
      inp.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
          if (p === 'fb') downloadFB();
          else if (p === 'ig') downloadIG();
          else if (p === 'yt') downloadYT();
          else if (p === 'th') downloadTH();
        }
      });
    }
  });

  // Show current key (masked)
  updateKeyDisplay();
});
