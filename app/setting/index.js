// Page Réglages (affichée dans l'app Zepp, sur le téléphone). Textes : setting/i18n/*.po
import { gettext } from "i18n";
import { DEFAULTS, NAME_MAX, SLOTS, agentKey, agentKeys, normalize } from "../shared/config";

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
    return v == null || v === "" ? DEFAULTS[key] || "" : String(v);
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

  input(key, label, maxLength) {
    return TextInput({
      label,
      value: this.state.props.settingsStorage.getItem(key) || "",
      maxLength: maxLength || 500,
      subStyle: { color: C.text, fontSize: "14px" },
      onChange: (val) => this.setVal(key, (val || "").trim()),
    });
  },

  // Un agent par carte ; une carte vide est toujours proposée tant qu'il reste de la place.
  agentCard(slot) {
    const filled = this.isFilled(slot);
    const parts = [
      title(this.getVal(agentKey(slot, "name")) || gettext("s_agent").replace("%s", slot), filled ? null : gettext("s_agent_empty")),
      this.input(agentKey(slot, "name"), gettext("s_agent_name"), NAME_MAX),
      this.input(agentKey(slot, "url"), gettext("s_url")),
      this.input(agentKey(slot, "authValue"), gettext("s_auth_value")),
      this.input(agentKey(slot, "authName"), gettext("s_auth_name")),
    ];
    if (filled) {
      parts.push(
        View({ style: { marginTop: "10px" } }, [
          Button({
            label: gettext("s_agent_remove"),
            style: { fontSize: "14px", borderRadius: "18px", background: C.chip, color: C.text },
            onClick: () => agentKeys(slot).forEach((k) => this.setVal(k, "")),
          }),
        ])
      );
    }
    return card(parts);
  },

  isFilled(slot) {
    return agentKeys(slot).some((k) => this.getVal(k) !== "");
  },

  build(props) {
    this.state.props = props;
    const cfg = normalize({
      trigger: this.getVal("trigger"),
      mode: this.getVal("mode"),
      maxSec: this.getVal("maxSec"),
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

      View({ style: { margin: "20px 0 10px" } }, [title(gettext("s_agents"), gettext("s_agents_hint"))]),
      ...SLOTS.filter((slot) => this.isFilled(slot)).map((slot) => this.agentCard(slot)),
      ...SLOTS.filter((slot) => !this.isFilled(slot)).slice(0, 1).map((slot) => this.agentCard(slot)),
    ]);
  },
});
