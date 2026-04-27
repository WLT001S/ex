var COLORS = {
  social:  '#4f8ef7',
  auth:    '#7c6dfa',
  discord: '#5865f2',
  qr:      '#00d4aa',
  notes:   '#a78bfa',
  utility: '#ff6b6b'
};
var ORDER   = ['social', 'auth', 'discord', 'qr', 'notes', 'utility'];
var current = null;
var loaded  = {}; // track frame nào đã set src rồi

function go(app) {
  if (app === current) return;
  current = app;

  document.querySelectorAll('.nav-btn').forEach(function(b) {
    b.classList.toggle('active', b.dataset.app === app);
  });

  document.querySelectorAll('.app-frame').forEach(function(f) {
    var isActive = f.id === 'frame-' + app;
    f.classList.toggle('active', isActive);
    // Lazy load: dùng loaded{} thay vì check f.src
    // (f.src luôn truthy trong extension context dù chưa set)
    if (isActive && !loaded[f.id] && f.dataset.src) {
      f.src = f.dataset.src;
      loaded[f.id] = true;
    }
  });

  var ind = document.getElementById('nav-indicator');
  ind.style.left = (ORDER.indexOf(app) * (100 / ORDER.length)) + '%';
  ind.style.background = COLORS[app];

  try { chrome.storage.local.set({ dtkTab: app }); } catch(e) {}
}

document.addEventListener('DOMContentLoaded', function() {
  document.querySelectorAll('.nav-btn').forEach(function(b) {
    b.addEventListener('click', function() { go(b.dataset.app); });
  });

  try {
    chrome.storage.local.get('dtkTab', function(r) {
      var tab = (r && r.dtkTab && r.dtkTab !== 'tiktok') ? r.dtkTab : 'social';
      go(tab);
    });
  } catch(e) {
    go('social');
  }
});
