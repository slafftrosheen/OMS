import sha256 from 'crypto-js/sha256.js';

/** Works on the OMS private LAN over HTTP, where SubtleCrypto can be unavailable. */
export function cdrBytesDigest(bytes: Uint8Array) {
  const words = new Array<number>(Math.ceil(bytes.length / 4)).fill(0);
  for (let i = 0; i < bytes.length; i++) words[i >>> 2] |= bytes[i] << (24 - (i % 4) * 8);
  return sha256({ words, sigBytes: bytes.length }).toString();
}
