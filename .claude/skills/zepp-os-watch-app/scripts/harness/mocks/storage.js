const m = (globalThis.__store ||= new Map());
export const localStorage = { setItem: (k, v) => m.set(k, v), getItem: (k, d) => (m.has(k) ? m.get(k) : d), _m: m };
