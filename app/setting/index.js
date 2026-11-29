// Page Réglages (affichée dans l'app Zepp, sur le téléphone).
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

    return View({ style: { padding: "16px", background: C.bg } }, [
      View({ style: { fontSize: "22px", fontWeight: "bold", color: C.text, marginBottom: "4px" } }, [Text({}, ["Voix Agent"])]),
      View({ style: { fontSize: "12px", color: C.muted, marginBottom: "16px" } }, [
        Text({}, ["Les changements sont envoyés à la montre automatiquement."]),
      ]),

      card(
        [
          title("Pour parler, j'utilise…"),
          this.choice("trigger", [
            ["screen", "L'écran"],
            ["key", "Un bouton de la montre"],
          ]),
        ].concat(
          cfg.trigger === "key"
            ? [
                View({ style: { fontSize: "12px", color: C.muted, marginTop: "2px" } }, [
                  Text({}, ["Sur la montre, appuie une fois sur le bouton à utiliser : il est mémorisé. « Changer de bouton » en bas de l'écran pour recommencer."]),
                ]),
              ]
            : []
        )
      ),

      card([
        title("Comment ?"),
        this.choice("mode", [
          ["hold", "Je reste appuyé"],
          ["toggle", "1 appui démarre, 1 appui arrête"],
        ]),
      ]),

      card([
        title("Durée maximale", "En secondes, entre 3 et 120. Actuellement : " + cfg.maxSec + " s"),
        this.input("maxSec", "Secondes"),
      ]),

      card([
        title("Destination", "Webhook qui reçoit l'audio, le transcrit et répond (contrat v1)."),
        this.input("url", "URL du webhook"),
        View({ style: { height: "8px" } }, []),
        title("Authentification", "Optionnelle : en-tête HTTP ajouté à chaque envoi."),
        this.input("authName", "Nom (ex. Authorization)"),
        this.input("authValue", "Valeur (ex. Bearer xxx)"),
      ]),
    ]);
  },
});
