/* ════ STATE ════ */
let mutedSites = [];

/* ════ CRYPTO ════ */
async function hashPin(pin) {
  const enc = new TextEncoder();
  const buf = await crypto.subtle.digest('SHA-256', enc.encode('mute_pin_salt_' + pin));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ════ TOAST ════ */
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2000);
}

/* ════ MUTED SITES (giữ nguyên gốc) ════ */
async function loadMutedSites() {
  const data = await chrome.storage.local.get('mutedSites');
  mutedSites = data.mutedSites || [];
  renderMutedList();
}

function renderMutedList() {
  const list = document.getElementById('mutedList');
  const empty = document.getElementById('emptyState');
  const count = document.getElementById('siteCount');

  if (count) count.textContent = mutedSites.length;

  if (mutedSites.length === 0) {
    list.innerHTML = '';
    if (empty) { empty.style.display = ''; list.appendChild(empty); }
    return;
  }
  if (empty) empty.style.display = 'none';

  list.innerHTML = '';
  mutedSites.forEach((site, index) => {
    const item = document.createElement('div');
    item.className = 'list-item';

    const icon = document.createElement('div');
    icon.className = 'site-favicon';
    icon.textContent = '🔇';

    const name = document.createElement('span');
    name.className = 'site-name';
    name.textContent = site;

    const btn = document.createElement('button');
    btn.className = 'del-btn';
    btn.innerHTML = '×';
    btn.title = 'Xóa';
    btn.addEventListener('click', () => removeSite(index));

    item.appendChild(icon);
    item.appendChild(name);
    item.appendChild(btn);
    list.appendChild(item);
  });
}

function addSite() {
  const input = document.getElementById('siteUrl');
  const url = input.value.trim();
  if (!url) return;
  let hostname;
  try {
    hostname = new URL(url.startsWith('http') ? url : 'https://' + url).hostname;
  } catch (e) {
    showToast('❌ URL không hợp lệ');
    return;
  }
  if (!mutedSites.includes(hostname)) {
    mutedSites.push(hostname);
    saveLocalSites();
    renderMutedList();
    showToast('✅ Đã thêm ' + hostname);
  } else {
    showToast('⚠️ Trang này đã có rồi');
  }
  input.value = '';
}

function removeSite(index) {
  const name = mutedSites[index];
  mutedSites.splice(index, 1);
  saveLocalSites();
  renderMutedList();
  showToast('🗑 Đã xóa ' + name);
}

async function saveLocalSites() {
  await chrome.storage.local.set({ mutedSites });
}

/* ════ CLOUD (giữ nguyên gốc) ════ */
async function saveCloudSites(userId, pin, statusEl) {
  if (!userId) {
    if (statusEl) statusEl.textContent = '⚠️ Vui lòng nhập Cloud User ID.';
    return;
  }
  chrome.storage.local.set({ utilityCloudUserId: userId });
  try {
    await syncToCloud(userId, pin);
    if (statusEl) statusEl.textContent = '✅ Backup cloud thành công';
  } catch (e) {
    if (statusEl) statusEl.textContent = '❌ Backup thất bại: ' + (e.message || '');
  }
}

async function syncFromCloud(userId = null, pin = null, statusEl = null) {
  try {
    if (!userId) {
      const authData = await chrome.storage.local.get('utilityCloudUserId');
      userId = authData.utilityCloudUserId;
    }
    if (!userId) {
      if (statusEl) statusEl.textContent = '⚠️ Chưa có Cloud User ID.';
      return;
    }
    const url = `https://firestore.googleapis.com/v1/projects/fass-8bdfe/databases/(default)/documents/users/${userId}?key=AizaSyA3EP0ZMg2NgU2sh4QKk4zM82GCCALKIFY`;
    const res = await fetch(url);
    if (!res.ok) {
      if (statusEl) statusEl.textContent = '❌ Không có dữ liệu cloud.';
      return;
    }
    const doc = await res.json();
    const fields = doc.fields || {};
    if (fields.Link) {
      mutedSites = JSON.parse(fields.Link.stringValue || '[]');
      await chrome.storage.local.set({ mutedSites });
      renderMutedList();
      if (statusEl) statusEl.textContent = '✅ Restore từ cloud thành công';
    } else {
      if (statusEl) statusEl.textContent = '⚠️ Dữ liệu cloud không có Link.';
    }
  } catch (e) {
    if (statusEl) statusEl.textContent = '❌ Restore thất bại: ' + (e.message || '');
  }
}

async function syncToCloud(userId = null, pin = null) {
  if (!userId) {
    const authData = await chrome.storage.local.get('utilityCloudUserId');
    userId = authData.utilityCloudUserId;
  }
  if (!userId) throw new Error('Vui lòng nhập Cloud User ID');
  const url = `https://firestore.googleapis.com/v1/projects/fass-8bdfe/databases/(default)/documents/users/${userId}?key=AizaSyA3EP0ZMg2NgU2sh4QKk4zM82GCCALKIFY`;
  const body = {
    fields: {
      Link: { stringValue: JSON.stringify(mutedSites) },
      updated: { integerValue: Date.now().toString() }
    }
  };
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error((await res.text()) || 'Backup cloud thất bại');
}

function updateCloudUserIdUI() {
  chrome.storage.local.get('utilityCloudUserId', function (data) {
    if (data.utilityCloudUserId) {
      document.getElementById('cloudUserId').value = data.utilityCloudUserId;
    }
  });
}

/* ════ PIN STATUS ════ */
async function updatePinStatus() {
  const d = await chrome.storage.local.get(['mutePinEnabled', 'mutePinHash']);
  const el = document.getElementById('pinStatusText');
  const btn = document.getElementById('setupPinBtn');
  if (d.mutePinEnabled && d.mutePinHash) {
    el.textContent = '🔒 Đang bật';
    el.style.color = 'var(--green)';
    btn.textContent = 'Sửa PIN';
  } else {
    el.textContent = 'Chưa bật';
    el.style.color = '';
    btn.textContent = 'Cài PIN';
  }
}

/* ════ PIN SCREEN ════ */
function showPinScreen(savedHash) {
  document.getElementById('pinScreen').classList.remove('hidden');
  document.getElementById('recoveryScreen').classList.add('hidden');

  let entered = '';
  const dots = document.querySelectorAll('#pinDots .dot');
  const subtitle = document.getElementById('pinSubtitle');

  const updateDots = () => dots.forEach((d, i) => d.classList.toggle('filled', i < entered.length));

  const checkPin = async () => {
    const hash = await hashPin(entered);
    if (hash === savedHash) {
      subtitle.textContent = '✓ Đúng rồi!';
      subtitle.style.color = 'var(--green)';
      setTimeout(() => {
        document.getElementById('pinScreen').classList.add('hidden');
        subtitle.textContent = 'Nhập PIN để mở khóa';
        subtitle.style.color = '';
      }, 350);
    } else {
      subtitle.textContent = '✗ PIN không đúng';
      subtitle.style.color = 'var(--red)';
      dots.forEach(d => { d.classList.add('shake'); setTimeout(() => d.classList.remove('shake'), 400); });
      entered = ''; updateDots();
      setTimeout(() => { subtitle.textContent = 'Nhập PIN để mở khóa'; subtitle.style.color = ''; }, 1500);
    }
  };

  // Xóa event cũ bằng cách clone lại keypad
  const keypad = document.querySelector('.pin-keypad');
  const newKeypad = keypad.cloneNode(true);
  keypad.parentNode.replaceChild(newKeypad, keypad);
  const pinDel = document.getElementById('pinDel');
  const newDel = pinDel.cloneNode(true);
  pinDel.parentNode.replaceChild(newDel, pinDel);

  document.querySelectorAll('.key[data-n]').forEach(k => {
    k.addEventListener('click', () => {
      if (entered.length >= 8) return;
      entered += k.dataset.n; updateDots();
      if (entered.length === 4 || entered.length === 8) checkPin();
    });
  });
  document.getElementById('pinDel').addEventListener('click', () => {
    entered = entered.slice(0, -1); updateDots();
  });

  // Forgot PIN
  const forgotBtn = document.getElementById('forgotPinBtn');
  const newForgot = forgotBtn.cloneNode(true);
  forgotBtn.parentNode.replaceChild(newForgot, forgotBtn);
  document.getElementById('forgotPinBtn').addEventListener('click', async () => {
    const d = await chrome.storage.local.get(['mutePinQuestion']);
    document.getElementById('recoveryQuestion').textContent = d.mutePinQuestion || 'Câu hỏi bảo mật';
    document.getElementById('recoveryAnswer').value = '';
    document.getElementById('recoveryErr').className = 'rec-err';
    document.getElementById('pinScreen').classList.add('hidden');
    document.getElementById('recoveryScreen').classList.remove('hidden');
  });
}

/* ════ RECOVERY SCREEN ════ */
function initRecovery() {
  document.getElementById('recoveryBack').addEventListener('click', async () => {
    document.getElementById('recoveryScreen').classList.add('hidden');
    const d = await chrome.storage.local.get(['mutePinEnabled', 'mutePinHash']);
    if (d.mutePinEnabled && d.mutePinHash) showPinScreen(d.mutePinHash);
  });

  document.getElementById('recoverySubmit').addEventListener('click', async () => {
    const answer = document.getElementById('recoveryAnswer').value.trim().toLowerCase();
    const err = document.getElementById('recoveryErr');
    if (!answer) { err.textContent = 'Vui lòng nhập câu trả lời'; err.className = 'rec-err show'; return; }

    const d = await chrome.storage.local.get('mutePinAnswerHash');
    const hash = await hashPin(answer);
    if (hash === d.mutePinAnswerHash) {
      await chrome.storage.local.remove(['mutePinEnabled', 'mutePinHash', 'mutePinQuestion', 'mutePinAnswerHash']);
      document.getElementById('recoveryScreen').classList.add('hidden');
      await updatePinStatus();
      showToast('🔓 Đã mở khóa. Hãy cài PIN mới.');
    } else {
      err.textContent = '❌ Câu trả lời không đúng';
      err.className = 'rec-err show';
    }
  });
}

/* ════ PIN SETUP MODAL ════ */
function openPinModal() {
  document.getElementById('newPin').value = '';
  document.getElementById('confirmPin').value = '';
  document.getElementById('secQuestion').value = '';
  document.getElementById('secAnswer').value = '';
  document.getElementById('customQField').style.display = 'none';
  document.getElementById('pinErr').className = 'modal-err';

  chrome.storage.local.get(['mutePinEnabled', 'mutePinHash'], d => {
    document.getElementById('removePinBtn').style.display =
      (d.mutePinEnabled && d.mutePinHash) ? 'block' : 'none';
  });

  document.getElementById('pinModal').classList.add('open');
}

function closePinModal() {
  document.getElementById('pinModal').classList.remove('open');
}

function setPinErr(msg) {
  const el = document.getElementById('pinErr');
  el.textContent = msg;
  el.className = 'modal-err show';
}

async function savePin() {
  const pin = document.getElementById('newPin').value.trim();
  const confirm = document.getElementById('confirmPin').value.trim();
  const qSel = document.getElementById('secQuestion').value;
  const customQ = document.getElementById('customQ').value.trim();
  const answer = document.getElementById('secAnswer').value.trim();

  document.getElementById('pinErr').className = 'modal-err';

  if (!pin || pin.length < 4) return setPinErr('PIN phải có ít nhất 4 chữ số');
  if (!/^\d+$/.test(pin)) return setPinErr('PIN chỉ được chứa chữ số');
  if (pin !== confirm) return setPinErr('PIN xác nhận không khớp');
  if (!qSel) return setPinErr('Vui lòng chọn câu hỏi bảo mật');
  if (qSel === 'custom' && !customQ) return setPinErr('Vui lòng nhập câu hỏi');
  if (!answer) return setPinErr('Vui lòng nhập câu trả lời');

  const finalQ = qSel === 'custom' ? customQ : qSel;
  const pinHash = await hashPin(pin);
  const ansHash = await hashPin(answer.toLowerCase().trim());

  await chrome.storage.local.set({
    mutePinEnabled: true,
    mutePinHash: pinHash,
    mutePinQuestion: finalQ,
    mutePinAnswerHash: ansHash
  });

  closePinModal();
  await updatePinStatus();
  showToast('🔒 Đã bật PIN Lock!');
}

async function removePin() {
  await chrome.storage.local.remove(['mutePinEnabled', 'mutePinHash', 'mutePinQuestion', 'mutePinAnswerHash']);
  closePinModal();
  await updatePinStatus();
  showToast('🔓 Đã xóa PIN Lock');
}

/* ════ INIT ════ */
document.addEventListener('DOMContentLoaded', async () => {
  // Kiểm tra PIN trước
  const d = await chrome.storage.local.get(['mutePinEnabled', 'mutePinHash']);
  if (d.mutePinEnabled && d.mutePinHash) {
    showPinScreen(d.mutePinHash);
  }

  // Load data
  updateCloudUserIdUI();
  await loadMutedSites();
  await updatePinStatus();
  initRecovery();

  // Back
  document.getElementById('backBtn').addEventListener('click', () => {
    window.location.href = 'utility-popup.html';
  });

  // Lock button
  document.getElementById('lockBtn').addEventListener('click', async () => {
    const d = await chrome.storage.local.get(['mutePinEnabled', 'mutePinHash']);
    if (d.mutePinEnabled && d.mutePinHash) {
      showPinScreen(d.mutePinHash);
    } else {
      showToast('⚠️ Chưa cài PIN');
    }
  });

  // Add site
  document.getElementById('addBtn').addEventListener('click', addSite);
  document.getElementById('siteUrl').addEventListener('keydown', e => {
    if (e.key === 'Enter') addSite();
  });

  // Mute/Unmute tab hiện tại
  document.getElementById('muteCurrentBtn').addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs[0]) return;
    await chrome.tabs.update(tabs[0].id, { muted: true });
    showToast('🔇 Tab hiện tại đã tắt tiếng');
  });
  document.getElementById('unmuteCurrentBtn').addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs[0]) return;
    await chrome.tabs.update(tabs[0].id, { muted: false });
    showToast('🔊 Tab hiện tại đã bật tiếng');
  });

  // Cloud
  document.getElementById('cloudBackupBtn').addEventListener('click', async () => {
    const userId = document.getElementById('cloudUserId').value.trim();
    const pin = document.getElementById('cloudPin').value.trim();
    const status = document.getElementById('cloudStatus');
    status.textContent = '⏳ Đang backup...';
    status.className = 'cloud-status';
    await saveCloudSites(userId, pin, status);
  });
  document.getElementById('cloudRestoreBtn').addEventListener('click', async () => {
    const userId = document.getElementById('cloudUserId').value.trim();
    const status = document.getElementById('cloudStatus');
    status.textContent = '⏳ Đang restore...';
    status.className = 'cloud-status';
    await syncFromCloud(userId, null, status);
  });

  // PIN setup
  document.getElementById('setupPinBtn').addEventListener('click', openPinModal);
  document.getElementById('closePinModal').addEventListener('click', closePinModal);
  document.getElementById('cancelPinModal').addEventListener('click', closePinModal);
  document.getElementById('savePinBtn').addEventListener('click', savePin);
  document.getElementById('removePinBtn').addEventListener('click', removePin);
  document.getElementById('pinModal').addEventListener('click', e => {
    if (e.target === document.getElementById('pinModal')) closePinModal();
  });

  // Custom question toggle
  document.getElementById('secQuestion').addEventListener('change', function () {
    document.getElementById('customQField').style.display = this.value === 'custom' ? '' : 'none';
  });
});
