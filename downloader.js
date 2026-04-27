// downloader.js
const API = 'https://api-v2.soundcloud.com';
let cancelled = false;
let savedBlob = null;
let savedZipName = '';
let logN = 0;
const CONCURRENCY = 4;
let autoScroll = true;

// ============================================================
// BOOT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  ge('cancelBtn').addEventListener('click', () => {
    cancelled = true;
    ge('cancelBtn').disabled = true;
    ge('cancelBtn').textContent = '⏳ Đang dừng...';
    log('Yêu cầu hủy — dừng sau batch hiện tại, vẫn tạo ZIP.', 'warn');
  });
  // Auto-scroll toggle
  ge('autoScrollBtn').addEventListener('click', () => {
    autoScroll = !autoScroll;
    ge('autoScrollBtn').classList.toggle('on', autoScroll);
    ge('autoScrollBtn').textContent = autoScroll ? '⬇ Auto' : '⬇ Manual';
  });

  // Clear log button
  ge('clearLogBtn').addEventListener('click', () => {
    ge('logBody').innerHTML = '';
    logN = 0;
    ge('logCnt').textContent = '0 dòng';
  });

  // Allow manual scroll to pause auto-scroll temporarily
  ge('logBody').addEventListener('scroll', () => {
    const body = ge('logBody');
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    if (!atBottom && autoScroll) {
      // user scrolled up — pause auto-scroll
      autoScroll = false;
      ge('autoScrollBtn').classList.remove('on');
      ge('autoScrollBtn').textContent = '⬇ Manual';
    }
  });

  loadJobWithRetry();
});

async function loadJobWithRetry() {
  setCur('Đang tải job...', '');
  const jobKey = new URLSearchParams(window.location.search).get('jobKey');
  if (!jobKey) { showEr('Không có jobKey trong URL.'); return; }

  let job = null;
  for (let i = 0; i < 15; i++) {
    const d = await sGet(jobKey);
    if (d[jobKey]) { job = d[jobKey]; break; }
    await sleep(200);
  }
  if (!job) { showEr('Không đọc được job từ storage. Hãy thử lại.'); return; }

  chrome.storage.local.remove(jobKey);
  initUI(job);
  try { await runJob(job); }
  catch(e) { showEr('Lỗi: ' + e.message); log('❌ ' + e.message, 'er'); console.error(e); }
}

// ============================================================
// UI INIT
// ============================================================
function initUI(job) {
  const d = job.data;
  const kindLabel = { playlist: 'PLAYLIST', user: 'USER LIBRARY', station: 'STATION / MIXED' };
  ge('tiBadge').textContent = kindLabel[job.kind] || job.kind.toUpperCase();
  ge('tiTitle').textContent = d.title || d.username || 'Unknown';
  ge('tiSub').textContent = d.user?.username || d.username || '';
  const img = (d.artwork_url || d.avatar_url || d.user?.avatar_url || '')
    .replace('-large', '-t300x300').replace('-crop', '-t300x300');
  ge('tiImg').src = img;
  ge('sTotal').textContent = d.track_count || d.tracks?.length || '?';
  ge('statsRow').classList.add('on');
}

// ============================================================
// JOB RUNNER
// ============================================================
async function runJob(job) {
  const { clientId, oauthToken } = job;
  const d = job.data;

  // 1. Lấy tracks
  setCur('Đang lấy danh sách tracks...', '');
  setPrg(2, 'Lấy danh sách...');
  log('Lấy tracks [kind=' + job.kind + ']...', '');

  let tracks = [];

  if (job.kind === 'playlist') {
    const r = await bgFetch(API + '/playlists/' + d.id + '?client_id=' + clientId);
    tracks = r.tracks || [];

  } else if (job.kind === 'user') {
    tracks = await getAllUserTracks(d.id, clientId);

  } else if (job.kind === 'station') {
    // Dùng tracks đã có hoặc lấy thêm
    if (d._tracks?.length) {
      tracks = d._tracks;
      log('Đã có ' + tracks.length + ' tracks từ station.', '');
      // Lấy thêm nếu có next_href
      if (d._nextHref) {
        log('Đang lấy thêm tracks...', '');
        let nextHref = d._nextHref;
        while (nextHref) {
          const r = await bgFetch(nextHref.includes('client_id') ? nextHref : nextHref + '&client_id=' + clientId);
          if (!r.collection?.length) break;
          for (const item of r.collection) {
            const t = item.track || item;
            if (t?.id) tracks.push(t);
          }
          log('Đã lấy ' + tracks.length + ' tracks...', '');
          nextHref = r.next_href || null;
        }
      }
    } else {
      // Gọi GET_STATION_TRACKS qua background
      const r = await bgMsg({ type: 'GET_STATION_TRACKS', stationUrn: d._stationUrn || d._stationId || d.id });
      if (!r.success) throw new Error('Lấy station tracks thất bại: ' + r.error);
      tracks = r.tracks;
    }
  }

  if (!tracks?.length) throw new Error('Không lấy được tracks (trống hoặc bị private)');
  const total = tracks.length;
  log('Tìm thấy ' + total + ' tracks. Tải song song ' + CONCURRENCY + ' bài/lần.', '');
  ge('sTotal').textContent = total;

  // 2. Fetch song song theo batch → JSZip
  const zip = new JSZip();
  let done = 0, failed = 0;
  const folderName = sanitizeFilename(d.title || d.username || 'SoundCloud');
  savedZipName = folderName;

  for (let bs = 0; bs < total; bs += CONCURRENCY) {
    if (cancelled) { log('Đã hủy — nén ZIP với ' + done + ' tracks.', 'warn'); break; }

    const be = Math.min(bs + CONCURRENCY, total);
    const batch = tracks.slice(bs, be);

    setCur('Batch ' + (Math.floor(bs/CONCURRENCY)+1) + '/' + Math.ceil(total/CONCURRENCY),
           (bs+1) + '–' + be + '/' + total);
    setPrg(Math.round((bs/total)*78)+5, 'Đang tải [' + (bs+1) + '–' + be + '/' + total + ']');

    const results = await Promise.allSettled(
      batch.map((track, bi) => downloadTrack(track, clientId, oauthToken, bs+bi+1))
    );

    for (let bi = 0; bi < results.length; bi++) {
      const r = results[bi];
      const idx = bs + bi + 1;
      if (r.status === 'fulfilled' && r.value) {
        const { blob, title } = r.value;
        zip.file(String(idx).padStart(2,'0') + ' - ' + sanitizeFilename(title) + '.mp3', blob);
        done++;
        log('✅ ' + title, 'ok');
      } else {
        failed++;
        log('❌ ' + (batch[bi]?.title || 'Track'+idx) + ': ' + (r.reason?.message||'error'), 'er');
      }
    }

    ge('sDone').textContent = done;
    ge('sFail').textContent = failed;
    await tick();
  }

  if (done === 0) { showEr('Không tải được bài nào.'); return; }

  // 3. Nén ZIP
  setCur('Đang nén ' + done + ' files...', '');
  setPrg(86, 'Đang nén...');
  ge('zipRow').classList.add('on');
  log('Nén ' + done + ' files...', '');

  const zipBlob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 1 } },
    (m) => {
      ge('zipBar').style.width = m.percent + '%';
      ge('zipLbl').textContent = '📦 Nén ZIP... ' + Math.round(m.percent) + '%';
    }
  );
  savedBlob = zipBlob;
  const mb = (zipBlob.size/1024/1024).toFixed(1);
  log('ZIP xong: ' + mb + ' MB', '');

  // 4. Download qua background để lưu vào SoundCloud/ subfolder
  setPrg(100, 'Hoàn thành!');
  ge('zipRow').classList.remove('on');
  ge('curRow').style.display = 'none';

  await downloadZipViaBackground(zipBlob, 'SoundCloud/' + folderName + '.zip');

  const msg = cancelled
    ? '⛔ Hủy — đã tải ' + done + '/' + total + ' → SoundCloud/' + folderName + '.zip (' + mb + ' MB)'
    : '✅ Xong! ' + done + '/' + total + ' → SoundCloud/' + folderName + '.zip (' + mb + ' MB)';
  showOk(msg);
  log(msg, 'ok');
  ge('card').classList.add('st-ok');

  ge('btns').innerHTML =
    '<button class="btn btn-ac" id="reDLBtn">↓ Tải lại ZIP</button>' +
    '<button class="btn btn-sec" id="closeBtn">Đóng tab</button>';
  ge('reDLBtn').addEventListener('click', reDL);
  ge('closeBtn').addEventListener('click', () => window.close());

  saveHistory({ title: d.title || d.username, type: job.kind, done, failed });
}

// ============================================================
// DOWNLOAD ZIP — dùng object URL + chrome.downloads relay
// Không dùng base64 (bị giới hạn 64MB message size)
// ============================================================
async function downloadZipViaBackground(blob, filename) {
  // Tạo object URL trong tab context
  const objectUrl = URL.createObjectURL(blob);
  try {
    // Gửi object URL cho background để chrome.downloads lưu đúng subfolder
    const r = await bgMsg({ type: 'DOWNLOAD_URL', url: objectUrl, filename });
    if (r.success) {
      log('Đã lưu vào ' + filename, 'ok');
      // Revoke sau khi download bắt đầu
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } else {
      URL.revokeObjectURL(objectUrl);
      log('chrome.downloads lỗi: ' + r.error + ' — fallback.', 'warn');
      fallbackDownload(blob, filename.split('/').pop());
    }
  } catch(e) {
    URL.revokeObjectURL(objectUrl);
    log('Download lỗi: ' + e.message + ' — fallback.', 'warn');
    fallbackDownload(blob, filename.split('/').pop());
  }
}

function fallbackDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ============================================================
// DOWNLOAD 1 TRACK
// ============================================================
async function downloadTrack(track, clientId, oauthToken, index) {
  if (!track?.id) throw new Error('Không có track ID');

  let v2 = null;
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await bgFetch(API + '/tracks/' + track.id + '?client_id=' + clientId);
      if (r?.id) { v2 = r; break; }
    } catch(e) {
      if (t === 3) throw new Error('Lấy track data thất bại: ' + e.message);
      await sleep(t * 400);
    }
  }

  const tc = (v2.media?.transcodings || []).find(t => t.format?.protocol === 'progressive');
  if (!tc?.url) throw new Error('Không có stream (private?)');

  const sd = await bgFetch(tc.url + '?client_id=' + clientId);
  if (!sd?.url) throw new Error('Không lấy được CDN URL');

  const r = await fetch(sd.url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const blob = await r.blob();
  return { blob, title: v2.title || track.title || ('Track_' + track.id) };
}

async function getAllUserTracks(userId, clientId) {
  const all = [];
  let offset = 0;
  while (true) {
    const d = await bgFetch(API + '/users/' + userId + '/tracks?client_id=' + clientId + '&limit=50&offset=' + offset);
    if (!d?.collection?.length) break;
    all.push(...d.collection);
    log('Đã lấy ' + all.length + ' tracks...', '');
    if (!d.next_href) break;
    offset += 50;
    await sleep(200);
  }
  return all;
}

// ============================================================
// MESSAGING
// ============================================================
function bgFetch(url) {
  return new Promise((res, rej) => {
    chrome.runtime.sendMessage({ type: 'FETCH', url }, (r) => {
      if (chrome.runtime.lastError) { rej(new Error(chrome.runtime.lastError.message)); return; }
      if (r?.success) res(r.data);
      else rej(new Error(r?.error || 'bgFetch failed'));
    });
  });
}

function bgMsg(msg) {
  return new Promise((res, rej) => {
    chrome.runtime.sendMessage(msg, (r) => {
      if (chrome.runtime.lastError) { rej(new Error(chrome.runtime.lastError.message)); return; }
      res(r || { success: false });
    });
  });
}

// ============================================================
// FILENAME — giữ Unicode (tiếng Việt, CJK...)
// ============================================================
function sanitizeFilename(n) {
  if (!n) return 'Unknown';
  return n.replace(/[/\\:*?"<>|]/g, '').replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ').trim().substring(0, 120) || 'Unknown';
}

// ============================================================
// UI
// ============================================================
function ge(id) { return document.getElementById(id); }
function setPrg(pct, lbl) {
  ge('prgBar').style.width = pct + '%';
  ge('prgPct').textContent = pct + '%';
  ge('prgLbl').textContent = lbl;
}
function setCur(name, idx) { ge('curName').textContent = name; ge('curIdx').textContent = idx||''; }
function showOk(msg) { const b=ge('banOk'); b.className='banner ok'; b.textContent=msg; }
function showEr(msg) {
  const b=ge('banEr'); b.className='banner er'; b.textContent=msg;
  ge('card').classList.add('st-er');
  ge('curRow').style.display='none';
  ge('btns').innerHTML='<button class="btn btn-sec" id="closeBtnEr">Đóng tab</button>';
  ge('closeBtnEr').addEventListener('click', ()=>window.close());
}
function log(msg, type) {
  const body=ge('logBody');
  const d=document.createElement('div');
  d.className='ll'+(type?' '+type:'');
  const now=new Date().toLocaleTimeString('vi-VN',{hour12:false});
  d.innerHTML='<span class="lt">['+now+']</span><span class="lm">'+esc(msg)+'</span>';
  body.appendChild(d);
  if (autoScroll) body.scrollTop = body.scrollHeight;
  ge('logCnt').textContent=(++logN)+' dòng';
}
function reDL() {
  if (!savedBlob) return;
  downloadZipViaBackground(savedBlob, 'SoundCloud/' + (savedZipName||'download') + '.zip');
}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
function tick(){return new Promise(r=>setTimeout(r,16));}
function sGet(k){return new Promise(r=>chrome.storage.local.get(k,r));}
function saveHistory(item){
  chrome.storage.local.get('downloadHistory',d=>{
    const h=d.downloadHistory||[];
    h.unshift({...item,timestamp:Date.now(),id:Date.now()});
    if(h.length>50)h.splice(50);
    chrome.storage.local.set({downloadHistory:h});
  });
}
