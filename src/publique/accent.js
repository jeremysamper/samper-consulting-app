// ─────────────────────────────────────────────────────────────────────────────
// Couleur du site du client (?accent=RRGGBB) sur une page publique.
//
// Le client choisit n'importe quelle couleur : le texte du bouton plein et le
// trait qui marque un choix restent lisibles quand même. Fonctions pures.
// ─────────────────────────────────────────────────────────────────────────────

const ENCRE = '#0f1518';
const BLANC = '#ffffff';
// Fonds où le trait d'un choix se pose (--zone, --selection, --bg).
// --ton-doux est entre les deux premiers.
const FONDS = { clair: ['#ffffff', '#dae1e6', '#e8ebee'], sombre: ['#212529', '#363d43', '#141619'] };

export const estCouleur = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ''));

export function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const [haut, bas] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (haut + 0.05) / (bas + 0.05);
}

// Les jetons à poser sur la page, ou rien sans couleur : la page garde les
// siens. `fonds` : ceux de la page, quand elle a sa propre palette.
export function accentDuSite(hex, sombre = false, fonds = FONDS[sombre ? 'sombre' : 'clair']) {
  if (!estCouleur(hex)) return undefined;
  return {
    '--accent': hex,
    '--on-accent': contraste(hex, BLANC) >= contraste(hex, ENCRE) ? BLANC : ENCRE,
    '--accent-encre': fonds.every((f) => contraste(hex, f) >= 3) ? hex : 'var(--text)',
  };
}
