// content.js – Injected into TikTok pages
// Adds floating quick-download button on video pages

(function() {
  'use strict';
  if (window.__tiksaveInjected) return;
  window.__tiksaveInjected = true;

  const isTikTokVideo = () => /tiktok\.com\/@.+\/video\/\d+/.test(location.href);

  function injectFloatingButton() {
    if (!isTikTokVideo()) return;
    if (document.getElementById('tiksave-fab')) return;

    const fab = document.createElement('div');
    fab.id = 'tiksave-fab';
    fab.innerHTML = `
      <div class="tsb-main">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </div>
      <div class="tsb-menu" id="tsb-menu">
        <button class="tsb-item" data-action="video">📹 Video HD</button>
        <button class="tsb-item" data-action="audio">🎵 Audio MP3</button>
        <button class="tsb-item" data-action="cover">🖼️ Cover</button>
      </div>
    `;

    const style = document.createElement('style');
    style.textContent = `
      #tiksave-fab {
        position: fixed;
        right: 80px;
        bottom: 180px;
        z-index: 99999;
        font-family: -apple-system, sans-serif;
      }
      .tsb-main {
        width: 42px; height: 42px;
        background: linear-gradient(135deg, #fe2c55, #ff6b6b);
        border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        cursor: pointer;
        box-shadow: 0 4px 16px rgba(254,44,85,0.5);
        transition: transform 0.2s;
      }
      .tsb-main:hover { transform: scale(1.1); }
      .tsb-menu {
        position: absolute; right: 0; bottom: 50px;
        background: #1a1a2e;
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 10px;
        padding: 6px;
        display: none;
        flex-direction: column;
        gap: 3px;
        min-width: 140px;
        box-shadow: 0 8px 24px rgba(0,0,0,0.5);
      }
      .tsb-menu.visible { display: flex; }
      .tsb-item {
        padding: 8px 12px;
        background: none; border: none;
        color: #e0e0ff; font-size: 12px;
        cursor: pointer; text-align: left;
        border-radius: 6px;
        transition: background 0.15s;
        white-space: nowrap;
      }
      .tsb-item:hover { background: rgba(254,44,85,0.15); color: #fe2c55; }
    `;
    document.head.appendChild(style);

    const menuEl = fab.querySelector('#tsb-menu');
    fab.querySelector('.tsb-main').addEventListener('click', (e) => {
      e.stopPropagation();
      menuEl.classList.toggle('visible');
    });

    document.addEventListener('click', () => menuEl.classList.remove('visible'));

    fab.querySelectorAll('.tsb-item').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        menuEl.classList.remove('visible');
        const action = btn.dataset.action;
        const url = location.href;

        btn.textContent = '⏳ Đang xử lý...';
        try {
          const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
          const resp = await fetch(apiUrl);
          const json = await resp.json();
          const d = json.data;
          if (!d) throw new Error('No data');

          let dlUrl = '';
          let fname = `tiksave_${d.id}`;
          if (action === 'video') { dlUrl = d.hdplay || d.play; fname += '.mp4'; }
          if (action === 'audio') { dlUrl = d.music_info?.play || d.music; fname += '.mp3'; }
          if (action === 'cover') { dlUrl = d.cover; fname += '.jpg'; }

          if (dlUrl) {
            chrome.runtime.sendMessage({ type: 'DOWNLOAD', options: { url: dlUrl, filename: `TikSave/${fname}` } });
            btn.textContent = '✅ Đang tải!';
          } else {
            btn.textContent = '❌ Không có URL';
          }
        } catch (err) {
          btn.textContent = '❌ Lỗi!';
        }
        setTimeout(() => {
          const labels = { video: '📹 Video HD', audio: '🎵 Audio MP3', cover: '🖼️ Cover' };
          btn.textContent = labels[action];
        }, 3000);
      });
    });

    document.body.appendChild(fab);
  }

  // Observe URL changes (SPA navigation)
  let lastUrl = location.href;
  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      const existing = document.getElementById('tiksave-fab');
      if (existing) existing.remove();
      setTimeout(injectFloatingButton, 1500);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  setTimeout(injectFloatingButton, 1500);
})();
