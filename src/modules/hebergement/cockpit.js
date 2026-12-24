// Cockpit « Chambres et séjours » (lot 2 de la refonte Hôtel, dossier du
// 04.12.2026) : la vue du jour et la grille des chambres.
//
// Fonctions pures (ni React ni Supabase) : elles se chargent sous Node.
// Tests : cockpit.test.mjs.
//
// Règles tenues ici :
//  - Quatre dimensions par chambre, jamais mêlées en un seul statut :
//    l'occupation (lue dans les séjours), le ménage, la disponibilité
//    technique et « ne pas déranger ». Hors service se lit dans la colonne
//    hors_service quand elle existe, et dans l'ancien statut de ménage sinon.
//  - Le ménage se lit dans statut_menage tant que les interventions du lot 3
//    ne sont pas là (la base le dérive d'elles ensuite : rien ne change ici).
//  - Rien n'est inventé : sans heure d'arrivée ni de départ en base, la
//    journée range les séjours par chambre et les tables par heure.
//  - Donnée minimale : nom du séjour, chambre, personnes. Ni téléphone, ni
//    adresse, ni allergies, ni montant.

import { RESAS_ANNULEES } from '../repas/recapCuisine.js';
import { controleBloquant } from '../etages/controles.js';

// Gravité d'un point à traiter : la plus petite passe devant.
export const GRAVITE = { critique: 0, urgent: 1, attention: 2, info: 3 };

// Les filtres de la grille, dans l'ordre des compteurs du jour.
export const FILTRES = [
  { id: 'toutes', label: 'Toutes' },
  { id: 'occupees', label: 'Occupées' },
  { id: 'libres', label: 'Libres' },
  { id: 'arrivees', label: 'Arrivées' },
  { id: 'departs', label: 'Départs' },
  { id: 'recouches', label: 'Recouches' },
  { id: 'pretes', label: 'Prêtes' },
  { id: 'a_faire', label: 'À faire' },
  { id: 'en_cours', label: 'En cours' },
  { id: 'hors_service', label: 'Hors service' },
  { id: 'demandes', label: 'Avec demande' },
];

const occupe = (s) => s.statut === 'prevu' || s.statut === 'en_maison';
const demandeOuverte = (d) => d.statut === 'ouverte' || d.statut === 'en_cours';
const ordreOuvert = (o) => o.statut === 'ouvert' || o.statut === 'planifie' || o.statut === 'en_cours';
const PRIORITE_ORDRE = { urgente: 0, haute: 1, normale: 2, basse: 3 };
const PRIORITE_DEMANDE = { urgente: 0, haute: 1, normale: 2, basse: 3 };
const comparerNumero = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'fr', { numeric: true });

export const estHorsService = (c) => c.horsService === true || c.statutMenage === 'hors_service';
export const estPrete = (c) => !estHorsService(c) && (c.statutMenage === 'propre' || c.statutMenage === 'inspectee');

// « Ne pas déranger » posé et pas encore échu à l'instant donné (ISO UTC).
export function nePasDeranger(c, maintenantIso) {
  if (!c.nePasDerangerDepuis || !maintenantIso) return false;
  const t = Date.parse(maintenantIso);
  if (Date.parse(c.nePasDerangerDepuis) > t) return false;
  return !c.nePasDerangerJusquA || Date.parse(c.nePasDerangerJusquA) > t;
}

// Les quatre dimensions d'une chambre pour le jour `jour` (YYYY-MM-DD, Zurich).
//   occupation : hors_service | depart_arrivee | depart | arrivee | recouche | occupee | libre
//   menage     : a_faire | en_cours | propre | inspectee | null (hors service)
//   technique  : hors_service | signale (ordre ouvert) | ok
// Lot 5 : une chambre propre ou inspectée qu'un contrôle bloque encore n'est
// pas prête (la base refuse de même de la dire prête, H13).
export function dimensionsChambre(c, { sejours = [], ordres = [], demandes = [], controles = [], jour, maintenantIso }) {
  const siens = sejours.filter((s) => s.chambreId === c.id);
  const nuit = siens.find((s) => occupe(s) && s.arrivee <= jour && jour < s.depart) || null;
  const depart = siens.find((s) => s.depart === jour && (s.statut === 'en_maison' || s.statut === 'parti')) || null;
  const arrivee = siens.find((s) => s.arrivee === jour && occupe(s)) || null;
  const hs = estHorsService(c);
  let occupation = 'libre';
  if (hs) occupation = 'hors_service';
  else if (depart && arrivee) occupation = 'depart_arrivee';
  else if (depart) occupation = 'depart';
  else if (arrivee) occupation = 'arrivee';
  else if (nuit && nuit.statut === 'en_maison' && nuit.arrivee < jour) occupation = 'recouche';
  else if (nuit) occupation = 'occupee';
  const ordresOuverts = ordres.filter((o) => o.chambreId === c.id && ordreOuvert(o));
  const controlesBloquants = controles.filter((k) => k.chambreId === c.id && controleBloquant(k));
  return {
    chambre: c,
    occupation,
    sejourNuit: nuit,
    depart,
    arrivee,
    menage: c.statutMenage === 'hors_service' ? null : c.statutMenage,
    technique: hs ? 'hors_service' : ordresOuverts.length ? 'signale' : 'ok',
    ordresOuverts,
    demandesOuvertes: demandes.filter((d) => d.chambreId === c.id && demandeOuverte(d)),
    npd: nePasDeranger(c, maintenantIso),
    controlesBloquants,
    prete: estPrete(c) && !controlesBloquants.length,
  };
}

export function dimensionsDesChambres(chambres, contexte) {
  return chambres.filter((c) => c.actif !== false).map((c) => dimensionsChambre(c, contexte));
}

const FILTRE = {
  toutes: () => true,
  occupees: (d) => !!d.sejourNuit,
  libres: (d) => !d.sejourNuit && d.occupation !== 'hors_service',
  arrivees: (d) => !!d.arrivee,
  departs: (d) => !!d.depart,
  recouches: (d) => d.occupation === 'recouche',
  pretes: (d) => d.prete,
  a_faire: (d) => d.menage === 'a_faire' && d.occupation !== 'hors_service',
  en_cours: (d) => d.menage === 'en_cours' && d.occupation !== 'hors_service',
  hors_service: (d) => d.occupation === 'hors_service',
  demandes: (d) => d.demandesOuvertes.length > 0,
};

export const filtrer = (dims, filtre) => dims.filter(FILTRE[filtre] || FILTRE.toutes);

// Les compteurs du jour. Arrivées et départs comptent des séjours (une
// arrivée sans chambre compte aussi) ; le reste compte des chambres.
export function compteurs({ dims, sejours = [], demandes = [], jour }) {
  const n = (filtre) => filtrer(dims, filtre).length;
  return {
    total: dims.length,
    occupees: n('occupees'),
    libres: n('libres'),
    arrivees: sejours.filter((s) => s.arrivee === jour && occupe(s)).length,
    departs: sejours.filter((s) => s.depart === jour && (s.statut === 'en_maison' || s.statut === 'parti')).length,
    recouches: n('recouches'),
    pretes: n('pretes'),
    a_faire: n('a_faire'),
    en_cours: n('en_cours'),
    hors_service: n('hors_service'),
    demandes: demandes.filter(demandeOuverte).length,
  };
}

// Ce qui demande une action maintenant, du plus grave au moins grave, puis
// par échéance (sans échéance en dernier), puis par numéro de chambre.
//   { id, gravite, type, chambreId, numero, titre, detail, echeance, sejourId, demandeId }
export function aTraiter({ dims, chambres = [], sejours = [], demandes = [], ordres = [], hotes = [], jour, maintenantIso }) {
  const points = [];
  const numeroDe = (id) => chambres.find((c) => c.id === id)?.numero ?? null;
  const parChambre = new Map(dims.map((d) => [d.chambre.id, d]));

  for (const s of sejours) {
    if (s.arrivee !== jour || !occupe(s)) continue;
    const d = s.chambreId ? parChambre.get(s.chambreId) : null;
    // Lot 4 : la réponse sur les allergies est attendue avant le check-in
    // (null = pas demandé ; undefined = base d'avant le lot 1, rien à dire).
    if (s.statut === 'prevu' && s.allergiesEtat === null) {
      points.push({ id: `allergies-${s.id}`, gravite: GRAVITE.attention, type: 'allergies_non_demandees', chambreId: s.chambreId || null, numero: d?.chambre.numero ?? null, sejourId: s.id, titre: 'Allergies et régimes pas encore demandés', nom: s.nomHote, detail: '' });
    }
    if (!s.chambreId) {
      points.push({ id: `sans-chambre-${s.id}`, gravite: GRAVITE.urgent, type: 'sans_chambre', chambreId: null, numero: null, sejourId: s.id, titre: 'Arrivée sans chambre attribuée', nom: s.nomHote, detail: '' });
      continue;
    }
    if (!d || s.statut === 'en_maison') continue;
    if (d.occupation === 'hors_service') {
      points.push({ id: `arrivee-hs-${s.id}`, gravite: GRAVITE.critique, type: 'arrivee_hors_service', chambreId: s.chambreId, numero: d.chambre.numero, sejourId: s.id, titre: 'Arrivée prévue dans une chambre hors service', nom: s.nomHote, detail: d.chambre.horsServiceMotif || '' });
      continue;
    }
    if (!d.prete) {
      const encoreLa = d.depart && d.depart.statut === 'en_maison';
      points.push({
        id: `pas-prete-${s.id}`,
        gravite: d.menage === 'en_cours' && !encoreLa ? GRAVITE.attention : GRAVITE.urgent,
        type: 'arrivee_pas_prete', chambreId: s.chambreId, numero: d.chambre.numero, sejourId: s.id,
        titre: 'Arrivée aujourd’hui, chambre pas prête', nom: s.nomHote,
        detail: encoreLa ? 'Le client précédent n’a pas encore quitté l’établissement.' : d.menage === 'en_cours' ? 'Ménage en cours.'
          : d.controlesBloquants?.length && estPrete(d.chambre) ? 'Contrôle à valider.' : 'Ménage pas commencé.',
      });
    }
    if (d.ordresOuverts.some((o) => o.priorite !== 'basse')) {
      points.push({ id: `arrivee-ordre-${s.id}`, gravite: GRAVITE.urgent, type: 'arrivee_ordre', chambreId: s.chambreId, numero: d.chambre.numero, sejourId: s.id, titre: 'Intervention technique ouverte avant une arrivée', nom: s.nomHote, detail: d.ordresOuverts[0].titre });
    }
    const hote = s.hoteId ? hotes.find((x) => x.id === s.hoteId) : null;
    if (hote?.vip) {
      points.push({ id: `vip-${s.id}`, gravite: GRAVITE.info, type: 'arrivee_vip', chambreId: s.chambreId, numero: d.chambre.numero, sejourId: s.id, titre: 'Arrivée VIP', nom: s.nomHote, detail: '' });
    }
  }

  for (const dm of demandes) {
    if (!demandeOuverte(dm)) continue;
    const retard = !!dm.echeance && !!maintenantIso && Date.parse(dm.echeance) < Date.parse(maintenantIso);
    const urgente = dm.priorite === 'urgente';
    if (!retard && !urgente && !dm.escaladee) continue;
    points.push({
      id: `demande-${dm.id}`,
      gravite: urgente ? GRAVITE.critique : GRAVITE.urgent,
      type: 'demande', chambreId: dm.chambreId, numero: numeroDe(dm.chambreId), demandeId: dm.id,
      titre: dm.titre, pole: dm.pole, echeance: dm.echeance || null,
      detail: retard ? 'En retard.' : urgente ? 'Urgente.' : 'Escaladée.',
    });
  }

  for (const o of ordres) {
    if (!ordreOuvert(o) || o.priorite !== 'urgente') continue;
    if (points.some((p) => p.type === 'arrivee_ordre' && p.chambreId && p.chambreId === o.chambreId)) continue;
    // Un ordre né d'une demande déjà citée : une seule ligne, celle de la demande.
    if (o.demandeId && points.some((p) => p.demandeId === o.demandeId)) continue;
    points.push({ id: `ordre-${o.id}`, gravite: GRAVITE.urgent, type: 'ordre', chambreId: o.chambreId, numero: numeroDe(o.chambreId), titre: o.titre, detail: 'Intervention technique urgente.' });
  }

  for (const d of dims) {
    const fin = d.chambre.horsServiceJusquAu;
    if (d.occupation === 'hors_service' && fin && fin < jour) {
      points.push({ id: `retour-${d.chambre.id}`, gravite: GRAVITE.attention, type: 'retour_service', chambreId: d.chambre.id, numero: d.chambre.numero, titre: 'Retour en service dépassé, à vérifier', date: fin, detail: d.chambre.horsServiceMotif || '' });
    }
  }

  return points.sort((a, b) => (a.gravite - b.gravite)
    || ((a.echeance ? 0 : 1) - (b.echeance ? 0 : 1))
    || String(a.echeance || '').localeCompare(String(b.echeance || ''))
    || ((a.numero == null) - (b.numero == null))
    || comparerNumero(a.numero, b.numero)
    || a.id.localeCompare(b.id));
}

// La journée : départs et arrivées par chambre, tables du restaurant reliées
// aux séjours par heure.
export function journee({ sejours = [], chambres = [], liens = [], reservations = [], jour }) {
  const numeroDe = (id) => chambres.find((c) => c.id === id)?.numero ?? null;
  const ligne = (s) => ({ sejour: s, numero: numeroDe(s.chambreId) });
  const parChambre = (a, b) => (a.numero == null) - (b.numero == null) || comparerNumero(a.numero, b.numero) || String(a.sejour.nomHote).localeCompare(String(b.sejour.nomHote), 'fr');
  const departs = sejours.filter((s) => s.depart === jour && (s.statut === 'en_maison' || s.statut === 'parti'))
    .map((s) => ({ ...ligne(s), fait: s.statut === 'parti' })).sort(parChambre);
  const arrivees = sejours.filter((s) => s.arrivee === jour && occupe(s))
    .map((s) => ({ ...ligne(s), fait: s.statut === 'en_maison' })).sort(parChambre);
  const presents = new Map(sejours.filter((s) => occupe(s) || s.statut === 'parti').map((s) => [s.id, s]));
  const tables = [];
  for (const l of liens) {
    if (l.type !== 'reservation') continue;
    const s = presents.get(l.sejourId);
    const r = reservations.find((x) => x.id === l.cibleId);
    if (!s || !r || r.dateService !== jour || RESAS_ANNULEES.has(r.statut)) continue;
    tables.push({ id: `${l.id}`, sejourId: s.id, heure: r.heure || '', nbCouverts: r.nbCouverts || 0, service: r.service || '', nom: s.nomHote, numero: numeroDe(s.chambreId) });
  }
  tables.sort((a, b) => (a.heure || '99:99').localeCompare(b.heure || '99:99') || comparerNumero(a.numero, b.numero));
  return { departs, arrivees, tables };
}

// Les chambres par étage, dans l'ordre des chambres ; sans étage en dernier.
export function parEtage(dims) {
  const groupes = new Map();
  for (const d of dims) {
    const cle = String(d.chambre.etage || '').trim();
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(d);
  }
  return [...groupes.entries()]
    .sort(([a], [b]) => (a === '') - (b === '') || comparerNumero(a, b))
    .map(([etage, liste]) => ({ etage, dims: liste }));
}

// Demandes ouvertes, les plus pressantes d'abord : retard, priorité, échéance.
export function demandesPressantes(demandes, maintenantIso) {
  const t = maintenantIso ? Date.parse(maintenantIso) : null;
  const retard = (d) => (t != null && d.echeance && Date.parse(d.echeance) < t ? 0 : 1);
  return demandes.filter(demandeOuverte).sort((a, b) => (retard(a) - retard(b))
    || ((PRIORITE_DEMANDE[a.priorite] ?? 2) - (PRIORITE_DEMANDE[b.priorite] ?? 2))
    || String(a.echeance || '9999').localeCompare(String(b.echeance || '9999'))
    || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// Ordres de travail ouverts, les plus pressants d'abord.
export function ordresPressants(ordres) {
  return ordres.filter(ordreOuvert).sort((a, b) => ((PRIORITE_ORDRE[a.priorite] ?? 2) - (PRIORITE_ORDRE[b.priorite] ?? 2))
    || String(a.prevuLe || '9999').localeCompare(String(b.prevuLe || '9999'))
    || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// Historique d'une chambre : ses séjours passés, les plus récents d'abord.
export function sejoursPassesDeLaChambre(sejours, chambreId, jour, limite = 12) {
  return sejours.filter((s) => s.chambreId === chambreId && (s.statut === 'parti' || (s.depart <= jour && s.statut !== 'annule' && s.statut !== 'no_show')))
    .sort((a, b) => b.depart.localeCompare(a.depart)).slice(0, limite);
}

// Le prochain séjour prévu dans la chambre après le jour.
export function prochainSejour(sejours, chambreId, jour) {
  return sejours.filter((s) => s.chambreId === chambreId && s.statut === 'prevu' && s.arrivee > jour)
    .sort((a, b) => a.arrivee.localeCompare(b.arrivee))[0] || null;
}
