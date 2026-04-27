// content.js - Runs on soundcloud.com pages

// ======= AUTO-EXTRACT CLIENT ID FROM PAGE =======
function extractClientIdFromPage() {
  // Method 1: Find in script tags
  const scripts = document.querySelectorAll('script');
  for (const script of scripts) {
    const text = script.textContent || script.innerText;
    const match = text.match(/client_id[=:"'\s]+([a-zA-Z0-9]{20,40})/);
    if (match) {
      chrome.runtime.sendMessage({
        type: 'STORE_CLIENT_ID',
        clientId: match[1]
      });
      return match[1];
    }
  }

  // Method 2: Find in src URLs of scripts
  for (const script of scripts) {
    if (script.src && script.src.includes('client_id=')) {
      const match = script.src.match(/client_id=([a-zA-Z0-9]+)/);
      if (match) {
        chrome.runtime.sendMessage({
          type: 'STORE_CLIENT_ID',
          clientId: match[1]
        });
        return match[1];
      }
    }
  }

  return null;
}

// ======= INJECT DOWNLOAD BUTTONS ON TRACK PAGES =======
function injectDownloadButton() {
  const url = window.location.href;
  if (!url.includes('/sets/') && url.match(/soundcloud\.com\/[^/]+\/[^/]+/)) {
    // It's a track page
    const existingBtn = document.getElementById('sc-dl-pro-btn');
    if (existingBtn) return;

    const actionBar = document.querySelector('.sc-button-toolbar') ||
                      document.querySelector('[class*="soundActions"]') ||
                      document.querySelector('.listenInfo__purchaseTitle');

    if (!actionBar) return;

    const btn = document.createElement('button');
    btn.id = 'sc-dl-pro-btn';
    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download`;
    btn.style.cssText = `
      display: inline-flex; align-items: center; gap: 6px;
      background: #ff5500; color: white; border: none;
      padding: 6px 14px; border-radius: 20px; cursor: pointer;
      font-size: 12px; font-weight: 600; margin-left: 8px;
      transition: all 0.2s;
    `;
    btn.onmouseover = () => btn.style.background = '#e04a00';
    btn.onmouseout = () => btn.style.background = '#ff5500';
    btn.onclick = () => {
      chrome.runtime.sendMessage({
        type: 'QUICK_DOWNLOAD',
        url: window.location.href
      });
      // Open popup instead
      btn.innerHTML = '⏳ Opening...';
      setTimeout(() => {
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5-5h3V4h4v7h3l-5 5zm-7 2h14v2H5v-2z"/></svg> Download`;
      }, 2000);
    };

    actionBar.appendChild(btn);
  }
}

// ======= CURRENT PAGE INFO =======
function getCurrentPageInfo() {
  const url = window.location.href;
  const title = document.querySelector('.soundTitle__title')?.textContent?.trim() ||
                document.querySelector('h1')?.textContent?.trim() ||
                document.title;

  let type = 'unknown';
  if (url.includes('/sets/')) type = 'playlist';
  else if (url.match(/soundcloud\.com\/[^/]+\/?$/) || url.includes('/tracks')) type = 'user';
  else if (url.match(/soundcloud\.com\/[^/]+\/[^/]+/)) type = 'track';

  return { url, title, type };
}

// ======= LISTEN FOR MESSAGES =======
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_PAGE_INFO') {
    sendResponse(getCurrentPageInfo());
  }
  if (message.type === 'EXTRACT_CLIENT_ID') {
    const id = extractClientIdFromPage();
    sendResponse({ clientId: id });
  }
});

// Run on page load
extractClientIdFromPage();
setTimeout(injectDownloadButton, 2000);

// Watch for navigation (SoundCloud is SPA)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    setTimeout(injectDownloadButton, 1500);
  }
}).observe(document, { subtree: true, childList: true });
