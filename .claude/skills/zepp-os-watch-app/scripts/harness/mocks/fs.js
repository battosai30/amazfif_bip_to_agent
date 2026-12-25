export const O_RDONLY = 0;
export const fsState = (globalThis.__fsState ||= { size: 9698 });
export function statSync() { return fsState.size ? { size: fsState.size } : undefined; }
export function openSync() { return 3; }
export function readSync({ buffer }) { const u = new Uint8Array(buffer); for (let i = 0; i < u.length; i++) u[i] = (i * 7) & 255; return u.length; }
export function closeSync() {}
export function rmSync() { (globalThis.__fsRemoved ||= []).push(Date.now()); }
