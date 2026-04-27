let mutedSites = [];

async function loadMutedSites() {
  const data = await chrome.storage.local.get('mutedSites');
  mutedSites = data.mutedSites || [];
  renderMutedList();
}

function renderMutedList() {
  const list = document.getElementById('mutedList');
  list.innerHTML = '';
  mutedSites.forEach((site, index) => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `
      <span>${site}</span>
      <button onclick="removeSite(${index})">Xóa</button>
    `;
    list.appendChild(item);
  });
}

function addSite() {
  console.log('Adding site');
  const url = document.getElementById('siteUrl').value.trim();
  if (!url) return;
  // Extract hostname
  let hostname;
  try {
    hostname = new URL(url.startsWith('http') ? url : 'https://' + url).hostname;
  } catch (e) {
    alert('URL không hợp lệ');
    return;
  }
  if (!mutedSites.includes(hostname)) {
    mutedSites.push(hostname);
    saveMutedSites();
    renderMutedList();
  }
  document.getElementById('siteUrl').value = '';
}

function removeSite(index) {
  mutedSites.splice(index, 1);
  saveMutedSites();
  renderMutedList();
}

async function saveMutedSites() {
  await chrome.storage.local.set({ mutedSites });
  // Sync to cloud
  await syncToCloud();
}

async function syncToCloud() {
  try {
    // Get userId from auth tab
    const authData = await chrome.storage.local.get('cloudUserId');
    const userId = authData.cloudUserId;
    if (!userId) return; // No sync if no userId

    // Backup mutedSites to cloud under 'Link' field
    const url = `https://firestore.googleapis.com/v1/projects/fass-8bdfe/databases/(default)/documents/users/${userId}?key=AizaSyA3EP0ZMg2NgU2sh4QKk4zM82GCCALKIFY`;
    const body = {
      fields: {
        Link: { stringValue: JSON.stringify(mutedSites) },
        updated: { integerValue: Date.now().toString() }
      }
    };
    await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch (e) {
    console.error('Sync failed', e);
  }
}

async function syncFromCloud() {
  try {
    const authData = await chrome.storage.local.get('cloudUserId');
    const userId = authData.cloudUserId;
    if (!userId) return;

    const url = `https://firestore.googleapis.com/v1/projects/fass-8bdfe/databases/(default)/documents/users/${userId}?key=AizaSyA3EP0ZMg2NgU2sh4QKk4zM82GCCALKIFY`;
    const res = await fetch(url);
    if (res.ok) {
      const doc = await res.json();
      const fields = doc.fields || {};
      if (fields.Link) {
        mutedSites = JSON.parse(fields.Link.stringValue);
        await chrome.storage.local.set({ mutedSites });
        renderMutedList();
      }
    }
  } catch (e) {
    console.error('Sync from cloud failed', e);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('muteCard').addEventListener('click', () => {
    window.location.href = 'utility-mute.html';
  });
  document.getElementById('zaloCard').addEventListener('click', () => {
    window.location.href = 'utility-zalo.html';
  });
  document.getElementById('sortCard').addEventListener('click', () => {
    window.location.href = 'utility-sort.html';
  });

  // Reflect sort toggle state on card
  chrome.storage.local.get('downloadSortEnabled', (data) => {
    const on = data.downloadSortEnabled === true;
    const card = document.getElementById('sortCard');
    const sub  = document.getElementById('sortStatus');
    if (on) {
      card.classList.add('sort-on');
      sub.textContent = 'Đang bật';
    }
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.downloadSortEnabled) {
      const on = changes.downloadSortEnabled.newValue === true;
      const card = document.getElementById('sortCard');
      const sub  = document.getElementById('sortStatus');
      card.classList.toggle('sort-on', on);
      sub.textContent = on ? 'Đang bật' : 'Đang tắt';
    }
  });
});