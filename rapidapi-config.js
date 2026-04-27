// ============================================================
//  RapidAPI Config — Thay key tại đây hoặc qua Settings tab
// ============================================================
var RAPIDAPI_CONFIG = {
  key: "e0ec3cb0afmsh4b9d201d7e6f764p1ea45ajsna4cb281281e8",
  hosts: {
    instagram:    "instagram120.p.rapidapi.com",
    snap:         "snap-video3.p.rapidapi.com",
    ytStream:     "ytstream-download-youtube-videos.p.rapidapi.com"
  },
  // Danh sách API đang sử dụng từ RapidAPI (dùng hiển thị trong Settings)
  rapidapiLinks: [
    {
      name: "YTStream - Download YouTube Videos",
      url:  "https://rapidapi.com/ytjar/api/ytstream-download-youtube-videos",
      desc: "Video info, all qualities, download video/audio trực tiếp"
    },
    {
      name: "Instagram120",
      url:  "https://rapidapi.com/3205/api/instagram120",
      desc: "Download ảnh/video/reel/carousel Instagram - API mới"
    },
    {
      name: "Snap Video 3 (FB/YT/Threads)",
      url:  "https://rapidapi.com/search/snap-video3",
      desc: "Multi-platform fallback downloader"
    }
  ]
};

// Lưu/lấy key từ chrome.storage để persist sau khi reload extension
if (typeof chrome !== 'undefined' && chrome.storage) {
  chrome.storage.local.get('rapidApiKey', function(r) {
    if (r && r.rapidApiKey) RAPIDAPI_CONFIG.key = r.rapidApiKey;
  });
}
