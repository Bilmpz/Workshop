function createStorage(getBackend) {
  return {
    get(key, fallback = null) {
      try {
        const value = getBackend().getItem(key);
        return value == null ? fallback : JSON.parse(value);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        getBackend().setItem(key, JSON.stringify(value));
      } catch {
        /* storage full or blocked */
      }
    },
    remove(key) {
      try {
        getBackend().removeItem(key);
      } catch {
        /* storage blocked */
      }
    },
  };
}

export const localStore = createStorage(() => window.localStorage);
export const sessionStore = createStorage(() => window.sessionStorage);
