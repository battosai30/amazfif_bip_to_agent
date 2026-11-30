export const id = { RECORDER: "rec" };
export const codec = { OPUS: "opus" };
export const recLog = (globalThis.__recLog ||= []);
export function create() { return { setFormat(c, o) { recLog.push(["fmt", o.target_file]); }, start() { recLog.push(["start"]); }, stop() { recLog.push(["stop"]); } }; }
