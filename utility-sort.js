// utility-sort.js – Phân Loại Tải Xuống

let toastTimer = null;

function showToast(msg, duration = 2000) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), duration);
}

// Mở thư mục bằng cách tìm file gần nhất trong thư mục đó rồi showInFolder
// Nếu chưa có file nào → mở trang chrome://downloads và thông báo
async function openFolder(folderName) {
  const btn = document.querySelector(`.open-btn[data-folder="${folderName}"]`);
  if (btn) { btn.classList.add('flash'); setTimeout(() => btn.classList.remove('flash'), 600); }

  // Tìm file đã tải trong thư mục này
  const prefix = folderName + '/';
  const results = await new Promise(resolve =>
    chrome.downloads.search({ orderBy: ['-startTime'], limit: 200 }, resolve)
  );

  const match = results.find(d =>
    d.filename && d.filename.replace(/\\/g, '/').includes('/' + folderName + '/')
  );

  if (match && match.id) {
    chrome.downloads.show(match.id);
  } else {
    // Thư mục chưa có file → mở trang downloads để người dùng biết
    chrome.tabs.create({ url: 'chrome://downloads/' });
    showToast(`📂 Thư mục "${folderName}" chưa có file nào`);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const masterToggle = document.getElementById('masterToggle');
  const masterCard   = document.getElementById('masterCard');
  const statusBar    = document.getElementById('statusBar');
  const folderRows   = document.querySelectorAll('.folder-row');
  const backBtn      = document.getElementById('backBtn');

  // Load saved state
  const data = await chrome.storage.local.get('downloadSortEnabled');
  const enabled = data.downloadSortEnabled === true;
  masterToggle.checked = enabled;
  applyState(enabled);

  masterToggle.addEventListener('change', async () => {
    const on = masterToggle.checked;
    await chrome.storage.local.set({ downloadSortEnabled: on });
    applyState(on);
    showToast(on ? '✅ Đã bật phân loại tự động' : '⏸ Đã tắt phân loại');
  });

  backBtn.addEventListener('click', () => {
    window.location.href = 'utility-popup.html';
  });

  // Open folder buttons
  document.querySelectorAll('.open-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const folder = btn.dataset.folder;
      openFolder(folder);
    });
  });

  function applyState(on) {
    masterCard.classList.toggle('active', on);
    statusBar.classList.toggle('show', on);
    document.body.classList.toggle('sort-off', !on);
    folderRows.forEach(r => r.classList.toggle('enabled', on));
  }
});
