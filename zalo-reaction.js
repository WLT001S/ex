// zalo-reaction.js — Content script (chạy trong isolated world)
// Nhiệm vụ: inject zalo-reaction-inject.js vào PAGE CONTEXT
// để có thể truy cập React fiber và window globals của Zalo

(function () {
	"use strict";

	// Kiểm tra đúng trang Zalo
	if (!location.hostname.includes("zalo.me")) return;

	// Tránh inject nhiều lần
	if (document.getElementById("__zalo-reaction-script")) return;

	const script = document.createElement("script");
	script.id = "__zalo-reaction-script";
	// chrome.runtime.getURL để lấy đường dẫn file trong extension
	script.src = chrome.runtime.getURL("zalo-reaction-inject.js");
	script.onload = () => script.remove(); // dọn dẹp sau khi load
	(document.head || document.documentElement).appendChild(script);
})();
