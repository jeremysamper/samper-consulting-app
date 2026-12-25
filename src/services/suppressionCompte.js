// Suppression d'un compte depuis Rôles et accès.
//
// La fonction delete-user décide : elle refuse un consultant, son propre compte
// ou un compte encore lié à des données. Son refus est une réponse, jamais une
// panne : le repli (effacer le profil seul) ne sert que si elle n'a pas répondu.
// Il partait aussi sur un refus, et la base laisse un consultant effacer le
// profil d'un autre (politique profiles_consultant_all).

export const PROFIL_SEUL = 'Profil supprimé. Pour effacer aussi le compte, ouvrez « Authentication » dans Supabase.';

async function corpsDe(error) {
  try { return JSON.parse(await error.context.text()) || {}; } catch { return {}; }
}

// La réponse de la fonction : { refus } ou { profilSeul }, sinon null (réseau
// coupé, fonction absente ou en panne avant d'avoir répondu).
async function reponseDe(data, error) {
  const corps = error ? await corpsDe(error) : (data || {});
  if (corps.profile_deleted === true) return { profilSeul: true };
  if (typeof corps.error === 'string' && corps.error) return { refus: corps.error };
  const statut = Number(error?.context?.status) || 0;
  if (statut === 401) return { refus: 'not authenticated' };
  if (statut === 403) return { refus: 'forbidden' };
  return null;
}

export async function supprimerCompte(client, userId) {
  let reponse = null;
  try {
    const { data, error } = await client.functions.invoke('delete-user', { body: { user_id: userId } });
    if (!error && !data?.error) return data;
    reponse = await reponseDe(data, error);
  } catch (err) {
    console.warn('[supprimerCompte] fonction injoignable', err);
  }
  if (reponse?.refus) throw new Error(reponse.refus);
  if (reponse?.profilSeul) return { success: true, method: 'db_fallback', message: PROFIL_SEUL };

  // Repli : le profil seul. Les lignes supprimées sont relues, un DELETE refusé
  // par la RLS ne lève pas d'erreur, il touche 0 ligne.
  const { data: supprimes, error: delErr } = await client.from('profiles').delete().eq('id', userId).select('id');
  if (delErr) throw new Error(`Nous n’avons pas pu terminer la suppression : ${delErr.message}.`);
  if (!supprimes?.length) throw new Error('Le compte n’a pas été supprimé.');
  return { success: true, method: 'db_fallback', message: PROFIL_SEUL };
}
