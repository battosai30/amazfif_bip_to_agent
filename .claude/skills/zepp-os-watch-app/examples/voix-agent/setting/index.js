// Page Réglages (affichée dans l'app Zepp, sur le téléphone). Textes : setting/i18n/*.po
import { gettext } from "i18n";
import { DEFAULTS, normalize } from "../shared/config";

const C = {
  accent: "#fc6950",
  chip: "#f1f1f3",
  text: "#1c1c1e",
  muted: "#8e8e93",
  card: "#ffffff",
  bg: "#f6f6f8",
};

function title(text, sub) {
  const parts = [View({ style: { fontSize: "16px", fontWeight: "bold", color: C.text } }, [Text({}, [text])])];
  if (sub) parts.push(View({ style: { marginTop: "2px", fontSize: "12px", color: C.muted } }, [Text({}, [sub])]));
  return View({ style: { marginBottom: "6px" } }, parts);
}

function hint(text) {
  return View({ style: { fontSize: "12px", color: C.muted, marginTop: "2px" } }, [Text({}, [text])]);
}

function card(children) {
  return View(
    { style: { background: C.card, borderRadius: "14px", padding: "14px 14px 10px", marginBottom: "14px" } },
    children
  );
}

AppSettingsPage({
  state: { props: null },

  getVal(key) {
    const v = this.state.props.settingsStorage.getItem(key);
    return v == null || v === "" ? DEFAULTS[key] : String(v);
  },

  setVal(key, value) {
    this.state.props.settingsStorage.setItem(key, String(value));
  },

  // Choix unique présenté en « pastilles » ; la pastille active est colorée.
  choice(key, options) {
    const current = this.getVal(key);
    return View(
      { style: { display: "flex", flexDirection: "row", flexWrap: "wrap", marginTop: "4px" } },
      options.map(([value, text]) =>
        Button({
          label: (current === value ? "✓ " : "") + text,
          style: {
            margin: "0 8px 8px 0",
            fontSize: "14px",
            borderRadius: "18px",
            background: current === value ? C.accent : C.chip,
            color: current === value ? "white" : C.text,
          },
          onClick: () => this.setVal(key, value),
        })
      )
    );
  },

  input(key, label) {
    return TextInput({
      label,
      value: this.state.props.settingsStorage.getItem(key) || "",
      maxLength: 500,
      subStyle: { color: C.text, fontSize: "14px" },
      onChange: (val) => this.setVal(key, (val || "").trim()),
    });
  },

  build(props) {
    this.state.props = props;
    const cfg = normalize({
      trigger: this.getVal("trigger"),
      mode: this.getVal("mode"),
      maxSec: this.getVal("maxSec"),
      url: this.getVal("url"),
    });

    const triggerCard = [
      title(gettext("s_trigger")),
      this.choice("trigger", [
        ["screen", gettext("s_screen")],
        ["key", gettext("s_key")],
      ]),
    ];
    if (cfg.trigger === "key") {
      triggerCard.push(
        hint(gettext("s_key_hint")),
        View({ style: { marginTop: "10px" } }, [
          Button({
            label: gettext("s_relearn"),
            style: { fontSize: "14px", borderRadius: "18px", background: C.chip, color: C.text },
            // Valeur toujours différente -> la montre reçoit la demande à chaque appui.
            onClick: () => this.setVal("relearn", Date.now()),
          }),
        ]),
        hint(gettext("s_relearn_hint"))
      );
    }

    return View({ style: { padding: "16px", background: C.bg } }, [
      View({ style: { fontSize: "22px", fontWeight: "bold", color: C.text, marginBottom: "4px" } }, [Text({}, [gettext("s_title")])]),
      View({ style: { fontSize: "12px", color: C.muted, marginBottom: "16px" } }, [Text({}, [gettext("s_sync")])]),

      card(triggerCard),

      card([
        title(gettext("s_mode")),
        this.choice("mode", [
          ["hold", gettext("s_hold")],
          ["toggle", gettext("s_toggle")],
        ]),
      ]),

      card([
        title(gettext("s_max"), gettext("s_max_hint").replace("%s", cfg.maxSec)),
        this.input("maxSec", gettext("s_seconds")),
      ]),

      card([
        title(gettext("s_dest"), gettext("s_dest_hint")),
        this.input("url", gettext("s_url")),
        View({ style: { height: "8px" } }, []),
        title(gettext("s_auth"), gettext("s_auth_hint")),
        this.input("authName", gettext("s_auth_name")),
        this.input("authValue", gettext("s_auth_value")),
      ]),
    ]);
  },
});
