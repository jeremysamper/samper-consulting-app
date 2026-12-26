// Établissements qu'une personne peut ouvrir : les siens, sans ceux qui sont
// désactivés (etablissements.actif = false). Le consultant garde les siens.
//
// La clé de service ne passe pas par les règles de la base : une fonction qui
// lit profiles.etablissement_ids elle-même passe la ligne du profil ici. Même
// règle que public.user_can_access_etab (20261226_etablissement_desactive.sql),
// à changer ensemble. Le compte désactivé (profiles.actif) reste contrôlé par
// l'appelant, qui a son message.
//
// Une lecture en échec rend une erreur, jamais une liste : l'accès reste fermé
// et l'appelant répond 500, que l'app sait réessayer.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

type Profil = { role?: string | null; etablissement_ids?: string[] | null } | null | undefined;

export async function etablissementsOuverts(
  admin: SupabaseClient,
  profil: Profil,
): Promise<{ ids: string[]; error: { message: string } | null }> {
  const ids = Array.isArray(profil?.etablissement_ids) ? profil.etablissement_ids : [];
  if (!ids.length || profil?.role === 'consultant') return { ids, error: null };
  const { data, error } = await admin
    .from('etablissements').select('id').in('id', ids).is('actif', false);
  if (error) return { ids: [], error };
  const fermes = new Set((data ?? []).map((e: { id: string }) => e.id));
  return { ids: ids.filter((id) => !fermes.has(id)), error: null };
}
