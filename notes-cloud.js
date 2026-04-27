/* ══ Notes Cloud Sync — Firebase Firestore REST API ══
   Lưu vào path riêng: notes_users/{userId}
   → KHÔNG BAO GIỜ đụng vào users/{userId} của 2FA
   → KHÔNG BAO GIỜ đụng vào discord_users/{userId} của Discord
   Độc lập hoàn toàn với cloud.js và discord-cloud.js
══ */

// Dùng chung FirebaseConfig từ cloud.js (phải load trước)
const NotesCloudSync = {
  baseUrl() {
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

  // ★ Backup lên notes_users/{userId} — TÁCH BIỆT với 2FA (users/) và Discord (discord_users/)
  async backup(userId, notes, encryptionPin = null) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    let payload;
    let encrypted = false;

    if (encryptionPin && typeof CryptoEngine !== 'undefined') {
      payload = await CryptoEngine.encrypt(notes, encryptionPin);
      encrypted = true;
    } else {
      payload = JSON.stringify(notes);
    }

    // ★ Path: notes_users/{userId} — khác với users/ và discord_users/
    const url = `${this.baseUrl()}/notes_users/${userId}?key=${FirebaseConfig.apiKey}`;

    const body = {
      fields: {
        data:      { stringValue: payload },
        encrypted: { booleanValue: encrypted },
        count:     { integerValue: notes.length.toString() },
        updated:   { integerValue: Date.now().toString() },
        version:   { stringValue: '1.0' },
        source:    { stringValue: 'DevToolkit-Notes' }
      }
    };

    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Backup thất bại');
    }
    return true;
  },

  async restore(userId, decryptionPin = null) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    // ★ Path: notes_users/{userId}
    const url = `${this.baseUrl()}/notes_users/${userId}?key=${FirebaseConfig.apiKey}`;
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });

    if (res.status === 404) return { notes: [], meta: null };
    if (!res.ok) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Restore thất bại');
    }

    const doc = await res.json();
    const fields = doc.fields || {};
    const isEncrypted = fields.encrypted?.booleanValue || false;
    const rawData = fields.data?.stringValue || '[]';
    const count = parseInt(fields.count?.integerValue || '0');
    const updated = parseInt(fields.updated?.integerValue || '0');

    if (isEncrypted) {
      if (!decryptionPin) throw new Error('NEED_PIN');
      if (typeof CryptoEngine === 'undefined') throw new Error('CryptoEngine không tìm thấy');
      const notes = await CryptoEngine.decrypt(rawData, decryptionPin);
      if (!notes) throw new Error('Mật khẩu không đúng hoặc dữ liệu bị hỏng');
      return { notes, meta: { count, updated, encrypted: true } };
    }
    return { notes: JSON.parse(rawData), meta: { count, updated, encrypted: false } };
  },

  async delete(userId) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');
    const url = `${this.baseUrl()}/notes_users/${userId}?key=${FirebaseConfig.apiKey}`;
    const res = await fetch(url, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
    if (!res.ok && res.status !== 404) {
      const e = await res.json();
      throw new Error(e.error?.message || 'Xóa thất bại');
    }
    return true;
  }
};
