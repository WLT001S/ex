// Theo dõi logout và tự động chuyển token
class DiscordLogoutWatcher {
    constructor() {
        this.init();
    }

    async init() {
        const settings = await chrome.storage.local.get(['autoRotate']);
        if (settings.autoRotate) {
            this.watchForLogout();
        }

        // Lắng nghe thay đổi cài đặt
        chrome.storage.onChanged.addListener((changes) => {
            if (changes.autoRotate) {
                if (changes.autoRotate.newValue) {
                    this.watchForLogout();
                } else {
                    this.stopWatching();
                }
            }
        });
    }

    watchForLogout() {
        // Theo dõi localStorage token
        this.tokenWatcher = setInterval(() => {
            const token = localStorage.getItem('token');
            if (!token || token === '""' || token === 'null') {
                this.handleLogout();
            }
        }, 1000);

        // Theo dõi URL thay đổi (redirect to login page)
        this.urlWatcher = setInterval(() => {
            if (window.location.href.includes('/login') || window.location.href.includes('/register')) {
                this.handleLogout();
            }
        }, 1000);
    }

    stopWatching() {
        if (this.tokenWatcher) {
            clearInterval(this.tokenWatcher);
            this.tokenWatcher = null;
        }
        if (this.urlWatcher) {
            clearInterval(this.urlWatcher);
            this.urlWatcher = null;
        }
    }

    async handleLogout() {
        console.log('Discord logout detected, rotating token...');
        
        try {
            const data = await chrome.storage.local.get(['tokens', 'currentTokenIndex', 'autoRotate']);
            
            if (!data.autoRotate || !data.tokens || data.tokens.length <= 1) {
                return;
            }

            // Chuyển sang token tiếp theo
            const nextIndex = (data.currentTokenIndex + 1) % data.tokens.length;
            const nextToken = data.tokens[nextIndex].token;

            // Cập nhật trạng thái
            data.tokens.forEach((t, i) => {
                t.isActive = (i === nextIndex);
            });

            await chrome.storage.local.set({
                currentTokenIndex: nextIndex,
                tokens: data.tokens
            });

            // Inject token mới
            localStorage.setItem('token', `"${nextToken}"`);
            
            // Reload trang sau 1 giây
            setTimeout(() => {
                location.reload();
            }, 1000);

            console.log(`Rotated to token ${nextIndex + 1}`);
            
        } catch (error) {
            console.error('Error rotating token:', error);
        }
    }
}

// Khởi tạo watcher
const logoutWatcher = new DiscordLogoutWatcher();

// Inject CSS cho UI đẹp hơn trên Discord
const style = document.createElement('style');
style.textContent = `
    /* Custom styles for Discord Token Manager */
    .discord-token-manager-indicator {
        position: fixed;
        top: 10px;
        right: 10px;
        background: linear-gradient(135deg, #5865F2, #3B49DF);
        color: white;
        padding: 8px 12px;
        border-radius: 20px;
        font-size: 12px;
        z-index: 9999;
        box-shadow: 0 4px 12px rgba(88, 101, 242, 0.3);
        animation: fadeInRight 0.5s ease;
    }

    @keyframes fadeInRight {
        from {
            opacity: 0;
            transform: translateX(100px);
        }
        to {
            opacity: 1;
            transform: translateX(0);
        }
    }
`;
document.head.appendChild(style);