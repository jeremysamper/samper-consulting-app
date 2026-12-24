// Points de vigilance de l'hôtel (refonte Hôtel, lot 4 ; dossier du
// 04.12.2026, sections 8.6, 16.5 et 19, planche 5). Table vigilances posée par
// la migration H12 du lot 1.
//
// Fonctions pures (ni React ni Supabase) : elles se chargent sous Node.
// Tests : vigilances.test.mjs.
//
// Règles tenues ici :
//  - Trois niveaux, trois formes (triangle, octogone, cercle), jamais la
//    couleur seule ; le plus grave passe devant.
//  - Une vigilance ne se supprime pas : elle se lève (motif) ou expire. Seule
//    une vigilance active, dans ses dates, se montre dans le travail du jour.
//  - « Lu par la cuisine » est une confirmation de lecture, jamais une
//    validation de sécurité alimentaire.
//  - La réception et la direction lisent tout ; un autre service ne lit que
//    ce qui lui est destiné (la base tient la même règle, vigilances_select).

export const NIVEAUX = [
  { id: 'critique', label: 'Vigilance critique', court: 'Critique', aide: 'Risque pour la santé ou la sécurité.' },
  { id: 'controle_strict', label: 'Contrôle strict', court: 'Contrôle strict', aide: 'À vérifier avant une échéance.' },
  { id: 'information', label: 'Information importante', court: 'Information', aide: 'Habitudes et préférences du séjour.' },
];
export const RANG_NIVEAU = { critique: 0, controle_strict: 1, information: 2 };

// Services qu'on prévient. La réception et la direction lisent toujours tout :
// elles ne se cochent pas.
export const SERVICES = [
  { id: 'cuisine', label: 'Cuisine' },
  { id: 'restaurant', label: 'Salle et bar' },
  { id: 'etages', label: 'Étages' },
  { id: 'technique', label: 'Technique' },
  { id: 'spa', label: 'Spa' },
];
export const SERVICES_TOUT_LIRE = ['reception', 'direction'];

const ALIMENTAIRES = new Set(['allergie_alimentaire', 'intolerance', 'regime', 'preference']);

// Nature : niveau et services proposés par défaut (16.5). Tout se change.
export const NATURES = [
  { id: 'allergie_alimentaire', label: 'Allergie alimentaire', niveau: 'critique', services: ['cuisine', 'restaurant'], allergenes: true },
  { id: 'intolerance', label: 'Intolérance alimentaire', niveau: 'information', services: ['cuisine', 'restaurant'], allergenes: true },
  { id: 'regime', label: 'Régime alimentaire', niveau: 'information', services: ['cuisine', 'restaurant'] },
  { id: 'preference', label: 'Préférence', niveau: 'information', services: ['cuisine', 'restaurant'] },
  { id: 'allergie_entretien', label: 'Allergie aux produits d’entretien', niveau: 'critique', services: ['etages'] },
  { id: 'securite_sante', label: 'Sécurité ou santé', niveau: 'critique', services: ['etages'] },
  { id: 'controle', label: 'Contrôle à faire', niveau: 'controle_strict', services: ['etages'] },
  { id: 'information', label: 'Information', niveau: 'information', services: [] },
];

export const ETATS_ALLERGIES = [
  { id: 'aucune', label: 'Aucune allergie' },
  { id: 'declarees', label: 'Allergies déclarées' },
  { id: 'refus', label: 'Refus de répondre' },
];

const parId = (liste) => Object.fromEntries(liste.map((x) => [x.id, x]));
const NIVEAUX_ID = parId(NIVEAUX);
const NATURES_ID = parId(NATURES);
const SERVICES_ID = parId(SERVICES);

// Lignes de la base (table vigilances, vigilance_lectures, ou fonction
// cuisine_recap qui rend les mêmes noms de colonnes) vers l'objet de l'écran.
export function mapVigilance(r) {
  return {
    id: r.id, niveau: r.niveau, nature: r.nature, cibleType: r.cible_type,
    hoteId: r.hote_id || null, occupantId: r.occupant_id || null, sejourId: r.sejour_id || null,
    chambreId: r.chambre_id || null, demandeId: r.demande_id || null,
    personne: r.personne || '', allergenes: Array.isArray(r.allergenes) ? r.allergenes : [],
    libelle: r.libelle || '', consignes: r.consignes || '',
    services: Array.isArray(r.services) ? r.services : [], consentement: r.consentement === true,
    debut: r.debut || null, fin: r.fin || null, statut: r.statut || 'active',
    motifLevee: r.motif_levee || '', levePar: r.leve_par || null, leveAt: r.leve_at || null,
    createdBy: r.created_by || null, createdAt: r.created_at || null,
  };
}
export const mapVigilanceLecture = (r) => ({
  id: r.id, vigilanceId: r.vigilance_id, pole: r.pole, luPar: r.lu_par || null, luAt: r.lu_at || null,
});

export const niveauDe = (id) => NIVEAUX_ID[id] || NIVEAUX_ID.information;
export const natureDe = (id) => NATURES_ID[id] || NATURES_ID.information;
export const libelleService = (id) => SERVICES_ID[id]?.label || (id === 'reception' ? 'Réception' : id === 'direction' ? 'Direction' : id || '');
export const estAlimentaire = (v) => ALIMENTAIRES.has(v?.nature);
export const libelleEtatAllergies = (etat) => ETATS_ALLERGIES.find((e) => e.id === etat)?.label || 'Non demandé';

export function servicesParDefaut(nature) {
  return [...(natureDe(nature).services || [])];
}

// Active, et dans ses dates pour le jour `jour` (YYYY-MM-DD, Zurich).
export function vigilanceActive(v, jour) {
  if (!v || v.statut !== 'active') return false;
  if (jour && v.debut && v.debut > jour) return false;
  if (jour && v.fin && v.fin < jour) return false;
  return true;
}

// Le plus grave d'abord, puis la plus ancienne.
export function trierVigilances(liste) {
  return [...(liste || [])].sort((a, b) => (RANG_NIVEAU[a.niveau] ?? 9) - (RANG_NIVEAU[b.niveau] ?? 9)
    || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// Les vigilances qui concernent un séjour : la sienne, celles de ses
// occupants et celles des fiches hôtes de ses personnes (la principale et
// celles des occupants reliés à leur fiche).
export function vigilancesDuSejour(vigilances, sejour, { occupants = [], jour = null } = {}) {
  if (!sejour) return [];
  const siens = occupants.filter((o) => o.sejourId === sejour.id);
  const idsOccupants = new Set(siens.map((o) => o.id));
  const idsHotes = new Set([sejour.hoteId, ...siens.map((o) => o.hoteId)].filter(Boolean));
  return trierVigilances((vigilances || []).filter((v) => vigilanceActive(v, jour) && (
    v.sejourId === sejour.id
    || (v.occupantId && idsOccupants.has(v.occupantId))
    || (v.hoteId && idsHotes.has(v.hoteId))
  )));
}

// Les vigilances d'une chambre pour le jour : celles posées sur la chambre et
// celles des séjours qui l'occupent ce jour-là (arrivée, nuit, départ).
export function vigilancesDeLaChambre(vigilances, chambreId, { sejoursDuJour = [], occupants = [], jour = null } = {}) {
  const parSejour = sejoursDuJour.filter(Boolean).flatMap((s) => vigilancesDuSejour(vigilances, s, { occupants, jour }));
  const surChambre = chambreId ? (vigilances || []).filter((v) => v.chambreId === chambreId && vigilanceActive(v, jour)) : [];
  const vues = new Set();
  return trierVigilances([...parSejour, ...surChambre].filter((v) => (vues.has(v.id) ? false : vues.add(v.id))));
}

// Ce qu'un service voit : ce qui lui est destiné. La réception et la
// direction voient tout. `pole` : poleDuRole du rôle, ou 'direction'.
// Une case de grille par chambre (Hébergement, Étages) : les séjours du jour
// de la chambre (nuit, arrivée, départ pas encore fait) et ce qui est posé sur
// la chambre. dims : dimensionsDesChambres() ; rend Map(chambreId, liste).
export function vigilancesParChambre(dims, vigilances, { occupants = [], jour = null } = {}) {
  const out = new Map();
  if (!vigilances?.length) return out;
  for (const d of dims || []) {
    const sejoursDuJour = [d.sejourNuit, d.arrivee, d.depart && d.depart.statut !== 'parti' ? d.depart : null];
    const liste = vigilancesDeLaChambre(vigilances, d.chambre.id, { sejoursDuJour, occupants, jour });
    if (liste.length) out.set(d.chambre.id, liste);
  }
  return out;
}

// Ce que la cuisine et la salle doivent savoir (couverts, room service).
export const pourLaCuisineEtLaSalle = (vigilances) => (vigilances || [])
  .filter((v) => (v.services || []).some((s) => s === 'cuisine' || s === 'restaurant'));

export function pourLeService(vigilances, pole) {
  if (!pole || SERVICES_TOUT_LIRE.includes(pole)) return [...(vigilances || [])];
  return (vigilances || []).filter((v) => (v.services || []).includes(pole));
}

// Une case : le pictogramme seul, le plus grave d'abord, deux niveaux au plus.
// Rend [{ niveau, label }] ; label pour le lecteur d'écran (« Vigilance
// critique : arachides, Lena Keller »).
export function pictosDeCase(vigilances, max = 2) {
  const tries = trierVigilances(vigilances);
  const out = [];
  for (const v of tries) {
    const deja = out.find((p) => p.niveau === v.niveau);
    if (deja) { deja.label += `, ${titreCourt(v)}`; continue; }
    if (out.length >= max) continue;
    out.push({ niveau: v.niveau, label: `${niveauDe(v.niveau).label} : ${titreCourt(v)}` });
  }
  return out;
}

// « Arachides, Lena Keller (8 ans) » : le titre et la personne.
export function titreCourt(v) {
  if (!v) return '';
  return v.personne ? `${v.libelle}, ${v.personne}` : v.libelle;
}

// Les allergies d'une fiche qu'aucune alerte affichée ne nomme déjà : une alerte
// critique qui dit « Gluten, maladie cœliaque » n'a pas « Gluten » écrit au-dessus
// d'elle. Au moindre doute (un autre mot, une intolérance, l'alerte d'une autre
// personne du séjour), le mot reste.
const motSimple = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function allergiesSansAlerte(texte, vigilances, nom = '') {
  const deLHote = (v) => v.cibleType !== 'occupant' && (!v.personne || motSimple(v.personne) === motSimple(nom));
  const nommees = new Set((vigilances || []).filter((v) => v.niveau === 'critique' && estAlimentaire(v) && deLHote(v))
    .flatMap((v) => String(v.libelle || '').split(',').map(motSimple)));
  return String(texte || '').split(/[,;]/).map((t) => t.trim()).filter((t) => t && !nommees.has(motSimple(t))).join(', ');
}

// Une lecture est attendue de la cuisine pour une allergie critique qui lui
// est destinée.
export const attendLectureCuisine = (v) => v?.niveau === 'critique' && estAlimentaire(v) && (v.services || []).includes('cuisine');

// Lecture par un service : la première confirmation (qui, quand), ou null.
export function lecturePar(v, lectures, pole) {
  return (lectures || []).filter((l) => l.vigilanceId === v.id && l.pole === pole)
    .sort((a, b) => String(a.luAt || '').localeCompare(String(b.luAt || '')))[0] || null;
}

// Valeurs d'insertion d'une vigilance depuis le formulaire, ou { erreur }.
//   f : { niveau, nature, personneCle, personneTexte, allergenes, libelle,
//         consignes, services, ficheHote, fin }
//   ctx : { sejour, chambre, hote, personnes: [{ cle, nom, occupantId, hoteId }] }
// La cible : l'occupant choisi, sinon la fiche hôte (avec l'accord du
// client, pour ses prochains séjours), sinon le séjour, sinon la chambre.
export function valeursVigilance(f, ctx) {
  const libelle = String(f.libelle || '').trim();
  const allergenes = [...new Set(f.allergenes || [])];
  if (!libelle) return { erreur: 'Donnez un titre court à la vigilance (par exemple : Arachides).' };
  if (libelle.length > 200) return { erreur: 'Le titre tient en 200 caractères.' };
  if (!NIVEAUX_ID[f.niveau]) return { erreur: 'Choisissez un niveau.' };
  if (!NATURES_ID[f.nature]) return { erreur: 'Choisissez le type de signalement.' };
  const personnes = ctx.personnes || [];
  const choisie = personnes.find((p) => p.cle === f.personneCle) || null;
  const texte = String(f.personneTexte || '').trim();
  const alimentaire = estAlimentaire({ nature: f.nature });
  // 16.5 : personne concernée obligatoire quand la chambre a plusieurs occupants.
  const plusieurs = (Number(ctx.sejour?.nbAdultes) || 0) + (Number(ctx.sejour?.nbEnfants) || 0) > 1;
  if ((f.nature === 'allergie_alimentaire' || f.nature === 'intolerance') && plusieurs && !choisie && !texte) {
    return { erreur: 'Plusieurs personnes occupent cette chambre. Précisez de qui il s’agit.' };
  }
  const services = (f.services || []).filter((s) => SERVICES_ID[s]);
  const personne = (choisie?.nom || texte || '').slice(0, 120) || null;
  const base = {
    niveau: f.niveau,
    nature: f.nature,
    personne,
    allergenes: alimentaire ? allergenes : [],
    libelle,
    consignes: String(f.consignes || '').trim() || null,
    services,
    fin: f.fin || null,
  };
  if (f.ficheHote) {
    const hoteId = choisie?.hoteId || (!choisie ? ctx.hote?.id : null) || null;
    if (!hoteId) return { erreur: 'Cette personne n’a pas de fiche hôte. Vous retrouverez ce point de vigilance uniquement dans ce séjour.' };
    // Le séjour où elle est née est gardé aussi : pendant ce séjour, chaque
    // service la retrouve sans lire les fiches des occupants.
    return { valeurs: { ...base, cible_type: 'hote', hote_id: hoteId, sejour_id: ctx.sejour?.id || null, consentement: true } };
  }
  // Une vigilance d'occupant porte aussi son séjour : les services qui ne lisent
  // pas sejour_occupants (cuisine, étages) la retrouvent par le séjour.
  if (choisie?.occupantId) return { valeurs: { ...base, cible_type: 'occupant', occupant_id: choisie.occupantId, sejour_id: ctx.sejour?.id || null, consentement: false } };
  if (ctx.sejour?.id) return { valeurs: { ...base, cible_type: 'sejour', sejour_id: ctx.sejour.id, consentement: false } };
  if (ctx.chambre?.id) return { valeurs: { ...base, cible_type: 'chambre', chambre_id: ctx.chambre.id, consentement: false } };
  return { erreur: 'Aucun séjour ni aucune chambre ne sont associés à ce point de vigilance.' };
}

// Les personnes qu'on peut nommer : l'hôte principal, puis les occupants
// saisis (âge à côté du nom pour un enfant).
export function personnesDuSejour(sejour, { hote = null, occupants = [], ageAu = null, jour = null } = {}) {
  if (!sejour) return [];
  const out = [];
  const nomDe = (p) => `${p?.prenom || ''} ${p?.nom || ''}`.trim();
  if (hote) out.push({ cle: `hote:${hote.id}`, nom: nomDe(hote) || sejour.nomHote, hoteId: hote.id, occupantId: null });
  for (const o of occupants.filter((x) => x.sejourId === sejour.id)) {
    if (o.hoteId && hote && o.hoteId === hote.id) {
      const p = out.find((x) => x.hoteId === hote.id);
      if (p) p.occupantId = o.id;
      continue;
    }
    const age = ageAu && o.dateNaissance ? ageAu(o.dateNaissance, jour) : null;
    const nom = nomDe(o);
    if (!nom) continue;
    out.push({ cle: `occupant:${o.id}`, nom: age != null && age < 16 ? `${nom} (${age} ${age === 1 ? 'an' : 'ans'})` : nom, hoteId: o.hoteId || null, occupantId: o.id });
  }
  return out;
}
