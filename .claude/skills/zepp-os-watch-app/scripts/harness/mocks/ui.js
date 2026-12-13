const K = (names) => Object.fromEntries(names.map((n) => [n, "#" + n]));
export const widget = K(["TEXT", "IMG", "ARC", "FILL_RECT", "CIRCLE", "BUTTON", "IMG_ANIM"]);
export const prop = K(["VISIBLE", "TEXT", "MORE", "COLOR", "ANIM", "ANIM_STATUS", "ALPHA", "X", "Y", "W", "H"]);
export const align = K(["LEFT", "RIGHT", "CENTER_H", "TOP", "BOTTOM", "CENTER_V"]);
export const text_style = K(["WRAP", "ELLIPSIS", "NONE"]);
export const event = K(["CLICK_DOWN", "CLICK_UP", "MOVE_OUT", "MOVE_IN"]);
export const anim_status = K(["START", "STOP", "PAUSE", "RESUME"]);
export const widgets = (globalThis.__widgets ||= []);
let animId = 0;
export const anims = (globalThis.__anims ||= []);
export function setStatusBarVisible(v) { globalThis.__statusBar = v; }
export function createWidget(type, opts) {
  if (!type) throw new Error("createWidget: type undefined");
  for (const [k, v] of Object.entries(opts)) if (v === undefined) throw new Error("createWidget option undefined: " + k);
  if (type === widget.IMG_ANIM) {
    for (const k of ["anim_path", "anim_prefix", "anim_ext", "anim_fps", "anim_size", "repeat_count", "anim_status"])
      if (opts[k] === undefined) throw new Error("IMG_ANIM: paramètre manquant " + k);
  }
  const w = {
    type, props: { ...opts, VISIBLE: true, running: type === widget.IMG_ANIM && opts.anim_status === anim_status.START }, listeners: {},
    setProperty(p, v) {
      if (!p) throw new Error("setProperty: prop undefined");
      if (p === prop.MORE) { for (const [k, val] of Object.entries(v)) { if (val === undefined) throw new Error("MORE undefined " + k); this.props[k] = val; } return; }
      if (p === prop.ANIM) {
        for (const st of v.anim_steps) if (!st.anim_prop) throw new Error("anim_prop undefined");
        const id = ++animId; anims.push({ w: this, cfg: v, id }); return id;
      }
      if (p === prop.ANIM_STATUS) {
        if (this.type === widget.IMG_ANIM) {
          if (typeof v !== "string") throw new Error("IMG_ANIM: ANIM_STATUS attend une constante anim_status");
          this.props.running = v === anim_status.START;
        }
        return;
      }
      const name = p.slice(1); this.props[{ TEXT: "text", COLOR: "color" }[name] || name] = v;
    },
    addEventListener(e, fn) { if (!e) throw new Error("event undefined"); (this.listeners[e] ||= []).push(fn); },
    fire(e) { (this.listeners[e] || []).forEach((fn) => fn({})); },
  };
  widgets.push(w);
  return w;
}
