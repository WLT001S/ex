/* ══ Cloud Sync — Firebase Firestore REST API ══
   Điền API Key và Project ID của bạn vào đây.
══ */

const FirebaseConfig = {
  apiKey:    "AizaSyA3EP0ZMg2NgU2sh4QKk4zM82GCCALKIFY",      // ← thay bằng API Key Firebase của bạn
  projectId: "fass-8bdfe"   // ← thay bằng Project ID Firebase của bạn
};

const CloudSync = {
  baseUrl() {
    return `https://firestore.googleapis.com/v1/projects/${FirebaseConfig.projectId}/databases/(default)/documents`;
  },

  _checkConfig() {
    if (FirebaseConfig.apiKey === 'API_KEY_CUA_BAN' || !FirebaseConfig.apiKey ||
        FirebaseConfig.projectId === 'PROJECT_ID_CUA_BAN' || !FirebaseConfig.projectId) {
      throw new Error('Chưa cấu hình Firebase. Mở file cloud.js và điền API Key + Project ID.');
    }
  },

  async backup(userId, accounts, encryptionPin = null) {
    this._checkConfig();
    if (!userId) throw new Error('Vui lòng nhập User ID');

    let payload;
    let encrypted = false;
    if (encryptionPin) {
      payload = await CryptoEngine.encrypt(accounts, encryptionPin);
      encrypted = true;
    } else {
      payload = JSON.stringify(accounts);
    }

    const url = `${this.baseUrl()}/users/${userId}?key=${FirebaseConfig.apiKey}`;
    const body = {
      fields: {
        data:      { stringValue: payload },
        encrypted: { booleanValue: encrypted },
        count:     { integerValue: accounts.length.toString() },
        updated:   { integerValue: Date.now().toString() },
        version:   { stringValue: '3.0' }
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

    const url = `${this.baseUrl()}/users/${userId}?key=${FirebaseConfig.apiKey}`;
    const res = await fetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });

    if (res.status === 404) return { accounts: [], meta: null };
    if (!res.ok) { const e = await res.json(); throw new Error(e.error?.message || 'Restore thất bại'); }

    const doc = await res.json();
    const fields = doc.fields || {};
    const isEncrypted = fields.encrypted?.booleanValue || false;
    const rawData = fields.data?.stringValue || '[]';
    const count = parseInt(fields.count?.integerValue || '0');
    const updated = parseInt(fields.updated?.integerValue || '0');

    if (isEncrypted) {
      if (!decryptionPin) throw new Error('NEED_PIN');
      const accounts = await CryptoEngine.decrypt(rawData, decryptionPin);
      if (!accounts) throw new Error('Mật khẩu không đúng hoặc dữ liệu bị hỏng');
      return { accounts, meta: { count, updated, encrypted: true } };
    }
    return { accounts: JSON.parse(rawData), meta: { count, updated, encrypted: false } };
  }
};
