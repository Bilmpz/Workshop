import { sha256, utf8 } from "./sha256.js";

function keystream(salt, length) {
  const stream = new Uint8Array(length);
  for (let block = 0; block * 32 < length; block++) {
    const digest = sha256(utf8(`route-eu/v1/${salt}/${block}`));
    stream.set(digest.subarray(0, Math.min(32, length - block * 32)), block * 32);
  }
  return stream;
}

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

const fromBase64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));

export function lock(text, salt) {
  const bytes = utf8(text);
  const stream = keystream(salt, bytes.length);
  return toBase64(bytes.map((byte, i) => byte ^ stream[i]));
}

export function unlock(encoded, salt) {
  const bytes = fromBase64(encoded);
  const stream = keystream(salt, bytes.length);
  return new TextDecoder().decode(bytes.map((byte, i) => byte ^ stream[i]));
}
