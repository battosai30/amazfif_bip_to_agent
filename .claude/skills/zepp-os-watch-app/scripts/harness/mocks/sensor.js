export const VIBRATOR_SCENE_SHORT_STRONG = 1, VIBRATOR_SCENE_NOTIFICATION = 2;
export const vib = (globalThis.__vib ||= []);
export class Vibrator { start(o) { vib.push(o && o.mode); } }
export class Time { getHours() { return 9; } getMinutes() { return 5; } onPerMinute(cb) { globalThis.__perMinute = cb; } offPerMinute() {} }
