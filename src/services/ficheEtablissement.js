import { supabase, invalidateBootRead } from './supabase.js';
import { messageErreur } from '../utils/messageErreur.js';

// Fiche d'un établissement : identité légale, coordonnées, heures par semaine et
// notes du consultant (migration 20261226b). Consultant, et patron de
// l'établissement ; la base refuse les autres.

function messageFiche(err, repli) {
  if (err?.message === 'DROIT_REFUSE') return 'Vous n’avez pas accès à la fiche de cet établissement.';
  if (err?.message === 'CHAMP_REFUSE') return 'Nous n’avons pas pu enregistrer la fiche. Vérifiez votre saisie.';
  return messageErreur(err, 'fiche établissement', repli);
}

export async function lireFicheEtablissement(etabId) {
  const { data, error } = await supabase.rpc('etablissement_fiche_lire', { p_etab: String(etabId) });
  if (error) return { data: null, error: messageFiche(error, 'Nous n’avons pas pu récupérer la fiche. Réessayez dans un instant.') };
  return { data: data || {}, error: null };
}

// Rend { ligne, fiche } : la ligne de la table etablissements et la fiche relue.
export async function enregistrerFicheEtablissement(etabId, fiche) {
  const { data, error } = await supabase.rpc('etablissement_fiche_enregistrer', { p_etab: String(etabId), p_fiche: fiche });
  if (error) return { ligne: null, fiche: null, error: messageFiche(error, 'Nous n’avons pas pu enregistrer la fiche. Réessayez dans un instant.') };
  invalidateBootRead('etablissements:all');
  return { ligne: data?.etablissement || null, fiche: data?.fiche || null, error: null };
}
