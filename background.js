// background.js – DevToolkit Pro (Merged: TikSave + SoundCloud + 2FA)
'use strict';

// ═══════════════════════════════════════════
// TIKSAVE – Initialization & Download logic
// ═══════════════════════════════════════════
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['settings'], (r) => {
    if (!r.settings) {
      chrome.storage.local.set({
        settings: {
          apiProvider: 'tikwm',
          defaultQuality: 'hd',
          fileNaming: 'author_id',
          concurrentDL: '2',
          bgEffects: true,
          notifyDone: true,
          autoDetect: true,
          theme: 'dark',
          tikwmKey: '',
          preferH264: true
        },
        history: [],
        stats: { total: 0, video: 0, audio: 0, photo: 0 },
        bulkQueue: []
      });
    } else {
      const s = r.settings;
      if (s.preferH264 === undefined) { s.preferH264 = true; chrome.storage.local.set({ settings: s }); }
    }
  });
});

let cachedMutedSites = [];

function normaliseHostname(str) {
  try {
    const h = new URL(str.startsWith('http') ? str : 'https://' + str).hostname;
    return h;
  } catch (e) { return null; }
}

function isHostnameMuted(hostname) {
  if (!hostname) return false;
  return cachedMutedSites.some(site => {
    if (!site) return false;
    const normalized = normaliseHostname(site) || site;
    return hostname === normalized || hostname.endsWith('.' + normalized);
  });
}

async function refreshMutedSites() {
  return new Promise(resolve => {
    chrome.storage.local.get('mutedSites', data => {
      cachedMutedSites = Array.isArray(data.mutedSites) ? data.mutedSites : [];
      resolve(cachedMutedSites);
    });
  });
}

async function applyMuteForTab(tabId, url) {
  const hostname = normaliseHostname(url);
  if (!hostname) return;
  if (isHostnameMuted(hostname)) {
    chrome.tabs.update(tabId, { muted: true });
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.mutedSites) {
    cachedMutedSites = Array.isArray(changes.mutedSites.newValue) ? changes.mutedSites.newValue : [];
    chrome.tabs.query({}, tabs => {
      tabs.forEach(tab => {
        if (tab.url && tab.id !== undefined) {
          const hostname = normaliseHostname(tab.url);
          if (hostname && isHostnameMuted(hostname)) {
            chrome.tabs.update(tab.id, { muted: true });
          }
        }
      });
    });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' || changeInfo.url) {
    if (tab && tab.url) applyMuteForTab(tabId, tab.url);
  }
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab && tab.url) applyMuteForTab(tab.id, tab.url);
  } catch (e) {
    console.error('Error in onActivated:', e);
  }
});

refreshMutedSites();

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current === 'complete') {
    chrome.storage.local.get(['settings'], (r) => {
      if (r.settings?.notifyDone) {
        chrome.notifications.create({
          type: 'basic', iconUrl: 'icons/icon48.png',
          title: 'DevToolkit Pro', message: '✓ Tải xuống hoàn thành!'
        });
      }
    });
  }
});


// ═══════════════════════════════════════════
// DOWNLOAD SORT – Tự động phân loại file tải xuống
// ═══════════════════════════════════════════
const SORT_RULES = [
  {
    cat: 'image',
    folder: 'Ảnh',
    exts: ['jpg','jpeg','png','gif','webp','bmp','svg','ico','tiff','tif','avif','heic','heif','raw']
  },
  {
    cat: 'video',
    folder: 'Video',
    exts: ['mp4','mkv','avi','mov','webm','flv','wmv','m4v','ts','3gp','rmvb','ogv','mpg','mpeg','vob']
  },
  {
    cat: 'audio',
    folder: 'Âm Nhạc',
    exts: ['mp3','wav','flac','aac','ogg','m4a','wma','opus','aiff','alac','ape','mid','midi']
  },
  {
    cat: 'doc',
    folder: 'Tài Liệu',
    exts: ['pdf','doc','docx','xls','xlsx','ppt','pptx','txt','csv','odt','ods','odp','rtf','md','epub','mobi']
  },
  {
    cat: 'archive',
    folder: 'Nén',
    exts: ['zip','rar','7z','tar','gz','bz2','xz','iso','cab','lz','lzma','z','tgz']
  },
  {
    cat: 'app',
    folder: 'Phần Mềm',
    exts: ['exe','msi','dmg','pkg','deb','rpm','apk','appimage','snap','flatpak']
  }
];

function getSortFolder(filename) {
  if (!filename) return 'Khác';
  const ext = (filename.split('.').pop() || '').toLowerCase().trim();
  if (!ext || ext === filename.toLowerCase()) return 'Khác';
  for (const rule of SORT_RULES) {
    if (rule.exts.includes(ext)) return rule.folder;
  }
  return 'Khác';
}

function injectSortFolder(filename, folder) {
  if (!filename) return folder + '/download';
  // If filename already has a path prefix (e.g. SoundCloud/track.mp3), replace leading folder
  const parts = filename.split('/');
  const name = parts[parts.length - 1];
  return folder + '/' + name;
}

// Listen for new downloads and re-route if sort is enabled
chrome.downloads.onCreated.addListener((downloadItem) => {
  chrome.storage.local.get('downloadSortEnabled', (data) => {
    if (data.downloadSortEnabled !== true) return;
    // Get the intended filename
    const filename = downloadItem.filename || '';
    const folder = getSortFolder(filename);
    const newFilename = injectSortFolder(filename, folder);
    // Only rename if the path changes
    if (newFilename !== filename) {
      chrome.downloads.search({ id: downloadItem.id }, (items) => {
        if (!items || items.length === 0) return;
        // Use setShelfEnabled workaround: can't rename in-flight from onCreated,
        // intercept via onDeterminingFilename instead (registered below)
      });
    }
  });
});

// Best API to rename downloads before they're written
chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
  chrome.storage.local.get('downloadSortEnabled', (data) => {
    if (data.downloadSortEnabled !== true) {
      suggest(); // use default
      return;
    }
    const filename = downloadItem.filename || '';
    const folder = getSortFolder(filename);
    const newFilename = injectSortFolder(filename, folder);
    suggest({ filename: newFilename, conflictAction: 'uniquify' });
  });
  return true; // signal async
});

// ═══════════════════════════════════════════
// SOUNDCLOUD – Capture Client ID & OAuth
// ═══════════════════════════════════════════
const SC_API = 'https://api-v2.soundcloud.com';
let capturedClientId = null;
let capturedOAuthToken = null;

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    try {
      const url = new URL(details.url);
      const clientId = url.searchParams.get('client_id');
      if (clientId && clientId.length > 10) {
        capturedClientId = clientId;
        chrome.storage.local.set({ clientId });
      }
      const auth = details.requestHeaders?.find(h => h.name.toLowerCase() === 'authorization');
      if (auth?.value?.startsWith('OAuth ')) {
        capturedOAuthToken = auth.value;
        chrome.storage.local.set({ oauthToken: capturedOAuthToken });
      }
    } catch (e) {}
  },
  { urls: ['https://api-v2.soundcloud.com/*'], types: ['xmlhttprequest', 'script', 'other'] },
  ['requestHeaders']
);

// ═══════════════════════════════════════════
// UNIFIED MESSAGE HANDLER
// ═══════════════════════════════════════════
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  // ── TikSave messages ──
  if (msg.type === 'GET_CURRENT_URL') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      sendResponse({ url: tabs[0]?.url });
    });
    return true;
  }
  if (msg.type === 'DOWNLOAD') {
    chrome.downloads.download(msg.options, (id) => {
      sendResponse({ id, error: chrome.runtime.lastError?.message });
    });
    return true;
  }
  if (msg.type === 'SAVE_BULK_QUEUE') {
    chrome.storage.local.set({ bulkQueue: msg.queue }, () => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'GET_BULK_QUEUE') {
    chrome.storage.local.get(['bulkQueue'], (r) => sendResponse({ queue: r.bulkQueue || [] }));
    return true;
  }
  if (msg.type === 'CLEAR_BULK_QUEUE') {
    chrome.storage.local.set({ bulkQueue: [] }, () => sendResponse({ ok: true }));
    return true;
  }

  // ── SoundCloud messages ──
  if (msg.type === 'GET_CLIENT_ID') {
    chrome.storage.local.get(['clientId', 'oauthToken'], (d) => {
      sendResponse({
        clientId: d.clientId || capturedClientId || null,
        oauthToken: d.oauthToken || capturedOAuthToken || null
      });
    });
    return true;
  }
  if (msg.type === 'FETCH') {
    chrome.storage.local.get(['oauthToken'], async (d) => {
      const token = d.oauthToken || capturedOAuthToken || null;
      try {
        const data = await scApiFetch(msg.url, token);
        sendResponse({ success: true, data });
      } catch(e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }
  if (msg.type === 'DOWNLOAD_URL') {
    chrome.downloads.download(
      { url: msg.url, filename: msg.filename, saveAs: false, conflictAction: 'uniquify' },
      (id) => {
        if (chrome.runtime.lastError)
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        else sendResponse({ success: true, downloadId: id });
      }
    );
    return true;
  }
  if (msg.type === 'QUICK_DOWNLOAD') {
    chrome.storage.local.get(['clientId', 'oauthToken'], async (d) => {
      const clientId = d.clientId || capturedClientId;
      const token = d.oauthToken || capturedOAuthToken || null;
      if (!clientId) { sendResponse({ success: false, error: 'No client ID' }); return; }
      try {
        let url = msg.url.trim();
        if (!/^https?:\/\//.test(url)) url = 'https://' + url;
        url = url.replace(/m\.soundcloud\.com/g, 'soundcloud.com');
        const data = await scApiFetch(
          `${SC_API}/resolve?url=${encodeURIComponent(url)}&client_id=${clientId}`, token
        );
        if (data.kind !== 'track') {
          sendResponse({ success: false, error: 'Not a track page' });
          return;
        }
        // Download single track
        const v2res = await scApiFetch(
          `${SC_API}/tracks/${data.id}?client_id=${clientId}`, token
        );
        if (!v2res.id) throw new Error('Cannot get track data');
        const tc = v2res.media?.transcodings?.find(t => t.format?.protocol === 'progressive');
        if (!tc?.url) throw new Error('No stream available');
        const sdRes = await scApiFetch(tc.url + '?client_id=' + clientId, token);
        if (!sdRes.url) throw new Error('Cannot get download URL');
        const filename = 'SoundCloud/' + (v2res.title || data.title || 'Unknown').replace(/[<>":\/|?* -]/g, '').replace(/\s+/g, ' ').trim().substring(0, 100) + '.mp3';
        chrome.downloads.download(
          { url: sdRes.url, filename, saveAs: false, conflictAction: 'uniquify' },
          (id) => {
            if (chrome.runtime.lastError)
              sendResponse({ success: false, error: chrome.runtime.lastError.message });
            else sendResponse({ success: true, downloadId: id });
          }
        );
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }
  if (msg.type === 'DOWNLOAD_BLOB') {
    try {
      const bin = atob(msg.base64);
      const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const blob = new Blob([buf], { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);
      chrome.downloads.download(
        { url: blobUrl, filename: msg.filename, saveAs: false, conflictAction: 'uniquify' },
        (id) => {
          setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
          if (chrome.runtime.lastError)
            sendResponse({ success: false, error: chrome.runtime.lastError.message });
          else sendResponse({ success: true, downloadId: id });
        }
      );
    } catch(e) { sendResponse({ success: false, error: e.message }); }
    return true;
  }
  // ── Social Downloader: fetch blob in background (bypass CORS/redirect) ──
  if (msg.type === 'FETCH_AND_DOWNLOAD') {
    // Đảm bảo filename có extension đúng dựa vào URL
    let filename = msg.filename || 'download';
    if (!/\.\w{2,5}$/.test(filename)) {
      const urlLower = (msg.url || '').toLowerCase().split('?')[0];
      if (urlLower.includes('.mp4') || urlLower.includes('video/mp4')) filename += '.mp4';
      else if (urlLower.includes('.webm')) filename += '.webm';
      else if (urlLower.includes('.gif')) filename += '.gif';
      else if (urlLower.includes('.png')) filename += '.png';
      else if (urlLower.includes('.jpg') || urlLower.includes('jpeg')) filename += '.jpg';
      else filename += '.mp4';
    }
    // chrome.downloads có thể download cross-origin URL trực tiếp
    // không cần fetch blob — tránh CORS block
    chrome.downloads.download(
      { url: msg.url, filename, saveAs: false, conflictAction: 'uniquify' },
      (id) => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ success: true, downloadId: id });
        }
      }
    );
    return true;
  }

  if (msg.type === 'OPEN_TAB') {
    chrome.tabs.create({ url: msg.url }, (tab) => sendResponse({ success: true, tabId: tab.id }));
    return true;
  }
  if (msg.type === 'OPEN_TIKTOK_BULK') {
    const jobKey = 'tikbulk_' + Date.now();
    // Set storage FIRST, then open tab — avoids race condition
    chrome.storage.local.set({ [jobKey]: msg.job }, () => {
      const url = chrome.runtime.getURL('tiktok-bulk.html') + '?jobKey=' + encodeURIComponent(jobKey);
      chrome.tabs.create({ url }, (tab) => sendResponse({ success: true, tabId: tab.id }));
    });
    return true;
  }
  if (msg.type === 'OPEN_DOWNLOADER') {
    chrome.storage.local.get(['clientId', 'oauthToken'], (d) => {
      const clientId = d.clientId || capturedClientId;
      if (!clientId) { sendResponse({ success: false, error: 'Chưa có Client ID' }); return; }
      const job = { ...msg.job, clientId, oauthToken: d.oauthToken || capturedOAuthToken || null };
      const jobKey = 'scjob_' + Date.now();
      chrome.storage.local.set({ [jobKey]: job }, () => {
        chrome.tabs.create(
          { url: chrome.runtime.getURL('downloader.html') + '?jobKey=' + jobKey },
          (tab) => sendResponse({ success: true, tabId: tab.id })
        );
      });
    });
    return true;
  }
  if (msg.type === 'RESOLVE_URL') {
    chrome.storage.local.get(['clientId', 'oauthToken'], async (d) => {
      const clientId = d.clientId || capturedClientId;
      const token = d.oauthToken || capturedOAuthToken || null;
      if (!clientId) { sendResponse({ success: false, error: 'No client ID' }); return; }
      try {
        let url = msg.url.trim();
        if (!/^https?:\/\//.test(url)) url = 'https://' + url;
        url = url.replace(/m\.soundcloud\.com/g, 'soundcloud.com');
        const data = await scApiFetch(
          `${SC_API}/resolve?url=${encodeURIComponent(url)}&client_id=${clientId}`, token
        );
        if (data.kind === 'system-playlist' || url.includes('discover/sets')) {
          const normalized = await normalizeSystemPlaylist(data, url, clientId, token);
          sendResponse({ success: true, data: normalized, clientId, oauthToken: token });
        } else {
          sendResponse({ success: true, data, clientId, oauthToken: token });
        }
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }
  if (msg.type === 'GET_STATION_TRACKS') {
    chrome.storage.local.get(['clientId', 'oauthToken'], async (d) => {
      const clientId = d.clientId || capturedClientId;
      const token = d.oauthToken || capturedOAuthToken || null;
      try {
        const tracks = await fetchStationTracks(msg.stationUrn, clientId, token);
        sendResponse({ success: true, tracks });
      } catch(e) { sendResponse({ success: false, error: e.message }); }
    });
    return true;
  }

  // ── Resolve short URL – dùng cho Douyin v.douyin.com ──
  if (msg.type === 'RESOLVE_REDIRECT') {
    var targetUrl = null;
    var tabId_ = null;
    var done = false;

    function cleanup() {
      try { chrome.webNavigation.onBeforeNavigate.removeListener(onNav); } catch(e) {}
      try { chrome.webNavigation.onCommitted.removeListener(onCommit); } catch(e) {}
      if (tabId_ !== null) { try { chrome.tabs.remove(tabId_); } catch(e) {} }
    }
    function finish(url) {
      if (done) return; done = true;
      cleanup();
      sendResponse({ success: true, url: url });
    }
    function fail(err) {
      if (done) return; done = true;
      cleanup();
      sendResponse({ success: false, error: err });
    }

    // Bắt mọi redirect navigation của tab này
    function onNav(details) {
      if (details.tabId !== tabId_) return;
      var url = details.url || '';
      if (url && !url.startsWith('chrome') && !url.includes('v.douyin.com')) {
        targetUrl = url; // lưu lại URL cuối
      }
    }
    function onCommit(details) {
      if (details.tabId !== tabId_) return;
      var url = details.url || '';
      // Khi đã committed (không còn là short link), dừng lại
      if (url && !url.startsWith('chrome') && !url.includes('v.douyin.com')) {
        finish(url);
      }
    }

    chrome.webNavigation.onBeforeNavigate.addListener(onNav);
    chrome.webNavigation.onCommitted.addListener(onCommit);

    chrome.tabs.create({ url: msg.url, active: false }, function(tab) {
      tabId_ = tab.id;
      setTimeout(function() {
        if (!done) {
          // dùng targetUrl đã bắt được nếu có
          if (targetUrl) finish(targetUrl);
          else fail('Timeout resolve redirect');
        }
      }, 8000);
    });

    return true;
  }

  // ── Douyin API proxy (fetch từ background để tránh CORS) ──
  if (msg.type === 'DOUYIN_API') {
    const API_KEY  = 'e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8';
    const API_HOST = 'douyin-api-new.p.rapidapi.com';
    const url = 'https://' + API_HOST + msg.endpoint;
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-rapidapi-host': API_HOST,
        'x-rapidapi-key': API_KEY
      },
      body: JSON.stringify(msg.body)
    })
    .then(r => {
      if (!r.ok) return r.text().then(t => { throw new Error('HTTP ' + r.status + ' | ' + t.slice(0,200)); });
      return r.json();
    })
    .then(data => sendResponse({ success: true, data }))
    .catch(e => sendResponse({ success: false, error: e.message }));
    return true;
  }

});

// ── SoundCloud helpers ──
async function scApiFetch(url, token) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' };
  if (token) headers['Authorization'] = token;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

async function normalizeSystemPlaylist(data, url, clientId, token) {
  const urn = data.urn || data.id;
  const title = data.title || data.query_urn || 'Mixed For You';
  let tracks = [];
  try {
    tracks = await fetchStationTracks(urn, clientId, token);
  } catch(e) {
    tracks = (data.tracks || []).map(t => t.track || t).filter(t => t?.id);
  }
  return {
    kind: 'station', id: urn, _stationUrn: urn, title,
    track_count: tracks.length, _tracks: tracks,
    artwork_url: data.artwork_url || data.calculated_artwork_url || null,
    user: { username: 'SoundCloud' }, permalink_url: url
  };
}

async function fetchStationTracks(urn, clientId, token) {
  const all = [];
  const endpoints = [
    `${SC_API}/stations/${encodeURIComponent(urn)}/tracks?client_id=${clientId}&limit=100`,
    `${SC_API}/stations/${urn}/tracks?client_id=${clientId}&limit=100`,
  ];
  let success = false;
  for (const ep of endpoints) {
    try {
      let nextHref = ep;
      while (nextHref) {
        const data = await scApiFetch(nextHref, token);
        if (!data?.collection?.length) break;
        for (const item of data.collection) {
          const t = item.track || item;
          if (t?.id) all.push(t);
        }
        if (!data.next_href) break;
        nextHref = data.next_href.includes('client_id')
          ? data.next_href
          : data.next_href + '&client_id=' + clientId;
      }
      if (all.length > 0) { success = true; break; }
    } catch(e) { continue; }
  }
  if (!success && all.length === 0) {
    throw new Error('Không lấy được tracks từ station');
  }
  return all;
}
