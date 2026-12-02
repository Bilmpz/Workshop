import { createHash } from "node:crypto";

// Same scheme as route.unscramble() in the database.
function keystream(salt, length) {
  const blocks = [];
  for (let block = 0; block * 32 < length; block++) {
    blocks.push(createHash("sha256").update(`route-eu/v2/${salt}/${block}`, "utf8").digest());
  }
  return Buffer.concat(blocks).subarray(0, length);
}

export function scramble(text, salt) {
  const bytes = Buffer.from(text, "utf8");
  const stream = keystream(salt, bytes.length);
  return Buffer.from(bytes.map((byte, i) => byte ^ stream[i])).toString("base64");
}

export function unscramble(data, salt) {
  const bytes = Buffer.from(data, "base64");
  const stream = keystream(salt, bytes.length);
  return Buffer.from(bytes.map((byte, i) => byte ^ stream[i])).toString("utf8");
}

export const hintSalt = (levelId) => `hint/${levelId}`;
