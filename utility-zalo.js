function setStatus(enabled) {
  const status = document.getElementById('statusText');
  status.textContent = enabled ? 'Đang bật: script sẽ inject vào Zalo' : 'Đang tắt: không inject';
  status.style.color = enabled ? '#23d18b' : '#ff5f5f';
}

function addLog(msg) {
  const log = document.getElementById('zaloLog');
  const entry = document.createElement('div');
  entry.className = 'log-entry';
  entry.textContent = '[' + new Date().toLocaleTimeString() + '] ' + msg;
  if (log.textContent.trim() === 'Chưa có log.') log.textContent = '';
  log.prepend(entry);
}

function getEnabled(cb) {
  chrome.storage.local.get('zaloCustomReactionsEnabled', data => {
    cb(Boolean(data.zaloCustomReactionsEnabled));
  });
}

function updateUIState() {
  getEnabled(enabled => {
    setStatus(enabled);
    addLog('Status hiện tại: ' + (enabled ? 'Đã bật' : 'Đã tắt'));
  });
}

function enableZalo() {
  chrome.storage.local.set({ zaloCustomReactionsEnabled: true }, () => {
    setStatus(true);
    addLog('Đã bật Zalo Custom Reactions.');
    injectIntoOpenZaloTabs();
  });
}

function disableZalo() {
  chrome.storage.local.set({ zaloCustomReactionsEnabled: false }, () => {
    setStatus(false);
    addLog('Đã tắt Zalo Custom Reactions.');
  });
}

function injectIntoOpenZaloTabs() {
  chrome.tabs.query({ url: ['*://*.zalo.me/*', '*://chat.zalo.me/*'] }, tabs => {
    if (!tabs || tabs.length === 0) {
      addLog('Không tìm thấy tab Zalo mở đang hoạt động.');
      return;
    }

    tabs.forEach(tab => {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['utility-zalo-content.js']
      }, () => {
        if (chrome.runtime.lastError) {
          addLog('Không inject vào tab ID ' + tab.id + ': ' + chrome.runtime.lastError.message);
        } else {
          addLog('Injected script vào tab ID ' + tab.id);
        }
      });
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('btnEnable').addEventListener('click', enableZalo);
  document.getElementById('btnDisable').addEventListener('click', disableZalo);
  document.getElementById('backBtn').addEventListener('click', () => {
    window.location.href = 'utility-popup.html';
  });
  updateUIState();
});