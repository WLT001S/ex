// Service Worker cho extension

chrome.runtime.onInstalled.addListener(() => {
    console.log('Discord Token Manager installed');
    
    // Tạo context menu
    chrome.contextMenus.create({
        id: 'extractToken',
        title: 'Lấy Discord Token',
        contexts: ['page'],
        documentUrlPatterns: ['*://discord.com/*', '*://*.discord.com/*']
    });
});

// Xử lý context menu click
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'extractToken') {
        chrome.scripting.executeScript({
            target: { tabId: tab.id },
            function: () => {
                const token = localStorage.getItem('token');
                if (token) {
                    navigator.clipboard.writeText(token.replace(/"/g, ''));
                    alert('Token đã được copy vào clipboard!');
                } else {
                    alert('Không tìm thấy token. Hãy đăng nhập Discord trước!');
                }
            }
        });
    }
});

// Lắng nghe message từ content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'tokenRotated') {
        console.log('Token rotated:', message.data);
    }
});