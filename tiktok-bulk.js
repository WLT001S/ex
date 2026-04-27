'use strict';

let cancelled = false;
let autoScroll = true;
let logCount = 0;
let doneCount = 0;
let failCount = 0;

function G(id) { return document.getElementById(id); }
function ts() { return new Date().toLocaleTimeString('vi', {hour12:false}); }

function log(msg, cls) {
  const body = G('logBody');
  const row = document.createElement('div');
  row.className = 'll' + (cls ? ' ' + cls : '');
  const lt = document.createElement('span'); lt.className = 'lt'; lt.textContent = ts();
  const lm = document.createElement('span'); lm.className = 'lm'; lm.textContent = msg;
  row.appendChild(lt); row.appendChild(lm);
  body.appendChild(row);
  logCount++;
  G('logCnt').textContent = logCount + ' dòng';
  if (autoScroll) body.scrollTop = body.scrollHeight;
}

function setProgress(done, total) {
  const pct = total ? Math.round(done / total * 100) : 0;
  G('prgBar').style.width = pct + '%';
  G('prgPct').textContent = pct + '%';
  G('prgLbl').textContent = 'Đang xử lý ' + done + '/' + total;
  G('sDone').textContent = doneCount;
  G('sFail').textContent = failCount;
  G('sTotal').textContent = total;
}

function getFromStorage(key) {
  return new Promise(resolve => {
    chrome.storage.local.get([key], res => resolve(res[key] || null));
  });
}

async function waitForJob(jobKey) {
  for (let i = 0; i < 25; i++) {
    const data = await getFromStorage(jobKey);
    if (data) { log('Job loaded OK (' + (i*200) + 'ms)', 'ok'); return data; }
    await new Promise(r => setTimeout(r, 200));
  }
  return null;
}

async function fetchFromTikwm(url, settings) {
  const params = new URLSearchParams({url, hd: 1});
  if (settings && settings.tikwmKey) params.append('api_key', settings.tikwmKey);
  const resp = await fetch('https://www.tikwm.com/api/?' + params.toString());
  if (!resp.ok) throw new Error('tikwm HTTP ' + resp.status);
  const json = await resp.json();
  if (json.code !== 0) throw new Error(json.msg || 'tikwm error');
  const d = json.data;
  const play = d.play || '';
  const hd = (settings && settings.preferH264 === false) ? (d.hdplay || play) : play;
  const images = d.images || [];
  return {
    id: d.id,
    author: (d.author && (d.author.unique_id || d.author.nickname)) || 'Unknown',
    title: d.title || '',
    cover: d.cover || '',
    play, play_hd: hd, play_sd: play, play_h264: play,
    music: (d.music_info && d.music_info.play) || d.music || '',
    images,
    isPhoto: images.length > 0
  };
}

async function fetchFromLovetik(url) {
  const resp = await fetch('https://lovetik.com/api/ajax/search', {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({query: url})
  });
  if (!resp.ok) throw new Error('lovetik HTTP ' + resp.status);
  const json = await resp.json();
  if (!json.links) throw new Error('lovetik: no data');
  const links = json.links || [];
  let hd = '', sd = '', audio = '';
  for (const lnk of links) {
    const t = lnk.type || '';
    if (!hd && t.includes('no_watermark_hd')) hd = lnk.a;
    if (!sd && t.includes('no_watermark') && !t.includes('hd')) sd = lnk.a;
    if (!audio && t.includes('mp3')) audio = lnk.a;
  }
  return {
    id: json.vid || String(Date.now()),
    author: json.author || 'Unknown',
    title: json.title || '',
    cover: json.cover || '',
    play: sd||hd, play_hd: hd||sd, play_sd: sd, play_h264: sd||hd,
    music: audio, images: [], isPhoto: false
  };
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function fetchWithRetry(fn, retries, delayMs) {
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === retries) throw err;
      await sleep(delayMs * (i + 1));
    }
  }
}

async function fetchMediaInfo(url, settings) {
  const provider = (settings && settings.apiProvider) || 'auto';
  if (provider === 'tikwm') return fetchWithRetry(() => fetchFromTikwm(url, settings), 2, 800);
  if (provider === 'lovetik') return fetchWithRetry(() => fetchFromLovetik(url), 2, 800);
  // auto: sequential fallback - tikwm first (retry 2x), then lovetik (retry 2x)
  try {
    return await fetchWithRetry(() => fetchFromTikwm(url, settings), 2, 800);
  } catch (e1) {
    try {
      return await fetchWithRetry(() => fetchFromLovetik(url), 2, 800);
    } catch (e2) {
      throw new Error('Tất cả API đều thất bại: tikwm(' + e1.message + ') lovetik(' + e2.message + ')');
    }
  }
}

function buildFilename(data, ext, settings, suffix) {
  const fmt = (settings && settings.fileNaming) || 'author_id';
  let name = '';
  if (fmt === 'id') name = data.id;
  else if (fmt === 'author_id') name = '@' + data.author + '_' + data.id;
  else if (fmt === 'title') name = (data.title || data.id).slice(0,40).replace(/[^\w\s-]/g,'');
  else if (fmt === 'date_id') name = new Date().toISOString().slice(0,10) + '_' + data.id;
  else name = data.id;
  return 'TikSave/' + name + (suffix || '') + ext;
}

function bgDownload(url, filename) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({type:'DOWNLOAD', options:{url, filename}}, () => resolve());
  });
}

async function downloadImages(data, settings) {
  const tasks = [];
  for (let i = 0; i < data.images.length; i++) {
    const imgUrl = data.images[i];
    if (!imgUrl) continue;
    const suffix = '_photo' + String(i + 1).padStart(2, '0');
    bgDownload(imgUrl, buildFilename(data, '.jpg', settings, suffix));
    tasks.push('Ảnh ' + (i+1));
  }
  return tasks;
}

function showCloseBtn() {
  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn btn-ac';
  closeBtn.textContent = 'Đóng tab';
  closeBtn.addEventListener('click', () => window.close());
  const btns = G('btns');
  btns.innerHTML = '';
  btns.appendChild(closeBtn);
}

async function runJob() {
  const params = new URLSearchParams(location.search);
  const jobKey = decodeURIComponent(params.get('jobKey') || '');

  if (!jobKey) {
    log('Lỗi: Không có jobKey trong URL!', 'er');
    G('curName').textContent = 'Lỗi';
    return;
  }

  log('Đang tải dữ liệu... (key: ' + jobKey.slice(-10) + ')');
  const job = await waitForJob(jobKey);

  if (!job) {
    log('Lỗi: Không tìm thấy job trong storage. Thử đóng và mở lại.', 'er');
    G('curName').textContent = 'Lỗi tải dữ liệu';
    G('prgLbl').textContent = 'Thất bại';
    return;
  }

  const urls = job.urls;
  const formats = job.formats;
  const settings = job.settings;
  const total = urls.length;
  const fmtMap = {
    video_hd: 'Video HD', video_sd: 'Video SD',
    audio: 'Audio MP3', cover: 'Ảnh bìa', images: 'Ảnh (Photo)'
  };

  G('tiTitle').textContent = total + ' link TikTok';
  G('tiSub').textContent = formats.length + ' định dạng · ' + (settings.concurrentDL||2) + ' luồng';
  G('fmtTags').innerHTML = formats.map(f => '<span class="fmt-tag">' + (fmtMap[f]||f) + '</span>').join('');
  G('statsRow').classList.add('on');
  G('sTotal').textContent = total;
  setProgress(0, total);

  log('Bắt đầu tải ' + total + ' link | ' + formats.map(f => fmtMap[f]||f).join(', '), 'ok');

  const concurrent = parseInt(settings.concurrentDL) || 2;

  // KEY FIX: use `let` + capture `startIdx` so async closures don't share loop var
  for (let s = 0; s < urls.length; s += concurrent) {
    if (cancelled) break;
    const startIdx = s;
    const batch = urls.slice(startIdx, Math.min(startIdx + concurrent, urls.length));

    // Small delay between batches to avoid API rate limiting
    if (s > 0) await sleep(500);

    await Promise.all(batch.map(async (url, bi) => {
      const idx = startIdx + bi + 1;
      G('curName').textContent = url;
      G('curIdx').textContent = idx + '/' + total;
      log('[' + idx + '/' + total + '] ' + url);

      try {
        const data = await fetchMediaInfo(url, settings);
        if (cancelled) return;

        const tasks = [];

        if (data.isPhoto) {
          // Photo / Slideshow post
          if (formats.includes('images') && data.images.length > 0) {
            const imgTasks = await downloadImages(data, settings);
            tasks.push(...imgTasks);
          }
          if (formats.includes('audio') && data.music) {
            bgDownload(data.music, buildFilename(data, '.mp3', settings));
            tasks.push('Audio');
          }
          if (formats.includes('cover') && data.cover) {
            bgDownload(data.cover, buildFilename(data, '_cover.jpg', settings));
            tasks.push('Ảnh bìa');
          }
          if (!tasks.length) {
            log('  [!] Post ảnh – không có định dạng phù hợp được chọn (bật "Ảnh" trong popup)', 'warn');
          }
        } else {
          // Video post
          if (formats.includes('video_hd') && (data.play_h264 || data.play)) {
            bgDownload(data.play_hd || data.play_h264 || data.play, buildFilename(data, '.mp4', settings));
            tasks.push('Video HD');
          }
          if (formats.includes('video_sd') && data.play_sd) {
            bgDownload(data.play_sd, buildFilename(data, '_sd.mp4', settings));
            tasks.push('Video SD');
          }
          if (formats.includes('audio') && data.music) {
            bgDownload(data.music, buildFilename(data, '.mp3', settings));
            tasks.push('Audio');
          }
          if (formats.includes('cover') && data.cover) {
            bgDownload(data.cover, buildFilename(data, '_cover.jpg', settings));
            tasks.push('Ảnh bìa');
          }
        }

        doneCount++;
        const typeTag = data.isPhoto ? '[PHOTO ' + data.images.length + 'ảnh]' : '[VIDEO]';
        log('  OK ' + typeTag + ' @' + data.author + ' – ' + (tasks.join(', ')||'(trống)'), 'ok');
      } catch(err) {
        failCount++;
        log('  FAIL ' + err.message, 'er');
      }
      setProgress(doneCount + failCount, total);
    }));
  }

  const final = cancelled
    ? 'Đã hủy – ' + doneCount + '/' + total + ' thành công'
    : failCount
      ? doneCount + ' thành công · ' + failCount + ' lỗi'
      : 'Hoàn thành tất cả ' + doneCount + '/' + total;

  G('curRow').style.display = 'none';
  G('card').className = 'card ' + (failCount ? 'st-er' : 'st-ok');
  const banner = failCount ? G('banEr') : G('banOk');
  banner.textContent = final;
  banner.className = 'banner ' + (failCount ? 'er' : 'ok');
  G('prgLbl').textContent = 'Hoàn thành';
  log('────────────────────────');
  log(final, failCount ? 'er' : 'ok');
  showCloseBtn();

  if (settings.notifyDone && !cancelled && chrome.notifications) {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon48.png'),
      title: 'TikSave Pro',
      message: final
    });
  }
  chrome.storage.local.remove(jobKey);
}

document.addEventListener('DOMContentLoaded', () => {
  G('cancelBtn').addEventListener('click', () => {
    cancelled = true;
    G('cancelBtn').disabled = true;
    log('Đã hủy bởi người dùng', 'warn');
  });
  G('clearLogBtn').addEventListener('click', () => {
    G('logBody').innerHTML = '';
    logCount = 0;
    G('logCnt').textContent = '0 dòng';
  });
  G('autoScrollBtn').addEventListener('click', () => {
    autoScroll = !autoScroll;
    G('autoScrollBtn').classList.toggle('on', autoScroll);
  });
  runJob();
});
