/* ══ Discord Cloud Sync — Firebase Firestore REST API ══
   Dùng chung FirebaseConfig (apiKey + projectId) với 2FA từ cloud.js.
   Lưu vào path riêng: discord_users/{userId}
   → KHÔNG BAO GIỜ đụng vào users/{userId} của 2FA
══ */

// FirebaseConfig được định nghĩa trong cloud.js (load trước file này)
const DiscordCloudSync = {
  baseUrl() {
    // Đọc config từ FirebaseConfig đã load (cloud.js phải load trước)
    if (typeof FirebaseConfig === 'undefined') {
      throw new Error('Firebase chưa được cấu hình. Kiểm tra cloud.js.');
    }
    return `https://firestore.googleapis.com/v1/projects/${FirebaseConfig.projectId}/databases/(default)/documents`;
  },

  _checkConfig() {
    if (typeof FirebaseConfig === 'undefined') {
      throw new Error('Chưa cấu hình Firebase. Mở file cloud.js và điền API Key + Project ID.');
    }
    if (!FirebaseConfig.apiKey || !FirebaseConfig.projectId) {
      throw new Error('Firebase config không hợp lệ.');
    }
  },

  // Backup lên discord_users/{userId} — KHÔNG đụng vào users/{userId} của 2FA
  async backup(userId, tokens, encryptionPin = null) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    let payload;
    let encrypted = false;

    if (encryptionPin) {
      // Dùng CryptoEngine từ crypto-engine.js (cùng extension)
      payload = await CryptoEngine.encrypt(tokens, encryptionPin);
      encrypted = true;
    } else {
      payload = JSON.stringify(tokens);
    }

    // ★ Path: discord_users/{userId} — khác hoàn toàn với users/{userId}
    const url = `${this.baseUrl()}/discord_users/${userId}?key=${FirebaseConfig.apiKey}`;

    const body = {
      fields: {
        data:      { stringValue: payload },
        encrypted: { booleanValue: encrypted },
        count:     { integerValue: tokens.length.toString() },
        updated:   { integerValue: Date.now().toString() },
        version:   { stringValue: '1.0' },
        source:    { stringValue: 'DevToolkit-Discord' }
      }
    };

    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Backup Discord thất bại');
    }
    return true;
  },

  // Restore từ discord_users/{userId}
  async restore(userId, decryptionPin = null) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    // ★ Path: discord_users/{userId}
    const url = `${this.baseUrl()}/discord_users/${userId}?key=${FirebaseConfig.apiKey}`;
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });

    if (res.status === 404) return { tokens: [], meta: null };
    if (!res.ok) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Restore Discord thất bại');
    }

    const doc = await res.json();
    const fields = doc.fields || {};
    const isEncrypted = fields.encrypted?.booleanValue || false;
    const rawData = fields.data?.stringValue || '[]';
    const count = parseInt(fields.count?.integerValue || '0');
    const updated = parseInt(fields.updated?.integerValue || '0');

    if (isEncrypted) {
      if (!decryptionPin) throw new Error('NEED_PIN');
      const tokens = await CryptoEngine.decrypt(rawData, decryptionPin);
      if (!tokens) throw new Error('Mật khẩu không đúng hoặc dữ liệu bị hỏng');
      return { tokens, meta: { count, updated, encrypted: true } };
    }

    return {
      tokens: JSON.parse(rawData),
      meta: { count, updated, encrypted: false }
    };
  },

  // Xóa dữ liệu Discord trên cloud (không ảnh hưởng 2FA)
  async delete(userId) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    const url = `${this.baseUrl()}/discord_users/${userId}?key=${FirebaseConfig.apiKey}`;
    const res = await fetch(url, { method: 'DELETE' });

    if (!res.ok && res.status !== 404) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Xóa Discord cloud thất bại');
    }
    return true;
  }
};
