// ─────────────────────────────────────────────────────────────────────────────
// Contrôles stricts (refonte Hôtel, lot 5, migration H13, dossier du
// 04.12.2026, sections 16.4 et 18). Fonctions pures, sans React ni Supabase :
// ce qui bloque une chambre, ce qu'une personne peut faire sur un contrôle,
// l'état de sa checklist. Les lignes viennent de la table controles, mappées
// en camelCase par mapControle.
//
// La base tient chaque règle (controles_garde, controle_valider,
// controle_geste, controle_deroger) : ces fonctions n'en sont que le reflet,
// pour ne montrer que les gestes que la base acceptera.
// ─────────────────────────────────────────────────────────────────────────────

export const STATUTS_CONTROLE = [
  { id: 'a_faire', label: 'À faire', ton: 'warning' },
  { id: 'en_cours', label: 'En cours', ton: 'info' },
  { id: 'a_valider', label: 'À valider', ton: 'info' },
  { id: 'conforme', label: 'Conforme', ton: 'success' },
  { id: 'non_conforme', label: 'Non conforme', ton: 'danger' },
  { id: 'bloque', label: 'Bloqué', ton: 'danger' },
  { id: 'annule', label: 'Annulé', ton: 'neutre' },
];

export const RESULTATS_POINT = [
  { id: 'conforme', label: 'Conforme' },
  { id: 'non_conforme', label: 'Non conforme' },
  { id: 'sans_objet', label: 'Sans objet' },
];

// Types d'intervention qu'une checklist de ménage peut viser (sops.menage_types).
export const TYPES_MENAGE = [
  { id: 'depart', label: 'Départ' },
  { id: 'recouche', label: 'Recouche' },
  { id: 'preparation_arrivee', label: "Préparation d'arrivée" },
  { id: 'a_blanc', label: 'À blanc' },
];

const OUVERTS = ['a_faire', 'en_cours', 'a_valider', 'bloque'];
const DIRECTION = ['consultant', 'patron'];

export function mapControle(r) {
  return {
    id: r.id, chambreId: r.chambre_id || null, interventionId: r.intervention_id || null, sopId: r.sop_id || null,
    titre: r.titre || '', pole: r.pole || 'etages', consignes: r.consignes || '',
    points: Array.isArray(r.points) ? r.points : [], bloque: Array.isArray(r.bloque) ? r.bloque : [],
    statut: r.statut || 'a_faire', assignee: r.assignee || null, valideur: r.valideur || null, valideurRole: r.valideur_role || null,
    doubleValidation: r.double_validation === true, photoRequise: r.photo_requise === true, photoChemin: r.photo_chemin || null,
    echeance: r.echeance || null, commentaire: r.commentaire || '', actionCorrective: r.action_corrective || '', motif: r.motif || '',
    executants: Array.isArray(r.executants) ? r.executants : [], executePar: r.execute_par || null, executeAt: r.execute_at || null,
    validePar: r.valide_par || null, valideAt: r.valide_at || null,
    derogationPar: r.derogation_par || null, derogationAt: r.derogation_at || null, derogationMotif: r.derogation_motif || '',
    origine: r.origine || 'manuel', statutPar: r.statut_par || null, statutAt: r.statut_at || null,
    createdBy: r.created_by || null, createdAt: r.created_at || null, updatedAt: r.updated_at || null,
  };
}

export function mapControleJournal(r) {
  return {
    id: r.id, controleId: r.controle_id, chambreId: r.chambre_id || null, action: r.action || '',
    ancien: r.ancien || null, nouveau: r.nouveau || null, par: r.par || null, at: r.at || null, motif: r.motif || '',
  };
}

export const controleOuvert = (c) => Boolean(c) && OUVERTS.includes(c.statut);

// Miroir de hotel_controles_bloquants : un contrôle qui bloque « chambre
// prête », sans dérogation, ni conforme ni annulé. Un contrôle né d'une
// intervention et déclaré non conforme ne bloque plus : la reprise en crée un
// autre à la fin du ménage.
export function controleBloquant(c) {
  if (!c || !c.bloque.includes('chambre_prete') || c.derogationAt) return false;
  if (c.statut === 'conforme' || c.statut === 'annule') return false;
  return !(c.statut === 'non_conforme' && c.interventionId);
}

export const bloquantsDeLaChambre = (controles, chambreId) => (controles || []).filter((c) => c.chambreId === chambreId && controleBloquant(c));

// Le contrôle ouvert né d'une intervention, s'il existe (le plus récent).
export function controleDeLIntervention(controles, interventionId) {
  if (!interventionId) return null;
  return (controles || [])
    .filter((c) => c.interventionId === interventionId && controleOuvert(c))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
}

// État de la checklist : réponses manquantes, non conformes, critiques non conformes.
export function etatChecklist(points) {
  const liste = Array.isArray(points) ? points : [];
  const sansReponse = liste.filter((p) => p.resultat == null).length;
  const nonConformes = liste.filter((p) => p.resultat === 'non_conforme');
  return {
    total: liste.length,
    repondus: liste.length - sansReponse,
    sansReponse,
    nonConformes: nonConformes.length,
    critiquesNonConformes: nonConformes.filter((p) => p.critique === true).length,
  };
}

// La checklist avec la réponse d'un point changée ; rien d'autre ne bouge
// (la base refuse une checklist dont la forme change : CHECKLIST_FIGEE).
export function repondrePoint(points, id, resultat) {
  return (points || []).map((p) => (p.id === id ? { ...p, resultat: resultat || null } : p));
}

// Points rangés par section, dans l'ordre de la checklist.
export function pointsParSection(points) {
  const sections = [];
  for (const p of points || []) {
    const titre = p.section || '';
    let s = sections[sections.length - 1];
    if (!s || s.titre !== titre) { s = { titre, points: [] }; sections.push(s); }
    s.points.push(p);
  }
  return sections;
}

// Qui remplit : qui gère les contrôles, ou la personne qui en est chargée,
// tant que le contrôle est à faire ou en cours (controles_garde).
export function peutRemplir(c, { userId = null, gere = false } = {}) {
  if (!c || (c.statut !== 'a_faire' && c.statut !== 'en_cours')) return false;
  return gere || (Boolean(userId) && c.assignee === userId);
}

// Qui décide (controle_valider) : la direction, sinon le valideur désigné,
// sinon le rôle désigné, sinon le droit Inspecter.
export function peutDecider(c, { userId = null, role = null, inspecte = false } = {}) {
  if (!c) return false;
  if (DIRECTION.includes(role)) return true;
  if (c.valideur) return Boolean(userId) && c.valideur === userId;
  if (c.valideurRole) return role === c.valideurRole;
  return inspecte;
}

// Décisions offertes : « soumettre » (envoyer à la validation) pour un
// contrôle à double validation, puis conforme et non conforme pour qui
// décide, jamais pour qui l'a rempli quand la double validation est demandée.
export function decisionsPossibles(c, ctx = {}) {
  if (!c) return [];
  const { userId = null } = ctx;
  if (c.doubleValidation) {
    if (c.statut === 'a_faire' || c.statut === 'en_cours') return peutRemplir(c, ctx) ? ['soumettre'] : [];
    if (c.statut === 'a_valider' && peutDecider(c, ctx) && !(userId && c.executants.includes(userId))) return ['conforme', 'non_conforme'];
    return [];
  }
  if (['a_faire', 'en_cours', 'a_valider'].includes(c.statut) && peutDecider(c, ctx)) return ['conforme', 'non_conforme'];
  return [];
}

// Ce qui manque avant une décision, en phrases courtes. Vide : la base acceptera.
export function manquesAvant(c, decision, note = '') {
  if (!c) return [];
  const etat = etatChecklist(c.points);
  const avecNote = Boolean(String(note || c.commentaire || '').trim());
  const manques = [];
  if (decision === 'non_conforme') {
    if (!avecNote) manques.push('Dites ce qui n\'est pas conforme dans la note.');
    return manques;
  }
  if (etat.sansReponse > 0) manques.push('Répondez à chaque point de la checklist.');
  if (decision === 'conforme' && etat.critiquesNonConformes > 0) manques.push('Un point critique est non conforme : le contrôle ne peut pas être validé.');
  if (etat.nonConformes > 0 && !avecNote) manques.push('Une note est demandée quand un point est non conforme.');
  if (c.photoRequise && !c.photoChemin) manques.push('Ce contrôle demande une photo.');
  return manques;
}

// Gestes autour du contrôle (controle_geste et controle_deroger).
//   bloquer, debloquer : qui remplit ;
//   rouvrir : un contrôle écrit à la main, non conforme, par qui gère ;
//   annuler : qui gère, et la direction seule pour un contrôle qui bloque la chambre ;
//   deroger : la direction, sur un contrôle qui bloque encore la chambre.
export function gestesControle(c, { userId = null, role = null, gere = false } = {}) {
  if (!c) return [];
  const direction = DIRECTION.includes(role);
  const gestes = [];
  if ((c.statut === 'a_faire' || c.statut === 'en_cours') && (gere || (userId && c.assignee === userId))) gestes.push('bloquer');
  if (c.statut === 'bloque' && (gere || (userId && c.assignee === userId))) gestes.push('debloquer');
  if (c.statut === 'non_conforme' && !c.interventionId && gere) gestes.push('rouvrir');
  const bloquePiece = c.bloque.includes('chambre_prete') && !c.derogationAt;
  if (c.statut !== 'conforme' && c.statut !== 'annule' && (bloquePiece ? direction : gere)) gestes.push('annuler');
  if (direction && controleBloquant(c)) gestes.push('deroger');
  return gestes;
}

export const LIBELLES_GESTES_CONTROLE = {
  soumettre: 'Envoyer à la validation',
  conforme: 'Conforme',
  non_conforme: 'Non conforme',
  bloquer: 'Mettre en attente',
  debloquer: 'Reprendre le contrôle',
  rouvrir: 'Refaire le contrôle',
  annuler: 'Annuler le contrôle',
  deroger: 'Déroger',
};

export const GESTES_CONTROLE_AVEC_MOTIF = ['bloquer', 'annuler', 'deroger'];

// Chemin d'une photo de contrôle dans le bucket privé, comme la base l'exige
// (PHOTO_CHEMIN) : <établissement>/<contrôle>/<uuid>.<jpg|png|webp>.
export function cheminPhotoControle(etabId, controleId, uuid, type = 'image/jpeg') {
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  return `${etabId}/${controleId}/${uuid}.${ext}`;
}

// Points d'une checklist depuis les sections d'une SOP, comme le déclencheur
// interventions_controles : un point par étape nommée, identifiant
// « section-étape » compté depuis 1, au plus cent points.
export function pointsDepuisSop(sop) {
  const points = [];
  (Array.isArray(sop?.sections) ? sop.sections : []).forEach((sec, si) => {
    (Array.isArray(sec?.etapes) ? sec.etapes : []).forEach((e, ei) => {
      const libelle = typeof e?.label === 'string' ? e.label.trim().slice(0, 300) : '';
      if (!libelle) return;
      points.push({
        id: `${si + 1}-${ei + 1}`, libelle, critique: e.critique === true,
        section: String(sec?.titre || '').trim().slice(0, 200) || null, resultat: null, note: null,
      });
    });
  });
  return points.slice(0, 100);
}
