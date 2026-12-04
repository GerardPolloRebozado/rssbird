/**
 * Storage wrapper using browser.storage.local with localStorage fallback.
 */

const STORAGE_KEYS = {
  CONFIG: "rssbird_config",
  UI: "rssbird_ui",
};

const DEFAULT_CONFIG = {
  baseUrl: "",
  username: "",
  apiPassword: "",
  authToken: "",
};

const DEFAULT_UI = {
  theme: "system",
  sidebarWidth: 250,
  listWidth: 340,
  collapsedCategories: [],
};

function hasBrowserStorage() {
  return typeof globalThis.browser !== "undefined" && Boolean(globalThis.browser?.storage?.local);
}

async function readKey(key, fallback) {
  if (hasBrowserStorage()) {
    const result = await globalThis.browser.storage.local.get(key);
    return result[key] ? { ...fallback, ...result[key] } : { ...fallback };
  }
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

async function writeKey(key, value) {
  if (hasBrowserStorage()) {
    await globalThis.browser.storage.local.set({ [key]: value });
    return;
  }
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in fallback mode.
  }
}

export async function loadConfig() {
  return readKey(STORAGE_KEYS.CONFIG, DEFAULT_CONFIG);
}

export async function saveConfig(config) {
  const next = { ...DEFAULT_CONFIG, ...config };
  await writeKey(STORAGE_KEYS.CONFIG, next);
  return next;
}

export async function loadUiPrefs() {
  return readKey(STORAGE_KEYS.UI, DEFAULT_UI);
}

export async function saveUiPrefs(prefs) {
  const current = await loadUiPrefs();
  const next = { ...current, ...prefs };
  await writeKey(STORAGE_KEYS.UI, next);
  return next;
}
