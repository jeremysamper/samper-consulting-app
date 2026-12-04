// ─────────────────────────────────────────────────────────────────────────────
// Contrôles stricts et demandes vérifiées dans la démo (refonte Hôtel, lot 5,
// migrations H13 et H14). Mêmes refus, mêmes messages et mêmes effets que la
// base : controles_garde, controles_journaliser, controle_valider,
// controle_geste, controle_deroger, interventions_controles,
// chambres_controle_bloquant, sops_menage_garde et demandes_avant_ecriture.
// Les droits suivent les rôles par défaut de user_peut_gerer : la démo n'a
// pas de droits par personne.
//
// Partagé par fauxSupabase.js (écritures directes : garde, puis valeurs que
// pose la base) et rpc.js (gestes). Une erreur levée porte le code de la base.
// ─────────────────────────────────────────────────────────────────────────────

const DIRECTION = ['consultant', 'patron'];
// controles_peut_gerer : Hébergement, Étages ou droit Inspecter.
const ROLES_GERER = ['consultant', 'patron', 'receptionniste', 'gouvernante'];
const ROLES_INSPECTION = ['consultant', 'patron', 'gouvernante'];
const ROLES_DEMANDES = ['consultant', 'patron', 'receptionniste'];
const ROLES_ETAGES = ['consultant', 'patron', 'gouvernante'];
const TYPES_MENAGE = ['recouche', 'depart', 'preparation_arrivee', 'a_blanc'];
const OUVERTS = ['a_faire', 'en_cours', 'a_valider', 'bloque'];
const RE_PHOTO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/;
const RLS = 'new row violates row-level security policy for table "controles"';
const BLOQUANT = 'CONTROLE_BLOQUANT: un contrôle bloque cette chambre ; faites-le valider ou demandez une dérogation à la direction';

const refus = (message, code) => Object.assign(new Error(message), { code });
const pareil = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const roleDe = (db, uid) => (db.profiles || []).find((p) => p.id === uid)?.role || '';
const accede = (db, uid, etab) => ((db.profiles || []).find((p) => p.id === uid)?.etablissement_ids || []).includes(etab);
const gere = (role) => ROLES_GERER.includes(role);
const inspecte = (role) => ROLES_INSPECTION.includes(role);
const note = (v) => (String(v ?? '').trim() || null);

// hotel_controles_bloquants.
export function controleBloque(c) {
  if (!c || !(c.bloque || []).includes('chambre_prete') || c.derogation_at) return false;
  if (c.statut === 'conforme' || c.statut === 'annule') return false;
  return !(c.statut === 'non_conforme' && c.intervention_id);
}
export const bloquantsChambre = (db, chambreId) => (db.controles || []).filter((c) => c.chambre_id === chambreId && controleBloque(c)).length;

const squelette = (points) => JSON.stringify((Array.isArray(points) ? points : [])
  .map((p) => [p?.id ?? null, p?.libelle ?? null, p?.critique === true, p?.section ?? null]));
const sansReponses = (points) => (Array.isArray(points) ? points : []).map((p) => ({ ...p, resultat: null, note: null }));
const pointsValides = (points) => Array.isArray(points) && points.length <= 100 && points.every((p) => p
  && typeof p.id === 'string' && p.id && typeof p.libelle === 'string' && p.libelle.trim() && typeof p.critique === 'boolean');

// Points d'une checklist depuis les sections d'une SOP (interventions_controles).
export function pointsDeSop(sop) {
  const points = [];
  (Array.isArray(sop?.sections) ? sop.sections : []).forEach((sec, si) => {
    (Array.isArray(sec?.etapes) ? sec.etapes : []).forEach((e, ei) => {
      const libelle = typeof e?.label === 'string' ? e.label.trim().slice(0, 300) : '';
      if (!libelle) return;
      points.push({ id: `${si + 1}-${ei + 1}`, libelle, critique: e.critique === true, section: String(sec?.titre || '').trim().slice(0, 200) || null, resultat: null, note: null });
    });
  });
  return points.slice(0, 100);
}

// Ligne du journal des contrôles (controles_journaliser).
export function ligneJournal(c, { id, action, ancien = null, par = null, at, motif = null }) {
  return { id, etablissement_id: c.etablissement_id, controle_id: c.id, chambre_id: c.chambre_id || null, action, ancien, nouveau: c.statut, par, at, motif };
}

// ── Écritures directes sur controles ────────────────────────────────────────

const COLONNES_FIXES = ['etablissement_id', 'chambre_id', 'intervention_id', 'sop_id', 'origine', 'cle', 'created_by', 'created_at'];
const COLONNES_CIRCUIT = ['statut', 'executants', 'execute_par', 'execute_at', 'valide_par', 'valide_at', 'derogation_par', 'derogation_at', 'derogation_motif', 'motif', 'statut_par', 'statut_at'];
const COLONNES_CONTENU = ['points', 'commentaire', 'action_corrective', 'photo_chemin'];
const COLONNES_REGLAGE = ['titre', 'pole', 'consignes', 'assignee', 'valideur', 'valideur_role', 'echeance', 'bloque', 'double_validation', 'photo_requise'];
const change = (n, o, colonnes) => colonnes.some((k) => !pareil(n[k], o[k]));

// controles_insert, controles_update et controles_garde. Rend l'erreur à lever, ou null.
export function refusControle(type, n, o, { db, uid }) {
  if (type === 'DELETE') return refus('permission denied for table controles', '42501');
  if (!uid) return null;
  const role = roleDe(db, uid);
  if (type === 'INSERT') {
    if (!accede(db, uid, n.etablissement_id) || !gere(role)) return refus(RLS, '42501');
    if (n.chambre_id && !(db.chambres || []).some((c) => c.id === n.chambre_id && c.etablissement_id === n.etablissement_id)) {
      return refus("CONTROLE_ETABLISSEMENT: la chambre n'appartient pas à cet établissement", '23514');
    }
    if (n.sop_id && !(db.sops || []).some((s) => s.id === n.sop_id && s.etablissement_id === n.etablissement_id)) {
      return refus("CONTROLE_ETABLISSEMENT: la procédure n'appartient pas à cet établissement", '23514');
    }
    if (!pointsValides(n.points)) return refus('CHECKLIST_INVALIDE: chaque point a un identifiant, un libellé et son caractère critique', '23514');
    if ((n.valideur || n.valideur_role) && !(DIRECTION.includes(role) || inspecte(role))) {
      return refus('VALIDEUR_RESERVE: désigner qui valide un contrôle demande le droit Inspecter ou la direction', '42501');
    }
    return null;
  }
  if (!accede(db, uid, o.etablissement_id) || !(gere(role) || o.assignee === uid)) return refus(RLS, '42501');
  if (change(n, o, COLONNES_FIXES)) return refus("CONTROLE_FIXE: la cible, la procédure et l'origine d'un contrôle ne changent pas", '23514');
  if (squelette(n.points) !== squelette(o.points)) return refus('CHECKLIST_FIGEE: les points d\'un contrôle et leur caractère critique ne changent plus', '23514');
  if (!(o.bloque || []).every((b) => (n.bloque || []).includes(b)) || (o.double_validation && !n.double_validation) || (o.photo_requise && !n.photo_requise)) {
    return refus('CONTROLE_RELACHE: un blocage, une double validation ou une photo demandée ne se retire pas ; la direction peut déroger', '42501');
  }
  if (n.photo_chemin) {
    const seg = String(n.photo_chemin).split('/');
    if (seg.length !== 3 || seg[0] !== n.etablissement_id || seg[1] !== String(n.id) || !RE_PHOTO.test(seg[2])) {
      return refus("PHOTO_CHEMIN: la photo d'un contrôle se range sous <établissement>/<contrôle>/<uuid>.<jpg|png|webp>", '23514');
    }
  }
  if ((!pareil(n.valideur, o.valideur) || !pareil(n.valideur_role, o.valideur_role)) && !(DIRECTION.includes(role) || inspecte(role))) {
    return refus('VALIDEUR_RESERVE: désigner qui valide un contrôle demande le droit Inspecter ou la direction', '42501');
  }
  if (change(n, o, COLONNES_CIRCUIT)) return refus("CONTROLE_CIRCUIT: l'avancement d'un contrôle passe par ses gestes (Envoyer, Valider, Non conforme)", '42501');
  if (change(n, o, COLONNES_CONTENU)) {
    if (!['a_faire', 'en_cours'].includes(o.statut)) return refus("CONTROLE_CLOS: ce contrôle n'est plus en cours ; ses réponses ne changent plus", '42501');
    if (!(gere(role) || o.assignee === uid)) return refus("CONTROLE_RESERVE: remplir un contrôle demande d'en être chargé ou le droit Inspecter", '42501');
  }
  if (change(n, o, COLONNES_REGLAGE)) {
    if (['conforme', 'non_conforme', 'annule'].includes(o.statut)) return refus('CONTROLE_CLOS: un contrôle terminé ne se règle plus', '42501');
    if (!gere(role)) return refus('CONTROLE_REGLAGE_RESERVE: régler un contrôle demande la gouvernance des étages ou le droit Inspecter', '42501');
  }
  return null;
}

// Valeurs que pose controles_garde, après la garde.
export function poserControle(type, ligne, avant, { uid, maintenant, cle }) {
  if (type === 'INSERT' && uid) {
    Object.assign(ligne, {
      intervention_id: null, created_by: uid, statut: 'a_faire', origine: 'manuel', cle, photo_chemin: null, executants: [],
      execute_par: null, execute_at: null, valide_par: null, valide_at: null, derogation_par: null, derogation_at: null,
      derogation_motif: null, motif: null, statut_par: uid, statut_at: maintenant, points: sansReponses(ligne.points),
      created_at: ligne.created_at || maintenant, updated_at: maintenant,
    });
    return;
  }
  if (type !== 'UPDATE' || !avant) return;
  if (uid && avant.statut === 'a_faire' && change(ligne, avant, COLONNES_CONTENU)) {
    Object.assign(ligne, { statut: 'en_cours', statut_par: uid, statut_at: maintenant });
  }
  ligne.updated_at = maintenant;
}

// Ligne de journal d'une écriture directe (création, passage en cours).
export function journalEcriture(type, r, o, { id, uid, maintenant }) {
  if (type === 'INSERT') return ligneJournal(r, { id, action: 'creation', par: uid, at: maintenant });
  if (type === 'UPDATE' && o && r.statut !== o.statut) return ligneJournal(r, { id, action: 'statut', ancien: o.statut, par: uid, at: maintenant });
  return null;
}

// chambres_controle_bloquant : une chambre que bloque un contrôle ne se dit
// pas prête par une écriture directe (propre ou inspectée).
export function refusChambrePrete(db, chambre, statut) {
  if (!chambre || statut === chambre.statut_menage || !['propre', 'inspectee'].includes(statut)) return null;
  return bloquantsChambre(db, chambre.id) > 0 ? refus(BLOQUANT, '23514') : null;
}

// ── sops_menage_garde ───────────────────────────────────────────────────────

const LIBRES_SOP = ['titre', 'description', 'categorie', 'tags', 'frequence', 'updated_at', 'roles_designes', 'rappel_actif', 'rappel_moment', 'rappel_heure', 'rappel_jours'];
const MENAGE_SOP = ['menage_checklist', 'menage_categories', 'menage_types', 'controle_double_validation', 'controle_photo_requise'];
const sansLibres = (r) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => !LIBRES_SOP.includes(k)).sort(([a], [b]) => a.localeCompare(b)));

export function refusSop(type, n, o, { db, uid }) {
  if (!uid) return null;
  let modifie;
  if (type === 'INSERT') modifie = Boolean(n.menage_checklist || (n.menage_categories || []).length || (n.menage_types || []).length || n.controle_double_validation || n.controle_photo_requise);
  else if (type === 'UPDATE') modifie = change(n, o, MENAGE_SOP) || (o.menage_checklist === true && !pareil(sansLibres(n), sansLibres(o)));
  else modifie = o?.menage_checklist === true;
  const role = roleDe(db, uid);
  if (modifie && !(DIRECTION.includes(role) || inspecte(role))) {
    return refus('MENAGE_REGLAGE_RESERVE: une checklist de ménage se règle avec la direction ou le droit Inspecter', '42501');
  }
  return null;
}

// ── demandes_avant_ecriture (H14) ───────────────────────────────────────────

const fini = (s) => s === 'a_verifier' || s === 'faite';

export function refusDemande(type, n, o, { db, uid }) {
  if (type !== 'UPDATE' || !uid || !o) return null;
  const role = roleDe(db, uid);
  if (Boolean(n.verification_requise) !== Boolean(o.verification_requise)) {
    if (fini(o.statut)) return refus("VERIFICATION_FIGEE: la vérification d'une demande finie ne change plus", '42501');
    if (o.verification_requise && !ROLES_DEMANDES.includes(role)) {
      return refus('VERIFICATION_RESERVEE: retirer la vérification demande le droit Modifier des Demandes', '42501');
    }
  }
  if (n.verification_requise && n.statut === 'faite' && o.statut === 'a_verifier') {
    if (o.faite_par && uid === o.faite_par) {
      return refus('VERIFICATION_PAR_EXECUTANT: la vérification revient à une autre personne que celle qui a fait le travail', '42501');
    }
    if (!(o.cree_par === uid || ROLES_DEMANDES.includes(role) || (n.pole === 'etages' && ROLES_ETAGES.includes(role)))) {
      return refus("VERIFICATION_RESERVEE: vérifier une demande revient à qui l'a créée ou à qui gère les Demandes", '42501');
    }
  }
  return null;
}

// Valeurs que pose demandes_avant_ecriture : fin du travail, vérification,
// acceptation signée.
export function poserDemande(type, ligne, avant, { uid, maintenant }) {
  if (type === 'INSERT' && uid) ligne.cree_par = uid;
  if (fini(ligne.statut) && (type === 'INSERT' || !fini(avant?.statut))) {
    ligne.faite_at = ligne.faite_at || maintenant;
    if (uid) ligne.faite_par = uid;
  } else if (type === 'UPDATE' && fini(ligne.statut)) {
    ligne.faite_par = avant?.faite_par ?? null;
    ligne.faite_at = avant?.faite_at ?? null;
  }
  if (!fini(ligne.statut)) { ligne.faite_at = null; ligne.faite_par = null; }
  ligne.verifiee_par = type === 'UPDATE' ? (avant?.verifiee_par ?? null) : null;
  ligne.verifiee_at = type === 'UPDATE' ? (avant?.verifiee_at ?? null) : null;
  if (ligne.verification_requise && ligne.statut === 'faite' && (type === 'INSERT' || avant?.statut !== 'faite')) {
    if (type === 'UPDATE' && avant?.statut === 'a_verifier') { ligne.verifiee_par = uid; ligne.verifiee_at = maintenant; } else ligne.statut = 'a_verifier';
  }
  if (ligne.statut !== 'faite') { ligne.verifiee_par = null; ligne.verifiee_at = null; }
  if (type === 'INSERT') {
    if (ligne.acceptee_par) { ligne.acceptee_par = uid || null; ligne.acceptee_at = uid ? maintenant : null; } else ligne.acceptee_at = null;
  } else if (!pareil(ligne.acceptee_par, avant?.acceptee_par)) {
    if (ligne.acceptee_par) { ligne.acceptee_par = uid || ligne.acceptee_par; ligne.acceptee_at = maintenant; } else ligne.acceptee_at = null;
  } else ligne.acceptee_at = avant?.acceptee_at ?? null;
}

// ── Gestes (RPC) ────────────────────────────────────────────────────────────

const conflit = (c) => ({ resultat: 'conflit', statut: c.statut, par: c.statut_par || null });

// Fabrique les RPC controle_valider, controle_geste et controle_deroger, et
// les effets des gestes d'intervention. outils : { uuid, maintenant, deriver }
// (deriver : statut de ménage de la chambre tiré des interventions, rpc.js).
export function creerRpcControles({ uuid, maintenant, deriver }) {
  const lire = (ctx, id) => {
    const c = (ctx.db.controles || []).find((x) => x.id === id);
    if (!c || !accede(ctx.db, ctx.uid, c.etablissement_id)) throw refus('CONTROLE_INCONNU: contrôle introuvable', 'P0002');
    return c;
  };
  const tracer = (ctx, c, action, ancien, motif = null) => {
    ctx.inserer('controles_journal', ligneJournal(c, { id: uuid(), action, ancien, par: ctx.uid, at: maintenant(), motif }));
  };
  // controles_avancer_intervention.
  const avancer = (ctx, ivId, cible, action, motif = null) => {
    const iv = (ctx.db.interventions || []).find((x) => x.id === ivId);
    if (!iv || iv.statut !== 'a_controler') return;
    const at = maintenant();
    const valeurs = cible === 'conforme'
      ? { statut: 'conforme', pause_depuis: null, statut_par: ctx.uid, statut_at: at, updated_at: at }
      : { statut: 'a_faire', fin_at: null, pause_depuis: null, reprises: (iv.reprises || 0) + 1, motif: motif ? String(motif).slice(0, 500) : iv.motif, statut_par: ctx.uid, statut_at: at, updated_at: at };
    ctx.maj('interventions', iv, valeurs);
    ctx.inserer('interventions_journal', { etablissement_id: iv.etablissement_id, intervention_id: iv.id, chambre_id: iv.chambre_id, action, ancien: 'a_controler', nouveau: iv.statut, par: ctx.uid, at, geste_at: at, motif });
    if (cible === 'a_faire') clore(ctx, iv, 'reprise', 'non_conforme', motif);
    deriver(ctx, iv.chambre_id, iv.jour);
  };
  // Contrôles encore ouverts d'une intervention reprise ou annulée.
  const clore = (ctx, iv, action, statut, motif) => {
    for (const c of (ctx.db.controles || []).filter((x) => x.intervention_id === iv.id && OUVERTS.includes(x.statut))) {
      const ancien = c.statut;
      const at = maintenant();
      const valeurs = statut === 'non_conforme'
        ? { statut, commentaire: c.commentaire || (motif ? String(motif).slice(0, 1000) : null), valide_par: ctx.uid, valide_at: at }
        : { statut, motif: `Intervention annulée${motif ? ` : ${motif}` : ''}`.slice(0, 500) };
      ctx.maj('controles', c, { ...valeurs, statut_par: ctx.uid, statut_at: at, updated_at: at });
      tracer(ctx, c, action, ancien, statut === 'annule' ? c.motif : c.commentaire);
    }
  };

  const rpc = {
    controle_valider(ctx, a) {
      if (!ctx.uid) throw refus('CONTROLE_RESERVE: connexion requise', '42501');
      if (!['soumettre', 'conforme', 'non_conforme'].includes(a.p_decision)) throw refus('DECISION_INCONNUE: soumettre, conforme ou non_conforme', '22023');
      let texte = note(a.p_commentaire);
      if ((texte || '').length > 1000) throw refus('NOTE_TROP_LONGUE: 1000 caractères au plus', '22001');
      const c = lire(ctx, a.p_controle_id);
      if (a.p_etat_attendu && c.statut !== a.p_etat_attendu) return conflit(c);
      const role = roleDe(ctx.db, ctx.uid);
      const points = Array.isArray(c.points) ? c.points : [];
      const sansReponse = points.filter((p) => p.resultat == null).length;
      const nc = points.filter((p) => p.resultat === 'non_conforme');
      texte = texte || note(c.commentaire);
      const at = maintenant();
      if (a.p_decision === 'soumettre') {
        if (!c.double_validation) throw refus('SANS_DOUBLE_VALIDATION: ce contrôle se valide directement', '22023');
        if (!['a_faire', 'en_cours'].includes(c.statut)) return conflit(c);
        if (!(gere(role) || c.assignee === ctx.uid)) throw refus("CONTROLE_RESERVE: remplir un contrôle demande d'en être chargé ou le droit Inspecter", '42501');
        if (sansReponse) throw refus('POINTS_SANS_REPONSE: chaque point de la checklist demande une réponse', '23514');
        if (nc.length && !texte) throw refus('NOTE_REQUISE: une note est demandée quand un point est non conforme', '23514');
        if (c.photo_requise && !c.photo_chemin) throw refus('PHOTO_REQUISE: ce contrôle demande une photo', '23514');
        const ancien = c.statut;
        ctx.maj('controles', c, {
          statut: 'a_valider', commentaire: texte, executants: (c.executants || []).includes(ctx.uid) ? c.executants : [...(c.executants || []), ctx.uid],
          execute_par: ctx.uid, execute_at: at, statut_par: ctx.uid, statut_at: at, updated_at: at,
        });
        tracer(ctx, c, 'soumettre', ancien);
        return { resultat: 'applique', statut: 'a_valider' };
      }
      if (c.double_validation) {
        if (c.statut !== 'a_valider') {
          if (['a_faire', 'en_cours'].includes(c.statut)) throw refus("DOUBLE_VALIDATION: envoyez d'abord le contrôle à la validation", '23514');
          return conflit(c);
        }
        if ((c.executants || []).includes(ctx.uid)) throw refus("DOUBLE_VALIDATION: le valideur n'est pas la personne qui a fait le contrôle", '42501');
      } else if (!['a_faire', 'en_cours', 'a_valider'].includes(c.statut)) return conflit(c);
      const decide = DIRECTION.includes(role) ? true
        : c.valideur ? c.valideur === ctx.uid
          : c.valideur_role ? role === c.valideur_role
            : inspecte(role);
      if (!decide) throw refus("VALIDATION_RESERVEE: valider ce contrôle demande d'en être le valideur ou le droit Inspecter", '42501');
      if (a.p_decision === 'conforme') {
        if (sansReponse) throw refus('POINTS_SANS_REPONSE: chaque point de la checklist demande une réponse', '23514');
        if (nc.some((p) => p.critique === true)) throw refus('POINT_CRITIQUE: un point critique est non conforme ; le contrôle ne se valide pas', '23514');
        if (nc.length && !texte) throw refus('NOTE_REQUISE: une note est demandée quand un point est non conforme', '23514');
        if (c.photo_requise && !c.photo_chemin) throw refus('PHOTO_REQUISE: ce contrôle demande une photo', '23514');
      } else if (!texte) throw refus("NOTE_REQUISE: dites ce qui n'est pas conforme", '23514');
      const cible = a.p_decision;
      const ancien = c.statut;
      ctx.maj('controles', c, {
        statut: cible, commentaire: texte,
        executants: c.double_validation || (c.executants || []).includes(ctx.uid) ? c.executants : [...(c.executants || []), ctx.uid],
        execute_par: c.execute_par || ctx.uid, execute_at: c.execute_at || at, valide_par: ctx.uid, valide_at: at,
        statut_par: ctx.uid, statut_at: at, updated_at: at,
      });
      tracer(ctx, c, cible, ancien, cible === 'non_conforme' ? texte : null);
      if (c.intervention_id) {
        if (cible === 'non_conforme') avancer(ctx, c.intervention_id, 'a_faire', 'refuser', texte);
        else if (bloquantsChambre(ctx.db, c.chambre_id) === 0) avancer(ctx, c.intervention_id, 'conforme', 'valider');
      }
      return { resultat: 'applique', statut: cible };
    },

    controle_geste(ctx, a) {
      if (!ctx.uid) throw refus('CONTROLE_RESERVE: connexion requise', '42501');
      const sources = { bloquer: ['a_faire', 'en_cours'], debloquer: ['bloque'], rouvrir: ['non_conforme'], annuler: ['a_faire', 'en_cours', 'a_valider', 'bloque', 'non_conforme'] }[a.p_action];
      if (!sources) throw refus('GESTE_INCONNU: geste de contrôle inconnu', '22023');
      const motif = note(a.p_motif);
      if ((a.p_action === 'bloquer' || a.p_action === 'annuler') && !motif) throw refus('MOTIF_REQUIS: un motif est demandé pour bloquer ou annuler un contrôle', '22023');
      if ((motif || '').length > 500) throw refus('MOTIF_TROP_LONG: 500 caractères au plus', '22001');
      const c = lire(ctx, a.p_controle_id);
      if (!sources.includes(c.statut) || (a.p_etat_attendu && c.statut !== a.p_etat_attendu)) return conflit(c);
      const role = roleDe(ctx.db, ctx.uid);
      if ((a.p_action === 'bloquer' || a.p_action === 'debloquer') && !(gere(role) || c.assignee === ctx.uid)) {
        throw refus("CONTROLE_RESERVE: bloquer un contrôle demande d'en être chargé ou le droit Inspecter", '42501');
      }
      if (a.p_action === 'rouvrir') {
        if (c.intervention_id) throw refus('CONTROLE_REPRISE: un contrôle après ménage se refait à la fin de la reprise', '23514');
        if (!gere(role)) throw refus('CONTROLE_RESERVE: rouvrir un contrôle demande le droit Inspecter ou la gouvernance des étages', '42501');
      }
      if (a.p_action === 'annuler') {
        if ((c.bloque || []).includes('chambre_prete') && !c.derogation_at) {
          if (!DIRECTION.includes(role)) throw refus('DIRECTION_RESERVEE: annuler un contrôle qui bloque la chambre est réservé à la direction', '42501');
        } else if (!gere(role)) throw refus('CONTROLE_RESERVE: annuler un contrôle demande la gouvernance des étages', '42501');
      }
      const cible = { bloquer: 'bloque', annuler: 'annule', rouvrir: 'a_faire' }[a.p_action]
        || ((c.points || []).some((p) => p.resultat != null) ? 'en_cours' : 'a_faire');
      const ancien = c.statut;
      const at = maintenant();
      const rouvrir = a.p_action === 'rouvrir';
      ctx.maj('controles', c, {
        statut: cible, motif: a.p_action === 'bloquer' || a.p_action === 'annuler' ? motif : c.motif,
        points: rouvrir ? sansReponses(c.points) : c.points, executants: rouvrir ? [] : c.executants,
        execute_par: rouvrir ? null : c.execute_par, execute_at: rouvrir ? null : c.execute_at,
        valide_par: rouvrir ? null : c.valide_par, valide_at: rouvrir ? null : c.valide_at,
        photo_chemin: rouvrir ? null : c.photo_chemin, statut_par: ctx.uid, statut_at: at, updated_at: at,
      });
      tracer(ctx, c, a.p_action, ancien, cible === 'annule' || cible === 'bloque' ? motif : null);
      return { resultat: 'applique', statut: cible };
    },

    controle_deroger(ctx, a) {
      if (!ctx.uid) throw refus('DIRECTION_RESERVEE: connexion requise', '42501');
      const motif = note(a.p_motif);
      if (!motif) throw refus('MOTIF_REQUIS: une dérogation demande un motif', '22023');
      if (motif.length > 500) throw refus('MOTIF_TROP_LONG: 500 caractères au plus', '22001');
      const c = lire(ctx, a.p_controle_id);
      if (!DIRECTION.includes(roleDe(ctx.db, ctx.uid))) throw refus('DIRECTION_RESERVEE: une dérogation est réservée à la direction', '42501');
      if (!(c.bloque || []).includes('chambre_prete') || c.derogation_at || ['conforme', 'annule'].includes(c.statut)) return conflit(c);
      const at = maintenant();
      ctx.maj('controles', c, { derogation_par: ctx.uid, derogation_at: at, derogation_motif: motif, updated_at: at });
      tracer(ctx, c, 'derogation', c.statut, motif);
      if (c.intervention_id && bloquantsChambre(ctx.db, c.chambre_id) === 0) avancer(ctx, c.intervention_id, 'conforme', 'deroger');
      return { resultat: 'applique', statut: c.statut, derogation: true };
    },
  };

  // interventions_controles, avant le geste : une intervention de ménage ne
  // passe pas conforme tant qu'un contrôle bloque la chambre.
  const refusIntervention = (ctx, iv, cible) => (TYPES_MENAGE.includes(iv.type) && cible === 'conforme' && bloquantsChambre(ctx.db, iv.chambre_id) > 0
    ? refus(BLOQUANT, '23514') : null);

  // interventions_controles, après le geste : contrôle créé depuis la
  // checklist de ménage à « à contrôler », clos à la reprise ou à l'annulation.
  const apresIntervention = (ctx, iv, ancien) => {
    if (!TYPES_MENAGE.includes(iv.type) || iv.statut === ancien) return;
    if (iv.statut === 'a_controler') {
      const categorie = (ctx.db.chambres || []).find((c) => c.id === iv.chambre_id)?.categorie || null;
      const sop = (ctx.db.sops || [])
        .filter((s) => s.etablissement_id === iv.etablissement_id && s.menage_checklist === true && s.actif !== false
          && (!(s.menage_categories || []).length || s.menage_categories.includes(categorie))
          && (!(s.menage_types || []).length || s.menage_types.includes(iv.type)))
        .sort((x, y) => Number((y.menage_categories || []).length > 0) - Number((x.menage_categories || []).length > 0)
          || Number((y.menage_types || []).length > 0) - Number((x.menage_types || []).length > 0)
          || (x.ordre ?? Infinity) - (y.ordre ?? Infinity) || String(x.created_at || '').localeCompare(String(y.created_at || '')) || String(x.id).localeCompare(String(y.id)))[0];
      if (!sop) return;
      const cle = `intervention:${iv.id}:${iv.reprises || 0}`;
      if ((ctx.db.controles || []).some((c) => c.cle === cle)) return;
      const double = sop.controle_double_validation === true;
      const assignee = double && (ctx.db.profiles || []).some((p) => p.id === iv.assignee && (p.etablissement_ids || []).includes(iv.etablissement_id)) ? iv.assignee : null;
      const at = maintenant();
      const c = ctx.inserer('controles', {
        id: uuid(), etablissement_id: iv.etablissement_id, chambre_id: iv.chambre_id, intervention_id: iv.id, sop_id: sop.id,
        titre: String(sop.titre || '').trim().slice(0, 200) || 'Contrôle après ménage', pole: 'etages', consignes: null,
        points: pointsDeSop(sop), bloque: ['chambre_prete'], statut: 'a_faire', assignee, valideur: null, valideur_role: null,
        double_validation: double, photo_requise: sop.controle_photo_requise === true, photo_chemin: null, echeance: null,
        commentaire: null, action_corrective: null, motif: null, executants: [], execute_par: null, execute_at: null,
        valide_par: null, valide_at: null, derogation_par: null, derogation_at: null, derogation_motif: null,
        origine: 'intervention', cle, statut_par: ctx.uid, statut_at: at, created_by: ctx.uid, created_at: at, updated_at: at,
      });
      if (c) tracer(ctx, c, 'creation', null);
      return;
    }
    if (ancien === 'a_controler' && iv.statut === 'a_faire') clore(ctx, iv, 'reprise', 'non_conforme', iv.motif);
    else if (iv.statut === 'annulee') clore(ctx, iv, 'annuler', 'annule', iv.motif);
  };

  return { rpc, refusIntervention, apresIntervention };
}
