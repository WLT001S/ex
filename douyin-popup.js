// ── HELPERS ──
function toast(msg, type, ms) {
  var t = document.getElementById('toast');
  t.className = 'toast' + (type ? ' ' + type : '');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function(){ t.classList.remove('show'); }, ms || 2200);
}
function fmt(n) {
  n = parseInt(n) || 0;
  if (n >= 1e6) return (n/1e6).toFixed(1)+'M';
  if (n >= 1e3) return (n/1e3).toFixed(1)+'K';
  return ''+n;
}
function fmtDur(ms) {
  if (!ms) return '';
  var s = Math.round(ms / 1000);
  var m = Math.floor(s / 60); s = s % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}
function doDownload(url, filename) {
  if (!url) { toast('Không có link tải!', 'err'); return; }
  try {
    chrome.runtime.sendMessage({ type: 'DOWNLOAD', options: { url: url, filename: 'Douyin/' + filename } });
    toast('Đang tải: ' + filename, 'ok');
  } catch(e) { window.open(url, '_blank'); toast('Mở link tải...', 'ok'); }
}

// ── EXTRACT VIDEO ID ──
function extractVideoId(text) {
  var fullMatch = text.match(/douyin\.com\/video\/(\d+)/);
  if (fullMatch) return { id: fullMatch[1], needResolve: false };
  var shortMatch = text.match(/v\.douyin\.com\/([A-Za-z0-9]+)/);
  if (shortMatch) return { shortCode: shortMatch[0], needResolve: true };
  return null;
}

// ── RESOLVE SHORT LINK ──
function resolveShortLink(shortUrl) {
  return new Promise(function(resolve, reject) {
    try {
      chrome.runtime.sendMessage(
        { type: 'RESOLVE_REDIRECT', url: 'https://' + shortUrl },
        function(resp) {
          if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
          if (!resp || !resp.success) { reject(new Error(resp ? resp.error : 'Không resolve được link')); return; }
          var m = resp.url.match(/video\/(\d+)/);
          if (m) resolve(m[1]);
          else reject(new Error('Không tìm thấy video ID trong: ' + resp.url));
        }
      );
    } catch(e) { reject(e); }
  });
}

// ── API ──
function apiPost(endpoint, body) {
  return new Promise(function(resolve, reject) {
    try {
      chrome.runtime.sendMessage(
        { type: 'DOUYIN_API', endpoint: endpoint, body: body },
        function(resp) {
          if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
          if (!resp) { reject(new Error('Không nhận được phản hồi')); return; }
          if (!resp.success) { reject(new Error(resp.error || 'API error')); return; }
          resolve(resp.data);
        }
      );
    } catch(e) { reject(e); }
  });
}

// ── STATE ──
function setState(icon, title, sub) {
  var sb = document.getElementById('stateBox');
  var rw = document.getElementById('resultWrap');
  sb.style.display = 'flex';
  rw.style.display = 'none';
  if (icon === 'spin') {
    sb.innerHTML = '<div class="spinner"></div><div class="state-title">' + title + '</div>' + (sub ? '<div class="state-sub">' + sub + '</div>' : '');
  } else {
    sb.innerHTML = '<div class="state-icon">' + icon + '</div><div class="state-title">' + title + '</div>' + (sub ? '<div class="state-sub">' + sub + '</div>' : '');
  }
}
function showResult(html) {
  document.getElementById('stateBox').style.display = 'none';
  var rw = document.getElementById('resultWrap');
  rw.style.display = 'flex';
  rw.innerHTML = html;
}

// ── RENDER ──
function renderVideo(data) {
  var item = data.aweme_detail || data.item_info || data;
  if (!item || !item.aweme_id) {
    setState('❌', 'Không tìm thấy video', 'Kiểm tra lại link hoặc thử lại sau');
    return;
  }
  var st = item.statistics || {};
  var vid = item.video || {};
  var mus = item.music || {};
  var auth = item.author || {};
  var awemeId = item.aweme_id || '';
  var coverUrl = (vid.cover && vid.cover.url_list && vid.cover.url_list[0]) || '';
  var noWmUrl  = (vid.play_addr && vid.play_addr.url_list && vid.play_addr.url_list[0]) || '';
  var playUrl  = (vid.download_addr && vid.download_addr.url_list && vid.download_addr.url_list[0]) || '';
  var musicUrl = (mus.play_url && mus.play_url.url_list && mus.play_url.url_list[0]) || (mus.play_url && mus.play_url.uri) || '';
  var avatarUrl = (auth.avatar_thumb && auth.avatar_thumb.url_list && auth.avatar_thumb.url_list[0]) || '';
  var nickname = (auth.nickname || '').replace(/</g,'&lt;');
  var uniqueId = auth.unique_id || '';
  var desc = (item.desc || '').replace(/</g,'&lt;');
  var dur = fmtDur(item.duration);

  var thumbHtml = coverUrl
    ? '<img class="video-thumb" src="' + coverUrl + '" onerror="this.parentNode.innerHTML=\'<div class=thumb-ph>&#127916;</div>\'">'
    : '<div class="thumb-ph">🎬</div>';
  var avHtml = avatarUrl
    ? '<div class="author-av"><img src="' + avatarUrl + '" onerror="this.parentNode.textContent=\'👤\'"></div>'
    : '<div class="author-av">👤</div>';

  var html =
    '<div class="video-hero">' +
      '<div class="thumb-wrap">' + thumbHtml + (dur ? '<div class="dur-badge">' + dur + '</div>' : '') + '</div>' +
      '<div class="video-meta">' +
        '<div class="author-row">' + avHtml +
          '<div><div class="author-name">' + (nickname || 'Ẩn danh') + '</div>' +
          (uniqueId ? '<div class="author-id">@' + uniqueId + '</div>' : '') + '</div>' +
        '</div>' +
        (desc ? '<div class="video-desc">' + desc + '</div>' : '') +
        '<div class="stats-row">' +
          '<div class="stat"><div class="stat-v">'+fmt(st.digg_count)+'</div><div class="stat-l">❤ Like</div></div>' +
          '<div class="stat"><div class="stat-v">'+fmt(st.comment_count)+'</div><div class="stat-l">💬 Cmt</div></div>' +
          '<div class="stat"><div class="stat-v">'+fmt(st.share_count)+'</div><div class="stat-l">↗ Share</div></div>' +
          '<div class="stat"><div class="stat-v">'+fmt(st.collect_count)+'</div><div class="stat-l">⭐ Lưu</div></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="dl-card">' +
      '<div class="dl-hdr">⬇ Tải xuống</div>' +
      '<div class="dl-grid">' +
        '<button class="dl-btn dl-main" id="btn-nowm"><span>⬇</span><span style="font-size:12px;font-weight:700">Video No Watermark</span></button>' +
        '<button class="dl-btn dl-sec" id="btn-wm"><span>📹</span><span>Có Watermark</span></button>' +
        '<button class="dl-btn dl-sec" id="btn-audio"><span>🎵</span><span>Audio MP3</span></button>' +
        '<button class="dl-btn dl-sec" id="btn-cover"><span>🖼</span><span>Ảnh Cover</span></button>' +
      '</div>' +
    '</div>';

  showResult(html);
  document.getElementById('btn-nowm').onclick = function(){ doDownload(noWmUrl||playUrl, 'douyin_'+awemeId+'_nowm.mp4'); };
  document.getElementById('btn-wm').onclick   = function(){ doDownload(playUrl, 'douyin_'+awemeId+'_wm.mp4'); };
  document.getElementById('btn-audio').onclick = function(){ doDownload(musicUrl, 'douyin_'+awemeId+'_audio.mp3'); };
  document.getElementById('btn-cover').onclick = function(){ doDownload(coverUrl, 'douyin_'+awemeId+'_cover.jpg'); };
}

// ── RAPIDAPI SNAP FALLBACK ──
function getRapidKey() {
  return new Promise(function(resolve) {
    try {
      chrome.storage.local.get('rapidApiKey', function(r) {
        resolve((r && r.rapidApiKey) || 'e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8');
      });
    } catch(e) { resolve('e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8'); }
  });
}

function fetchFromSnapRapidDouyin(url) {
  return getRapidKey().then(function(key) {
    return fetch('https://snap-video3.p.rapidapi.com/download', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'x-rapidapi-host': 'snap-video3.p.rapidapi.com',
        'x-rapidapi-key': key
      },
      body: 'url=' + encodeURIComponent(url)
    }).then(function(r) {
      if (!r.ok) throw new Error('snap HTTP ' + r.status);
      return r.json();
    }).then(function(json) {
      if (!json || !json.links || json.links.length === 0) throw new Error('snap: no data');
      return json;
    });
  });
}

function renderSnapResult(json, originalUrl) {
  var links = json.links || [];
  var noWm  = (links.find(function(l){ return /(no.?water|hd)/i.test(l.quality||''); }) || links[0] || {}).link || '';
  var wm    = (links[links.length-1] || {}).link || noWm;
  var cover = json.thumbnail || json.cover || '';
  var title = json.title || json.desc || 'Douyin Video';
  var author = json.author || 'Douyin User';

  var thumbHtml = cover
    ? '<img class="video-thumb" src="' + cover + '" onerror="this.parentNode.innerHTML=\'<div class=thumb-ph>&#127916;</div>\'">'
    : '<div class="thumb-ph">🎬</div>';

  var html =
    '<div class="video-hero">' +
      '<div class="thumb-wrap">' + thumbHtml + '</div>' +
      '<div class="video-meta">' +
        '<div class="author-row"><div class="author-av">👤</div>' +
          '<div><div class="author-name">' + author + '</div>' +
          '<div class="author-id">via RapidAPI</div></div>' +
        '</div>' +
        '<div class="video-desc">' + title.substring(0,120) + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="dl-card">' +
      '<div class="dl-hdr">⬇ Tải xuống (RapidAPI Fallback)</div>' +
      '<div class="dl-grid">' +
        (noWm ? '<button class="dl-btn dl-main" id="btn-nowm-r"><span>⬇</span><span style="font-size:12px;font-weight:700">Video No Watermark</span></button>' : '') +
        (wm   ? '<button class="dl-btn dl-sec"  id="btn-wm-r"><span>📹</span><span>Có Watermark</span></button>' : '') +
      '</div>' +
    '</div>';
  showResult(html);
  if (noWm) document.getElementById('btn-nowm-r').onclick = function(){ doDownload(noWm, 'douyin_rapid_nowm.mp4'); };
  if (wm)   document.getElementById('btn-wm-r').onclick   = function(){ doDownload(wm,   'douyin_rapid_wm.mp4'); };
}

// ── MAIN ──
function doFetch() {
  var text = document.getElementById('urlInput').value.trim();
  if (!text) { toast('Nhập link hoặc text!', 'err'); return; }
  var parsed = extractVideoId(text);
  if (!parsed) { setState('❌', 'Không tìm thấy link', 'Paste link douyin.com/video/... hoặc v.douyin.com/...'); return; }
  document.getElementById('fetchBtn').disabled = true;

  // Primary API chain, falls back to RapidAPI snap-video3 on failure
  function withRapidFallback(primaryPromise, originalUrl) {
    return primaryPromise.catch(function(primaryErr) {
      setState('spin', 'Thử RapidAPI fallback...', primaryErr.message);
      return fetchFromSnapRapidDouyin(originalUrl).then(function(snapData) {
        document.getElementById('fetchBtn').disabled = false;
        renderSnapResult(snapData, originalUrl);
        return '__SNAP_HANDLED__';
      }).catch(function(snapErr) {
        throw new Error(primaryErr.message + ' | snap: ' + snapErr.message);
      });
    });
  }

  if (!parsed.needResolve) {
    setState('spin', 'Đang lấy thông tin...');
    withRapidFallback(
      apiPost('/v1/social/douyin/web/aweme/detail', { id: parsed.id }),
      text
    ).then(function(data) {
      if (data === '__SNAP_HANDLED__') return;
      document.getElementById('fetchBtn').disabled = false;
      renderVideo(data);
    }).catch(function(err) {
      document.getElementById('fetchBtn').disabled = false;
      setState('❌', 'Tất cả API thất bại', err.message);
      toast('Lỗi: ' + err.message, 'err');
    });
  } else {
    setState('spin', 'Đang resolve link rút gọn...');
    resolveShortLink(parsed.shortCode)
      .then(function(videoId) {
        setState('spin', 'Đang lấy thông tin video...');
        return withRapidFallback(
          apiPost('/v1/social/douyin/web/aweme/detail', { id: videoId }),
          text
        );
      })
      .then(function(data) {
        if (data === '__SNAP_HANDLED__') return;
        document.getElementById('fetchBtn').disabled = false;
        renderVideo(data);
      })
      .catch(function(err) {
        document.getElementById('fetchBtn').disabled = false;
        setState('❌', 'Lỗi', err.message);
        toast('Lỗi: ' + err.message, 'err');
      });
  }
}

document.getElementById('fetchBtn').addEventListener('click', doFetch);
document.getElementById('urlInput').addEventListener('keydown', function(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doFetch(); }
});
document.getElementById('pasteBtn').addEventListener('click', function() {
  navigator.clipboard.readText().then(function(t) {
    document.getElementById('urlInput').value = t;
    toast('Đã dán!', '', 1200);
    doFetch();
  }).catch(function() { toast('Không đọc được clipboard', 'err'); });
});

// ── THEME ──
document.getElementById('themeBtn').addEventListener('click', function(e) {
  e.stopPropagation();
  document.getElementById('themePicker').classList.toggle('open');
});
document.addEventListener('click', function() {
  document.getElementById('themePicker').classList.remove('open');
});
document.querySelectorAll('.theme-opt').forEach(function(btn) {
  btn.addEventListener('click', function(e) {
    e.stopPropagation();
    document.body.className = btn.dataset.theme;
    document.getElementById('themePicker').classList.remove('open');
    try { chrome.storage.local.set({ douyinTheme: btn.dataset.theme }); } catch(e2) {}
    toast('Đã đổi theme!', '', 1200);
  });
});
try {
  chrome.storage.local.get('douyinTheme', function(r) {
    if (r && r.douyinTheme !== undefined) document.body.className = r.douyinTheme;
  });
} catch(e) {}
