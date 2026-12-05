/* Pure-JS SHA-256-CTR + HMAC-SHA256 Browser Decryptor for Encrypted HTML/CSS/JS Assets */
(async () => {
  // Compact pure-JS SHA-256 (works on every HTTP/HTTPS origin without requiring secure-context crypto.subtle)
  const K = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);

  function sha256(bytes) {
    const l = bytes.length;
    const bitLen = l * 8;
    const padLen = ((l + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(padLen);
    buf.set(bytes);
    buf[l] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 4, bitLen >>> 0, false);
    dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let i = 0; i < padLen; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4, false);
      for (let t = 16; t < 64; t++) {
        const s0 = ((w[t-15]>>>7)|(w[t-15]<<25)) ^ ((w[t-15]>>>18)|(w[t-15]<<14)) ^ (w[t-15]>>>3);
        const s1 = ((w[t-2]>>>17)|(w[t-2]<<15)) ^ ((w[t-2]>>>19)|(w[t-2]<<13)) ^ (w[t-2]>>>10);
        w[t] = (w[t-16] + s0 + w[t-7] + s1) >>> 0;
      }
      let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
      for (let t = 0; t < 64; t++) {
        const S1 = ((e>>>6)|(e<<26)) ^ ((e>>>11)|(e<<21)) ^ ((e>>>25)|(e<<7));
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
        const S0 = ((a>>>2)|(a<<30)) ^ ((a>>>13)|(a<<19)) ^ ((a>>>22)|(a<<10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h=g; g=f; f=e; e=(d+temp1)>>>0; d=c; c=b; b=a; a=(temp1+temp2)>>>0;
      }
      h0=(h0+a)>>>0; h1=(h1+b)>>>0; h2=(h2+c)>>>0; h3=(h3+d)>>>0;
      h4=(h4+e)>>>0; h5=(h5+f)>>>0; h6=(h6+g)>>>0; h7=(h7+h)>>>0;
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    [h0,h1,h2,h3,h4,h5,h6,h7].forEach((val, idx) => odv.setUint32(idx * 4, val, false));
    return out;
  }

  function hmacSha256(key, msg) {
    const k = key.length > 64 ? sha256(key) : key;
    const oPad = new Uint8Array(64).fill(0x5c);
    const iPad = new Uint8Array(64).fill(0x36);
    for (let i = 0; i < k.length; i++) { oPad[i] ^= k[i]; iPad[i] ^= k[i]; }
    const inner = new Uint8Array(64 + msg.length);
    inner.set(iPad); inner.set(msg, 64);
    const innerHash = sha256(inner);
    const outer = new Uint8Array(64 + 32);
    outer.set(oPad); outer.set(innerHash, 64);
    return sha256(outer);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function decryptEnvelope(env, key) {
    const iv = b64ToBytes(env.iv);
    const ct = b64ToBytes(env.ct);
    const tag = b64ToBytes(env.hmac);

    const macInput = new Uint8Array(iv.length + ct.length);
    macInput.set(iv); macInput.set(ct, iv.length);
    const calc = hmacSha256(key, macInput);
    let diff = 0;
    for (let i = 0; i < 32; i++) diff |= (calc[i] ^ tag[i]);
    if (diff !== 0) throw new Error('Encrypted asset integrity verification (HMAC) failed!');

    const plain = new Uint8Array(ct.length);
    let counter = 0, pos = 0;
    const seed = new Uint8Array(key.length + iv.length + 4);
    seed.set(key); seed.set(iv, key.length);
    const sdv = new DataView(seed.buffer);

    while (pos < ct.length) {
      sdv.setUint32(key.length + iv.length, counter, false);
      const block = sha256(seed);
      const take = Math.min(32, ct.length - pos);
      for (let i = 0; i < take; i++) plain[pos + i] = ct[pos + i] ^ block[i];
      pos += take;
      counter++;
    }
    return new TextDecoder('utf-8').decode(plain);
  }

  async function loadAndDecrypt(cacheBust) {
    const q = cacheBust ? `?bust=${cacheBust}` : `?t=${Date.now()}`;
    const manifest = await (await fetch(`/static/enc/manifest.json${q}`, { cache: 'no-store' })).json();
    const s1 = b64ToBytes(manifest.s1);
    const s2 = b64ToBytes(manifest.s2);
    const key = new Uint8Array(32);
    for (let i = 0; i < 32; i++) key[i] = s1[i] ^ s2[i];

    const vq = `?v=${encodeURIComponent(manifest.build_id || Date.now())}`;
    const [htmlEnv, cssEnv, jsEnv] = await Promise.all([
      fetch(`/static/enc/app.html.enc${vq}`, { cache: 'no-store' }).then(r => r.json()),
      fetch(`/static/enc/styles.css.enc${vq}`, { cache: 'no-store' }).then(r => r.json()),
      fetch(`/static/enc/app.bundle.js.enc${vq}`, { cache: 'no-store' }).then(r => r.json())
    ]);

    return {
      htmlText: decryptEnvelope(htmlEnv, key),
      cssText: decryptEnvelope(cssEnv, key),
      jsText: decryptEnvelope(jsEnv, key)
    };
  }

  try {
    let decrypted;
    try {
      decrypted = await loadAndDecrypt(null);
    } catch (_) {
      decrypted = await loadAndDecrypt(Date.now());
    }
    const { htmlText, cssText, jsText } = decrypted;

    const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
    document.title = parsed.title;

    // Preserve fonts from decrypted head
    parsed.head.querySelectorAll('link').forEach(lnk => {
      const el = document.createElement('link');
      for (const attr of lnk.attributes) el.setAttribute(attr.name, attr.value);
      document.head.appendChild(el);
    });

    const styleEl = document.createElement('style');
    styleEl.textContent = cssText;
    document.head.appendChild(styleEl);

    document.body.innerHTML = parsed.body.innerHTML;

    const scriptEl = document.createElement('script');
    scriptEl.textContent = jsText;
    document.body.appendChild(scriptEl);
    // Trigger DOMContentLoaded listeners inside dynamically mounted app
    document.dispatchEvent(new Event('DOMContentLoaded'));
  } catch (err) {
    document.body.innerHTML = `<div style="padding:32px;font-family:sans-serif;color:#f87171;background:#0f172a;min-height:100vh;">
      <h2>Decryption Bootstrap Failed</h2><p>${String(err.message || err)}</p>
    </div>`;
  }
})();
