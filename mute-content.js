// DevToolkit Pro — Mute Content Script
(function() {
  'use strict';

  const MUTE_KEY = 'utilityMutedSites'; // khớp với utility-mute.js

  chrome.storage.local.get(MUTE_KEY, function(data) {
    const mutedSites = data[MUTE_KEY] || [];
    if (!mutedSites.length) return;

    const hostname = window.location.hostname;
    const shouldMute = mutedSites.some(function(site) {
      return hostname === site || hostname.endsWith('.' + site);
    });
    if (!shouldMute) return;

    function muteAll() {
      document.querySelectorAll('video, audio').forEach(function(el) {
        if (!el.muted) {
          el.muted = true;
          try { el.volume = 0; } catch(e) {}
        }
        // Ngăn trang web tự unmute lại
        el.addEventListener('volumechange', function() {
          if (!this.muted) {
            this.muted = true;
            try { this.volume = 0; } catch(e) {}
          }
        }, true);
      });
    }

    function startObserver() {
      muteAll();
      var root = document.documentElement || document.body;
      if (!root) return;

      var obs = new MutationObserver(function(mutations) {
        var needsMute = false;
        mutations.forEach(function(m) {
          m.addedNodes.forEach(function(node) {
            if (node.nodeType !== 1) return;
            if (node.matches('video, audio') || node.querySelector('video, audio')) {
              needsMute = true;
            }
          });
        });
        if (needsMute) muteAll();
      });

      obs.observe(root, { childList: true, subtree: true });
    }

    // Đợi DOM ready (content script chạy ở document_start)
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserver);
    } else {
      startObserver();
    }

    // Safety net cho các trang SPA load media chậm (YouTube, Facebook...)
    setTimeout(muteAll, 1000);
    setTimeout(muteAll, 3000);
  });
})();
