// ─────────────────────────────────────────────────────────────────────────────
// Interventions de ménage (refonte Hôtel, lot 3, dossier du 04.12.2026,
// sections 16.1 et 16.2). Fonctions pures, sans React ni Supabase : la couleur
// d'une case, les gestes permis sur une intervention, les compteurs qui
// filtrent. Les lignes viennent de la table interventions (migration H11b),
// mappées en camelCase par hotelData.js.
//
// Une chambre résout, elle ne stocke pas : la couleur se lit sur les
// interventions du jour, jamais sur un statut écrit à part. Sans intervention
// (table pas encore posée, jour sans geste prévu), le statut de ménage de la
// chambre sert de repli.
// ─────────────────────────────────────────────────────────────────────────────

export const TYPES_INTERVENTION = {
  recouche: 'Recouche',
  depart: 'Départ',
  preparation_arrivee: "Préparation d'arrivée",
  a_blanc: 'À blanc',
  couverture: 'Couverture',
  linge: 'Linge',
  minibar: 'Minibar',
  supplementaire: 'Supplémentaire',
};

export const STATUTS_INTERVENTION = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  pause: 'En pause',
  a_controler: 'À contrôler',
  conforme: 'Conforme',
  annulee: 'Annulée',
};

// Ces types n'altèrent pas la couleur d'une case : une puce sur la case.
export const TYPES_PUCE = ['couverture', 'linge', 'minibar', 'supplementaire'];
const TYPES_COMPLETS = ['depart', 'preparation_arrivee', 'a_blanc'];
export const STATUTS_OUVERTS = ['a_faire', 'en_cours', 'pause', 'a_controler'];

// Les huit rangs de la section 16.2, dans l'ordre de priorité. `ton` nomme la
// paire de jetons de la case (--case-<ton>-fond, -bord, -encre, app.css).
export const RANGS = [
  { rang: 1, ton: 'hors_service', filtre: 'Hors service' },
  { rang: 2, ton: 'npd', filtre: 'Ne pas déranger' },
  { rang: 3, ton: 'en_cours', filtre: 'En cours' },
  { rang: 4, ton: 'a_controler', filtre: 'À contrôler' },
  { rang: 5, ton: 'a_reprendre', filtre: 'À reprendre' },
  { rang: 6, ton: 'complet', filtre: 'Ménage complet' },
  { rang: 7, ton: 'recouche', filtre: 'Recouche' },
  { rang: 8, ton: 'propre', filtre: 'Prêtes' },
];
const PAR_TON = Object.fromEntries(RANGS.map((r) => [r.ton, r]));

export function interventionsDeLaChambre(rows, chambreId, jour) {
  return (rows || []).filter((i) => i.chambreId === chambreId && i.jour === jour && i.statut !== 'annulee');
}

const estHorsService = (c) => Boolean(c?.horsService) || c?.statutMenage === 'hors_service';

function resultat(ton, libelle, sousTitre = null) {
  return { ...PAR_TON[ton], libelle, sousTitre };
}

// Couleur d'une case.
//   chambre : ligne mappée de chambres ;
//   interventions : celles du jour pour cette chambre (annulées exclues) ;
//   npd : ne pas déranger en cours ;
//   nature : 'recouche' ou 'depart' (repli sans intervention, tournee.js) ;
//   bloquants : contrôles qui bloquent la chambre (lot 5, controles.js).
// Rend { rang, ton, filtre, libelle, sousTitre, puces, ouverte }.
// Lot 5 : une chambre qui serait prête mais qu'un contrôle bloque encore se
// lit « Contrôle à faire », au rang « À contrôler » : la base refuse de la
// dire propre ou inspectée tant que le contrôle n'est pas levé.
export function couleurCase({ chambre, interventions = [], npd = false, nature = 'depart', bloquants = [] }) {
  const colorantes = interventions.filter((i) => !TYPES_PUCE.includes(i.type));
  const ouvertes = colorantes.filter((i) => STATUTS_OUVERTS.includes(i.statut));
  const puces = interventions.filter((i) => TYPES_PUCE.includes(i.type) && STATUTS_OUVERTS.includes(i.statut)).map((i) => i.type);
  const premiere = ouvertes[0] || null;
  // circuit : la chambre a des interventions de remise en état ce jour-là.
  const avec = (r) => ({ ...r, puces, ouverte: premiere, circuit: colorantes.length > 0 });
  const prete = (r) => (bloquants.length ? avec(resultat('a_controler', 'Contrôle à faire', bloquants[0].titre || null)) : r);

  if (estHorsService(chambre)) {
    return avec(resultat('hors_service', 'Hors service', premiere ? TYPES_INTERVENTION[premiere.type] : null));
  }
  if (npd && premiere) return avec(resultat('npd', 'Ne pas déranger', TYPES_INTERVENTION[premiere.type]));
  const enCours = ouvertes.find((i) => i.statut === 'en_cours') || ouvertes.find((i) => i.statut === 'pause');
  if (enCours) return { ...avec(resultat('en_cours', STATUTS_INTERVENTION[enCours.statut], TYPES_INTERVENTION[enCours.type])), ouverte: enCours };
  const aControler = ouvertes.find((i) => i.statut === 'a_controler');
  if (aControler) return { ...avec(resultat('a_controler', 'À contrôler', TYPES_INTERVENTION[aControler.type])), ouverte: aControler };
  const aFaire = ouvertes.filter((i) => i.statut === 'a_faire');
  const reprise = aFaire.find((i) => i.reprises > 0);
  if (reprise) return { ...avec(resultat('a_reprendre', 'À reprendre', TYPES_INTERVENTION[reprise.type])), ouverte: reprise };
  const complet = aFaire.find((i) => TYPES_COMPLETS.includes(i.type));
  if (complet) return { ...avec(resultat('complet', 'Ménage complet', TYPES_INTERVENTION[complet.type])), ouverte: complet };
  const recouche = aFaire.find((i) => i.type === 'recouche');
  if (recouche) return { ...avec(resultat('recouche', 'Recouche')), ouverte: recouche };

  // Rien d'ouvert parmi les interventions : prête, ou repli sur le statut.
  if (colorantes.length > 0) {
    const recoucheFaite = colorantes.some((i) => i.type === 'recouche' && i.statut === 'conforme');
    const libelle = chambre?.statutMenage === 'inspectee' ? 'Inspectée' : recoucheFaite ? 'Recouche faite' : 'Propre';
    return prete(avec(resultat('propre', libelle)));
  }
  switch (chambre?.statutMenage) {
    case 'en_cours': return avec(resultat('en_cours', 'En cours'));
    case 'a_faire': return nature === 'recouche' ? avec(resultat('recouche', 'Recouche')) : avec(resultat('complet', 'Ménage complet'));
    case 'inspectee': return prete(avec(resultat('propre', 'Inspectée')));
    default: return prete(avec(resultat('propre', 'Propre')));
  }
}

// Gestes proposés sur une intervention, dans l'ordre d'affichage. La base
// refuse de même (intervention_geste) : valider et faire reprendre demandent
// le droit Inspecter, annuler la gouvernance des étages.
const GESTES = {
  a_faire: ['commencer'],
  en_cours: ['terminer', 'pause'],
  pause: ['reprendre', 'terminer'],
  a_controler: ['valider', 'refuser'],
};
export const LIBELLES_GESTES = {
  commencer: 'Commencer',
  pause: 'Pause',
  reprendre: 'Reprendre',
  terminer: 'Terminer',
  valider: 'Valider',
  refuser: 'Faire reprendre',
  annuler: 'Annuler',
};
export const GESTES_AVEC_MOTIF = ['refuser', 'annuler'];

export function gestesPossibles(intervention, { peutFaire = false, peutInspecter = false, peutAnnuler = false } = {}) {
  if (!intervention) return [];
  const gestes = (GESTES[intervention.statut] || []).filter((g) => (
    g === 'valider' || g === 'refuser' ? peutInspecter : peutFaire
  ));
  if (peutAnnuler && STATUTS_OUVERTS.includes(intervention.statut)) gestes.push('annuler');
  return gestes;
}

// Compteurs qui filtrent : un par rang présent, dans l'ordre des rangs.
export function compteursCases(cases) {
  return RANGS
    .map((r) => ({ id: r.ton, label: r.filtre, n: cases.filter((c) => c.couleur.ton === r.ton).length }))
    .filter((c) => c.n > 0);
}

export function filtrerCases(cases, filtre) {
  if (!filtre || filtre === 'toutes') return cases;
  return cases.filter((c) => c.couleur.ton === filtre);
}

// Temps de travail d'une intervention, pauses retirées, en minutes entières.
export function minutesTravaillees(i, maintenantMs = Date.now()) {
  if (!i?.debutAt) return null;
  const debut = Date.parse(i.debutAt);
  const fin = i.finAt ? Date.parse(i.finAt) : (i.pauseDepuis ? Date.parse(i.pauseDepuis) : maintenantMs);
  if (!Number.isFinite(debut) || !Number.isFinite(fin)) return null;
  return Math.max(0, Math.round((fin - debut) / 60000 - (i.pauseCumuleeS || 0) / 60));
}
