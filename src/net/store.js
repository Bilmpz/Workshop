import { isLive } from "../config.js";
import { openLiveStore } from "./live-store.js";
import { openLocalStore } from "./local-store.js";

const CONNECT_TIMEOUT_MS = 8000;

const timeout = (ms) =>
  new Promise((_, reject) => setTimeout(() => reject(new Error("intet svar efter 8 sekunder")), ms));

/** Opens the Supabase store when configured, otherwise the single-browser local store. */
export async function openStore(options) {
  if (!isLive()) return openLocalStore(options);
  return Promise.race([openLiveStore(options), timeout(CONNECT_TIMEOUT_MS)]);
}

export const storageNamespace = (store) => `route-eu.v1.${store.mode}`;
