// ─────────────────────────────────────────────────────────────────────────────
// Caisse v5 : qui est à la table. Fonctions pures, partagées par la feuille
// d'ouverture, le bandeau du ticket, le plan des tables et la liste des
// réservations sans ticket. Aucune écriture ici : les réservations ne
// s'écrivent que par les RPC caisse_ouvrir_ticket et caisse_corriger_reservation.
//
// Une réservation, telle que lue par caisseService.listReservations :
//   { id, nom, nb_couverts, heure_arrivee, date_service, statut, origine,
//     client_id, groupe_evenement_id, notes_libres, reservation_tables: [{ table_id }],
//     reservation_tags: [{ type_tag, valeur }], resa_clients: { allergies } }
// ─────────────────────────────────────────────────────────────────────────────

import {
  LIBELLES_TAGS, idsDeTagAllergene, labelAllergene, libelleTagAllergene, sortAllergenes, splitAllergenesText,
} from '../../utils/allergenes.js';

export const COUVERTS_RAPIDES = [1, 2, 3, 4, 5, 6, 7, 8];
export const COUVERTS_MAX = 99;

export const heureCourte = (h) => String(h || '').slice(0, 5);

// « 19:30 » -> 1170. NaN si l'heure est illisible.
export function minutesDe(heure) {
  const [h, m] = String(heure || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
}

// ── Lire ce que la table signale ──
// Un texte écrit par l'équipe ou par le client se lit au pied de la lettre :
// « Sans gluten » demande un repas sans gluten, alors que sur la facture d'un
// fournisseur il veut dire « n'en contient pas ». Un texte ne se tait que s'il
// dit en entier qu'il n'y a rien à signaler. Dans le doute, il s'affiche.
const plier = (texte) => String(texte ?? '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/’/g, "'")
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[\s_]+/g, ' ').trim();

const MOTS_NEGATION = new Set(['aucun', 'aucune', 'non', 'rien', 'pas', 'sans', 'ras', 'neant', 'nc', 'na', 'no', 'none']);
const MOTS_NEUTRES = new Set([
  'd', 'de', 'l', 'la', 'a', 'au', 'et', 'ni', 'ou', 'n', 'y', 'il', 'est',
  'allergie', 'allergies', 'allergene', 'allergenes', 'allergique', 'allergiques', 'intolerance', 'intolerances',
  'regime', 'regimes', 'restriction', 'restrictions', 'alimentaire', 'alimentaires', 'particulier', 'particuliere', 'particulieres',
  'connu', 'connue', 'connues', 'signalee', 'signalees', 'signaler', 'declarer',
]);

export function rienASignaler(texte) {
  const t = plier(texte).replace(/\bn\/a\b/g, 'na').replace(/\br\. ?a\. ?s\b/g, 'ras');
  if (/^[-\u2013\u2014/.,0\s]*$/.test(t)) return true;
  // Un signe inconnu (autre écriture, point d'interrogation) se lit, il ne se devine pas.
  if (/[^a-z0-9\s'.,;:!()/-]/.test(t)) return false;
  const mots = t.split(/[^a-z0-9]+/).filter(Boolean);
  return mots.some((m) => MOTS_NEGATION.has(m)) && mots.every((m) => MOTS_NEGATION.has(m) || MOTS_NEUTRES.has(m));
}

const REGIME = /^(\d+ |tres |strictement |regime )*(vegetarien(ne)?s?|vegane?s?|vegetalien(ne)?s?|halal|casher|kasher|cacher|sans porc)$/;
const morceaux = (texte) => String(texte || '').split(/[,;\n]+/).map((m) => m.trim()).filter(Boolean);

// Un texte est une allergie, un régime quand il ne dit que cela, ou rien.
function classer(texte) {
  const brut = String(texte || '').trim();
  if (!brut || rienASignaler(brut)) return {};
  const utiles = morceaux(brut).filter((m) => !rienASignaler(m));
  if (!utiles.length) return {};
  if (utiles.every((m) => REGIME.test(plier(m)))) return { regime: utiles.join(', ') };
  return { allergie: brut };
}

// L'allergie écrite dans la note de la réservation, à partir du mot qui
// l'annonce. Un groupe y recopie ses précisions en dernier (« Allergies : 1
// personne kiwi »), une réservation en ligne commence par la ligne des
// allergènes cochés, l'équipe écrit une phrase libre. '' sans allergie.
const PARLE_ALLERGIE = /allerg|intoleran|anaphyla|epipen|coeliaque|celiaque/;
const ANNONCE = /^.*?allerg[^:]*:\s*(.+)$/i;
const OUI = /^(oui|yes|si|ja)[.!]?$/;

function allergieDeLaLigne(ligne) {
  if (!PARLE_ALLERGIE.test(plier(ligne))) return '';
  const annonce = ligne.match(ANNONCE);
  if (annonce) {
    if (OUI.test(plier(annonce[1]))) return ligne.trim();
    return rienASignaler(annonce[1]) ? '' : annonce[1].trim();
  }
  const phrases = (ligne.match(/[^.!?]+[.!?]*/g) || []).map((p) => p.trim()).filter((p) => p && !rienASignaler(p));
  const debut = phrases.findIndex((p) => PARLE_ALLERGIE.test(plier(p)));
  return debut < 0 ? '' : phrases.slice(debut).join(' ');
}

export function allergieDeLaNote(resa) {
  const note = String(resa?.notes_libres || '').replace(/\r/g, '').replace(/:[ \t]*\n\s*/g, ': ').trim();
  if (!note) return '';
  const groupe = resa.groupe_evenement_id ? note.indexOf('Allergies : ') : -1;
  if (groupe >= 0) {
    const precisions = morceaux(note.slice(groupe + 'Allergies : '.length)).join(', ');
    return rienASignaler(precisions) ? '' : precisions;
  }
  const lignes = note.split('\n');
  // En ligne, chaque ligne a son sujet : la formule choisie n'est pas une allergie.
  if (resa.origine === 'en_ligne') return lignes.map(allergieDeLaLigne).filter(Boolean).join(', ');
  const debut = lignes.findIndex((l) => allergieDeLaLigne(l));
  if (debut < 0) return '';
  const suite = lignes.slice(debut + 1);
  const vide = suite.findIndex((l) => !l.trim());
  return [allergieDeLaLigne(lignes[debut]), ...(vide < 0 ? suite : suite.slice(0, vide))].map((l) => l.trim()).join(', ');
}

// Ce que la salle doit savoir avant de prendre la commande : les allergies de
// la table, puis ses régimes. La même lecture que le passe.
export function allergiesDe(resa) {
  const { allergies, regimes } = signalementsDe({ reservations: resa });
  return [...allergies, ...regimes];
}

// Les allergies d'un ticket à part de ses régimes. ticket : { reservations,
// resa_clients }, tel que lu par listSignalementsTickets. Dans l'ordre : la
// fiche client (de la réservation ou du ticket), les étiquettes, la note. Une
// étiquette ne se tait que si la fiche dit exactement la même chose :
// « Crevettes » n'est pas « crustacés », et une répétition ne coûte rien.
export function signalementsDe(ticket) {
  const resa = ticket?.reservations || null;
  const allergies = [];
  const regimes = [];
  const dits = new Set();
  const dire = (liste, texte) => {
    const t = String(texte || '').trim();
    if (!t || dits.has(plier(t))) return;
    liste.push(t);
    [t, ...morceaux(t)].forEach((m) => dits.add(plier(m)));
  };
  const lire = (texte) => {
    const { allergie, regime } = classer(texte);
    dire(allergies, allergie);
    dire(regimes, regime);
  };
  const tags = (type) => (resa?.reservation_tags || []).filter((t) => t.type_tag === type).map((t) => String(t.valeur || ''));

  lire(resa?.resa_clients?.allergies);
  lire(ticket?.resa_clients?.allergies);
  tags('allergene').filter((v) => !dits.has(plier(v))).forEach((v) => { dire(allergies, libelleTagAllergene(v)); dits.add(plier(v)); });
  tags('regime').forEach((v) => dire(regimes, LIBELLES_TAGS[v.trim().toLowerCase()] || v));
  lire(morceaux(allergieDeLaNote(resa)).filter((m) => !dits.has(plier(m))).join(', '));
  return { allergies, regimes };
}

// Deux tickets d'une même table réunis en un seul : le ticket gardé reprend la
// réservation de l'autre quand il n'a pas de client à lui, sinon ses allergies
// se perdraient. perte : l'autre client ne peut pas suivre.
const porteUnClient = (t) => (t?.qui ? t.qui !== 'passage' : Boolean(t?.reservation_id || t?.client_id));
export function clientApresReunion(garde, autre) {
  if (!porteUnClient(autre) || (autre.reservation_id && autre.reservation_id === garde?.reservation_id)) return { rattacher: null, perte: false };
  if (porteUnClient(garde) || !autre.reservation_id) return { rattacher: null, perte: true };
  return { rattacher: autre.reservation_id, perte: false };
}

// Les allergènes que nomme un texte de la table. La négation tombe d'abord :
// « sans arachides » en demande l'absence, donc la signale.
const allergenesDuTexte = (texte) => splitAllergenesText(String(classer(texte).allergie || '')
  .replace(/\bpas\s+d['’]\s*/gi, ' ')
  .replace(/(^|[^\p{L}])(sans|hors|z[ée]ro|aucune?|non|ni|pas\s+de)(?=[^\p{L}]|$)/giu, '$1 ')).ids;

// Allergènes de la table, en ids du référentiel : les tags « allergène » de
// la réservation, ce que nomment la fiche client et la note. Sert à
// croiser avec les fiches des plats commandés (allergenesEnConflit).
export function allergenesIdsDe(resa) {
  const ids = new Set();
  (resa?.reservation_tags || [])
    .filter((t) => t.type_tag === 'allergene')
    .forEach((t) => idsDeTagAllergene(t.valeur).forEach((id) => ids.add(id)));
  [resa?.resa_clients?.allergies, allergieDeLaNote(resa)].forEach((t) => allergenesDuTexte(t).forEach((id) => ids.add(id)));
  return sortAllergenes([...ids]);
}

// Allergènes d'un plat : ceux de ses fiches techniques (plat_recettes, liste
// plate). null quand le plat n'a aucune fiche lue : ses allergènes ne sont
// pas connus, ce qui n'est pas « aucun allergène ».
export function allergenesDuPlat(plat, allergenesFiches) {
  const fiches = (plat?.recettes || []).filter((l) => allergenesFiches?.has(l.recetteId));
  if (!fiches.length) return null;
  const ids = new Set();
  fiches.forEach((l) => (allergenesFiches.get(l.recetteId) || []).forEach((id) => ids.add(id)));
  return [...ids];
}

// Allergènes de la table que le plat contient, en libellés, dans l'ordre du
// référentiel. Vide quand rien ne croise ou que le plat n'a pas de fiche.
export function allergenesEnConflit(plat, allergenesTable, allergenesFiches) {
  if (!allergenesTable?.length) return [];
  const duPlat = allergenesDuPlat(plat, allergenesFiches);
  if (!duPlat) return [];
  return sortAllergenes(allergenesTable.filter((id) => duPlat.includes(id))).map(labelAllergene);
}

// tableId : l'id d'une table, ou la liste des tables d'une tablée.
export const estSurTable = (resa, tableId) => {
  const ids = Array.isArray(tableId) ? tableId : [tableId];
  return (resa?.reservation_tables || []).some((l) => ids.includes(l.table_id));
};

const cleHeure = (r) => `${r.date_service || ''} ${r.heure_arrivee || ''}`;

// Les réservations qu'on peut asseoir : du jour, attendues ou déjà notées
// arrivées à l'accueil, et sans ticket ouvert (une réservation n'ouvre pas
// deux tables par erreur). Celles posées sur la table d'abord, puis par heure.
export function reservationsAttachables(reservations, { jour, tableId = null, tickets = [], garder = null } = {}) {
  const prises = new Set((tickets || []).map((t) => t.reservation_id).filter(Boolean));
  return (reservations || [])
    .filter((r) => r.date_service === jour
      && (r.statut === 'confirme' || r.statut === 'arrive')
      && (!prises.has(r.id) || r.id === garder))
    .sort((a, b) => {
      const ta = tableId && estSurTable(a, tableId) ? 0 : 1;
      const tb = tableId && estSurTable(b, tableId) ? 0 : 1;
      return (ta - tb) || cleHeure(a).localeCompare(cleHeure(b));
    });
}

// Réservations confirmées du jour dont l'heure est passée du délai réglé, et
// qu'aucun ticket ouvert ne porte. La caisse les PROPOSE ; rien n'est posé
// sans un tap (no-show, ou arrivé sans ticket).
export function reservationsSansTicket(reservations, { jour, maintenantMinutes, delaiMinutes = 30, tickets = [] } = {}) {
  const prises = new Set((tickets || []).map((t) => t.reservation_id).filter(Boolean));
  return (reservations || [])
    .filter((r) => {
      if (r.date_service !== jour || r.statut !== 'confirme' || prises.has(r.id)) return false;
      const m = minutesDe(r.heure_arrivee);
      return Number.isFinite(m) && maintenantMinutes - m >= delaiMinutes;
    })
    .sort((a, b) => cleHeure(a).localeCompare(cleHeure(b)));
}

// Nom à écrire sous une table du plan : la réservation du ticket ouvert, sinon
// la prochaine réservation attendue posée sur cette table aujourd'hui.
export function nomsParTable(reservations, { jour, tickets = [] } = {}) {
  const parId = new Map((reservations || []).map((r) => [r.id, r]));
  const noms = {};
  (tickets || []).forEach((t) => {
    const r = t.table_id && t.reservation_id ? parId.get(t.reservation_id) : null;
    if (r && !noms[t.table_id]) noms[t.table_id] = { nom: r.nom, attendu: false };
  });
  (reservations || [])
    .filter((r) => r.date_service === jour && r.statut === 'confirme')
    .sort((a, b) => cleHeure(a).localeCompare(cleHeure(b)))
    .forEach((r) => (r.reservation_tables || []).forEach((l) => {
      if (!noms[l.table_id]) noms[l.table_id] = { nom: r.nom, attendu: true, heure: heureCourte(r.heure_arrivee) };
    }));
  return noms;
}
