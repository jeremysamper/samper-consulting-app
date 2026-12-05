// Motif confidentiel des absences dans la démo (P0-B-03), comme la base :
// migrations 20261203_absences_motifs_expand et _contract.
//
// - absences.motif ne porte que la valeur neutre 'absence' ; le motif réel vit
//   dans absences_motifs, que la démo lit comme sa RLS : la personne concernée,
//   ou le droit absences_motifs (consultant et patron par défaut, case par rôle
//   ou par personne). Un compte désactivé ne lit rien.
// - Création d'une absence : le motif saisi part dans absences_motifs, puis
//   absences.motif devient neutre (déclencheur trg_absences_motif).
// - Modification : le motif ne change que s'il diffère de l'ancien et n'est pas
//   la valeur neutre renvoyée telle quelle ; changer le motif, la personne ou
//   la maison demande le droit.
// - Suppression : le motif part avec l'absence (on delete cascade).

export const MOTIF_NEUTRE = 'absence';
export const REFUS_MOTIF = 'Seule une personne habilitée peut modifier le motif d\'une absence.';
export const REFUS_ATTRIBUTION = 'Seule une personne habilitée peut attribuer une absence à une autre personne ou à une autre maison.';
const DROIT = 'manage:absences_motifs';
const ROLES_DEFAUT = ['consultant', 'patron'];

// user_peut_gerer('absences_motifs', ['consultant', 'patron']) de la base.
export function peutLireMotifs(db, uid) {
  const profil = (db.profiles || []).find((p) => p.id === uid);
  if (!profil || profil.actif === false) return false;
  if (profil.role === 'consultant') return true;
  const perso = (db.permissions_utilisateurs || []).find((p) => p.user_id === uid)?.perms;
  if (perso && typeof perso[DROIT] === 'boolean') return perso[DROIT];
  const duRole = (db.permissions || []).find((p) => p.role_key === profil.role)?.perms;
  if (duRole && typeof duRole[DROIT] === 'boolean') return duRole[DROIT];
  return ROLES_DEFAUT.includes(profil.role);
}

// Lecture de absences_motifs filtrée comme sa policy.
export function motifsVisibles(db, uid, lignes) {
  const profil = (db.profiles || []).find((p) => p.id === uid);
  if (!profil || profil.actif === false) return [];
  const toutes = peutLireMotifs(db, uid);
  const maisons = profil.etablissement_ids || [];
  return lignes.filter((m) => maisons.includes(m.etablissement_id) && (toutes || m.user_id === uid));
}

// Refus du déclencheur, avant toute écriture.
export function refusAbsence(db, type, nouvelle, ancienne, uid) {
  if (type !== 'UPDATE' || !nouvelle || !ancienne || !uid) return null;
  const motifChange = nouvelle.motif !== ancienne.motif && nouvelle.motif !== MOTIF_NEUTRE;
  if (motifChange && !peutLireMotifs(db, uid)) return REFUS_MOTIF;
  const attribution = nouvelle.user_id !== ancienne.user_id || nouvelle.etablissement_id !== ancienne.etablissement_id;
  if (attribution && !peutLireMotifs(db, uid)) return REFUS_ATTRIBUTION;
  return null;
}

// Ce que le déclencheur écrit, la garde passée.
export function ecrireMotif(db, type, ligne, avant) {
  if (!db.absences_motifs) db.absences_motifs = [];
  const maintenant = new Date().toISOString();
  const confidentiel = db.absences_motifs.find((m) => m.absence_id === (avant?.id ?? ligne.id));
  if (type === 'INSERT') {
    if (!confidentiel) {
      db.absences_motifs.push({ absence_id: ligne.id, etablissement_id: ligne.etablissement_id, user_id: ligne.user_id, motif: ligne.motif, created_at: maintenant, updated_at: maintenant });
    }
    ligne.motif = MOTIF_NEUTRE;
    return;
  }
  if (type !== 'UPDATE' || !avant) return;
  if (ligne.motif !== avant.motif && ligne.motif !== MOTIF_NEUTRE) {
    if (confidentiel) Object.assign(confidentiel, { motif: ligne.motif, updated_at: maintenant });
    else db.absences_motifs.push({ absence_id: ligne.id, etablissement_id: ligne.etablissement_id, user_id: ligne.user_id, motif: ligne.motif, created_at: maintenant, updated_at: maintenant });
  }
  ligne.motif = MOTIF_NEUTRE;
  const lien = db.absences_motifs.find((m) => m.absence_id === avant.id);
  if (lien) Object.assign(lien, { absence_id: ligne.id, etablissement_id: ligne.etablissement_id, user_id: ligne.user_id });
}

// On delete cascade.
export function retirerMotif(db, absence) {
  if (db.absences_motifs && absence) db.absences_motifs = db.absences_motifs.filter((m) => m.absence_id !== absence.id);
}

// Jeu de départ : les motifs réels sortent de absences, qui garde le neutre.
export function separerMotifs(absences) {
  return {
    absences: absences.map((a) => ({ ...a, motif: MOTIF_NEUTRE })),
    absences_motifs: absences.map((a) => ({ absence_id: a.id, etablissement_id: a.etablissement_id, user_id: a.user_id, motif: a.motif, created_at: a.created_at, updated_at: a.updated_at })),
  };
}
