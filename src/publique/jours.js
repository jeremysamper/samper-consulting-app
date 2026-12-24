// ─────────────────────────────────────────────────────────────────────────────
// Les jours d'une réservation en ligne, en ISO et calculés en UTC : ils ne
// dépendent ni du fuseau ni de l'heure du visiteur. « Aujourd'hui » vient du
// serveur (heure de Zurich). Fonctions pures.
//
// `infos` : { aujourdhui, horizonJours, joursOuverts, joursFermes,
// datesOuvertes }, tel que le serveur le rend ; joursOuverts en numéros ISO
// (1 : lundi, 7 : dimanche). datesOuvertes : les dates ouvertes par exception
// (réservation d'une table), qui l'emportent ; absent pour le spa.
// ─────────────────────────────────────────────────────────────────────────────

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

const enUtc = (iso, n = 0) => {
  const [a, m, j] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j + n));
};
export const decaler = (iso, n) => enUtc(iso, n).toISOString().slice(0, 10);
export const quantieme = (iso) => enUtc(iso).getUTCDate();
// « mer. »
export const jourCourt = (iso) => `${JOURS[enUtc(iso).getUTCDay()].slice(0, 3).toLowerCase()}.`;
// « Mercredi 23 décembre »
export function jourLong(iso) {
  const d = enUtc(iso);
  const j = d.getUTCDate();
  return `${JOURS[d.getUTCDay()]} ${j === 1 ? '1er' : j} ${MOIS[d.getUTCMonth()]}`;
}

export const dernierJour = (infos) => decaler(infos.aujourdhui, infos.horizonJours || 60);

const estOuvert = (infos, iso) => (infos.datesOuvertes || []).includes(iso)
  || ((infos.joursOuverts || []).some((j) => j % 7 === enUtc(iso).getUTCDay()) && !(infos.joursFermes || []).includes(iso));

// Trois semaines au plus, chacun ouvert ou fermé. Pendant une fermeture plus
// longue, elles partent du jour de la réouverture.
export function joursProposes(infos) {
  if (!infos) return [];
  const semaines = (debut) => {
    const jours = [];
    for (let iso = debut; jours.length < 21 && iso <= dernierJour(infos); iso = decaler(iso, 1)) jours.push({ iso, ouvert: estOuvert(infos, iso) });
    return jours;
  };
  const jours = semaines(infos.aujourdhui);
  const reprise = premierJour(infos);
  return reprise && !jours.some((j) => j.ouvert) ? semaines(reprise) : jours;
}

// Le jour ouvert qui suit, jusqu'au dernier jour réservable ; null ensuite.
export function jourSuivant(infos, date) {
  const fin = dernierJour(infos);
  for (let iso = decaler(date, 1); iso <= fin; iso = decaler(iso, 1)) if (estOuvert(infos, iso)) return iso;
  return null;
}
// Le premier jour ouvert, aujourd'hui compris ; null quand tout est fermé.
export const premierJour = (infos) => jourSuivant(infos, decaler(infos.aujourdhui, -1));
