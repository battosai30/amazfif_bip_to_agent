// Page Réglages (affichée dans l'app Zepp, sur le téléphone).
import { DEFAULTS, KEY_CHOICES, normalize } from "../shared/config";

const COLORS = {
  primary: "#fc6950",
  idle: "#e9e9e9",
  text: "#333333",
  muted: "#888888",
};

function label(text) {
  return View({ style: { marginTop: "18px", marginBottom: "6px", fontSize: "15px", fontWeight: "bold", color: COLORS.text } }, [
    Text({}, [text]),
  ]);
}

function hint(text) {
  return View({ style: { marginTop: "4px", fontSize: "12px", color: COLORS.muted } }, [Text({}, [text])]);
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

  // Rangée de boutons à choix unique.
  choice(key, options) {
    const current = this.getVal(key);
    return View(
      { style: { display: "flex", flexDirection: "row", flexWrap: "wrap" } },
      options.map(([value, text]) =>
        Button({
          label: text,
          style: {
            margin: "4px",
            fontSize: "13px",
            borderRadius: "20px",
            background: current === value ? COLORS.primary : COLORS.idle,
            color: current === value ? "white" : COLORS.text,
          },
          onClick: () => this.setVal(key, value),
        })
      )
    );
  },

  input(key, title) {
    return TextInput({
      label: title,
      value: this.state.props.settingsStorage.getItem(key) || "",
      maxLength: 500,
      subStyle: { color: COLORS.text, fontSize: "14px" },
      onChange: (val) => this.setVal(key, (val || "").trim()),
    });
  },

  build(props) {
    this.state.props = props;
    const cfg = normalize({
      trigger: this.getVal("trigger"),
      mode: this.getVal("mode"),
      key: this.getVal("key"),
      maxSec: this.getVal("maxSec"),
      url: this.getVal("url"),
    });

    const sections = [
      View({ style: { fontSize: "20px", fontWeight: "bold", color: COLORS.text } }, [Text({}, ["Voix Agent"])]),
      hint("Les réglages sont envoyés automatiquement à la montre."),

      label("Déclenchement"),
      this.choice("trigger", [
        ["screen", "Bouton à l'écran"],
        ["key", "Bouton physique"],
      ]),

      label("Mode"),
      this.choice("mode", [
        ["hold", "Rester appuyé"],
        ["toggle", "1 appui démarre / 1 appui arrête"],
      ]),
    ];

    if (cfg.trigger === "key") {
      sections.push(
        label("Bouton physique"),
        this.choice(
          "key",
          KEY_CHOICES.map((k) => [k, k])
        ),
        hint("Sur la montre, la ligne du bas affiche le nom de chaque bouton pressé : choisis celui qui convient.")
      );
    }

    sections.push(
      label("Durée maximale (secondes)"),
      this.input("maxSec", "Secondes"),
      hint("Entre 3 et 120 s. Valeur actuelle : " + cfg.maxSec + " s."),

      label("Destination (webhook)"),
      this.input("url", "URL du webhook"),
      hint("Reçoit un POST JSON (contrat v1, voir docs/ARCHITECTURE.md)."),

      label("Authentification (optionnelle)"),
      this.input("authName", "Nom de l'en-tête (ex. Authorization)"),
      this.input("authValue", "Valeur (ex. Bearer xxx)")
    );

    return View({ style: { padding: "12px 20px" } }, sections);
  },
});
