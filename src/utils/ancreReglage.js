import { mouvementReduit } from './mouvement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Repère d'un écran de réglage (data-reglage-ancre="<nom>", plusieurs noms
// séparés par une espace) : la page des réglages et Cartes & Recettes y amènent
// la personne qui vient d'une recherche ou d'une ligne précise (« Pourboires »,
// « QR des tables »). L'écran monté peut lire ses données avant de rendre le
// repère : on l'attend, avec un délai de garde, puis on le fait défiler en vue
// et on lui donne le focus (un lecteur d'écran lit alors l'endroit atteint).
//
// `ancres` : un nom ou une liste par ordre de préférence. Le premier présent
// l'emporte : « qr-tables » puis « publication » mène à la publication quand
// la carte n'est pas encore en ligne (les deux naissent dans le même rendu).
// Rend une fonction qui annule l'attente.
// ─────────────────────────────────────────────────────────────────────────────

const DELAI_MS = 5000;

function trouver(racine, noms) {
  for (const nom of noms) {
    const el = racine.querySelector(`[data-reglage-ancre~="${String(nom).replace(/["\\]/g, '')}"]`);
    if (el) return el;
  }
  return null;
}

// Un repère déjà entier à l'écran ne fait pas défiler : le titre et le fil
// restent en vue. Sinon il vient au centre, ou en haut s'il est plus grand
// que l'écran. La barre du haut de la coque couvre environ 80 px.
const MARGE_HAUT = 80;

function poser(el) {
  try {
    const r = el.getBoundingClientRect();
    const h = window.innerHeight || document.documentElement.clientHeight;
    if (r.top < MARGE_HAUT || r.bottom > h) {
      el.scrollIntoView({ block: r.height > h * 0.7 ? 'start' : 'center', behavior: mouvementReduit() ? 'auto' : 'smooth' });
    }
  } catch { /* navigateur ancien : pas de défilement doux */ }
  const focusable = el.matches('a[href], button, input, select, textarea, [tabindex]');
  if (!focusable) el.setAttribute('tabindex', '-1');
  try { el.focus({ preventScroll: true }); } catch { /* focus refusé : le défilement suffit */ }
}

export function allerAncre(racine, ancres, { delai = DELAI_MS } = {}) {
  const noms = (Array.isArray(ancres) ? ancres : [ancres]).filter(Boolean);
  if (!racine || !noms.length || typeof MutationObserver === 'undefined') return () => {};
  const tout = trouver(racine, noms);
  if (tout) { poser(tout); return () => {}; }
  let fini = false;
  const arreter = () => {
    if (fini) return;
    fini = true;
    observateur.disconnect();
    clearTimeout(garde);
  };
  const observateur = new MutationObserver(() => {
    const el = trouver(racine, noms);
    if (!el) return;
    arreter();
    poser(el);
  });
  observateur.observe(racine, { childList: true, subtree: true });
  const garde = setTimeout(arreter, delai);
  return arreter;
}
