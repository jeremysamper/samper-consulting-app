// ─────────────────────────────────────────────────────────────────────────────
// Plats prêts d'un ticket, rangés pour la salle (02.12.2026). Fonctions pures,
// testées par alertesPretes.test.mjs ; aucune lecture ni écriture ici.
//
// Ce que la base pose et que ce fichier lit, ligne par ligne de caisse :
//   envoye_at   départ en cuisine (envoi du bon, ou réclamation de la suite)
//   reclame_at  la suite annoncée a été réclamée depuis la caisse
//   pret_at     la cuisine a coché le plat au KDS (déclencheur, jamais l'écran)
//   statut      'servi' quand la salle le confirme, geste facultatif
// La précision est la ligne : une ligne de quantité 3 n'a qu'une heure de
// prêt, celle du plat coché au KDS. Les quantités restent dans le détail.
//
// Règles :
//   - une ligne alerte quand la cuisine l'a cochée et que la salle ne l'a pas
//     confirmée servie, sur un ticket encore ouvert ;
//   - un ticket encaissé ou annulé n'a plus d'alerte : sa clôture les retire
//     toutes, et rien n'est écrit pour autant (aucune heure de service) ;
//   - rien ici ne confirme le service : ni ouvrir la table, ni lire un avis,
//     ni le temps qui passe ;
//   - rangement par la suite réclamée (rangerTourReclame, éteint par défaut,
//     allumé dans la démo seulement) : voir lignesRangees.
// ─────────────────────────────────────────────────────────────────────────────

const ms = (iso) => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
};
const suiteDe = (l) => {
  const s = Number(l?.suite);
  return Number.isInteger(s) && s >= 1 ? s : null;
};
const partie = (l) => (l?.statut === 'envoye' || l?.statut === 'servi') && ms(l.envoye_at) != null;

// Une ligne cochée au KDS que la salle n'a pas confirmée servie.
export function lignePrete(ligne) {
  return Boolean(ms(ligne?.pret_at)) && ligne.statut !== 'servi';
}

// Le ticket a-t-il encore des alertes possibles ? Un ticket sans statut (ligne
// d'essai, ancien appelant) compte pour ouvert : seul un statut de clôture les
// retire.
export const ticketOuvert = (ticket) => Boolean(ticket) && (ticket.statut == null || ticket.statut === 'ouvert');

// Rangement par la suite réclamée. Quand la salle réclame la suite N, les
// alertes du tour précédent de ce ticket (la plus haute suite partie sous N)
// se rangent, à trois conditions :
//   - toutes les lignes attendues de ce tour (parties avant la réclamation,
//     boissons à part : le bar ne les coche pas toujours) étaient prêtes ou
//     servies au moment de la réclamation ;
//   - la ligne rangée était elle-même prête avant la réclamation (un plat
//     coché après garde son alerte) ;
//   - le tour et ses lignes se lisent sans doute : une suite illisible, une
//     heure illisible ou un tour sans ligne attendue, et rien ne se range.
// Seul le tour juste avant la suite réclamée est concerné. Un tour mixte ou
// en partie prêt reste visible. Le rangement ne pose aucune heure de service :
// la ligne reste « envoyée », sans servi_at.
// `boissons` : ids des plats vendus depuis une carte de boissons.
// Rend l'ensemble des ids de lignes rangées.
export function lignesRangees(lignes, { boissons = null } = {}) {
  const liste = lignes || [];
  const ranges = new Set();
  if (liste.some((l) => suiteDe(l) == null)) return ranges;

  // Réclamations explicites : suite N et son heure (la première ligne réclamée).
  const reclamations = new Map();
  liste.forEach((l) => {
    const r = ms(l.reclame_at);
    if (r == null || !partie(l)) return;
    const s = suiteDe(l);
    if (!reclamations.has(s) || r < reclamations.get(s)) reclamations.set(s, r);
  });

  reclamations.forEach((heure, suite) => {
    const anterieures = liste.filter((l) => partie(l) && suiteDe(l) < suite && ms(l.envoye_at) <= heure);
    if (!anterieures.length) return;
    const tour = Math.max(...anterieures.map(suiteDe));
    const duTour = anterieures.filter((l) => suiteDe(l) === tour);
    const attendues = duTour.filter((l) => !boissons?.has(l.plat_id));
    if (!attendues.length) return;
    const pretAvant = (l) => { const p = ms(l.pret_at); return p != null && p <= heure; };
    if (!attendues.every((l) => l.statut === 'servi' || pretAvant(l))) return;
    duTour.forEach((l) => { if (pretAvant(l)) ranges.add(l.id); });
  });
  return ranges;
}

// Les alertes d'un ticket, groupées par tour (suite), le détail des quantités
// gardé par libellé. Rend :
//   { groupes: [{ suite, lignes, quantite, articles: [{ libelle, quantite }], depuis }],
//     lignes, quantite, rangees }
//   lignes / quantite : lignes en alerte et unités qu'elles portent ;
//   rangees : lignes prêtes que le rangement a retirées des alertes ;
//   depuis : heure ISO du plat le plus récemment coché du groupe.
export function alertesDuTicket(ticket, { rangerTourReclame = false, boissons = null } = {}) {
  const vide = { groupes: [], lignes: 0, quantite: 0, rangees: 0 };
  if (!ticketOuvert(ticket)) return vide;
  const lignes = ticket.lignes || [];
  const ranges = rangerTourReclame ? lignesRangees(lignes, { boissons }) : new Set();
  const pretes = lignes.filter(lignePrete);
  const actives = pretes.filter((l) => !ranges.has(l.id));

  const parSuite = new Map();
  actives.forEach((l) => {
    const s = suiteDe(l) ?? 0;
    if (!parSuite.has(s)) parSuite.set(s, []);
    parSuite.get(s).push(l);
  });
  const groupes = [...parSuite.entries()].sort((a, b) => a[0] - b[0]).map(([suite, ls]) => {
    const articles = new Map();
    ls.forEach((l) => {
      const cle = String(l.libelle || '');
      articles.set(cle, (articles.get(cle) || 0) + Number(l.quantite || 0));
    });
    const dernier = ls.reduce((m, l) => Math.max(m, ms(l.pret_at) ?? 0), 0);
    return {
      suite: suite || null,
      lignes: ls.map((l) => l.id),
      quantite: ls.reduce((s, l) => s + Number(l.quantite || 0), 0),
      articles: [...articles.entries()].map(([libelle, quantite]) => ({ libelle, quantite })),
      depuis: dernier ? new Date(dernier).toISOString() : null,
    };
  });
  return {
    groupes,
    lignes: actives.length,
    quantite: groupes.reduce((s, g) => s + g.quantite, 0),
    rangees: pretes.length - actives.length,
  };
}

// Une quantité lisible : 2, 0,5, 1,25 (virgule suisse).
export const quantiteLisible = (q) => String(Math.round(Number(q || 0) * 100) / 100).replace('.', ',');
