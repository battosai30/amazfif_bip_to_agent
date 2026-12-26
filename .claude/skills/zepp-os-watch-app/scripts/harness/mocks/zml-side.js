export const settingsLib = { getItem: (k) => globalThis.__settings.get(k), setItem: (k, v) => globalThis.__settings.set(k, v) };
export const BaseSideService = (o) => o;
