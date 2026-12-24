// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 3 (D-5) : l'identité de la maison sur sa page.
//
// espaces_publics.identite (jsonb, nulle par défaut) : exactement quatre clés,
//   police : une paire du catalogue ci-dessous (^[a-z0-9-]{1,40}$), une clé
//            inconnue donne la paire par défaut ;
//   papier, encre, accent : couleurs « #rrggbb » en minuscules.
// La base tient la forme (carte_digitale_identite_valide) ; l'écran tient le
// contraste : l'encre sur le papier, et l'accent sur le papier, à 4,5:1 au
// moins.
//
// Polices auto-hébergées dans public/fonts/menu/ (licence OFL, woff2, latin
// avec U+202F), jamais un service de polices.
// Util pur, testé par identite.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────

export const CLES_IDENTITE = ['police', 'papier', 'encre', 'accent'];
const POLICE = /^[a-z0-9-]{1,40}$/;
const COULEUR = /^#[0-9a-f]{6}$/;
export const CONTRASTE_MIN = 4.5;

// Paires de polices de la page. `fichiers` : ce que la page déclare en
// @font-face ; `pile` : la pile de repli si la police n'est pas encore là.
export const PAIRES = {
  lora: {
    nom: 'Lora, carte classique',
    pile: "Georgia,'Times New Roman',serif",
    fichiers: [
      { fichier: 'Lora-latin-400.woff2', graisse: 400, style: 'normal' },
      { fichier: 'Lora-latin-400-italique.woff2', graisse: 400, style: 'italic' },
    ],
  },
};
export const PAIRE_DEFAUT = 'lora';

// Nom de famille d'une paire dans une feuille : le même pour la page et pour
// l'aperçu de l'éditeur, jamais celui d'une police de l'app.
export const familleCarte = (police) => `carte-${police}`;
export const CHEMIN_POLICES = '/fonts/menu/';

// La pile CSS d'une paire : sa famille auto-hébergée, puis le repli.
export const pileCarte = (police) => {
  const p = PAIRES[police] || PAIRES[PAIRE_DEFAUT];
  return `'${familleCarte(PAIRES[police] ? police : PAIRE_DEFAUT)}',${p.pile}`;
};

// Couleurs par défaut d'une maison qui n'a rien réglé (direction A, « carte de
// papier », choisie le 16.12.2026) : papier crème, encre presque noire,
// accent neutre, un brun gris lisible à 6,7 pour 1 sur le papier.
export const IDENTITE_DEFAUT = { police: PAIRE_DEFAUT, papier: '#f6f1e6', encre: '#25291f', accent: '#5c5346' };

export const couleurValide = (v) => typeof v === 'string' && COULEUR.test(v);

// Forme exacte, comme la contrainte de la base.
export function identiteValide(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const cles = Object.keys(v);
  if (cles.length !== CLES_IDENTITE.length || !CLES_IDENTITE.every((k) => cles.includes(k))) return false;
  return typeof v.police === 'string' && POLICE.test(v.police) && couleurValide(v.papier) && couleurValide(v.encre) && couleurValide(v.accent);
}

// L'identité à appliquer : celle de la maison si sa forme est bonne, sinon
// celle par défaut ; une paire inconnue devient la paire par défaut.
export function identiteAppliquee(v) {
  const base = identiteValide(v) ? v : IDENTITE_DEFAUT;
  return { ...base, police: PAIRES[base.police] ? base.police : PAIRE_DEFAUT };
}

// Ce que la fenêtre propose à l'ouverture : l'identité posée, sinon celle par
// défaut avec la couleur de la maison (etablissements.couleur) pour accent,
// quand elle se lit sur le papier. Une maison retrouve sa couleur d'un geste.
export function identiteDeDepart(identite, couleurMaison) {
  if (identiteValide(identite)) return identiteAppliquee(identite);
  const c = couleurNormalisee(couleurMaison);
  const accent = c && contraste(c, IDENTITE_DEFAUT.papier) >= CONTRASTE_MIN ? c : IDENTITE_DEFAUT.accent;
  return { ...IDENTITE_DEFAUT, accent };
}

// Saisie d'une couleur ramenée à « #rrggbb », ou null.
export function couleurNormalisee(saisie) {
  const t = String(saisie || '').trim().toLowerCase();
  if (COULEUR.test(t)) return t;
  const court = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(t);
  if (court) return `#${court[1]}${court[1]}${court[2]}${court[2]}${court[3]}${court[3]}`;
  const long = /^#?([0-9a-f]{6})$/.exec(t);
  return long ? `#${long[1]}` : null;
}

// Luminance relative et rapport de contraste (WCAG 2.x).
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const canal = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}
export function contraste(a, b) {
  if (!couleurValide(a) || !couleurValide(b)) return 0;
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// Ce qui empêche d'enregistrer une identité, en phrases. Vide : elle passe.
export function refusIdentite(v) {
  const refus = [];
  if (!identiteValide(v)) return ['Choisissez une police et trois couleurs au format #rrggbb.'];
  if (!PAIRES[v.police]) refus.push("Cette police n’est pas au catalogue.");
  if (contraste(v.encre, v.papier) < CONTRASTE_MIN) refus.push("Pour l’impression, choisissez une encre offrant un contraste d’au moins 4,5 pour 1.");
  if (contraste(v.accent, v.papier) < CONTRASTE_MIN) refus.push("Sur papier, gardez un contraste d’au moins 4,5 pour 1 pour la couleur d’accent.");
  return refus;
}

// Contraste écrit pour l'écran : « 12,3 pour 1 ».
export const contrasteTexte = (r) => `${(Math.round(r * 10) / 10).toFixed(1).replace('.', ',')} pour 1`;
