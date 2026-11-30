export const KEY_BACK = 1, KEY_UP = 2, KEY_DOWN = 3, KEY_SELECT = 4;
export const KEY_EVENT_CLICK = 10, KEY_EVENT_PRESS = 11, KEY_EVENT_RELEASE = 12, KEY_EVENT_LONG_PRESS = 13;
export function onKey(o) { globalThis.__onKey = o.callback; }
export function offKey() {}
