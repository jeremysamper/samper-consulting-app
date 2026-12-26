// ─────────────────────────────────────────────────────────────────────────────
// Comptes de démonstration (demande de Jérémy, 26.12.2026) : l'établissement
// Démo sert aux présentations, son équipe est fictive. Le consultant est
// rattaché à tous les établissements : sans ce filtre, cette équipe se mêlait
// aux vraies personnes dans Rôles et accès. (Messages ne montre que les personnes
// de l'établissement ouvert, la base en décide : messagerie_contacts.)
//
// Un compte est de démonstration quand Démo est son seul établissement. Il se
// montre seulement quand Démo est l'établissement ouvert. Rien n'est changé en
// base : le compte et ses droits restent tels quels.
// ─────────────────────────────────────────────────────────────────────────────

export const ETABLISSEMENT_DEMO = 'etab-1781452861459';

// La personne telle que la base la rend (etablissement_ids) ou telle que l'app
// la garde (etablissementIds). Sans établissement, elle reste visible : le
// consultant doit pouvoir la rattacher.
export function estCompteDemo(personne) {
  const ids = personne?.etablissementIds || personne?.etablissement_ids || [];
  return ids.length > 0 && ids.every((id) => String(id) === ETABLISSEMENT_DEMO);
}

export function sansComptesDemo(personnes, etablissementId) {
  const liste = personnes || [];
  if (String(etablissementId ?? '') === ETABLISSEMENT_DEMO) return liste;
  return liste.filter((p) => !estCompteDemo(p));
}
