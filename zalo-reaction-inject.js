// zalo-reaction-inject.js
// Chạy trong PAGE CONTEXT (không phải isolated world)
// Được inject bởi zalo-reaction.js qua <script> tag

(function () {
	"use strict";

	if (window.__zaloReactionInjected) return;
	window.__zaloReactionInjected = true;

	const settings = { isRecently: false };

	const reactions = [
		{ type: 100, icon: "👏", name: "clap", class: "emoji-sizer emoji-outer", bgPos: "80% 12.5%" },
		{ type: 101, icon: "🎉", name: "huh", class: "emoji-sizer emoji-outer", bgPos: "74% 62.5%" },
		{ type: 102, icon: "🎨", name: "send_custom", class: "emoji-sizer emoji-outer", bgPos: "84% 82.5%" },
	];

	const RecentlyReaction = {
		add(reaction) {
			const emojiCustom = {
				type: simpleHash(reaction), icon: reaction, name: reaction,
				class: "emoji-sizer emoji-outer", bgPos: "0% 0%",
			};
			if (settings.isRecently) reactions[reactions.length - 1] = emojiCustom;
			else reactions.push(emojiCustom);
			settings.isRecently = true;
			try { localStorage.setItem("recentlyCustomReaction", JSON.stringify(emojiCustom)); } catch (e) { }
		},
		get() {
			try { const r = localStorage.getItem("recentlyCustomReaction"); return r ? JSON.parse(r) : null; } catch (e) { return null; }
		},
		load() {
			const r = this.get();
			if (r) { settings.isRecently = true; reactions.push(r); }
		}
	};

	function simpleHash(str) {
		let hash = 0;
		for (let i = 0; i < str.length; i++) { hash = (hash << 5) - hash + str.charCodeAt(i); hash |= 0; }
		return Math.abs(hash);
	}

	// KEY FIX: Truy cập React fiber trực tiếp trong page context
	function getReactFiber(el) {
		if (!el) return null;
		for (const k of Object.keys(el)) {
			if (k.startsWith("__reactFiber") || k.startsWith("__reactInternalInstance") || k.startsWith("__reactInternals")) return el[k];
		}
		for (const k of Object.keys(el)) {
			if (k.startsWith("__react")) return el[k];
		}
		return null;
	}

	function findSendReaction(fiber, depth = 0) {
		if (!fiber || depth > 40) return null;
		const props = fiber.memoizedProps || fiber.pendingProps || {};
		if (typeof props.sendReaction === "function") return props.sendReaction;
		if (fiber.stateNode && typeof fiber.stateNode.sendReaction === "function") return fiber.stateNode.sendReaction;
		return findSendReaction(fiber.return, depth + 1);
	}

	function sendReaction(wrapper, id, react) {
		let sent = false;

		// Method 1: fiber từ wrapper
		const fiber = getReactFiber(wrapper);
		if (fiber) {
			const fn = findSendReaction(fiber);
			if (fn) { try { fn({ rType: react.type, rIcon: react.icon }); sent = true; } catch (e) { } }
		}

		// Method 2: fiber từ msg-item
		if (!sent) {
			const msgItem = wrapper.closest(".msg-item, [class*='msg-item'], [class*='message-item']");
			if (msgItem) {
				const mf = getReactFiber(msgItem);
				if (mf) {
					const fn = findSendReaction(mf);
					if (fn) { try { fn({ rType: react.type, rIcon: react.icon }); sent = true; } catch (e) { } }
				}
			}
		}

		// Method 3: global store (window.S hoặc tên bundle khác)
		if (!sent) {
			for (const key of Object.keys(window).filter(k => k.length <= 3 && window[k]?.default?.reactionMsgInfo)) {
				try {
					const store = window[key].default;
					if (typeof store.sendReaction === "function") { store.sendReaction({ rType: react.type, rIcon: react.icon }); sent = true; break; }
				} catch (e) { }
			}
		}

		if (sent) {
			if (id) updateBtn(id, react);
			wrapper.classList.add("hide-elist");
			wrapper.classList.remove("show-elist");
		} else {
			console.warn("[ZaloReaction] Không tìm được sendReaction.");
		}
	}

	function updateBtn(id, react) {
		const span = document.querySelector(`#reaction-btn-${id} span`);
		if (!span) return;
		span.innerHTML = "";
		if (react.icon && react.icon.length > 2) {
			const d = document.createElement("div");
			d.className = "text-reaction";
			d.textContent = react.icon;
			span.appendChild(d);
		} else {
			const e = document.createElement("span");
			if (react.class) { e.className = react.class; e.style.cssText = `background: url("assets/emoji.1e7786c93c8a0c1773f165e2de2fd129.png?v=20180604") ${react.bgPos} / 5100% no-repeat; margin: -1px; position: relative; top: 2px`; }
			else { e.textContent = react.icon; e.style.fontSize = "20px"; }
			span.appendChild(e);
		}
	}

	function initReactions(retries = 0) {
		const storeKeys = Object.keys(window).filter(k => k.length <= 3 && window[k]?.default?.reactionMsgInfo);
		if (storeKeys.length > 0) {
			storeKeys.forEach(key => {
				const store = window[key].default;
				if (!store.reactionMsgInfo.some(r => r.rType >= 100)) {
					store.reactionMsgInfo = [...store.reactionMsgInfo, ...reactions.map(r => ({ rType: r.type, rIcon: r.icon, name: r.name }))];
				}
			});
		} else if (retries < 20) {
			setTimeout(() => initReactions(retries + 1), 1000);
		}
	}

	const emojiCategories = {
		"Smileys": ["😀","😃","😄","😁","😆","😅","😂","🤣","🥲","😊","😇","🙂","🙃","😉","😌","😍","🥰","😘","😗","😙","😚","😋","😛","😝","😜","🤪","🤨","🧐","🤓","😎","🥸","🤩","🥳","😏","😒","😞","😔","😟","😕","🙁","☹️","😣","😖","😫","😩","🥺","😢","😭","😤","😠","😡","🤬","🤯","😳","🥵","🥶","😱","😨","😰","😥"],
		"Gestures": ["👋","🤚","✋","🖖","👌","🤌","🤏","✌️","🤞","🤟","🤘","🤙","👈","👉","👆","🖕","👇","👍","👎","✊","👊","🤛","🤜","👏","🙌","👐","🤲","🤝","🙏"],
		"People": ["👶","👧","🧒","👦","👩","🧑","👨","👩‍🦱","👨‍🦱","👩‍🦰","👨‍🦰","👱‍♀️","👱","👱‍♂️","👩‍🦳","👨‍🦳","👩‍🦲","👨‍🦲","🧔"],
		"Animals": ["🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","🙈","🙉","🙊","🐒","🐔","🐧","🐦","🦆","🦅","🦉","🦇","🐺","🐴","🦄","🐝","🦋","🐌","🐞"],
		"Food": ["🍎","🍐","🍊","🍋","🍌","🍉","🍇","🍓","🫐","🍒","🍑","🥭","🍍","🥥","🥝","🍅","🍆","🥑","🥦","🥬","🥒","🌶","🌽","🥕","🥔","🍞","🧀","🥚","🍳","🥞","🥓","🍔","🍟","🍕","🌭","🥪","🌮","🌯","🥙"],
		"Activities": ["⚽️","🏀","🏈","⚾️","🎾","🏐","🏉","🎱","🏓","🏸","🏒","🥅","⛳️","🎣","🤿","🥊","🥋","🎽","🛹","🛷","⛸","🎿"],
		"Objects": ["⌚️","📱","💻","⌨️","🖥","🖱","💾","💿","📀","📷","📸","📹","🎥","📞","☎️","📺","📻","🎙","🎚","🎛","🧭","⏱","⏰"],
		"Symbols": ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖","💘","💝","☮️","✝️","☪️","🕉","☸️","✡️","🔯","☯️","🛐","⛎"]
	};

	const createEmojiPicker = () => {
		const picker = document.createElement("div");
		picker.id = "zr-emoji-picker";
		picker.style.cssText = `position:absolute;bottom:calc(100% + 10px);right:0;background:white;border-radius:12px;box-shadow:0 4px 16px rgba(0,0,0,0.2);padding:8px;z-index:10000;width:280px;max-height:350px;overflow:hidden;display:flex;flex-direction:column;`;

		const tabsContainer = document.createElement("div");
		tabsContainer.style.cssText = `display:flex;overflow-x:auto;padding-bottom:5px;margin-bottom:5px;border-bottom:1px solid #eee;gap:4px;scrollbar-width:none;height:36px;min-height:36px;align-items:center;`;
		tabsContainer.addEventListener('wheel', function (e) { this.scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false });

		const emojiContent = document.createElement("div");
		emojiContent.style.cssText = `overflow-y:auto;display:grid;grid-template-columns:repeat(8,1fr);gap:4px;padding-right:4px;max-height:240px;`;

		const categoryIcons = { "Smileys":"😀","Gestures":"👍","People":"👨","Animals":"🐱","Food":"🍔","Activities":"⚽️","Objects":"📱","Symbols":"❤️" };

		const renderCat = (cat) => {
			emojiContent.innerHTML = "";
			emojiCategories[cat].forEach(emoji => {
				const btn = document.createElement("button");
				btn.className = "zr-emoji-btn";
				btn.textContent = emoji;
				btn.style.cssText = `background:none;border:none;cursor:pointer;font-size:18px;padding:4px;border-radius:4px;`;
				btn.onmouseover = () => { btn.style.backgroundColor = "#f0f0f0"; btn.style.transform = "scale(1.1)"; };
				btn.onmouseout = () => { btn.style.backgroundColor = "transparent"; btn.style.transform = "scale(1)"; };
				emojiContent.appendChild(btn);
			});
		};

		Object.keys(emojiCategories).forEach((cat, idx) => {
			const tab = document.createElement("button");
			tab.className = "zr-cat-tab";
			tab.textContent = categoryIcons[cat] || cat[0];
			tab.title = cat;
			tab.style.cssText = `background:${idx===0?"#e3f2fd":"transparent"};border:none;border-radius:6px;padding:0;cursor:pointer;font-size:16px;min-width:28px;min-height:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;`;
			tab.addEventListener("click", () => {
				document.querySelectorAll(".zr-cat-tab").forEach(t => t.style.background = "transparent");
				tab.style.background = "#e3f2fd";
				renderCat(cat);
			});
			tabsContainer.appendChild(tab);
		});

		picker.appendChild(tabsContainer);
		picker.appendChild(emojiContent);
		setTimeout(() => { const first = picker.querySelector(".zr-cat-tab"); if (first) first.click(); }, 0);

		document.addEventListener("click", (e) => {
			if (picker.style.display === "flex" && !picker.contains(e.target) && e.target.id !== "zr-emoji-btn") {
				picker.style.display = "none";
			}
		});

		picker.style.display = "none";
		return picker;
	};

	const createTextInputPopup = () => {
		const overlay = document.createElement("div");
		overlay.style.cssText = `position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.4);z-index:9998;display:none;`;

		const popup = document.createElement("div");
		popup.style.cssText = `position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,0.25);padding:20px;z-index:9999;display:none;flex-direction:column;gap:15px;min-width:300px;font-family:'Segoe UI',Roboto,sans-serif;`;

		const title = document.createElement("div");
		title.textContent = "Tùy chỉnh reaction";
		title.style.cssText = "font-weight:bold;font-size:16px;color:#333;margin-bottom:5px;";

		const inputContainer = document.createElement("div");
		inputContainer.style.cssText = "position:relative;";

		const input = document.createElement("input");
		input.type = "text"; input.placeholder = "Nhập nội dung reaction..."; input.maxLength = 20;
		input.style.cssText = `padding:10px 12px;padding-right:40px;border:2px solid #e0e0e0;border-radius:8px;width:100%;box-sizing:border-box;font-size:14px;outline:none;`;
		input.addEventListener("focus", () => { input.style.borderColor = "#2196F3"; });
		input.addEventListener("blur", () => { input.style.borderColor = "#e0e0e0"; });

		const emojiBtn = document.createElement("button");
		emojiBtn.id = "zr-emoji-btn"; emojiBtn.textContent = "😊";
		emojiBtn.style.cssText = `position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;font-size:18px;cursor:pointer;padding:0;opacity:0.7;`;

		const emojiPicker = createEmojiPicker();

		emojiBtn.addEventListener("click", (e) => {
			e.preventDefault(); e.stopPropagation();
			emojiPicker.style.display = (emojiPicker.style.display === "flex") ? "none" : "flex";
		});
		emojiPicker.addEventListener("click", (e) => {
			if (e.target.classList.contains("zr-emoji-btn")) {
				input.value += e.target.textContent;
				charCounter.textContent = `${input.value.length}/20`;
				emojiPicker.style.display = "none";
				input.focus();
			}
		});

		const charCounter = document.createElement("div");
		charCounter.style.cssText = "position:absolute;right:10px;bottom:-18px;font-size:11px;color:#999;";
		charCounter.textContent = "0/20";
		input.addEventListener("input", () => { charCounter.textContent = `${input.value.length}/20`; });

		inputContainer.appendChild(input);
		inputContainer.appendChild(emojiBtn);
		inputContainer.appendChild(charCounter);
		inputContainer.appendChild(emojiPicker);

		const btnRow = document.createElement("div");
		btnRow.style.cssText = "display:flex;justify-content:flex-end;gap:12px;margin-top:10px;";

		const cancelBtn = document.createElement("button");
		cancelBtn.textContent = "Hủy";
		cancelBtn.style.cssText = `padding:8px 16px;border:none;border-radius:6px;background:#f5f5f5;color:#333;font-weight:500;cursor:pointer;`;
		cancelBtn.onclick = () => hide();

		const confirmBtn = document.createElement("button");
		confirmBtn.textContent = "Gửi";
		confirmBtn.style.cssText = `padding:8px 16px;border:none;border-radius:6px;background:#2196F3;color:white;font-weight:500;cursor:pointer;`;

		input.addEventListener("keydown", (e) => { if (e.key === "Enter") confirmBtn.click(); });
		btnRow.appendChild(cancelBtn); btnRow.appendChild(confirmBtn);
		popup.appendChild(title); popup.appendChild(inputContainer); popup.appendChild(btnRow);
		overlay.addEventListener("click", (e) => { if (e.target === overlay) hide(); });

		const hide = () => { popup.style.display = "none"; overlay.style.display = "none"; emojiPicker.style.display = "none"; };
		const show = () => { popup.style.display = "flex"; overlay.style.display = "block"; input.value = ""; charCounter.textContent = "0/20"; input.focus(); };

		document.body.appendChild(overlay);
		document.body.appendChild(popup);

		return { show, hide, input, confirmBtn };
	};

	const SELECTORS = ".reaction-emoji-list, [class*='reaction-emoji-list'], [class*='reactionEmojiList']";
	const addedLists = new WeakSet();

	function processReactionList(list) {
		if (addedLists.has(list)) return;
		addedLists.add(list);

		const wrapper = list.closest(".emoji-list-wrapper, [class*='emoji-list-wrapper'], [class*='emojiListWrapper']");
		if (!wrapper) return;

		const btn = wrapper.querySelector('[id^="reaction-btn-"]');
		const id = btn?.id.replace("reaction-btn-", "");

		list.style.animation = "zrPopIn 0.3s ease-out forwards";

		reactions.forEach((react, idx) => {
			const div = document.createElement("div");
			div.className = "reaction-emoji-icon" + (react.icon.length > 2 ? " reaction-emoji-text" : "");
			div.setAttribute("data-custom", "true");
			div.style.animationDelay = `${50 * (idx + 7)}ms`;
			if (react.name === "send_custom") div.title = "Gửi reaction tùy chỉnh";
			else if (react.icon.length > 2) div.title = react.icon;

			const span = document.createElement("span");
			span.innerText = react.icon;
			div.appendChild(span);
			list.appendChild(div);

			div.addEventListener("click", e => {
				e.preventDefault(); e.stopPropagation();

				if (react.name === "send_custom") {
					if (!window.__zrPopup) window.__zrPopup = createTextInputPopup();
					window.__zrPopup.show();
					window.__zrPopup.confirmBtn.onclick = () => {
						const customText = window.__zrPopup.input.value.trim();
						if (customText) {
							const cr = { ...react, icon: customText, type: simpleHash(customText) };
							RecentlyReaction.add(customText);
							sendReaction(wrapper, id, cr);
							window.__zrPopup.hide();
						}
					};
					return;
				}
				sendReaction(wrapper, id, react);
			});
		});
	}

	const observer = new MutationObserver(mutations => {
		for (const m of mutations) {
			if (m.type !== "childList" || !m.addedNodes.length) continue;
			for (const node of m.addedNodes) {
				if (node.nodeType !== 1) continue;
				if (node.matches?.(SELECTORS)) setTimeout(() => processReactionList(node), 50);
				const found = node.querySelectorAll?.(SELECTORS);
				if (found?.length) setTimeout(() => found.forEach(processReactionList), 50);
			}
		}
	});

	// Inject styles
	const style = document.createElement("style");
	style.textContent = `
		.reaction-emoji-list { display:flex !important; width:fit-content !important; gap:2px !important; border-radius:28px !important; background-color:white !important; box-shadow:0 2px 12px rgba(0,0,0,0.15) !important; }
		.reaction-emoji-icon { display:flex !important; align-items:center !important; justify-content:center !important; font-size:20px !important; border-radius:50% !important; cursor:pointer !important; background-color:rgba(240,240,240,0.5) !important; transition:transform 0.2s,background-color 0.2s !important; }
		.reaction-emoji-text { white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; max-width:3ch !important; }
		.reaction-emoji-icon:hover { transform:scale(1.1) !important; background-color:#e3f2fd !important; }
		.emoji-list-wrapper { padding:0.07rem !important; }
		[data-custom="true"] { position:relative; }
		[data-custom="true"]::after { content:''; position:absolute; bottom:-2px; right:-2px; width:6px; height:6px; background:#2196F3; border-radius:50%; }
		.text-reaction { background:#e3f2fd; border-radius:12px; padding:3px 10px; font-size:12px; font-weight:600; color:#1976d2; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; box-shadow:0 1px 3px rgba(0,0,0,0.1); }
		.msg-reaction-icon span { display:flex; align-items:center; justify-content:center; }
		@keyframes zrPopIn { 0%{transform:scale(0.8);opacity:0} 70%{transform:scale(1.05);opacity:1} 100%{transform:scale(1);opacity:1} }
		@keyframes zrFadeIn { from{opacity:0} to{opacity:1} }
	`;
	document.head.appendChild(style);

	observer.observe(document.body, { childList: true, subtree: true });
	RecentlyReaction.load();
	initReactions();
})();
