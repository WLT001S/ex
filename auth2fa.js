/* ══════════════════════════════════════════════════════
   AUTH2FA PRO — Main Logic
══════════════════════════════════════════════════════ */

/* ═══ STATE ═══ */
let accounts = [];
let selectedColor = '#6366f1';
let searchQuery = '';
let updateTimer = null;
let importPreviewData = [];
let autoSyncEnabled = false;
let autoSyncTimer = null;
let editingId = null;
let selectMode = false;
let selectedIds = new Set();
let sortBy = 'none'; // 'none' | 'name' | 'issuer' | 'color'

/* ═══ STORAGE ═══ */
const Store = {
  async get(keys) { return new Promise(r => chrome.storage.local.get(keys, r)); },
  async set(data) { return new Promise(r => chrome.storage.local.set(data, r)); },
  async loadAll() {
    return this.get(['accounts', 'theme', 'cloudUserId', 'autoSync',
                     'pinHash', 'pinEnabled', 'cloudPin',
                     'securityQuestion', 'securityAnswerHash', 'sortBy']);
  },
  async saveAccounts() {
    await this.set({ accounts });
    if (autoSyncEnabled) scheduleAutoSync();
  }
};

/* ═══ INIT ═══ */
(async function init() {
  const d = await Store.loadAll();
  document.body.className = d.theme || 'dark';

  if (d.pinEnabled && d.pinHash) {
    showScreen('pinScreen');
    initPinScreen(d.pinHash);
  } else {
    showScreen('mainScreen');
    await loadAndRender(d);
  }
})();

async function loadAndRender(d) {
  accounts = d.accounts || [];
  autoSyncEnabled = d.autoSync || false;
  // Restore sort preference
  if (d.sortBy) {
    sortBy = d.sortBy;
  }
  if (d.cloudUserId) document.getElementById('cloudUser').value = d.cloudUserId;
  if (autoSyncEnabled) document.getElementById('autoSyncToggle').classList.add('on');
  await renderAll();
  startLiveTick();
}
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  document.getElementById(id).classList.remove('hidden');
}

/* ═══ PIN SCREEN ═══ */
function initPinScreen(savedHash) {
  let entered = '';
  const dots = document.querySelectorAll('.dot');
  const subtitle = document.getElementById('pinSubtitle');

  const updateDots = () => dots.forEach((d, i) => d.classList.toggle('filled', i < entered.length));

  const unlockApp = async () => {
    subtitle.textContent = '✓ Đúng rồi!';
    subtitle.style.color = 'var(--green)';
    setTimeout(async () => {
      showScreen('mainScreen');
      const d = await Store.loadAll();
      await loadAndRender(d);
    }, 400);
  };

  const checkPin = async () => {
    const hash = await CryptoEngine.hashPin(entered);
    if (hash === savedHash) {
      await unlockApp();
    } else {
      subtitle.textContent = '✗ PIN không đúng';
      subtitle.style.color = 'var(--red)';
      dots.forEach(d => { d.classList.add('shake'); setTimeout(() => d.classList.remove('shake'), 400); });
      entered = ''; updateDots();
      setTimeout(() => { subtitle.textContent = 'Nhập PIN để mở khóa'; subtitle.style.color = ''; }, 1500);
    }
  };

  // Number keys
  document.querySelectorAll('.key[data-n]').forEach(k => {
    k.addEventListener('click', () => {
      if (entered.length >= 8) return;
      entered += k.dataset.n; updateDots();
      if (entered.length === 4 || entered.length === 8) checkPin();
    });
  });
  document.getElementById('pinDel').addEventListener('click', () => { entered = entered.slice(0,-1); updateDots(); });

  // Forgot PIN → show recovery screen
  document.getElementById('forgotPinBtn').addEventListener('click', async () => {
    const d = await Store.get(['securityQuestion', 'securityAnswerHash']);
    if (!d.securityQuestion || !d.securityAnswerHash) {
      alert('Chưa thiết lập câu hỏi bảo mật. Không thể khôi phục PIN.\nXóa và cài lại extension để reset.');
      return;
    }
    document.getElementById('recoveryQuestion').textContent = d.securityQuestion;
    document.getElementById('recoveryAnswer').value = '';
    document.getElementById('recoveryErr').className = 'err-msg';
    showScreen('recoveryScreen');
  });

  // Recovery screen: back button
  document.getElementById('recoveryBack').addEventListener('click', () => {
    showScreen('pinScreen');
    entered = ''; updateDots();
  });

  // Recovery screen: submit answer
  document.getElementById('recoverySubmit').addEventListener('click', async () => {
    const answer = document.getElementById('recoveryAnswer').value.trim().toLowerCase();
    if (!answer) return;

    const d = await Store.get(['securityAnswerHash', 'pinHash']);
    const hash = await CryptoEngine.hashPin(answer);

    if (hash === d.securityAnswerHash) {
      // Correct — unlock and prompt to set new PIN
      document.getElementById('recoveryErr').className = 'err-msg';
      showScreen('mainScreen');
      const data = await Store.loadAll();
      await loadAndRender(data);
      showToast('✓ Đã xác minh! Hãy đặt PIN mới trong Menu → Cài PIN Lock');
    } else {
      const el = document.getElementById('recoveryErr');
      el.textContent = '✗ Câu trả lời không đúng. Thử lại.';
      el.className = 'err-msg show';
    }
  });

  // Allow pressing Enter on recovery answer
  document.getElementById('recoveryAnswer').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('recoverySubmit').click();
  });
}

/* ═══ FAVICON ═══ */
/* ══ FAVICON / LOGO ENGINE ══
   Priority: exact issuer match → keyword match → email domain → initials
   Logo source: favicon.im (reliable, hi-res favicons)
══ */

// Map: keyword → domain
// Keys are EXACT match preferred — sorted longest-first to avoid short keys matching wrong names
// e.g. "ea" would wrongly match "steam" → use longer keys or exact prefix match
const DOMAIN_MAP = [
  // ── Google ecosystem ──
  ['google authenticator', 'google.com'],
  ['google drive',         'drive.google.com'],
  ['google play',          'play.google.com'],
  ['google cloud',         'cloud.google.com'],
  ['google meet',          'meet.google.com'],
  ['google docs',          'docs.google.com'],
  ['gmail',                'google.com'],
  ['youtube',              'youtube.com'],
  ['google',               'google.com'],

  // ── Microsoft ──
  ['microsoft authenticator','microsoft.com'],
  ['microsoft',            'microsoft.com'],
  ['outlook',              'microsoft.com'],
  ['office 365',           'microsoft.com'],
  ['office365',            'microsoft.com'],
  ['azure',                'azure.microsoft.com'],
  ['xbox',                 'xbox.com'],
  ['onedrive',             'onedrive.live.com'],
  ['teams',                'teams.microsoft.com'],
  ['github',               'github.com'],  // owned by MS

  // ── Apple ──
  ['icloud',               'icloud.com'],
  ['apple id',             'apple.com'],
  ['apple',                'apple.com'],
  ['itunes',               'apple.com'],

  // ── Social media ──
  ['instagram',            'instagram.com'],
  ['threads',              'threads.net'],
  ['facebook',             'facebook.com'],
  ['twitter',              'twitter.com'],
  ['tiktok',               'tiktok.com'],
  ['snapchat',             'snapchat.com'],
  ['pinterest',            'pinterest.com'],
  ['linkedin',             'linkedin.com'],
  ['reddit',               'reddit.com'],
  ['tumblr',               'tumblr.com'],
  ['quora',                'quora.com'],
  ['mastodon',             'mastodon.social'],
  ['bluesky',              'bsky.app'],

  // ── Messaging ──
  ['discord',              'discord.com'],
  ['telegram',             'telegram.org'],
  ['whatsapp',             'whatsapp.com'],
  ['signal',               'signal.org'],
  ['line messenger',       'line.me'],
  ['slack',                'slack.com'],
  ['skype',                'skype.com'],
  ['zoom',                 'zoom.us'],
  ['webex',                'webex.com'],

  // ── X (formerly Twitter) - handle separately ──
  // Note: "x" alone is too short, use issuer exact match
  ['x.com',                'x.com'],

  // ── Games ──
  ['roblox',               'roblox.com'],
  ['steam',                'steampowered.com'],
  ['epic games',           'epicgames.com'],
  ['epicgames',            'epicgames.com'],
  ['battle.net',           'battle.net'],
  ['blizzard',             'battle.net'],
  ['riot games',           'riotgames.com'],
  ['league of legends',    'leagueoflegends.com'],
  ['valorant',             'playvalorant.com'],
  ['minecraft',            'minecraft.net'],
  ['mojang',               'mojang.com'],
  ['ubisoft',              'ubisoft.com'],
  ['gog',                  'gog.com'],
  ['itch.io',              'itch.io'],
  ['nintendo',             'nintendo.com'],
  ['playstation',          'playstation.com'],
  ['psn',                  'playstation.com'],
  ['bethesda',             'bethesda.net'],
  ['rockstar',             'rockstargames.com'],
  ['twitch',               'twitch.tv'],
  ['genshin',              'hoyoverse.com'],
  ['honkai',               'hoyoverse.com'],
  ['hoyoverse',            'hoyoverse.com'],
  ['mihoyo',               'mihoyo.com'],
  ['ea games',             'ea.com'],
  ['electronic arts',      'ea.com'],
  ['origin',               'ea.com'],
  ['warframe',             'warframe.com'],
  ['path of exile',        'pathofexile.com'],
  ['gw2',                  'guildwars2.com'],
  ['guild wars',           'guildwars2.com'],
  ['ncsoft',               'ncsoft.com'],
  ['nexon',                'nexon.com'],

  // ── Dev & DevOps ──
  ['gitlab',               'gitlab.com'],
  ['bitbucket',            'bitbucket.org'],
  ['npm',                  'npmjs.com'],
  ['docker',               'docker.com'],
  ['heroku',               'heroku.com'],
  ['digitalocean',         'digitalocean.com'],
  ['vercel',               'vercel.com'],
  ['netlify',              'netlify.com'],
  ['cloudflare',           'cloudflare.com'],
  ['aws',                  'aws.amazon.com'],
  ['amazon web',           'aws.amazon.com'],
  ['firebase',             'firebase.google.com'],
  ['jira',                 'atlassian.com'],
  ['confluence',           'atlassian.com'],
  ['atlassian',            'atlassian.com'],
  ['trello',               'trello.com'],
  ['notion',               'notion.so'],
  ['figma',                'figma.com'],
  ['linear',               'linear.app'],
  ['asana',                'asana.com'],
  ['monday',               'monday.com'],
  ['clickup',              'clickup.com'],
  ['airtable',             'airtable.com'],
  ['basecamp',             'basecamp.com'],
  ['jetbrains',            'jetbrains.com'],
  ['sentry',               'sentry.io'],
  ['datadog',              'datadoghq.com'],
  ['grafana',              'grafana.com'],
  ['supabase',             'supabase.com'],
  ['render',               'render.com'],
  ['railway',              'railway.app'],
  ['pagerduty',            'pagerduty.com'],

  // ── Security ──
  ['bitwarden',            'bitwarden.com'],
  ['1password',            '1password.com'],
  ['lastpass',             'lastpass.com'],
  ['dashlane',             'dashlane.com'],
  ['keeper',               'keepersecurity.com'],
  ['nordpass',             'nordpass.com'],
  ['okta',                 'okta.com'],
  ['auth0',                'auth0.com'],
  ['duo',                  'duo.com'],
  ['yubikey',              'yubico.com'],

  // ── Finance & Crypto ──
  ['paypal',               'paypal.com'],
  ['stripe',               'stripe.com'],
  ['coinbase',             'coinbase.com'],
  ['binance',              'binance.com'],
  ['kraken',               'kraken.com'],
  ['bybit',                'bybit.com'],
  ['kucoin',               'kucoin.com'],
  ['crypto.com',           'crypto.com'],
  ['gemini',               'gemini.com'],
  ['metamask',             'metamask.io'],
  ['opensea',              'opensea.io'],
  ['robinhood',            'robinhood.com'],
  ['revolut',              'revolut.com'],
  ['wise',                 'wise.com'],
  ['cash app',             'cash.app'],
  ['cashapp',              'cash.app'],
  ['venmo',                'venmo.com'],
  ['etoro',                'etoro.com'],
  ['trading212',           'trading212.com'],
  ['interactive brokers',  'interactivebrokers.com'],
  ['coinspot',             'coinspot.com.au'],
  ['gate.io',              'gate.io'],
  ['huobi',                'huobi.com'],
  ['okx',                  'okx.com'],

  // ── Email & Productivity ──
  ['proton mail',          'proton.me'],
  ['protonmail',           'proton.me'],
  ['proton',               'proton.me'],
  ['tutanota',             'tuta.com'],
  ['tuta',                 'tuta.com'],
  ['fastmail',             'fastmail.com'],
  ['yahoo mail',           'yahoo.com'],
  ['yahoo',                'yahoo.com'],
  ['zoho',                 'zoho.com'],
  ['hey email',            'hey.com'],

  // ── Cloud & Storage ──
  ['dropbox',              'dropbox.com'],
  ['box.com',              'box.com'],
  ['mega',                 'mega.nz'],
  ['amazon',               'amazon.com'],

  // ── Streaming & Entertainment ──
  ['netflix',              'netflix.com'],
  ['spotify',              'spotify.com'],
  ['disney',               'disneyplus.com'],
  ['hulu',                 'hulu.com'],
  ['hbo',                  'hbomax.com'],
  ['apple tv',             'tv.apple.com'],
  ['paramount',            'paramountplus.com'],
  ['crunchyroll',          'crunchyroll.com'],

  // ── Shopping ──
  ['shopify',              'shopify.com'],
  ['ebay',                 'ebay.com'],
  ['etsy',                 'etsy.com'],

  // ── Design & Creative ──
  ['adobe',                'adobe.com'],
  ['canva',                'canva.com'],

  // ── VPN ──
  ['nordvpn',              'nordvpn.com'],
  ['expressvpn',           'expressvpn.com'],
  ['mullvad',              'mullvad.net'],
  ['proton vpn',           'protonvpn.com'],
  ['surfshark',            'surfshark.com'],

  // ── Web / CMS ──
  ['wordpress',            'wordpress.com'],
  ['wix',                  'wix.com'],
  ['squarespace',          'squarespace.com'],
  ['webflow',              'webflow.com'],
];

function getFavicon(issuer, name) {
  const raw = (issuer || name || '').trim();
  const key = raw.toLowerCase();

  // 1. Exact issuer match first (case-insensitive)
  for (const [k, domain] of DOMAIN_MAP) {
    if (key === k) return _faviconUrl(domain);
  }

  // 2. Starts-with match (e.g. "GitHub" starts with "github")
  for (const [k, domain] of DOMAIN_MAP) {
    if (key.startsWith(k)) return _faviconUrl(domain);
  }

  // 3. Contains match
  for (const [k, domain] of DOMAIN_MAP) {
    if (key.includes(k)) return _faviconUrl(domain);
  }

  // 4. Email domain extract
  const email = (name || '').match(/@([\w.-]+\.[a-z]{2,})/i);
  if (email) return _faviconUrl(email[1]);

  // 5. If issuer looks like a domain
  if (/^[\w.-]+\.[a-z]{2,}$/.test(raw)) return _faviconUrl(raw);

  return null;
}

function _faviconUrl(domain) {
  // favicon.im gives clean 32px favicons, falls back gracefully
  return `https://favicon.im/${domain}?larger=true`;
}

function initials(name, issuer) { return (issuer || name || '?').slice(0,2).toUpperCase(); }

/* ═══ RENDER ═══ */
async function renderAll() {
  const list = document.getElementById('acctList');
  list.querySelectorAll('.card').forEach(c => c.remove());

  let filtered = [...accounts];

  // Filter
  if (searchQuery) {
    filtered = filtered.filter(a =>
      a.name.toLowerCase().includes(searchQuery) ||
      (a.issuer||'').toLowerCase().includes(searchQuery)
    );
  }

  // Sort
  if (sortBy === 'name') {
    filtered.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  } else if (sortBy === 'issuer') {
    filtered.sort((a, b) => (a.issuer||'').localeCompare(b.issuer||'', 'vi'));
  } else if (sortBy === 'color') {
    filtered.sort((a, b) => (a.color||'').localeCompare(b.color||''));
  }

  // Update sort button active state
  document.querySelectorAll('.sort-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.sort === sortBy)
  );

  document.getElementById('emptyState').style.display = filtered.length ? 'none' : 'flex';

  for (const acc of filtered) {
    const card = await buildCard(acc);
    list.appendChild(card);
  }
}

async function buildCard(acc) {
  const code = await TOTP.generate(acc.secret).catch(() => '------');
  const rem = TOTP.timeRemaining();
  const color = acc.color || '#6366f1';
  const circ = 2 * Math.PI * 15;
  const offset = circ * (1 - rem / 30);
  const favicon = getFavicon(acc.issuer, acc.name);

  const card = document.createElement('div');
  card.className = 'card' + (rem <= 5 ? ' expiring' : '') + (selectMode ? ' select-mode' : '');
  card.dataset.id = acc.id;
  card.style.setProperty('--card-color', color);

  const logoHtml = favicon
    ? `<div class="card-logo"><img src="${favicon}" onerror="this.parentNode.className='card-logo no-img';this.parentNode.textContent='${esc(initials(acc.name,acc.issuer))}'" alt=""/></div>`
    : `<div class="card-logo no-img">${esc(initials(acc.name,acc.issuer))}</div>`;

  const checkboxHtml = selectMode
    ? `<div class="card-checkbox" data-id="${acc.id}"></div>`
    : '';

  card.innerHTML = `
    <div class="card-row1">
      ${checkboxHtml}
      ${logoHtml}
      <div class="card-info">
        <div class="card-issuer">${esc(acc.issuer||'Account')}</div>
        <div class="card-name">${esc(acc.name)}</div>
      </div>
      <div class="card-actions">
        ${selectMode ? '' : `
          <button class="card-btn edit" title="Sửa">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="card-btn del" title="Xóa">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
          </button>
        `}
      </div>
    </div>
    <div class="card-otp-row">
      <div class="otp">
        <span class="otp-half">${code.slice(0,3)}</span>
        <span class="otp-sep">·</span>
        <span class="otp-half">${code.slice(3)}</span>
      </div>
      <div class="ring-wrap">
        <div class="ring">
          <svg width="36" height="36" viewBox="0 0 36 36">
            <circle class="track" cx="18" cy="18" r="15"/>
            <circle class="prog" cx="18" cy="18" r="15"
              stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
              style="stroke:${color}"/>
          </svg>
          <span class="ring-num">${rem}</span>
        </div>
        <span class="tap-hint">click copy</span>
      </div>
    </div>
  `;

  if (selectMode) {
    // Update checkbox state
    if (selectedIds.has(acc.id)) { card.classList.add('selected'); card.querySelector('.card-checkbox').classList.add('selected-check'); }
    card.addEventListener('click', () => toggleSelect(acc.id, card));
  } else {
    // Hover = reveal OTP, click = copy
    card.addEventListener('click', e => {
      if (e.target.closest('.card-btn')) return;
      copyCode(code, card);
    });
    card.querySelector('.card-btn.edit')?.addEventListener('click', e => { e.stopPropagation(); openEditModal(acc.id); });
    card.querySelector('.card-btn.del')?.addEventListener('click', e => { e.stopPropagation(); confirmDelete(acc.id, acc.name); });
  }

  return card;
}

/* ═══ LIVE TICK ═══ */
function startLiveTick() {
  if (updateTimer) clearInterval(updateTimer);
  updateTimer = setInterval(async () => {
    const rem = TOTP.timeRemaining();
    if (rem === 30) { await renderAll(); return; }
    for (const card of document.querySelectorAll('.card')) {
      const acc = accounts.find(a => a.id === card.dataset.id);
      if (!acc) continue;
      const code = await TOTP.generate(acc.secret).catch(() => '------');
      const circ = 2 * Math.PI * 15;
      const offset = circ * (1 - rem / 30);
      const halves = card.querySelectorAll('.otp-half');
      if (halves[0]) halves[0].textContent = code.slice(0,3);
      if (halves[1]) halves[1].textContent = code.slice(3);
      const prog = card.querySelector('.prog');
      if (prog) prog.setAttribute('stroke-dashoffset', offset.toFixed(1));
      const rn = card.querySelector('.ring-num');
      if (rn) rn.textContent = rem;
      card.classList.toggle('expiring', rem <= 5);
    }
  }, 1000);
}

/* ═══ COPY ═══ */
function copyCode(code, cardEl) {
  const clean = code.replace(/\D/g,'');
  const done = () => {
    showToast('✓ Đã sao chép!');
    cardEl.classList.add('copied');
    setTimeout(() => cardEl.classList.remove('copied'), 1400);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(clean).then(done).catch(() => fallbackCopy(clean, done));
  else fallbackCopy(clean, done);
}
function fallbackCopy(text, cb) {
  const el = Object.assign(document.createElement('input'), { value: text, style: 'position:fixed;opacity:0' });
  document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el); cb();
}

/* ═══ DELETE ═══ */
function confirmDelete(id, name) {
  if (!confirm(`Xóa tài khoản "${name}"?`)) return;
  accounts = accounts.filter(a => a.id !== id);
  Store.saveAccounts(); renderAll();
  showToast('🗑 Đã xóa tài khoản');
}

/* ═══ MULTI-SELECT ═══ */
document.getElementById('selectModeBtn').addEventListener('click', () => {
  selectMode = !selectMode;
  selectedIds.clear();
  document.getElementById('selectModeBtn').classList.toggle('active', selectMode);
  document.getElementById('selectBar').classList.toggle('hidden', !selectMode);
  updateSelectCount();
  renderAll();
});

document.getElementById('cancelSelectBtn').addEventListener('click', exitSelectMode);
function exitSelectMode() {
  selectMode = false; selectedIds.clear();
  document.getElementById('selectModeBtn').classList.remove('active');
  document.getElementById('selectBar').classList.add('hidden');
  renderAll();
}

function toggleSelect(id, cardEl) {
  if (selectedIds.has(id)) { selectedIds.delete(id); cardEl.classList.remove('selected'); }
  else { selectedIds.add(id); cardEl.classList.add('selected'); }
  updateSelectCount();
}

function updateSelectCount() {
  document.getElementById('selectCount').textContent = `${selectedIds.size} đã chọn`;
}

document.getElementById('selectAllBtn').addEventListener('click', () => {
  const allIds = accounts.map(a => a.id);
  const allSelected = allIds.every(id => selectedIds.has(id));
  if (allSelected) { selectedIds.clear(); }
  else { allIds.forEach(id => selectedIds.add(id)); }
  updateSelectCount();
  renderAll();
});

document.getElementById('deleteSelectedBtn').addEventListener('click', () => {
  if (selectedIds.size === 0) return showToast('⚠ Chưa chọn tài khoản nào');
  if (!confirm(`Xóa ${selectedIds.size} tài khoản đã chọn?`)) return;
  accounts = accounts.filter(a => !selectedIds.has(a.id));
  Store.saveAccounts();
  exitSelectMode();
  showToast(`🗑 Đã xóa ${selectedIds.size} tài khoản`);
});

document.getElementById('exportSelectedBtn').addEventListener('click', () => {
  if (selectedIds.size === 0) return showToast('⚠ Chưa chọn tài khoản nào');
  const selected = accounts.filter(a => selectedIds.has(a.id));
  const data = JSON.stringify({ version: '2.0', exported: new Date().toISOString(), accounts: selected }, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `auth2fa-export-${Date.now()}.json` });
  a.click(); URL.revokeObjectURL(url);
  showToast(`📦 Đã xuất ${selected.length} tài khoản`);
  exitSelectMode();
});

/* ═══ THEME ═══ */
document.getElementById('themeToggle').addEventListener('click', () => {
  const dark = document.body.classList.contains('dark');
  document.body.className = dark ? 'light' : 'dark';
  Store.set({ theme: document.body.className });
});

/* ═══ SEARCH ═══ */
document.getElementById('searchToggle').addEventListener('click', () => {
  const wrap = document.getElementById('searchWrap');
  const open = wrap.classList.toggle('open');
  if (open) document.getElementById('searchInput').focus();
  else { searchQuery = ''; document.getElementById('searchInput').value = ''; renderAll(); }
});
document.getElementById('searchInput').addEventListener('input', e => { searchQuery = e.target.value.toLowerCase().trim(); renderAll(); });
document.getElementById('clearSearch').addEventListener('click', () => { searchQuery = ''; document.getElementById('searchInput').value = ''; renderAll(); });

/* ═══ DROPDOWN ═══ */
const dropMenu = document.getElementById('dropMenu');
const ddOverlay = document.getElementById('ddOverlay');
document.getElementById('menuBtn').addEventListener('click', e => {
  e.stopPropagation();
  const open = dropMenu.classList.toggle('open');
  ddOverlay.classList.toggle('hidden', !open);
});
ddOverlay.addEventListener('click', closeDropdown);
function closeDropdown() { dropMenu.classList.remove('open'); ddOverlay.classList.add('hidden'); }

document.getElementById('ddCloud').addEventListener('click', () => { closeDropdown(); openModal('cloudModal'); });
document.getElementById('ddPin').addEventListener('click', () => { closeDropdown(); openPinSetup(); });
document.getElementById('ddLock').addEventListener('click', () => { closeDropdown(); lockApp(); });
document.getElementById('ddBackupJson').addEventListener('click', () => { closeDropdown(); downloadJson(); });
document.getElementById('ddRestoreJson').addEventListener('click', () => { closeDropdown(); document.getElementById('restoreJsonInput').click(); });

// Sort buttons — stay open so user can see active state
document.querySelectorAll('.sort-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    sortBy = btn.dataset.sort;
    Store.set({ sortBy }); // persist across sessions
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.toggle('active', b.dataset.sort === sortBy));
    renderAll();
  });
});

/* ═══ ADD MODAL ═══ */
document.getElementById('addManualBtn').addEventListener('click', () => openAddModal(null));
document.getElementById('closeAdd').addEventListener('click', closeAddModal);
document.getElementById('cancelAdd').addEventListener('click', closeAddModal);

document.querySelectorAll('#addModal .tab').forEach(t => {
  t.addEventListener('click', () => switchTab(t.dataset.tab, '#addModal'));
});
document.querySelectorAll('.sw').forEach(sw => {
  sw.addEventListener('click', () => {
    document.querySelectorAll('.sw').forEach(s => s.classList.remove('active'));
    sw.classList.add('active'); selectedColor = sw.dataset.c;
  });
});
document.getElementById('toggleSecret').addEventListener('click', () => {
  const i = document.getElementById('fSecret');
  i.type = i.type === 'password' ? 'text' : 'password';
});
document.getElementById('parseUri').addEventListener('click', () => {
  const uri = document.getElementById('fUri').value.trim();
  const parsed = TOTP.parseOtpAuth(uri);
  if (!parsed) return showAddErr('URI không hợp lệ');
  switchTab('manual', '#addModal');
  document.getElementById('fName').value = parsed.name;
  document.getElementById('fIssuer').value = parsed.issuer;
  document.getElementById('fSecret').value = parsed.secret;
  document.getElementById('addErr').className = 'err-msg';
});
document.getElementById('saveAdd').addEventListener('click', saveAccount);

function openAddModal(id) {
  editingId = id;
  const isEdit = !!id;

  document.getElementById('addModalTitle').textContent = isEdit ? 'Sửa tài khoản' : 'Thêm tài khoản';
  document.getElementById('saveAdd').textContent = isEdit ? 'Cập nhật' : 'Lưu';

  // Hide URI tab and secret field when editing
  document.getElementById('addTabs').style.display = isEdit ? 'none' : '';
  document.getElementById('secretField').style.display = isEdit ? 'none' : '';

  if (isEdit) {
    const acc = accounts.find(a => a.id === id);
    if (!acc) return;
    document.getElementById('fName').value = acc.name;
    document.getElementById('fIssuer').value = acc.issuer || '';
    document.getElementById('fSecret').value = acc.secret;
    selectedColor = acc.color || '#6366f1';
    document.querySelectorAll('.sw').forEach(s => s.classList.toggle('active', s.dataset.c === selectedColor));
    switchTab('manual', '#addModal');
  } else {
    resetAddForm();
    switchTab('manual', '#addModal');
  }

  document.getElementById('addErr').className = 'err-msg';
  openModal('addModal');
}

function openEditModal(id) { openAddModal(id); }

function closeAddModal() {
  closeModal('addModal');
  editingId = null;
  resetAddForm();
}

async function saveAccount() {
  const name = document.getElementById('fName').value.trim();
  const issuer = document.getElementById('fIssuer').value.trim();
  const secret = document.getElementById('fSecret').value.trim().replace(/\s/g,'').toUpperCase();

  if (!name) return showAddErr('Vui lòng nhập tên tài khoản');

  if (editingId) {
    // EDIT: only update name, issuer, color
    const idx = accounts.findIndex(a => a.id === editingId);
    if (idx === -1) return;
    accounts[idx] = { ...accounts[idx], name, issuer, color: selectedColor };
    await Store.saveAccounts();
    closeAddModal();
    await renderAll();
    showToast('✓ Đã cập nhật tài khoản!');
  } else {
    // ADD: validate secret
    if (!secret) return showAddErr('Vui lòng nhập Secret Key');
    if (!TOTP.isValidSecret(secret)) return showAddErr('Secret Key không hợp lệ (A-Z, 2-7)');
    try { await TOTP.generate(secret); } catch (e) { return showAddErr('Không thể tạo mã: ' + e.message); }

    accounts.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2,5),
      name, issuer, secret, color: selectedColor, createdAt: Date.now()
    });
    await Store.saveAccounts();
    closeAddModal();
    await renderAll();
    showToast('✓ Đã thêm tài khoản!');
  }
}

function showAddErr(msg) { const el = document.getElementById('addErr'); el.textContent = msg; el.className = 'err-msg show'; }

function resetAddForm() {
  ['fName','fIssuer','fSecret','fUri'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  document.getElementById('addErr').className = 'err-msg';
  selectedColor = '#6366f1';
  document.querySelectorAll('.sw').forEach(s => s.classList.toggle('active', s.dataset.c === selectedColor));
}

/* ═══ QR SCAN ═══ */
document.getElementById('qrScanBtn').addEventListener('click', () => { document.getElementById('qrErr').className = 'err-msg'; document.getElementById('qrScanning').classList.add('hidden'); openModal('qrModal'); });
document.getElementById('closeQr').addEventListener('click', () => closeModal('qrModal'));

function handleQrResult(data) {
  document.getElementById('qrScanning').classList.add('hidden');
  closeModal('qrModal');

  // Case 1: Standard TOTP URI
  if (data.startsWith('otpauth://totp/') || data.startsWith('otpauth://')) {
    const parsed = TOTP.parseOtpAuth(data);
    if (parsed) {
      openAddModal(null);
      document.getElementById('fName').value = parsed.name;
      document.getElementById('fIssuer').value = parsed.issuer;
      document.getElementById('fSecret').value = parsed.secret;
      showToast('✓ QR đã được phân tích!');
      return;
    }
  }

  // Case 2: Google Authenticator migration URI (contains multiple accounts)
  if (data.startsWith('otpauth-migration://')) {
    const migrated = QRDecoder.parseGoogleAuthMigration(data);
    if (migrated && migrated.length > 0) {
      // Show import preview instead of single add
      openModal('importModal');
      // Switch to URI list tab and auto-fill
      document.querySelectorAll('#importModal .tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('[id^="ipane-"]').forEach(p => p.classList.remove('active'));
      // Use GA tab
      document.querySelector('[data-itab="ga"]')?.classList.add('active');
      document.getElementById('ipane-ga')?.classList.add('active');
      document.getElementById('gaUri').value = data;
      // Auto-parse
      const preview = document.getElementById('importPreview');
      importPreviewData = migrated;
      preview.innerHTML = `<div class="import-count">📱 Tìm thấy ${migrated.length} tài khoản từ Google Authenticator:</div>`;
      migrated.forEach(acc => {
        const item = document.createElement('div');
        item.className = 'preview-item';
        item.innerHTML = `<span class="preview-check">✓</span><div><div class="preview-name">${esc(acc.name)}</div><div class="preview-issuer">${esc(acc.issuer||'')}</div></div>`;
        preview.appendChild(item);
      });
      document.getElementById('confirmImport').style.display = '';
      showToast(`✓ Tìm thấy ${migrated.length} tài khoản Google Auth!`);
      return;
    }
  }

  showToast('⚠ QR code này không phải định dạng TOTP / Google Auth');
}

function showQrErr(msg) {
  document.getElementById('qrScanning').classList.add('hidden');
  const el = document.getElementById('qrErr'); el.textContent = msg; el.className = 'err-msg show';
}

document.getElementById('qrFromFile').addEventListener('click', () => document.getElementById('qrFileInput').click());
document.getElementById('qrFileInput').addEventListener('change', async e => {
  if (!e.target.files[0]) return;
  document.getElementById('qrScanning').classList.remove('hidden');
  document.getElementById('qrScanMsg').textContent = 'Đang đọc ảnh...';
  await QRDecoder.scanFromFile(e.target.files[0], handleQrResult, showQrErr);
  e.target.value = '';
});

document.getElementById('qrFromScreen').addEventListener('click', async () => {
  document.getElementById('qrErr').className = 'err-msg';
  document.getElementById('qrScanning').classList.remove('hidden');
  document.getElementById('qrScanMsg').textContent = 'Đang chụp trang web hiện tại...';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) { showQrErr('Không tìm thấy tab đang mở'); return; }
    const dataUrl = await new Promise((resolve, reject) => {
      chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }, url => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(url);
      });
    });
    document.getElementById('qrScanMsg').textContent = 'Đang phân tích QR code...';
    // Dùng BarcodeDetector API — không cần thư viện ngoài
    await QRDecoder.scanFromDataUrl(dataUrl, handleQrResult, showQrErr);
  } catch (e) { showQrErr('Lỗi: ' + e.message); }
});

/* ═══ CLOUD MODAL ═══ */
document.getElementById('closeCloud').addEventListener('click', () => closeModal('cloudModal'));
document.getElementById('autoSyncToggle').addEventListener('click', function() {
  this.classList.toggle('on');
  autoSyncEnabled = this.classList.contains('on');
  Store.set({ autoSync: autoSyncEnabled });
  if (autoSyncEnabled) scheduleAutoSync();
  else if (autoSyncTimer) clearTimeout(autoSyncTimer);
});
function scheduleAutoSync() {
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(async () => {
    const d = await Store.loadAll();
    if (!d.cloudUserId) return;
    try { await CloudSync.backup(d.cloudUserId, accounts, d.cloudPin || null); }
    catch (e) { console.log('Auto-sync error:', e.message); }
  }, 3000);
}
document.getElementById('doBackup').addEventListener('click', async () => {
  const userId = document.getElementById('cloudUser').value.trim();
  const pin = document.getElementById('cloudPin').value.trim() || null;
  if (!userId) return setCloudStat('⚠ Nhập User ID', 'err');
  Store.set({ cloudUserId: userId, cloudPin: pin||'' });
  setCloudStat('⏳ Đang backup...','');
  try {
    await CloudSync.backup(userId, accounts, pin);
    setCloudStat(`✓ Backup thành công! (${accounts.length} tài khoản${pin?', mã hóa AES':''})`, 'ok');
  } catch(e) { setCloudStat('✗ ' + e.message,'err'); }
});
document.getElementById('doRestore').addEventListener('click', async () => {
  const userId = document.getElementById('cloudUser').value.trim();
  const pin = document.getElementById('cloudPin').value.trim() || null;
  if (!userId) return setCloudStat('⚠ Nhập User ID','err');
  Store.set({ cloudUserId: userId });
  setCloudStat('⏳ Đang restore...','');
  try {
    const { accounts: restored, meta } = await CloudSync.restore(userId, pin);
    if (!restored?.length) return setCloudStat('Không có dữ liệu trên cloud','err');
    accounts = restored;
    await Store.saveAccounts();
    await renderAll();
    setCloudStat(`✓ Restore ${restored.length} tài khoản`, 'ok');
  } catch(e) {
    if (e.message === 'NEED_PIN') setCloudStat('⚠ Dữ liệu được mã hóa, nhập mật khẩu!','err');
    else setCloudStat('✗ ' + e.message,'err');
  }
});
function setCloudStat(msg, type) { const el = document.getElementById('cloudStat'); el.textContent = msg; el.className = 'cloud-stat' + (type?' '+type:''); }

/* ═══ PIN SETUP ═══ */
async function openPinSetup() {
  openModal('pinSetupModal');
  const d = await Store.get(['pinEnabled', 'securityQuestion', 'securityAnswerHash']);
  const enabled = !!d.pinEnabled;
  document.getElementById('pinToggle').classList.toggle('on', enabled);
  document.getElementById('removePinSetup').style.display = enabled ? '' : 'none';
  document.getElementById('pinSetupErr').className = 'err-msg';
  // Clear form
  document.getElementById('newPin').value = '';
  document.getElementById('confirmPin').value = '';
  document.getElementById('securityAnswer').value = '';
  // Restore saved question if exists
  if (d.securityQuestion) {
    const sel = document.getElementById('securityQuestion');
    // Try matching a preset
    const opt = [...sel.options].find(o => o.value === d.securityQuestion);
    if (opt) { sel.value = d.securityQuestion; }
    else {
      sel.value = 'custom';
      document.getElementById('customQuestionField').classList.remove('hidden');
      document.getElementById('customQuestion').value = d.securityQuestion;
    }
  }
}
document.getElementById('closePinSetup').addEventListener('click', () => closeModal('pinSetupModal'));
document.getElementById('cancelPinSetup').addEventListener('click', () => closeModal('pinSetupModal'));
document.getElementById('pinToggle').addEventListener('click', function() { this.classList.toggle('on'); });

// Show/hide custom question field
document.getElementById('securityQuestion').addEventListener('change', function() {
  const customField = document.getElementById('customQuestionField');
  customField.classList.toggle('hidden', this.value !== 'custom');
});

document.getElementById('savePinSetup').addEventListener('click', async () => {
  const newPin = document.getElementById('newPin').value.trim();
  const confirmPin = document.getElementById('confirmPin').value.trim();
  const enabled = document.getElementById('pinToggle').classList.contains('on');
  let questionSel = document.getElementById('securityQuestion').value;
  const customQ = document.getElementById('customQuestion').value.trim();
  const answer = document.getElementById('securityAnswer').value.trim().toLowerCase();

  if (enabled) {
    if (newPin.length < 4) return setPinErr('PIN phải có ít nhất 4 chữ số');
    if (!/^\d+$/.test(newPin)) return setPinErr('PIN chỉ gồm chữ số');
    if (newPin !== confirmPin) return setPinErr('PIN xác nhận không khớp');

    const question = questionSel === 'custom' ? customQ : questionSel;
    if (!question) return setPinErr('Vui lòng chọn hoặc nhập câu hỏi bảo mật');
    if (!answer) return setPinErr('Vui lòng nhập câu trả lời bảo mật');

    const pinHash = await CryptoEngine.hashPin(newPin);
    const answerHash = await CryptoEngine.hashPin(answer);
    await Store.set({ pinEnabled: true, pinHash, securityQuestion: question, securityAnswerHash: answerHash });
  } else {
    await Store.set({ pinEnabled: false, pinHash: '', securityQuestion: '', securityAnswerHash: '' });
  }
  closeModal('pinSetupModal');
  showToast(enabled ? '🔒 PIN đã cài đặt!' : '🔓 PIN đã xóa');
});

document.getElementById('removePinSetup').addEventListener('click', async () => {
  await Store.set({ pinEnabled: false, pinHash: '', securityQuestion: '', securityAnswerHash: '' });
  closeModal('pinSetupModal');
  showToast('🔓 Đã xóa PIN Lock');
});
function setPinErr(msg) { const el = document.getElementById('pinSetupErr'); el.textContent = msg; el.className = 'err-msg show'; }

/* ═══ LOCK ═══ */
function lockApp() {
  if (updateTimer) clearInterval(updateTimer);
  showScreen('pinScreen');
  Store.get(['pinHash','pinEnabled']).then(d => {
    if (d.pinEnabled && d.pinHash) initPinScreen(d.pinHash);
    else showScreen('mainScreen');
  });
}

/* ═══ JSON BACKUP/RESTORE ═══ */
function downloadJson() {
  const data = JSON.stringify({ version:'2.0', exported: new Date().toISOString(), accounts }, null, 2);
  const blob = new Blob([data], { type:'application/json' });
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `auth2fa-backup-${Date.now()}.json` }).click();
  URL.revokeObjectURL(url);
  showToast('📦 Đã tải backup JSON');
}
document.getElementById('restoreJsonInput').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    try {
      const data = JSON.parse(ev.target.result);
      const list = Array.isArray(data) ? data : (data.accounts || []);
      if (!list.length) return showToast('⚠ File JSON trống');
      accounts = list; await Store.saveAccounts(); await renderAll();
      showToast(`✓ Đã khôi phục ${list.length} tài khoản`);
    } catch { showToast('✗ File JSON không hợp lệ'); }
  };
  reader.readAsText(file); e.target.value = '';
});

/* ═══ IMPORT MODAL ═══ */
document.getElementById('importBtn').addEventListener('click', () => openModal('importModal'));
document.getElementById('closeImport').addEventListener('click', () => closeModal('importModal'));
document.getElementById('cancelImport').addEventListener('click', () => closeModal('importModal'));
document.querySelectorAll('#importModal .tab').forEach(t => {
  t.addEventListener('click', () => {
    document.querySelectorAll('#importModal .tab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    document.querySelectorAll('[id^="ipane-"]').forEach(p => p.classList.remove('active'));
    document.getElementById(`ipane-${t.dataset.itab}`).classList.add('active');
    importPreviewData = [];
    document.getElementById('importPreview').innerHTML = '';
    document.getElementById('confirmImport').style.display = 'none';
  });
});

const jsonDrop = document.getElementById('jsonDropZone');
jsonDrop.addEventListener('dragover', e => { e.preventDefault(); jsonDrop.classList.add('over'); });
jsonDrop.addEventListener('dragleave', () => jsonDrop.classList.remove('over'));
jsonDrop.addEventListener('drop', e => { e.preventDefault(); jsonDrop.classList.remove('over'); if (e.dataTransfer.files[0]) parseJsonFile(e.dataTransfer.files[0]); });
document.getElementById('jsonPickFile').addEventListener('click', () => document.getElementById('jsonFileInput').click());
document.getElementById('jsonFileInput').addEventListener('change', e => { if (e.target.files[0]) parseJsonFile(e.target.files[0]); });

function parseJsonFile(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      const list = Array.isArray(data) ? data : (data.accounts||[]);
      if (!list.length) return showImportErr('File không có dữ liệu');
      importPreviewData = list.filter(a => a.secret && a.name);
      showImportPreview();
    } catch { showImportErr('File JSON không hợp lệ'); }
  };
  reader.readAsText(file);
}
document.getElementById('parseGa').addEventListener('click', () => {
  const uri = document.getElementById('gaUri').value.trim();
  const parsed = QRDecoder.parseGoogleAuthMigration(uri);
  if (!parsed?.length) return showImportErr('Không phân tích được URI Google Auth');
  importPreviewData = parsed; showImportPreview();
});
document.getElementById('parseUriList').addEventListener('click', () => {
  const lines = document.getElementById('uriList').value.split('\n').map(l => l.trim()).filter(Boolean);
  const parsed = lines.map(u => TOTP.parseOtpAuth(u)).filter(Boolean);
  if (!parsed.length) return showImportErr('Không có URI hợp lệ');
  importPreviewData = parsed; showImportPreview();
});
function showImportPreview() {
  const p = document.getElementById('importPreview');
  p.innerHTML = `<div class="import-count">Tìm thấy ${importPreviewData.length} tài khoản:</div>`;
  importPreviewData.forEach(acc => {
    const item = document.createElement('div');
    item.className = 'preview-item';
    item.innerHTML = `<span class="preview-check">✓</span><div><div class="preview-name">${esc(acc.name)}</div><div class="preview-issuer">${esc(acc.issuer||'')}</div></div>`;
    p.appendChild(item);
  });
  document.getElementById('confirmImport').style.display = '';
  document.getElementById('importErr').className = 'err-msg';
}
function showImportErr(msg) { const el = document.getElementById('importErr'); el.textContent = msg; el.className = 'err-msg show'; }

document.getElementById('confirmImport').addEventListener('click', async () => {
  let added = 0;
  for (const acc of importPreviewData) {
    if (!TOTP.isValidSecret(acc.secret)) continue;
    if (accounts.find(a => a.secret === acc.secret.toUpperCase())) continue;
    accounts.push({ id: Date.now().toString(36)+Math.random().toString(36).slice(2,5), name: acc.name, issuer: acc.issuer||'', secret: acc.secret.toUpperCase().replace(/\s/g,''), color: randColor(), createdAt: Date.now() });
    added++;
    await new Promise(r => setTimeout(r, 3));
  }
  await Store.saveAccounts();
  closeModal('importModal');
  await renderAll();
  showToast(`✓ Đã import ${added} tài khoản!`);
  importPreviewData = [];
});

/* ═══ MODAL HELPERS ═══ */
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'importModal') { importPreviewData = []; document.getElementById('importPreview').innerHTML = ''; document.getElementById('confirmImport').style.display = 'none'; }
}
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(overlay.id); });
});
function switchTab(name, scope) {
  const ctx = document.querySelector(scope);
  ctx.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  ctx.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${name}`));
}

/* ═══ UTILS ═══ */
function esc(str) { return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function randColor() { return ['#6366f1','#0ea5e9','#10b981','#f59e0b','#ef4444','#ec4899','#8b5cf6','#14b8a6'][Math.floor(Math.random()*8)]; }
let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
