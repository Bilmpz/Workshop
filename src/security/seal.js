import { hmacSha256, toHex, utf8 } from "./sha256.js";

const KEY = utf8("route-eu/v1/seal");

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export const seal = (value) => toHex(hmacSha256(KEY, utf8(canonical(value))));

export const isSealed = (value, signature) =>
  typeof signature === "string" && signature.length === 64 && seal(value) === signature;
