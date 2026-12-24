// SAMPER CONSULTING - Edge Function : delete-user
// Slug : delete-user, verify_jwt = true
//
// Supprime définitivement un compte (profil public.profiles + compte
// auth.users) depuis l'écran Rôles, sans passer par le dashboard.
//
// Appelée par legacySupabase.js > deleteUserViaEdge :
//   client.functions.invoke('delete-user', { body: { user_id } })
// Succès  : 200 { success: true, user_id, method: 'edge', ... }
// Échec   : non-2xx { error } (le front bascule alors sur son repli
//           « suppression du profil seul »).
//
// Sécurité :
//   - JWT vérifié deux fois : par la passerelle (verify_jwt = true) puis
//     ici via auth.getUser(token), qui interroge le serveur Auth.
//   - Réservé au rôle consultant (lu dans public.profiles, pas dans le JWT).
//   - Interdit de se supprimer soi-même et de supprimer un consultant.
//   - La clé service_role reste côté serveur (variable injectée).
//   - CORS limité aux origines de l'app (L0, 27.10.2026).
//
// Ordre : profil d'abord, compte auth ensuite. Si le profil est encore
// référencé par une table en ON DELETE NO ACTION (reservations,
// brigade_taches, pos_connections, kds_orders, kds_order_items), le
// refus arrive AVANT toute suppression irréversible du compte auth.
// (Le trigger on_auth_user_deleted avale ses erreurs : supprimer le
// compte auth d'abord laisserait un profil orphelin sans le dire.)

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enTetesCors } from '../_shared/cors.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const corsHeaders = enTetesCors(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Vous ne pouvez pas utiliser cette méthode pour cette demande.' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('[delete-user] variables d\'environnement manquantes');
      return json({ error: 'Le serveur n’est pas entièrement configuré. Contactez le support.' }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json({ error: 'Connectez-vous pour continuer.' }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: { user: caller }, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !caller) return json({ error: 'Votre session n’est plus valide. Reconnectez-vous pour continuer.' }, 401);

    const { data: callerProfile, error: callerErr } = await admin
      .from('profiles')
      .select('role, actif')
      .eq('id', caller.id)
      .maybeSingle();
    if (callerErr) {
      console.error('[delete-user] lecture profil appelant', callerErr.message);
      return json({ error: 'Nous n’avons pas pu afficher votre profil.' }, 500);
    }
    if (!callerProfile || callerProfile.role !== 'consultant' || callerProfile.actif === false) {
      return json({ error: 'Seul le consultant a accès à cette fonction.' }, 403);
    }

    let body: { user_id?: unknown };
    try { body = await req.json(); } catch { return json({ error: 'Corps JSON invalide' }, 400); }
    const userId = typeof body?.user_id === 'string' ? body.user_id.trim() : '';
    if (!UUID_RE.test(userId)) return json({ error: 'user_id manquant ou invalide' }, 400);
    if (userId.toLowerCase() === caller.id.toLowerCase()) {
      return json({ error: 'Vous ne pouvez pas supprimer votre propre compte' }, 400);
    }

    const { data: targetProfile, error: targetErr } = await admin
      .from('profiles')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle();
    if (targetErr) {
      console.error('[delete-user] lecture profil cible', targetErr.message);
      return json({ error: 'Nous n’avons pas pu afficher le profil choisi.' }, 500);
    }

    const { data: authData, error: getAuthErr } = await admin.auth.admin.getUserById(userId);
    const targetAuth = getAuthErr ? null : authData?.user ?? null;

    if (!targetProfile && !targetAuth) return json({ error: 'Nous n’avons pas retrouvé ce compte.' }, 404);

    const roleCible = targetProfile?.role
      ?? targetAuth?.app_metadata?.role
      ?? targetAuth?.user_metadata?.role;
    if (roleCible === 'consultant') {
      return json({ error: 'Vous ne pouvez pas supprimer un compte consultant.' }, 403);
    }

    let profileDeleted = false;
    if (targetProfile) {
      const { error: delProfErr } = await admin.from('profiles').delete().eq('id', userId);
      if (delProfErr) {
        console.error('[delete-user] suppression profil', delProfErr.code, delProfErr.message);
        if (delProfErr.code === '23503') {
          return json({
            error: 'Ce compte reste lié à des réservations, tâches, commandes KDS ou connexions en caisse. Désactivez-le pour garder ces liens.',
            code: 'referenced',
          }, 409);
        }
        return json({ error: 'Nous n’avons pas pu supprimer ce profil.' }, 500);
      }
      profileDeleted = true;
    }

    let authDeleted = false;
    if (targetAuth) {
      const { error: delAuthErr } = await admin.auth.admin.deleteUser(userId);
      if (delAuthErr) {
        console.error('[delete-user] suppression auth', delAuthErr.message);
        return json({
          error: 'Profil supprimé. Supprimez aussi le compte de connexion dans Supabase › Authentication.',
          profile_deleted: profileDeleted,
          auth_deleted: false,
        }, 500);
      }
      authDeleted = true;
    }

    console.log('[delete-user] compte supprimé', { cible: userId, par: caller.id, profileDeleted, authDeleted });
    return json({ success: true, user_id: userId, method: 'edge', profile_deleted: profileDeleted, auth_deleted: authDeleted });
  } catch (err) {
    console.error('[delete-user] erreur inattendue', (err as Error)?.message || String(err));
    return json({ error: 'Nous avons rencontré un problème inattendu.' }, 500);
  }
});
