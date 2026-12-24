// ─────────────────────────────────────────────────────────────────────────────
// La lecture d'une note, chargée à part. Ses motifs regardent en arrière, ce
// que Safari sait faire depuis iPadOS 16.4 : sur une tablette plus ancienne, le
// fichier ne s'ouvrirait pas et emporterait tout le module. L'écran marche
// alors sans la lecture, les cases se remplissent à la main.
// ─────────────────────────────────────────────────────────────────────────────

const SAIT_LIRE = (() => {
  try { return new RegExp('(?<!a)b').test('b'); } catch { return false; }
})();

// Une lecture chargée, ou null si l'appareil ne sait pas lire.
const chargees = {};
function charger(nom, importer) {
  if (!SAIT_LIRE) return Promise.resolve(null);
  chargees[nom] ||= importer().then((m) => m[nom]).catch(() => { chargees[nom] = null; return null; });
  return chargees[nom];
}

// La lecture d'une demande, et celle d'un changement à un groupe confirmé.
export const chargerLecture = () => charger('lireDemande', () => import('./lireDemande.js'));
export const chargerLectureChangement = () => charger('lireChangement', () => import('./lireChangement.js'));
