// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « Carte interactive » (lot 4) : calculs purs sur les
// compteurs anonymes de carte_consultations (une ligne par carte, jour de
// Zurich, type, source et plat, avec son compte). Testés dans
// carteInteractive.test.mjs.
//
// Les chiffres sont indicatifs : un même client peut ouvrir la carte plusieurs
// fois, et rien ne permet de le reconnaître. L'écran le dit en une phrase.
// ─────────────────────────────────────────────────────────────────────────────

export const PERIODES_CARTE = [
  { id: '7', label: '7 jours', jours: 7, pas: 'jour' },
  { id: '30', label: '30 jours', jours: 30, pas: 'semaine' },
  { id: '90', label: '90 jours', jours: 90, pas: 'mois' },
];

export const PHRASE_INDICATIVE = 'Ces chiffres sont indicatifs : un même client peut ouvrir la carte plusieurs fois, et rien ne permet de le reconnaître.';

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOUR_MS = 86400000;

const versDate = (iso) => {
  const [a, m, j] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, j));
};
const versIso = (d) => d.toISOString().slice(0, 10);
const decaler = (iso, n) => versIso(new Date(versDate(iso).getTime() + n * JOUR_MS));
const jourMois = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

// Le lundi de la semaine d'un jour.
function lundi(iso) {
  const d = versDate(iso);
  return decaler(iso, -((d.getUTCDay() + 6) % 7));
}

// La période : les n derniers jours, aujourd'hui compris (jour de Zurich).
export function bornesCarte(periodeId, aujourdhui) {
  const p = PERIODES_CARTE.find((x) => x.id === periodeId) || PERIODES_CARTE[1];
  return { debut: decaler(aujourdhui, -(p.jours - 1)), fin: aujourdhui, pas: p.pas };
}

// Les tranches du graphique, de la plus ancienne à la plus récente : chaque
// jour, chaque semaine (depuis son lundi) ou chaque mois de la période.
export function tranchesCarte({ debut, fin, pas }) {
  const tranches = [];
  const vues = new Set();
  for (let j = debut; j <= fin; j = decaler(j, 1)) {
    let cle = j;
    let libelle = jourMois(j);
    if (pas === 'semaine') { cle = lundi(j); libelle = jourMois(cle < debut ? debut : cle); }
    if (pas === 'mois') { cle = j.slice(0, 7); libelle = MOIS_COURTS[Number(j.slice(5, 7)) - 1]; }
    if (vues.has(cle)) continue;
    vues.add(cle);
    tranches.push({ cle, libelle });
  }
  return tranches;
}

const cleDe = (jour, pas) => (pas === 'semaine' ? lundi(jour) : pas === 'mois' ? jour.slice(0, 7) : jour);

export function resumeCarte(lignes, { debut, fin, pas }) {
  const tranches = tranchesCarte({ debut, fin, pas }).map((t) => ({ ...t, ouvertures: 0 }));
  const parTranche = new Map(tranches.map((t) => [t.cle, t]));
  const plats = new Map();
  const cartes = new Map();
  let ouvertures = 0;
  let ouverturesTable = 0;
  let fiches = 0;
  (Array.isArray(lignes) ? lignes : []).forEach((l) => {
    const jour = String(l?.jour || '').slice(0, 10);
    const n = Math.max(0, Math.floor(Number(l?.compte) || 0));
    if (!n || jour < debut || jour > fin) return;
    const carte = cartes.get(l.carte_graphique_id) || { carteGraphiqueId: l.carte_graphique_id, ouvertures: 0, fiches: 0 };
    cartes.set(l.carte_graphique_id, carte);
    if (l.type === 'ouverture') {
      ouvertures += n;
      carte.ouvertures += n;
      if (l.source === 'table') ouverturesTable += n;
      const t = parTranche.get(cleDe(jour, pas));
      if (t) t.ouvertures += n;
    } else if (l.type === 'fiche' && l.plat_id) {
      fiches += n;
      carte.fiches += n;
      plats.set(l.plat_id, (plats.get(l.plat_id) || 0) + n);
    }
  });
  return {
    ouvertures,
    ouverturesTable,
    fiches,
    partTable: ouvertures ? ouverturesTable / ouvertures : null,
    tranches,
    plats: [...plats.entries()]
      .map(([platId, compte]) => ({ platId, compte }))
      .sort((a, b) => b.compte - a.compte || String(a.platId).localeCompare(String(b.platId))),
    cartes: [...cartes.values()].sort((a, b) => b.ouvertures - a.ouvertures || b.fiches - a.fiches),
  };
}

// Une part en pour cent entier, sans décimale trompeuse.
export const pourCent = (part) => (part == null ? '' : `${Math.round(part * 100)} %`);
