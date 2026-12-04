// Récapitulatif cuisine de l'hôtel (lot 2a de la refonte Hôtel, section 27 du
// dossier du 04.12.2026) : pour un jour et un repas, qui mange, combien, dans
// quelles chambres, avec quels allergènes, régimes, préférences et occasions.
//
// Fonctions pures (ni React ni Supabase) : elles se chargent sous Node.
// Tests : recapCuisine.test.mjs.
//
// Règles tenues ici :
//  - Absence n'est pas aucune. Trois états d'allergies par séjour : déclarées,
//    aucune (écrit en toutes lettres sur la fiche), non renseigné (fiche vide
//    ou séjour sans fiche hôte). Un séjour non renseigné n'est jamais compté
//    comme « sans allergie ».
//  - On ne perd jamais un allergène : un texte que le référentiel ne reconnaît
//    pas reste affiché tel quel (« autre, à lire »), il n'est pas écarté.
//  - Donnée minimale : la ligne ne porte que ce qui sert à cuisiner et à
//    accueillir (nom, chambre, personnes, pension, table, allergies, régimes,
//    préférences, occasions, VIP). Ni téléphone, ni adresse, ni pièce
//    d'identité, ni tarif, ni note interne du séjour.
//
// Lot 4 (v2) : les points de vigilance destinés à la cuisine ou à la salle
// s'ajoutent aux fiches. Une allergie critique et une intolérance gardent
// leur niveau ; un allergène n'est jamais perdu (vigilance ou fiche, il
// compte). La réponse donnée au check-in (aucune, déclarées, refus) dit l'état
// quand rien n'est écrit : « refus » et « déclarées, à préciser » ne sont
// jamais « aucune ». La lecture confirmée par la cuisine se compte, elle ne
// vaut jamais validation. entreesDepuisRpc() met les données de la fonction
// cuisine_recap dans la forme des tables.

import { ALLERGENE_IDS, labelAllergene, splitAllergenesText } from '../../utils/allergenes.js';
import { sejourMange } from '../hebergement/pension.js';
import { ageAu } from '../hebergement/serieHotel.js';
import {
  attendLectureCuisine, lecturePar, mapVigilance, mapVigilanceLecture, pourLaCuisineEtLaSalle, titreCourt, trierVigilances,
  vigilanceActive, vigilancesDuSejour,
} from '../../components/vigilance/vigilances.js';

const NATURES_ALLERGIE = new Set(['allergie_alimentaire', 'intolerance']);

// Les services de réservation de table qui comptent pour un repas de l'hôtel.
const SERVICES_DU_REPAS = { petit_dejeuner: [], dejeuner: ['midi', 'brunch'], diner: ['soir'] };
export const RESAS_ANNULEES = new Set(['annule', 'annulee', 'annulée', 'refuse', 'refusee', 'no_show', 'demande']);
// Âge sous lequel un occupant compte comme enfant (même seuil que la taxe de
// séjour la plus courante) ; la cuisine lit surtout l'âge écrit.
const AGE_ENFANT = 16;

// Régimes reconnus dans les préférences et les demandes spéciales. Le texte
// d'origine reste toujours affiché : la reconnaissance ne sert qu'à compter.
export const REGIMES = [
  { id: 'vegetalien', label: 'Végétalien', mots: ['vegetalien', 'vegetalienne', 'vegan', 'vegane'] },
  { id: 'vegetarien', label: 'Végétarien', mots: ['vegetarien', 'vegetarienne', 'veggie', 'sans viande'] },
  { id: 'sans_porc', label: 'Sans porc', mots: ['sans porc', 'pas de porc'] },
  { id: 'halal', label: 'Halal', mots: ['halal'] },
  { id: 'casher', label: 'Casher', mots: ['casher', 'kasher', 'cacher'] },
  { id: 'sans_alcool', label: 'Sans alcool', mots: ['sans alcool', 'pas d alcool'] },
  { id: 'sans_sel', label: 'Sans sel', mots: ['sans sel', 'peu sale', 'hyposode'] },
  { id: 'texture', label: 'Texture adaptée', mots: ['mixe', 'mixee', 'hache', 'hachee', 'texture'] },
];

const normaliser = (t) => ` ${String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;

export function regimesDuTexte(...textes) {
  const t = normaliser(textes.filter(Boolean).join(' '));
  const ids = REGIMES.filter((r) => r.mots.some((m) => t.includes(` ${m} `))).map((r) => r.id);
  // Végétalien dit déjà végétarien : on ne compte pas deux fois.
  return ids.includes('vegetalien') ? ids.filter((id) => id !== 'vegetarien') : ids;
}

// Allergies d'un texte de fiche hôte.
//   { etat: 'declarees' | 'aucune' | 'non_renseigne', ids, autres }
// `autres` : les phrases que le référentiel ne range sous aucun allergène
// (« kiwi », « vérifier la composition ») et les précisions d'une phrase
// reconnue (« fils : arachides ») : la cuisine les lit telles qu'écrites.
export function allergiesDuTexte(texte) {
  const brut = String(texte || '').trim();
  if (!brut) return { etat: 'non_renseigne', ids: [], autres: [] };
  const { ids, nuances } = splitAllergenesText(brut);
  if (!ids.length && !nuances.length) return { etat: 'aucune', ids: [], autres: [] };
  return { etat: 'declarees', ids, autres: nuances };
}

const numeroDe = (chambres, id) => chambres.find((c) => c.id === id)?.numero || '';
const comparerNumero = (a, b) => String(a).localeCompare(String(b), 'fr', { numeric: true });
const comparerHeure = (a, b) => (a || '99:99').localeCompare(b || '99:99');

// Réservations de table reliées à un séjour, pour ce jour et ce repas.
function tablesDuSejour(sejour, liens, reservations, jour, repas) {
  const services = SERVICES_DU_REPAS[repas] || [];
  if (!services.length) return [];
  const ids = new Set(liens.filter((l) => l.sejourId === sejour.id && l.type === 'reservation').map((l) => l.cibleId));
  return reservations
    .filter((r) => ids.has(r.id) && r.dateService === jour && services.includes(r.service) && !RESAS_ANNULEES.has(r.statut))
    .sort((a, b) => comparerHeure(a.heure, b.heure));
}

// Les personnes du séjour dont on connaît les allergies : l'hôte principal,
// puis les occupants reliés à leur propre fiche (lus seulement par qui gère
// l'hébergement ; la cuisine reçoit la fiche principale en v1).
function personnesDuSejour(sejour, hotes, occupants) {
  const hote = hotes.find((x) => x.id === sejour.hoteId) || null;
  const liste = [];
  if (hote) liste.push({ cle: hote.id, nom: `${hote.prenom || ''} ${hote.nom || ''}`.trim() || sejour.nomHote, allergies: allergiesDuTexte(hote.allergies) });
  for (const o of occupants) {
    if (o.sejourId !== sejour.id || !o.hoteId || o.hoteId === sejour.hoteId) continue;
    const fiche = hotes.find((x) => x.id === o.hoteId);
    if (!fiche) continue;
    liste.push({ cle: fiche.id, nom: `${o.prenom || fiche.prenom || ''} ${o.nom || fiche.nom || ''}`.trim(), allergies: allergiesDuTexte(fiche.allergies) });
  }
  return { hote, liste };
}

// État d'un séjour. Déclarées dès qu'une personne a une allergie écrite
// (fiche ou vigilance). Sinon la réponse du check-in : aucune, refus, ou
// « à préciser » quand le client a déclaré sans que rien ne soit écrit. Sans
// réponse, les fiches : aucune si chacune le dit, non renseigné sinon.
function etatDuSejour(liste, personnes, reponse) {
  if (personnes.length) return 'declarees';
  if (reponse === 'aucune') return 'aucune';
  if (reponse === 'refus') return 'refus';
  if (reponse === 'declarees') return 'a_preciser';
  if (liste.length && liste.every((p) => p.allergies.etat === 'aucune')) return 'aucune';
  return 'non_renseigne';
}

// Vigilances d'un séjour pour la cuisine et la salle : les siennes, celles de
// ses personnes et de leurs fiches, et celles posées sur sa chambre.
function vigilancesDeLaLigne(vigilances, s, occupants, jour) {
  if (!vigilances.length) return [];
  const siennes = vigilancesDuSejour(vigilances, s, { occupants, jour });
  const ids = new Set(siennes.map((v) => v.id));
  const chambre = s.chambreId ? vigilances.filter((v) => v.chambreId === s.chambreId && !ids.has(v.id) && !v.sejourId && !v.occupantId && !v.hoteId && vigilanceActive(v, jour)) : [];
  return pourLaCuisineEtLaSalle(trierVigilances([...siennes, ...chambre]));
}

// Personnes allergiques d'une ligne : celles des fiches (niveau critique par
// prudence, le texte ne dit pas la gravité) et celles des vigilances, réunies
// par nom ; les allergènes s'additionnent, le plus grave l'emporte.
function personnesAllergiques(liste, vigs, nomLigne) {
  const out = [];
  const trouver = (nom) => {
    const cle = String(nom || '').trim().toLowerCase();
    let p = out.find((x) => x.cle === cle);
    if (!p) { p = { cle, nom: String(nom || '').trim(), ids: [], autres: [], consignes: [], critique: false, vigilanceIds: [] }; out.push(p); }
    return p;
  };
  for (const p of liste) {
    if (p.allergies.etat !== 'declarees') continue;
    const x = trouver(p.nom);
    p.allergies.ids.forEach((id) => { if (!x.ids.includes(id)) x.ids.push(id); });
    x.autres.push(...p.allergies.autres);
    x.critique = true;
  }
  for (const v of vigs) {
    if (!NATURES_ALLERGIE.has(v.nature)) continue;
    const x = trouver(v.personne || nomLigne);
    const ids = (v.allergenes || []).filter((id) => ALLERGENE_IDS.includes(id));
    ids.forEach((id) => { if (!x.ids.includes(id)) x.ids.push(id); });
    // Un titre sans allergène du référentiel (« kiwi ») se lit tel qu'écrit.
    if (!ids.length) x.autres.push(titreCourt(v));
    if (v.consignes) x.consignes.push(v.consignes);
    x.critique = x.critique || v.niveau === 'critique';
    x.vigilanceIds.push(v.id);
  }
  return out.map(({ cle, ...p }) => ({ ...p, autres: [...new Set(p.autres)] }));
}

// Le récapitulatif d'un repas.
//   sejours, chambres, hotes : lignes mappées de hotelData.js
//   occupants, liens, reservations : facultatifs (lignes mappées)
//   vigilances, lectures : lignes mappées (vigilances.js), facultatives
export function recapCuisine({ sejours = [], chambres = [], hotes = [], occupants = [], liens = [], reservations = [], vigilances = [], lectures = [], jour, repas }) {
  const lignes = [];
  for (const s of sejours) {
    if (s.statut !== 'en_maison' && s.statut !== 'prevu') continue;
    const tables = tablesDuSejour(s, liens, reservations, jour, repas);
    const enPension = sejourMange(s, jour, repas);
    if (!enPension && !tables.length) continue;

    const { hote, liste } = personnesDuSejour(s, hotes, occupants);
    // Âges rendus par cuisine_recap, sinon calculés depuis les occupants lus.
    const enfantsConnus = (Array.isArray(s.agesEnfants)
      ? s.agesEnfants.filter((a) => Number.isFinite(a))
      : occupants
        .filter((o) => o.sejourId === s.id && o.dateNaissance)
        .map((o) => ageAu(o.dateNaissance, jour))
        .filter((a) => a != null && a < AGE_ENFANT))
      .sort((a, b) => a - b);
    const nomLigne = s.nomHote || (hote ? `${hote.prenom || ''} ${hote.nom || ''}`.trim() : '');
    const vigs = vigilancesDeLaLigne(vigilances, s, occupants, jour);
    const allergiques = personnesAllergiques(liste, vigs, nomLigne);
    const aLire = vigs.filter(attendLectureCuisine);
    const autresVigilances = vigs.filter((v) => !NATURES_ALLERGIE.has(v.nature));
    lignes.push({
      sejourId: s.id,
      numero: numeroDe(chambres, s.chambreId),
      nom: nomLigne,
      adultes: s.nbAdultes || 0,
      enfants: s.nbEnfants || 0,
      agesEnfants: enfantsConnus,
      pension: s.pension,
      enPension,
      tables: tables.map((r) => ({ id: r.id, heure: r.heure, nbCouverts: r.nbCouverts, service: r.service })),
      heure: tables[0]?.heure || '',
      arrivee: s.arrivee === jour,
      etatAllergies: etatDuSejour(liste, allergiques, s.allergiesEtat),
      personnes: allergiques,
      vigilances: autresVigilances,
      lecture: { attendues: aLire.map((v) => v.id), lues: aLire.filter((v) => lecturePar(v, lectures, 'cuisine')).map((v) => v.id) },
      regimes: [...new Set([...regimesDuTexte(hote?.preferences, s.demandesSpeciales), ...autresVigilances.flatMap((v) => regimesDuTexte(v.libelle, v.consignes))])],
      preferences: hote?.preferences || '',
      demandes: s.demandesSpeciales || '',
      occasions: hote?.occasions || '',
      vip: hote?.vip === true,
    });
  }
  lignes.sort((a, b) => comparerHeure(a.heure, b.heure) || comparerNumero(a.numero, b.numero) || a.nom.localeCompare(b.nom, 'fr'));

  const couverts = (l) => l.adultes + l.enfants;
  const allergenes = new Map();
  const autres = [];
  for (const l of lignes) {
    for (const p of l.personnes) {
      for (const id of p.ids) {
        const a = allergenes.get(id) || { id, label: labelAllergene(id), personnes: 0, critique: false, lignes: [] };
        a.personnes += 1;
        a.critique = a.critique || p.critique;
        const deja = a.lignes.find((x) => x.sejourId === l.sejourId);
        if (deja) deja.n += 1; else a.lignes.push({ sejourId: l.sejourId, numero: l.numero, nom: l.nom, n: 1 });
        allergenes.set(id, a);
      }
      for (const texte of p.autres) autres.push({ sejourId: l.sejourId, numero: l.numero, nom: l.nom, personne: p.nom, texte });
    }
  }
  const regimes = REGIMES
    .map((r) => ({ id: r.id, label: r.label, lignes: lignes.filter((l) => l.regimes.includes(r.id)).map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom })) }))
    .filter((r) => r.lignes.length);

  return {
    jour,
    repas,
    couverts: lignes.reduce((n, l) => n + couverts(l), 0),
    enPension: lignes.filter((l) => l.enPension).reduce((n, l) => n + couverts(l), 0),
    tablesLiees: lignes.reduce((n, l) => n + l.tables.length, 0),
    chambres: new Set(lignes.map((l) => l.numero || l.sejourId)).size,
    adultes: lignes.reduce((n, l) => n + l.adultes, 0),
    enfants: lignes.reduce((n, l) => n + l.enfants, 0),
    arrivees: lignes.filter((l) => l.arrivee).reduce((n, l) => n + couverts(l), 0),
    allergenes: ALLERGENE_IDS.filter((id) => allergenes.has(id)).map((id) => allergenes.get(id)),
    autres,
    regimes,
    occasions: lignes.filter((l) => l.occasions).map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom, texte: l.occasions })),
    vip: lignes.filter((l) => l.vip).map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom })),
    nonRenseignes: lignes.filter((l) => l.etatAllergies === 'non_renseigne').map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom })),
    refus: lignes.filter((l) => l.etatAllergies === 'refus').map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom })),
    aPreciser: lignes.filter((l) => l.etatAllergies === 'a_preciser').map((l) => ({ sejourId: l.sejourId, numero: l.numero, nom: l.nom })),
    lecture: {
      attendues: lignes.reduce((n, l) => n + l.lecture.attendues.length, 0),
      lues: lignes.reduce((n, l) => n + l.lecture.lues.length, 0),
      aConfirmer: lignes.flatMap((l) => l.lecture.attendues.filter((id) => !l.lecture.lues.includes(id))),
    },
    lignes,
  };
}

const libelleAge = (a) => (a < 1 ? "moins d'un an" : `${a} ${a === 1 ? 'an' : 'ans'}`);

// « 2 adultes, 1 enfant (8 ans) » ; les âges connus seulement.
export function libellePersonnes(l) {
  const parts = [`${l.adultes} ${l.adultes === 1 ? 'adulte' : 'adultes'}`];
  if (l.enfants) {
    const ages = l.agesEnfants.length ? ` (${l.agesEnfants.map(libelleAge).join(', ')})` : '';
    parts.push(`${l.enfants} ${l.enfants === 1 ? 'enfant' : 'enfants'}${ages}`);
  }
  return parts.join(', ');
}

// Les données de la fonction cuisine_recap (H17), dans la forme des tables
// mappées que recapCuisine() lit. Les personnes qui ont leur propre fiche
// deviennent des occupants reliés à cette fiche ; les âges restent des âges.
export function entreesDepuisRpc(d) {
  const sejours = [];
  const chambres = new Map();
  const hotes = new Map();
  const occupants = [];
  const liens = [];
  const reservations = new Map();
  for (const x of d?.sejours || []) {
    const hote = x.hote || null;
    sejours.push({
      id: x.id, chambreId: x.chambre_id || null, hoteId: hote?.id || null, nomHote: x.nom_hote || '',
      nbAdultes: Number(x.nb_adultes) || 0, nbEnfants: Number(x.nb_enfants) || 0, arrivee: x.arrivee || '', depart: x.depart || '',
      statut: x.statut || 'prevu', pension: x.pension || 'aucune', demandesSpeciales: x.demandes_speciales || '',
      allergiesEtat: x.allergies_etat === undefined ? undefined : (x.allergies_etat || null),
      agesEnfants: Array.isArray(x.ages_enfants) ? x.ages_enfants.map(Number) : [],
    });
    if (x.chambre_id) chambres.set(x.chambre_id, { id: x.chambre_id, numero: x.numero || '' });
    if (hote) hotes.set(hote.id, { id: hote.id, prenom: hote.prenom || '', nom: hote.nom || '', allergies: hote.allergies || '', preferences: hote.preferences || '', occasions: hote.occasions || '', vip: hote.vip === true });
    for (const p of x.personnes || []) {
      if (!hotes.has(p.hote_id)) hotes.set(p.hote_id, { id: p.hote_id, prenom: p.prenom || '', nom: p.nom || '', allergies: p.allergies || '' });
      occupants.push({ id: `${x.id}:${p.hote_id}`, sejourId: x.id, hoteId: p.hote_id, prenom: p.prenom || '', nom: p.nom || '' });
    }
    for (const t of x.tables || []) {
      liens.push({ id: `${x.id}:${t.id}`, sejourId: x.id, type: 'reservation', cibleId: t.id });
      reservations.set(t.id, { id: t.id, dateService: t.date_service || '', service: t.service || '', heure: t.heure_arrivee ? String(t.heure_arrivee).slice(0, 5) : '', nbCouverts: Number(t.nb_couverts) || 0, statut: t.statut || '' });
    }
  }
  return {
    sejours, chambres: [...chambres.values()], hotes: [...hotes.values()], occupants, liens, reservations: [...reservations.values()],
    vigilances: (d?.vigilances || []).map(mapVigilance),
    lectures: (d?.lectures || []).map(mapVigilanceLecture),
    luAt: d?.lu_at || null,
  };
}

// Croisement avec la carte du service : pour chaque allergène du récapitulatif,
// les plats actifs de la carte qui le contiennent d'après leurs fiches. Un plat
// sans fiche lue est compté à part : ses allergènes ne sont pas connus.
//   plats : db.listPlats ; allergenesFiches : Map(recetteId, ids) ; ids : allergènes
export function croiserAvecLaCarte({ plats = [], allergenesFiches = null, carteId, ids = [] }) {
  const parAllergene = new Map(ids.map((id) => [id, []]));
  let sansFiche = 0;
  if (!carteId || !allergenesFiches) return { parAllergene, sansFiche, total: 0 };
  const duService = plats.filter((p) => p.actif !== false && (p.carteIds || []).includes(carteId));
  for (const p of duService) {
    const fiches = (p.recettes || []).filter((l) => allergenesFiches.has(l.recetteId));
    if (!fiches.length) { sansFiche += 1; continue; }
    const duPlat = new Set(fiches.flatMap((l) => allergenesFiches.get(l.recetteId) || []));
    for (const id of ids) if (duPlat.has(id)) parAllergene.get(id).push(p.nom);
  }
  return { parAllergene, sansFiche, total: duService.length };
}
