/* ══ TOTP Engine (RFC 6238) ══ */
class TOTP {
  static base32Decode(input) {
    const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    input = input.replace(/[\s=]/g, '').toUpperCase();
    let bits = 0, value = 0;
    const out = new Uint8Array(Math.floor(input.length * 5 / 8));
    let idx = 0;
    for (let i = 0; i < input.length; i++) {
      const v = CHARS.indexOf(input[i]);
      if (v === -1) throw new Error(`Invalid base32: '${input[i]}'`);
      value = (value << 5) | v;
      bits += 5;
      if (bits >= 8) { out[idx++] = (value >>> (bits - 8)) & 0xff; bits -= 8; }
    }
    return out;
  }

  static async hmacSha1(key, data) {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
  }

  static async generate(secret, ts = Date.now()) {
    const key = this.base32Decode(secret);
    const counter = Math.floor(ts / 30000);
    const buf = new ArrayBuffer(8);
    new DataView(buf).setUint32(4, counter, false);
    const hmac = await this.hmacSha1(key, new Uint8Array(buf));
    const off = hmac[hmac.length - 1] & 0x0f;
    const code = (((hmac[off] & 0x7f) << 24) | ((hmac[off+1] & 0xff) << 16) | ((hmac[off+2] & 0xff) << 8) | (hmac[off+3] & 0xff)) % 1000000;
    return code.toString().padStart(6, '0');
  }

  static timeRemaining(ts = Date.now()) {
    return 30 - Math.floor((ts / 1000) % 30);
  }

  static isValidSecret(s) {
    try {
      const c = s.replace(/\s/g, '').toUpperCase();
      if (c.length < 8) return false;
      this.base32Decode(c);
      return true;
    } catch { return false; }
  }

  static parseOtpAuth(uri) {
    try {
      const url = new URL(uri);
      if (url.protocol !== 'otpauth:') return null;
      const label = decodeURIComponent(url.pathname.slice(2));
      const p = new URLSearchParams(url.search);
      const secret = p.get('secret');
      const issuer = p.get('issuer') || '';
      const account = label.includes(':') ? label.split(':').slice(1).join(':') : label;
      if (!secret) return null;
      return { name: account.trim(), issuer: issuer.trim() || label.split(':')[0].trim(), secret: secret.toUpperCase().replace(/\s/g, '') };
    } catch { return null; }
  }
}
