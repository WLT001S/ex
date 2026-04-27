
// REAL QR: Use a proper approach
var QRCode = (function() {
  // Simple but functional QR generator
  // We leverage the existing qrserver.com API for rendering to avoid bundling full lib
  // For offline we use a canvas + API call approach

  function generateURL(text, size, fgColor, bgColor, ec) {
    var fg = fgColor.replace('#','');
    var bg = bgColor.replace('#','');
    return `https://api.qrserver.com/v1/create-qr-code/?data=${encodeURIComponent(text)}&size=${size}x${size}&color=${fg}&bgcolor=${bg}&ecc=${ec}&format=png`;
  }

  function drawOnCanvas(canvas, url, size) {
    return new Promise(function(resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function() {
        canvas.width = size;
        canvas.height = size;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        resolve();
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  return { generateURL, drawOnCanvas };
})();

// ── THEME ──
var THEMES = ['dark','light','midnight'];
var themeIdx = 0;
function loadTheme() {
  try {
    chrome.storage.local.get('qrTheme', function(r) {
      if (r && r.qrTheme) {
        document.body.setAttribute('data-theme', r.qrTheme);
        themeIdx = THEMES.indexOf(r.qrTheme);
        if (themeIdx < 0) themeIdx = 0;
      }
    });
  } catch(e) {}
}
document.getElementById('themeToggle').addEventListener('click', function() {
  themeIdx = (themeIdx + 1) % THEMES.length;
  var t = THEMES[themeIdx];
  document.body.setAttribute('data-theme', t);
  try { chrome.storage.local.set({ qrTheme: t }); } catch(e) {}
});

// ── TABS ──
document.querySelectorAll('.tab-btn').forEach(function(btn) {
  btn.addEventListener('click', function() {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('pane-' + btn.dataset.tab).classList.add('active');
  });
});

// ── COLOR LABELS ──
document.getElementById('qrFgColor').addEventListener('input', function() {
  document.getElementById('fgLabel').textContent = this.value;
});
document.getElementById('qrBgColor').addEventListener('input', function() {
  document.getElementById('bgLabel').textContent = this.value;
});

// ── TOAST ──
function showToast(msg, duration) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function() { t.classList.remove('show'); }, duration || 2200);
}

// ── HISTORY ──
function getHistory() {
  try { return JSON.parse(localStorage.getItem('qr_history') || '[]'); } catch(e) { return []; }
}
function saveHistory(h) {
  try { localStorage.setItem('qr_history', JSON.stringify(h.slice(0, 30))); } catch(e) {}
  try { chrome.storage.local.set({ qr_history: h.slice(0, 30) }); } catch(e) {}
}
function addHistory(type, text, extra) {
  var h = getHistory();
  h.unshift({ type, text, extra, ts: Date.now() });
  saveHistory(h);
  renderHistory();
}
function renderHistory() {
  var h = getHistory();
  var list = document.getElementById('histList');
  if (!h.length) {
    list.innerHTML = '<div class="empty-state">Chưa có lịch sử nào.<br>Tạo QR để bắt đầu!</div>';
    return;
  }
  var icons = { url:'🔗', text:'📝', wifi:'📶', bank:'🏦', email:'📧', phone:'📞', vcard:'👤' };
  list.innerHTML = h.map(function(item, i) {
    return `<div class="hist-item" data-idx="${i}">
      <div class="hist-icon">${icons[item.type]||'🔲'}</div>
      <div class="hist-content">
        <div class="hist-type">${item.type}</div>
        <div class="hist-text">${item.text||''}</div>
      </div>
      <button class="hist-del" data-del="${i}" title="Xóa">✕</button>
    </div>`;
  }).join('');
  list.querySelectorAll('.hist-del').forEach(function(btn) {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var h2 = getHistory();
      h2.splice(parseInt(this.dataset.del), 1);
      saveHistory(h2);
      renderHistory();
    });
  });
  list.querySelectorAll('.hist-item').forEach(function(item) {
    item.addEventListener('click', function() {
      var idx = parseInt(this.dataset.idx);
      var entry = getHistory()[idx];
      if (!entry) return;
      if (entry.type === 'bank') {
        // switch to bank tab and fill
        document.querySelectorAll('.tab-btn')[1].click();
        if (entry.extra) {
          document.getElementById('bankName').value = entry.extra.bankCode || '';
          document.getElementById('bankSTK').value = entry.extra.stk || '';
          document.getElementById('bankName2').value = entry.extra.name || '';
          document.getElementById('bankAmount').value = entry.extra.amount || '';
          document.getElementById('bankDesc').value = entry.extra.desc || '';
        }
      } else {
        document.querySelectorAll('.tab-btn')[0].click();
        document.getElementById('qrInput').value = entry.text || '';
      }
    });
  });
}
document.getElementById('clearHistBtn').addEventListener('click', function() {
  saveHistory([]);
  renderHistory();
  showToast('✅ Đã xóa toàn bộ lịch sử');
});

// ── GENERATE TEXT/URL QR ──
var currentQRUrl = '';
document.getElementById('genQRBtn').addEventListener('click', function() {
  var text = document.getElementById('qrInput').value.trim();
  if (!text) { showToast('⚠️ Vui lòng nhập nội dung!'); return; }
  var size = parseInt(document.getElementById('qrSize').value);
  var ec   = document.getElementById('qrEC').value;
  var fg   = document.getElementById('qrFgColor').value;
  var bg   = document.getElementById('qrBgColor').value;

  var url = QRCode.generateURL(text, size, fg, bg, ec);
  currentQRUrl = url;
  var canvas = document.getElementById('qrCanvas');
  var result = document.getElementById('qrResult');
  result.classList.add('show');

  QRCode.drawOnCanvas(canvas, url, size).then(function() {
    // detect type
    var type = 'text';
    if (/^https?:\/\//i.test(text)) type = 'url';
    else if (/^tel:/i.test(text)) type = 'phone';
    else if (/^mailto:/i.test(text)) type = 'email';
    else if (/^WIFI:/i.test(text)) type = 'wifi';
    else if (/^BEGIN:VCARD/i.test(text)) type = 'vcard';
    addHistory(type, text.substring(0, 80), null);
    showToast('✅ Tạo QR thành công!');
  }).catch(function() {
    showToast('❌ Lỗi tạo QR — kiểm tra mạng!');
  });
});

document.getElementById('downloadQR').addEventListener('click', function() {
  var canvas = document.getElementById('qrCanvas');
  var a = document.createElement('a');
  a.download = 'qrcode-' + Date.now() + '.png';
  a.href = canvas.toDataURL('image/png');
  a.click();
  showToast('✅ Đã tải QR!');
});

document.getElementById('copyQR').addEventListener('click', function() {
  var canvas = document.getElementById('qrCanvas');
  canvas.toBlob(function(blob) {
    try {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('✅ Đã sao chép ảnh QR!');
    } catch(e) {
      showToast('❌ Trình duyệt không hỗ trợ sao chép ảnh');
    }
  });
});

// ── GENERATE BANK QR ──
var currentBankUrl = '';
document.getElementById('genBankQRBtn').addEventListener('click', function() {
  var bankCode = document.getElementById('bankName').value;
  var stk      = document.getElementById('bankSTK').value.trim();
  var name     = document.getElementById('bankName2').value.trim().toUpperCase();
  var amount   = document.getElementById('bankAmount').value.trim();
  var desc     = document.getElementById('bankDesc').value.trim();

  if (!stk)  { showToast('⚠️ Vui lòng nhập số tài khoản!'); return; }
  if (!name) { showToast('⚠️ Vui lòng nhập tên chủ tài khoản!'); return; }
  if (!/^[A-Za-z0-9]+$/.test(stk)) { showToast('❌ Số TK không hợp lệ!'); return; }

  var result = document.getElementById('bankQRResult');
  var spinner = document.getElementById('bankSpinner');
  var img = document.getElementById('bankQRImg');
  var infoGrid = document.getElementById('bankInfoGrid');
  var actions = document.getElementById('bankQRActions');

  result.classList.add('show');
  spinner.classList.add('show');
  img.style.display = 'none';
  infoGrid.style.display = 'none';
  actions.style.display = 'none';

  var amtClean = amount ? amount.replace(/[.,]/g, '') : '';
  var qrUrl = `https://api.vietqr.io/image/${bankCode}-${stk}-print.jpg?amount=${amtClean}&addInfo=${encodeURIComponent(desc)}&accountName=${encodeURIComponent(name)}`;
  currentBankUrl = qrUrl;

  var testImg = new Image();
  testImg.onload = function() {
    spinner.classList.remove('show');
    img.src = qrUrl;
    img.style.display = 'block';
    infoGrid.style.display = 'grid';
    actions.style.display = 'flex';

    document.getElementById('bi-bank').textContent = document.getElementById('bankName').options[document.getElementById('bankName').selectedIndex].text;
    document.getElementById('bi-stk').textContent = stk;
    document.getElementById('bi-name').textContent = name;
    document.getElementById('bi-amount').textContent = amtClean ? parseInt(amtClean).toLocaleString('vi-VN') + ' VNĐ' : 'Tuỳ ý';

    addHistory('bank', `${document.getElementById('bankName').options[document.getElementById('bankName').selectedIndex].text} — ${stk}`, { bankCode, stk, name, amount: amtClean, desc });
    showToast('✅ QR ngân hàng đã tạo!');
  };
  testImg.onerror = function() {
    spinner.classList.remove('show');
    showToast('❌ Không thể tạo QR — kiểm tra thông tin!');
    result.classList.remove('show');
  };
  testImg.src = qrUrl;
});

document.getElementById('downloadBankQR').addEventListener('click', function() {
  if (!currentBankUrl) return;
  var a = document.createElement('a');
  a.download = 'bank-qr-' + Date.now() + '.jpg';
  a.href = currentBankUrl;
  a.target = '_blank';
  a.click();
  showToast('✅ Đang tải QR ngân hàng...');
});

document.getElementById('copyBankLink').addEventListener('click', function() {
  if (!currentBankUrl) return;
  try {
    navigator.clipboard.writeText(currentBankUrl);
    showToast('✅ Đã sao chép link QR!');
  } catch(e) {
    showToast('❌ Không thể sao chép');
  }
});

// ── INIT ──
loadTheme();
renderHistory();

// Load history from chrome storage too
try {
  chrome.storage.local.get('qr_history', function(r) {
    if (r && r.qr_history && r.qr_history.length > getHistory().length) {
      localStorage.setItem('qr_history', JSON.stringify(r.qr_history));
      renderHistory();
    }
  });
} catch(e) {}
