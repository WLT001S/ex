/* ══ QR Decoder v2
   Strategy:
   1. BarcodeDetector API (Chrome/Edge 88+ — fast, accurate)
   2. Canvas + adaptive threshold fallback (Opera, Firefox, etc.)
      — multiple preprocessing passes to handle dense/screenshot QR codes
══ */

const QRDecoder = {
  _detector: null,

  async _hasBarcodeDetector() {
    if (!('BarcodeDetector' in window)) return false;
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      return formats.includes('qr_code');
    } catch { return false; }
  },

  async _getDetector() {
    if (this._detector) return this._detector;
    this._detector = new BarcodeDetector({ formats: ['qr_code'] });
    return this._detector;
  },

  /* ── PUBLIC: scan from File ── */
  async scanFromFile(file, onResult, onError) {
    try {
      // Always try BarcodeDetector first
      if (await this._hasBarcodeDetector()) {
        try {
          const bitmap = await createImageBitmap(file);
          const detector = await this._getDetector();
          const results = await detector.detect(bitmap);
          bitmap.close();
          if (results?.length) { onResult(results[0].rawValue); return; }
        } catch { /* fall through */ }
      }
      // Fallback: canvas with multi-pass preprocessing
      const dataUrl = await this._fileToDataUrl(file);
      await this._scanWithCanvas(dataUrl, onResult, onError);
    } catch (e) {
      onError('Lỗi đọc ảnh: ' + e.message);
    }
  },

  /* ── PUBLIC: scan from screenshot dataURL ── */
  async scanFromDataUrl(dataUrl, onResult, onError) {
    try {
      if (await this._hasBarcodeDetector()) {
        try {
          const img = new Image();
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
          const bitmap = await createImageBitmap(img);
          const detector = await this._getDetector();
          const results = await detector.detect(bitmap);
          bitmap.close();
          if (results?.length) { onResult(results[0].rawValue); return; }
        } catch { /* fall through */ }
      }
      await this._scanWithCanvas(dataUrl, onResult, onError);
    } catch (e) {
      onError('Lỗi: ' + e.message);
    }
  },

  /* ── CANVAS MULTI-PASS DECODER ── */
  async _scanWithCanvas(dataUrl, onResult, onError) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });

    const W = img.width, H = img.height;

    // Crops as [x1, y1, x2, y2] absolute pixels
    // Cover many scenarios: full page, phone screenshot center, screen quadrants, halves
    const crops = [
      [0,       0,       W,       H      ],  // full image
      [0,       0,       W/2,     H      ],  // left half (QR on left of screen)
      [W/2,     0,       W,       H      ],  // right half
      [0,       H/2,     W/2,     H      ],  // bottom-left quadrant
      [0,       0,       W/2,     H/2    ],  // top-left quadrant
      [W*0.05,  H*0.35,  W*0.95,  H*0.90],  // lower-center (phone screenshot)
      [W*0.03,  H*0.4,   W*0.94,  H*0.95],  // tighter lower-center
      [W*0.1,   H*0.1,   W*0.9,   H*0.9 ],  // inner crop
    ];

    // Scales: must include 2.5 and 3 — required for dense/small QR codes
    const scales = [1, 2, 2.5, 3, 1.5];
    const thresholds = [128, 150, 180, 100, 200, 80];

    for (const [x1, y1, x2, y2] of crops) {
      const cw = Math.round(x2 - x1);
      const ch = Math.round(y2 - y1);
      if (cw < 60 || ch < 60) continue;

      for (const scale of scales) {
        for (const thresh of thresholds) {
          const result = this._decodeCanvas(img, Math.round(x1), Math.round(y1), cw, ch, thresh, scale);
          if (result) { onResult(result); return; }
        }
      }
    }

    onError('Không tìm thấy QR code. Hãy đảm bảo QR hiển thị rõ trên màn hình trước khi quét.');
  },

  _decodeCanvas(img, sx, sy, sw, sh, threshold, scale = 1) {
    try {
      const dw = Math.round(sw * scale);
      const dh = Math.round(sh * scale);
      if (dw < 10 || dh < 10) return null;

      const canvas = document.createElement('canvas');
      canvas.width = dw; canvas.height = dh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

      const imgData = ctx.getImageData(0, 0, dw, dh);
      const data = imgData.data;

      // Grayscale
      const gray = new Uint8Array(dw * dh);
      for (let i = 0; i < dw * dh; i++) {
        gray[i] = Math.round(0.299 * data[i*4] + 0.587 * data[i*4+1] + 0.114 * data[i*4+2]);
      }

      // Use Otsu auto-threshold when threshold===128 (auto mode)
      let t = threshold;
      if (threshold === 128) {
        // Otsu's method
        const hist = new Array(256).fill(0);
        for (const v of gray) hist[v]++;
        const N = gray.length;
        let sum = 0;
        for (let i = 0; i < 256; i++) sum += i * hist[i];
        let sumB = 0, wB = 0, max = 0;
        for (let i = 0; i < 256; i++) {
          wB += hist[i]; if (!wB) continue;
          const wF = N - wB; if (!wF) break;
          sumB += i * hist[i];
          const mB = sumB / wB, mF = (sum - sumB) / wF;
          const between = wB * wF * (mB - mF) ** 2;
          if (between > max) { max = between; t = i; }
        }
      }

      const binary = new Uint8Array(dw * dh);
      for (let i = 0; i < gray.length; i++) binary[i] = gray[i] <= t ? 1 : 0;

      return this._qrDecode(binary, dw, dh);
    } catch { return null; }
  },

  /* ══════════════════════════════════════════════
     QR Code Decoder — improved version
     Handles versions 1-40, byte/alphanumeric/numeric modes
  ══════════════════════════════════════════════ */
  _qrDecode(bin, w, h) {
    try {
      // Find finder patterns
      const finders = this._findFinderPatterns(bin, w, h);
      if (!finders || finders.length < 3) return null;

      // Get module size from finders
      const ms = Math.max(1, Math.round(finders.reduce((s,f) => s + f.ms, 0) / finders.length));

      // Estimate QR bounding box
      const xs = finders.map(f => f.x);
      const ys = finders.map(f => f.y);
      const minX = Math.max(0, Math.min(...xs) - ms * 4);
      const minY = Math.max(0, Math.min(...ys) - ms * 4);
      const maxX = Math.min(w - 1, Math.max(...xs) + ms * 4);
      const maxY = Math.min(h - 1, Math.max(...ys) + ms * 4);

      const dim = Math.round(Math.max(maxX - minX, maxY - minY) / ms);
      const version = Math.max(1, Math.min(40, Math.round((dim - 17) / 4)));
      const gridSize = 17 + version * 4;

      // Sample grid
      const grid = [];
      for (let row = 0; row < gridSize; row++) {
        grid.push([]);
        for (let col = 0; col < gridSize; col++) {
          const px = Math.round(minX + col * ms + ms * 0.5);
          const py = Math.round(minY + row * ms + ms * 0.5);
          grid[row].push((px >= 0 && px < w && py >= 0 && py < h) ? bin[py * w + px] : 0);
        }
      }

      // Try all 8 mask patterns
      for (let mask = 0; mask < 8; mask++) {
        const result = this._tryDecode(grid, gridSize, mask, version);
        if (result && result.length > 3) return result;
      }
      return null;
    } catch { return null; }
  },

  _findFinderPatterns(bin, w, h) {
    const patterns = [];

    for (let y = 0; y < h; y += 2) {
      const runs = [];
      let runColor = -1, runLen = 0;

      for (let x = 0; x <= w; x++) {
        const c = x < w ? bin[y * w + x] : -1;
        if (c === runColor) { runLen++; }
        else {
          if (runColor >= 0) runs.push({ c: runColor, n: runLen });
          runColor = c; runLen = 1;
        }
      }

      for (let i = 0; i + 4 < runs.length; i++) {
        const r = runs.slice(i, i + 5);
        if (r[0].c !== 1 || r[2].c !== 1 || r[4].c !== 1) continue;
        if (r[1].c !== 0 || r[3].c !== 0) continue;
        const u = r[0].n;
        if (u < 1) continue;
        const tol = Math.max(1, u * 0.7);
        if (Math.abs(r[1].n - u) > tol) continue;
        if (Math.abs(r[2].n - 3*u) > tol * 2.5) continue;
        if (Math.abs(r[3].n - u) > tol) continue;
        if (Math.abs(r[4].n - u) > tol) continue;

        let cx = 0;
        for (let j = 0; j < i; j++) cx += runs[j].n;
        cx += r[0].n + r[1].n + Math.round(r[2].n / 2);

        if (!patterns.some(p => Math.abs(p.x - cx) < u * 4 && Math.abs(p.y - y) < u * 4)) {
          patterns.push({ x: cx, y, ms: u });
        }
      }
    }

    return patterns.length >= 3 ? patterns : null;
  },

  _tryDecode(grid, size, maskPattern, version) {
    const isFunc = (r, c) =>
      (r < 9 && c < 9) || (r < 9 && c >= size - 8) || (r >= size - 8 && c < 9) ||
      r === 6 || c === 6 ||
      (r === 8 && (c <= 8 || c >= size - 8)) || (c === 8 && (r <= 8 || r >= size - 8));

    const maskFns = [
      (r,c) => (r+c)%2===0, (r,c) => r%2===0, (r,c) => c%3===0,
      (r,c) => (r+c)%3===0, (r,c) => (Math.floor(r/2)+Math.floor(c/3))%2===0,
      (r,c) => ((r*c)%2)+((r*c)%3)===0,
      (r,c) => (((r*c)%2)+((r*c)%3))%2===0,
      (r,c) => (((r+c)%2)+((r*c)%3))%2===0,
    ];
    const maskFn = maskFns[maskPattern];

    const bits = [];
    let up = true, col = size - 1;
    while (col >= 0) {
      if (col === 6) col--;
      for (let ro = 0; ro < size; ro++) {
        const row = up ? size - 1 - ro : ro;
        for (let co = 0; co <= 1; co++) {
          const c = col - co;
          if (c >= 0 && !isFunc(row, c)) {
            let bit = grid[row][c];
            if (maskFn(row, c)) bit ^= 1;
            bits.push(bit);
          }
        }
      }
      col -= 2; up = !up;
    }

    return this._decodeBits(bits, version);
  },

  _decodeBits(bits, version) {
    let pos = 0;
    const rb = (n) => { let v=0; for(let i=0;i<n;i++){if(pos>=bits.length)return 0; v=(v<<1)|bits[pos++];} return v; };
    const ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
    const result = [];
    let guard = 0;

    while (pos < bits.length - 4 && guard++ < 30) {
      const mode = rb(4);
      if (mode === 0) break;

      if (mode === 4) { // Byte
        const len = version < 10 ? rb(8) : rb(16);
        if (len <= 0 || len > 3000) break;
        const bytes = [];
        for (let i = 0; i < len; i++) bytes.push(rb(8));
        try { result.push(new TextDecoder('utf-8').decode(new Uint8Array(bytes))); }
        catch { result.push(bytes.map(b => String.fromCharCode(b)).join('')); }

      } else if (mode === 2) { // Alphanumeric
        const len = version < 10 ? rb(9) : rb(11);
        if (len <= 0 || len > 3000) break;
        let s = '';
        for (let i = 0; i < Math.floor(len/2); i++) { const v=rb(11); s+=ALPHA[Math.floor(v/45)]+ALPHA[v%45]; }
        if (len%2) s += ALPHA[rb(6)];
        result.push(s);

      } else if (mode === 1) { // Numeric
        const len = version < 10 ? rb(10) : rb(12);
        if (len <= 0 || len > 3000) break;
        let s = '';
        for (let i = 0; i < Math.floor(len/3); i++) s += rb(10).toString().padStart(3,'0');
        if (len%3===2) s += rb(7).toString().padStart(2,'0');
        else if (len%3===1) s += rb(4).toString();
        result.push(s);

      } else break;
    }

    const text = result.join('');
    return text.length > 0 ? text : null;
  },

  /* ── UTILS ── */
  _fileToDataUrl(file) {
    return new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onload = e => res(e.target.result);
      reader.onerror = () => rej(new Error('Cannot read file'));
      reader.readAsDataURL(file);
    });
  },

  /* ══ Google Authenticator Migration Parser ══ */
  parseGoogleAuthMigration(uri) {
    try {
      if (!uri.startsWith('otpauth-migration://')) return null;
      const url = new URL(uri);
      const data = url.searchParams.get('data');
      if (!data) return null;
      const bytes = Uint8Array.from(atob(data.replace(/ /g, '+').replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
      const accounts = [];
      let pos = 0;
      while (pos < bytes.length) {
        const tag = bytes[pos++];
        const fieldNum = tag >> 3, wireType = tag & 0x7;
        if (fieldNum === 1 && wireType === 2) {
          let len = 0, shift = 0;
          while (true) { const b = bytes[pos++]; len |= (b & 0x7F) << shift; if ((b & 0x80) === 0) break; shift += 7; }
          const acc = this._parseOtpParam(bytes, pos, pos + len);
          if (acc) accounts.push(acc);
          pos += len;
        } else {
          if (wireType === 0) { while (pos < bytes.length && (bytes[pos++] & 0x80)); }
          else if (wireType === 2) {
            let len = 0, shift = 0;
            while (true) { const b = bytes[pos++]; len |= (b & 0x7F) << shift; if (!(b & 0x80)) break; shift += 7; }
            pos += len;
          } else break;
        }
      }
      return accounts;
    } catch { return null; }
  },

  _parseOtpParam(bytes, start, end) {
    let pos = start, secretBytes = null, name = '', issuer = '';
    while (pos < end) {
      const tag = bytes[pos++];
      const fieldNum = tag >> 3, wireType = tag & 0x7;
      if (wireType === 2) {
        let len = 0, shift = 0;
        while (true) { const b = bytes[pos++]; len |= (b & 0x7F) << shift; if (!(b & 0x80)) break; shift += 7; }
        const val = bytes.slice(pos, pos + len); pos += len;
        if (fieldNum === 1) secretBytes = val;
        else if (fieldNum === 2) name = new TextDecoder().decode(val);
        else if (fieldNum === 3) issuer = new TextDecoder().decode(val);
      } else if (wireType === 0) { while (pos < end && (bytes[pos++] & 0x80)); }
      else break;
    }
    if (!secretBytes || !name) return null;
    return { name: name.trim(), issuer: issuer.trim(), secret: this._b32(secretBytes) };
  },

  _b32(bytes) {
    const C = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0, value = 0, out = '';
    for (const b of bytes) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += C[(value >>> (bits-5)) & 31]; bits -= 5; } }
    if (bits > 0) out += C[(value << (5-bits)) & 31];
    return out;
  }
};
