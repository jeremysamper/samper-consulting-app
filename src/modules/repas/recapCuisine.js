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

import { ALLERGENE_IDS, labelAllergene, splitAllergenesText } from '../../utils/allergenes.js';
import { sejourMange } from '../hebergement/pension.js';
import { ageAu } from '../hebergement/serieHotel.js';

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

// État d'un séjour : déclarées dès qu'une personne déclare, aucune si chaque
// fiche lue dit aucune, non renseigné sinon.
function etatDuSejour(liste) {
  if (liste.some((p) => p.allergies.etat === 'declarees')) return 'declarees';
  if (liste.length && liste.every((p) => p.allergies.etat === 'aucune')) return 'aucune';
  return 'non_renseigne';
}

// Le récapitulatif d'un repas.
//   sejours, chambres, hotes : lignes mappées de hotelData.js
//   occupants, liens, reservations : facultatifs (lignes mappées)
export function recapCuisine({ sejours = [], chambres = [], hotes = [], occupants = [], liens = [], reservations = [], jour, repas }) {
  const lignes = [];
  for (const s of sejours) {
    if (s.statut !== 'en_maison' && s.statut !== 'prevu') continue;
    const tables = tablesDuSejour(s, liens, reservations, jour, repas);
    const enPension = sejourMange(s, jour, repas);
    if (!enPension && !tables.length) continue;

    const { hote, liste } = personnesDuSejour(s, hotes, occupants);
    const enfantsConnus = occupants
      .filter((o) => o.sejourId === s.id && o.dateNaissance)
      .map((o) => ageAu(o.dateNaissance, jour))
      .filter((a) => a != null && a < AGE_ENFANT)
      .sort((a, b) => a - b);
    lignes.push({
      sejourId: s.id,
      numero: numeroDe(chambres, s.chambreId),
      nom: s.nomHote || (hote ? `${hote.prenom || ''} ${hote.nom || ''}`.trim() : ''),
      adultes: s.nbAdultes || 0,
      enfants: s.nbEnfants || 0,
      agesEnfants: enfantsConnus,
      pension: s.pension,
      enPension,
      tables: tables.map((r) => ({ id: r.id, heure: r.heure, nbCouverts: r.nbCouverts, service: r.service })),
      heure: tables[0]?.heure || '',
      arrivee: s.arrivee === jour,
      etatAllergies: etatDuSejour(liste),
      personnes: liste.filter((p) => p.allergies.etat === 'declarees').map((p) => ({ nom: p.nom, ids: p.allergies.ids, autres: p.allergies.autres })),
      regimes: regimesDuTexte(hote?.preferences, s.demandesSpeciales),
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
        const a = allergenes.get(id) || { id, label: labelAllergene(id), personnes: 0, lignes: [] };
        a.personnes += 1;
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
