// ═══════════════════════════════════════════════════════
//  Twitter/X Downloader — Full Implementation
// ═══════════════════════════════════════════════════════

var settings = { catboxEnabled: false };
var isProcessing = false;
var abortBulk = false;

try {
  if (chrome && chrome.storage) {
    chrome.storage.local.get(['twSettings'], function(r) {
      if (r.twSettings) settings = Object.assign(settings, r.twSettings);
      document.getElementById('catboxEnabled').checked = settings.catboxEnabled;
    });
  }
} catch(e) {}

function saveSettings() {
  settings.catboxEnabled = document.getElementById('catboxEnabled').checked;
  try { if (chrome && chrome.storage) chrome.storage.local.set({ twSettings: settings }); } catch(e) {}
  closeOverlay();
}
function closeOverlay() { document.getElementById('keyOverlay').classList.remove('open'); }

var currentMode = 'single';
function switchMode(mode) {
  currentMode = mode;
  document.getElementById('mode-single').style.display = mode === 'single' ? '' : 'none';
  document.getElementById('mode-bulk').style.display = mode === 'bulk' ? '' : 'none';
  document.getElementById('tab-single').classList.toggle('active', mode==='single');
  document.getElementById('tab-bulk').classList.toggle('active', mode==='bulk');
  document.getElementById('results-grid').innerHTML = '';
}

function pasteSingle() { navigator.clipboard.readText().then(function(t){ document.getElementById('single-url').value=t.trim(); }); }
function pasteBulk()  { navigator.clipboard.readText().then(function(t){ document.getElementById('bulk-urls').value=t.trim(); updateBulkCount(); }); }
function clearBulk()  { document.getElementById('bulk-urls').value=''; updateBulkCount(); }
function updateBulkCount() { document.getElementById('bulk-count').textContent = getBulkLinks().length; }
function getBulkLinks() {
  return document.getElementById('bulk-urls').value
    .split('\n').map(function(l){return l.trim();})
    .filter(function(l){return /https?:\/\/(www\.)?(twitter\.com|x\.com)\/\w+\/status\/\d+/.test(l);})
    .slice(0,20);
}

// ── FxTwitter API ────────────────────────────────────────
var API_SERVICES = [
  { name:'FxTwitter', base:'https://api.fxtwitter.com' },
  { name:'VxTwitter', base:'https://api.vxtwitter.com' },
  { name:'FixupX',    base:'https://api.fixupx.com'   }
];
function buildApiUrl(twitterUrl, base) {
  return twitterUrl.split('?')[0].split('#')[0]
    .replace(/https?:\/\/(www\.)?(twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)/, base);
}

async function fetchTweetMedia(twitterUrl) {
  for (var i=0; i<API_SERVICES.length; i++) {
    var svc = API_SERVICES[i];
    for (var attempt=1; attempt<=3; attempt++) {
      try {
        var res = await fetch(buildApiUrl(twitterUrl, svc.base), {
          headers: { 'Accept':'application/json' },
          signal: AbortSignal.timeout(12000 + attempt*2000)
        });
        if (!res.ok) throw new Error('HTTP '+res.status);
        var data = await res.json();
        var tweet = data.tweet || data;
        if (!tweet) continue;

        var rawMedia = [];
        if (tweet.media && tweet.media.all && tweet.media.all.length>0) rawMedia = tweet.media.all;
        else if (tweet.media) rawMedia = [].concat(tweet.media.photos||[], tweet.media.videos||[]);
        else if (tweet.attachments && tweet.attachments.media) rawMedia = tweet.attachments.media;

        var allMedia = [];
        rawMedia.forEach(function(m) {
          var isVideo = m.type==='video' || m.type==='gif';
          var mediaUrl = '';
          var thumbUrl = m.thumbnail_url || m.thumbnail || '';
          if (isVideo) {
            if (m.variants && m.variants.length>0) {
              var best = m.variants.reduce(function(a,b){ return (b.bitrate||0)>(a.bitrate||0)?b:a; });
              mediaUrl = best.url || m.url || '';
            } else { mediaUrl = m.url || ''; }
          } else {
            mediaUrl = m.url || m.media_url_https || '';
            if (mediaUrl && mediaUrl.includes('pbs.twimg.com') && !mediaUrl.includes(':orig'))
              mediaUrl = mediaUrl.split('?')[0]+'?format=jpg&name=orig';
            thumbUrl = mediaUrl;
          }
          if (mediaUrl) allMedia.push({ type: isVideo?'video':'photo', url:mediaUrl, thumb:thumbUrl });
        });

        if (allMedia.length>0) return {
          service: svc.name,
          author: (tweet.author&&tweet.author.name)||'Twitter User',
          handle: (tweet.author&&tweet.author.screen_name)||'',
          text: tweet.text||tweet.content||'',
          media: allMedia
        };
      } catch(e) { if (attempt<3) await sleep(Math.pow(2,attempt)*800); }
    }
  }
  return null;
}
function sleep(ms) { return new Promise(function(r){setTimeout(r,ms);}); }

// ── Download via background ──────────────────────────────
function downloadViaBackground(url, filename, btnEl) {
  if (btnEl) { btnEl.disabled=true; btnEl.textContent='⏳ Đang tải...'; }
  chrome.runtime.sendMessage({ type:'FETCH_AND_DOWNLOAD', url:url, filename:filename }, function(res) {
    if (btnEl) {
      if (res && res.success) {
        btnEl.textContent='✓ Đã tải';
        setTimeout(function(){ btnEl.disabled=false; btnEl.textContent='↓ Tải xuống'; }, 2500);
      } else {
        // Background fail → thử chrome.downloads trực tiếp từ popup
        chrome.downloads.download({ url:url, filename:filename, saveAs:false, conflictAction:'uniquify' }, function(id) {
          if (chrome.runtime.lastError) {
            btnEl.textContent='✗ Lỗi'; btnEl.disabled=false;
          } else {
            btnEl.textContent='✓ Đã tải';
            setTimeout(function(){ btnEl.disabled=false; btnEl.textContent='↓ Tải xuống'; }, 2500);
          }
        });
      }
    }
  });
}

// ── Render result item ───────────────────────────────────
function createResultItem(id, url) {
  var el = document.createElement('div');
  el.className = 'result-item state-loading';
  el.id = 'ri-'+id;
  var head = document.createElement('div');
  head.className = 'ri-head';
  head.innerHTML =
    '<div class="ri-url">'+escapeHtml(url.replace(/https?:\/\/(www\.)?/,''))+'</div>'+
    '<div class="ri-author" id="ri-author-'+id+'">–</div>'+
    '<div class="ri-text" id="ri-text-'+id+'"></div>';
  el.appendChild(head);
  var status = document.createElement('div');
  status.className = 'ri-status loading'; status.id = 'ri-status-'+id;
  status.innerHTML = '<div class="spin-sm"></div><span>Đang lấy thông tin...</span>';
  el.appendChild(status);
  return el;
}

function updateResultItem(id, tweetData, error) {
  var el = document.getElementById('ri-'+id);
  if (!el) return;
  var statusEl = document.getElementById('ri-status-'+id);
  if (error) {
    el.className='result-item state-err';
    statusEl.className='ri-status err';
    statusEl.innerHTML='✗ '+escapeHtml(error);
    return;
  }
  el.className='result-item state-ok';
  document.getElementById('ri-author-'+id).textContent = tweetData.author+(tweetData.handle?' @'+tweetData.handle:'');
  document.getElementById('ri-text-'+id).textContent = tweetData.text.substring(0,120);
  statusEl.className='ri-status ok';
  statusEl.textContent = '✓ '+tweetData.media.length+' media — via '+tweetData.service;

  var section = document.createElement('div');
  section.className = 'ri-media-section';
  if (tweetData.media.length===1) section.classList.add('single');

  tweetData.media.forEach(function(m, mi) {
    var isVideo = m.type==='video';
    var ext = isVideo?'mp4':'jpg';
    var fname = 'twitter_'+(tweetData.handle||'media')+'_'+Date.now()+'_'+(mi+1)+'.'+ext;
    var wrapper = document.createElement('div');
    wrapper.className = 'ri-media-item';

    // Thumbnail / preview
    var thumb = document.createElement('div');
    thumb.className = 'ri-thumb';
    if (isVideo) {
      var video = document.createElement('video');
      video.src = m.url;
      video.controls = true;
      video.preload = 'metadata';
      video.muted = false;
      video.style.cssText = 'width:100%;height:auto;object-fit:contain;display:block;border-radius:0;max-height:480px;';
      thumb.appendChild(video);
      // fallback overlay icon for non-js video support
      var icon = document.createElement('div');
      icon.className = 'ri-play-icon';
      icon.textContent = '▶';
      thumb.appendChild(icon);
      video.addEventListener('play', function(){ icon.style.display='none'; });
      video.addEventListener('pause', function(){ icon.style.display='flex'; });
      video.addEventListener('ended', function(){ icon.style.display='flex'; });
      video.addEventListener('loadedmetadata', function(){ if (!video.paused) icon.style.display='none'; });
    } else {
      var img=document.createElement('img');
      img.src=m.thumb||m.url;
      img.style.cssText='width:100%;height:100%;object-fit:cover;display:block;border-radius:0;';
      img.addEventListener('error',function(){this.parentElement.style.background='var(--bg3)';});
      thumb.appendChild(img);
    }
    wrapper.appendChild(thumb);

    var lbl=document.createElement('div');
    lbl.className='ri-media-label';
    lbl.textContent=(isVideo?'🎥 Video':'🖼️ Ảnh')+' '+(mi+1);
    wrapper.appendChild(lbl);

    var dlBtn=document.createElement('button');
    dlBtn.className='ri-dl-btn '+(isVideo?'video':'photo');
    dlBtn.textContent='↓ Tải xuống';
    (function(url,filename,btn){
      btn.addEventListener('click',function(){ downloadViaBackground(url,filename,btn); });
    })(m.url, fname, dlBtn);
    wrapper.appendChild(dlBtn);

    section.appendChild(wrapper);
  });
  el.appendChild(section);
}

// ── Single Mode ──────────────────────────────────────────
async function processSingle() {
  var url = document.getElementById('single-url').value.trim();
  if (!url || !/https?:\/\/(www\.)?(twitter\.com|x\.com)\/\w+\/status\/\d+/.test(url)) {
    alert('Vui lòng nhập link Twitter/X hợp lệ'); return;
  }
  document.getElementById('results-grid').innerHTML='';
  var goBtn=document.getElementById('single-go');
  goBtn.disabled=true;
  var item=createResultItem('single',url);
  document.getElementById('results-grid').appendChild(item);
  try {
    var data=await fetchTweetMedia(url);
    if (!data) throw new Error('Không tìm thấy media hoặc tweet private/deleted');
    updateResultItem('single',data,null);
  } catch(e) { updateResultItem('single',null,e.message); }
  goBtn.disabled=false;
}

// ── bgMsg — Promise wrapper giống SoundCloud ─────────────
function bgMsg(msg){
  return new Promise(function(res,rej){
    chrome.runtime.sendMessage(msg,function(r){
      if (chrome.runtime.lastError){rej(new Error(chrome.runtime.lastError.message));return;}
      res(r||{success:false});
    });
  });
}

// ── downloadZipViaBackground — async đúng chuẩn như SoundCloud ──
async function downloadZipViaBackground(blob, filename){
  var objectUrl=URL.createObjectURL(blob);
  try {
    var r=await bgMsg({type:'DOWNLOAD_URL', url:objectUrl, filename:filename});
    if (r.success){
      addLog('Đã lưu vào '+filename,'ok');
      setTimeout(function(){URL.revokeObjectURL(objectUrl);},60000);
    } else {
      URL.revokeObjectURL(objectUrl);
      addLog('chrome.downloads lỗi: '+(r.error||'unknown')+' — fallback.','warn');
      fallbackDownload(blob, filename.split('/').pop());
    }
  } catch(e){
    URL.revokeObjectURL(objectUrl);
    addLog('Download lỗi: '+e.message+' — fallback.','warn');
    fallbackDownload(blob, filename.split('/').pop());
  }
}

function fallbackDownload(blob, filename){
  var url=URL.createObjectURL(blob);
  var a=document.createElement('a');
  a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){URL.revokeObjectURL(url);},30000);
}

// ── Bulk Mode — fetch all → zip ──────────────────────────
var bulkStats={total:0,ok:0,err:0,media:0};
function addLog(msg,type){
  var log=document.getElementById('bulk-log');
  var line=document.createElement('div');
  line.className='log-line '+(type||'');
  line.textContent='['+new Date().toLocaleTimeString()+'] '+msg;
  log.appendChild(line); log.scrollTop=log.scrollHeight;
}
function updateProgress(){
  var done=bulkStats.ok+bulkStats.err;
  var pct=bulkStats.total>0?Math.round(done/bulkStats.total*100):0;
  document.getElementById('prog-pct').textContent=pct+'%';
  document.getElementById('prog-fill').style.width=pct+'%';
  document.getElementById('prog-label').textContent=done+'/'+bulkStats.total+' đã xử lý';
  document.getElementById('stat-total').textContent=bulkStats.total;
  document.getElementById('stat-ok').textContent=bulkStats.ok;
  document.getElementById('stat-err').textContent=bulkStats.err;
  document.getElementById('stat-media').textContent=bulkStats.media;
}
function getJSZip(){
  return new Promise(function(resolve,reject){
    if (typeof JSZip!=='undefined'){resolve(JSZip);return;}
    var s=document.createElement('script');
    s.src=chrome.runtime.getURL('jszip.min.js');
    s.onload=function(){resolve(JSZip);}; s.onerror=reject;
    document.head.appendChild(s);
  });
}
async function fetchBlob(url){
  // Tăng timeout lên 120s cho video lớn — 30s không đủ
  var res=await fetch(url,{signal:AbortSignal.timeout(120000)});
  if (!res.ok) throw new Error('HTTP '+res.status);
  return res.blob();
}

// Download song song — giống SoundCloud CONCURRENCY=4
async function fetchBlobsConcurrent(tasks, onDone){
  var CONCURRENCY=3;
  var results=new Array(tasks.length).fill(null);
  var idx=0;
  async function worker(){
    while(idx<tasks.length){
      var i=idx++;
      var t=tasks[i];
      try {
        var blob=await fetchBlob(t.url);
        results[i]={ok:true, blob:blob, fname:t.fname};
        onDone(i,'ok',t.fname);
      } catch(e2){
        results[i]={ok:false, error:e2.message, fname:t.fname};
        onDone(i,'err',t.fname,e2.message);
      }
    }
  }
  var workers=[];
  for(var w=0;w<Math.min(CONCURRENCY,tasks.length);w++) workers.push(worker());
  await Promise.all(workers);
  return results;
}

async function processBulk(){
  if (isProcessing){abortBulk=true;return;}
  var links=getBulkLinks();
  if (links.length===0){alert('Không tìm thấy link Twitter/X hợp lệ');return;}

  isProcessing=true; abortBulk=false;
  // Không hiện preview grid trong bulk — chỉ log
  document.getElementById('results-grid').innerHTML='';
  document.getElementById('bulk-log').innerHTML='';
  bulkStats={total:links.length,ok:0,err:0,media:0};
  document.getElementById('bulk-progress').classList.add('active');
  updateProgress();

  var goBtn=document.getElementById('bulk-go');
  goBtn.innerHTML='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Dừng';

  // Bước 1: Fetch metadata — chỉ log, không render preview card
  var allTweetData=[];

  for (var i=0; i<links.length; i++){
    if (abortBulk){addLog('Đã dừng.','warn');break;}
    var url=links[i];
    addLog('Đang lấy ['+(i+1)+'/'+links.length+']: '+url.replace(/https?:\/\/(www\.)?/,''),'info');
    try {
      var data=await fetchTweetMedia(url);
      if (!data) throw new Error('Không tìm thấy media');
      bulkStats.ok++; bulkStats.media+=data.media.length;
      allTweetData.push({idx:i,data:data});
      addLog('✓ '+data.author+(data.handle?' @'+data.handle:'')+' — '+data.media.length+' media (via '+data.service+')','ok');
    } catch(e){
      bulkStats.err++;
      addLog('✗ Link '+(i+1)+': '+e.message,'err');
    }
    updateProgress();
    if (i<links.length-1) await sleep(1200);
  }

  // Bước 2: Tải blob song song (concurrency=3) và đóng gói ZIP
  if (!abortBulk && allTweetData.length>0){
    addLog('📦 Đang tải và đóng gói ZIP...','info');
    try {
      var JSZipCls=await getJSZip();
      var zip=new JSZipCls();

      // Gom tất cả tasks
      var tasks=[];
      for(var ti=0;ti<allTweetData.length;ti++){
        var entry=allTweetData[ti];
        var author=(entry.data.handle||entry.data.author||'unknown').replace(/[^a-z0-9_]/gi,'_').substring(0,20);
        var prefix='tweet_'+(entry.idx+1)+'_'+author+'/';
        for(var mi=0;mi<entry.data.media.length;mi++){
          var m=entry.data.media[mi];
          var ext=m.type==='video'?'mp4':'jpg';
          tasks.push({url:m.url, fname:prefix+'media_'+(mi+1)+'.'+ext});
        }
      }

      addLog('Đang tải '+tasks.length+' file song song (x3)...','info');
      var doneMedia=0, failMedia=0;

      var blobs=await fetchBlobsConcurrent(tasks, function(i,status,fname,errMsg){
        if(status==='ok'){
          doneMedia++;
          addLog('  ✓ ('+doneMedia+'/'+tasks.length+') '+fname,'ok');
        } else {
          failMedia++;
          addLog('  ✗ '+fname+': '+(errMsg||'lỗi'),'err');
        }
      });

      // Thêm vào zip
      for(var bi=0;bi<blobs.length;bi++){
        if(blobs[bi]&&blobs[bi].ok) zip.file(blobs[bi].fname, blobs[bi].blob);
      }

      if (doneMedia===0) throw new Error('Không tải được file nào');

      addLog('Đang nén '+doneMedia+' files...','info');
      var zipBlob=await zip.generateAsync(
        {type:'blob', compression:'DEFLATE', compressionOptions:{level:1}},
        function(meta){ document.getElementById('prog-pct').textContent=Math.round(meta.percent)+'%'; }
      );
      var zipName='Twitter/twitter_bulk_'+new Date().toISOString().slice(0,10)+'.zip';
      var mb=(zipBlob.size/1024/1024).toFixed(1);
      addLog('ZIP xong: '+mb+' MB — đang lưu...','info');

      await downloadZipViaBackground(zipBlob, zipName);
      addLog('✅ Đã lưu: '+zipName+' ('+mb+' MB)','ok');
    } catch(e){ addLog('✗ Lỗi tạo ZIP: '+e.message,'err'); }
  }

  addLog('Hoàn tất! '+bulkStats.ok+' tweet, '+bulkStats.media+' media, '+bulkStats.err+' lỗi', bulkStats.err?'warn':'ok');
  isProcessing=false;
  goBtn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="14" height="14"><circle cx="12" cy="12" r="10"/><polygon fill="white" stroke="none" points="10,8 16,12 10,16"/></svg> Bắt đầu (<span id="bulk-count">'+links.length+'</span> link)';
}

function escapeHtml(str){
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Bind all buttons ─────────────────────────────────────
document.addEventListener('DOMContentLoaded',function(){
  document.getElementById('tab-single').addEventListener('click',function(){switchMode('single');});
  document.getElementById('tab-bulk').addEventListener('click',function(){switchMode('bulk');});
  document.getElementById('btn-paste-single').addEventListener('click',pasteSingle);
  document.getElementById('single-go').addEventListener('click',processSingle);
  document.getElementById('btn-paste-bulk').addEventListener('click',pasteBulk);
  document.getElementById('bulk-clear').addEventListener('click',clearBulk);
  document.getElementById('bulk-go').addEventListener('click',processBulk);
  document.getElementById('btn-save-settings').addEventListener('click',saveSettings);
  document.getElementById('btn-close-overlay').addEventListener('click',closeOverlay);
  document.getElementById('catboxKeyBtn').addEventListener('click',function(){
    document.getElementById('keyOverlay').classList.add('open');
  });
  document.getElementById('keyOverlay').addEventListener('click',function(e){
    if (e.target===this) closeOverlay();
  });
  document.getElementById('bulk-urls').addEventListener('input',updateBulkCount);
  document.getElementById('single-url').addEventListener('keydown',function(e){
    if (e.key==='Enter') processSingle();
  });
});
