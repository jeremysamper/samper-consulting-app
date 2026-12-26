// ================================================================
// Edge Function « upload-haccp-photo »
//
// Upload des photos de traçabilité HACCP (étiquettes produits) côté serveur.
// Le client envoie le fichier + etabId en multipart avec son JWT. La fonction :
//   1. valide le token (getUser)
//   2. verifie l'acces de l'utilisateur a l'etablissement (profiles) ; un
//      compte desactive (actif = false) est refuse
//   3. ecrit dans le bucket haccp-photos avec la cle SERVICE (bypass RLS),
//      sous <etabId>/<YYYY>/<MM>/<DD>/<timestamp>-<uuid>.<ext> (heure Zurich) ;
//      l'uuid rend le nom imprevisible : le bucket est public, l'URL ne doit
//      pas se deviner a partir du jour et de l'heure
//   4. renvoie l'URL publique permanente
//
// Supporte aussi la SUPPRESSION (body JSON { action: 'delete', id }) : la ligne
// haccp_tracabilite ET le fichier storage sont supprimes ensemble - la
// suppression cote client ne pouvait effacer que la ligne DB (bucket en
// ecriture service-only), ce qui laissait des fichiers orphelins.
//
// Meme pattern que upload-recette-photo (verify_jwt=false, auth geree manuellement).
// ================================================================
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { utcToLocalDateString } from '../_shared/timezone.ts';
import { appliquerCors } from '../_shared/cors.ts';
import { etablissementsOuverts } from '../_shared/etablissementsOuverts.ts';

const cors = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

const ALLOWED_MIME = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

Deno.serve(async (req: Request) => appliquerCors(req, await traiter(req)));

async function traiter(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST requis' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) return json({ error: 'Connectez-vous pour continuer.' }, 401);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // 1) Valider le token utilisateur
  const userClient = createClient(SUPABASE_URL, ANON, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: uErr } = await userClient.auth.getUser();
  if (uErr || !user) return json({ error: 'Votre session n’est plus valide ou a expiré. Reconnectez-vous pour continuer.' }, 401);

  // ─── Suppression (body JSON) : ligne DB + fichier storage ───
  const contentType = req.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/json')) {
    let body: { action?: string; id?: string };
    try { body = await req.json(); } catch { return json({ error: 'Body JSON invalide' }, 400); }
    if (body.action !== 'delete' || !body.id) return json({ error: 'Nous n’avons pas reconnu cette action.' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });

    const { data: row, error: rErr } = await admin
      .from('haccp_tracabilite')
      .select('id, etablissement_id, storage_path')
      .eq('id', body.id)
      .maybeSingle();
    if (rErr) return json({ error: `Nous n’avons pas pu lire ces informations : ${rErr.message}.` }, 500);
    if (!row) return json({ ok: true, alreadyDeleted: true });

    const { data: profile, error: pErr } = await admin
      .from('profiles').select('role, etablissement_ids, actif').eq('id', user.id).maybeSingle();
    if (pErr) return json({ error: `Nous n’avons pas pu ouvrir votre profil. ${pErr.message}` }, 500);
    if (profile?.actif === false) return json({ error: 'Votre compte est désactivé. Contactez votre responsable.' }, 403);
    const { ids: etabs, error: eErr } = await etablissementsOuverts(admin, profile);
    if (eErr) return json({ error: `Nous n’avons pas pu lire cet établissement. ${eErr.message}` }, 500);
    if (!etabs.includes(row.etablissement_id)) return json({ error: 'Vous n’avez pas accès à cet établissement.' }, 403);

    // Fichier d'abord : si le storage echoue on garde la ligne (retentable) ;
    // l'inverse laisserait un orphelin definitif dans le bucket.
    if (row.storage_path) {
      const { error: sErr } = await admin.storage.from('haccp-photos').remove([row.storage_path]);
      if (sErr) return json({ error: `Votre fichier n’a pas pu être supprimé. ${sErr.message}` }, 500);
    }
    const { error: dErr } = await admin.from('haccp_tracabilite').delete().eq('id', row.id);
    if (dErr) return json({ error: `Nous n’avons pas pu terminer la suppression. ${dErr.message}` }, 500);
    return json({ ok: true });
  }

  // 2) Lire le formulaire multipart
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: 'Body invalide (multipart attendu)' }, 400); }
  const file = form.get('file');
  const etabId = String(form.get('etabId') ?? '').trim();
  if (!(file instanceof File)) return json({ error: 'Choisissez le fichier à utiliser.' }, 400);
  if (!etabId) return json({ error: 'Choisissez un établissement pour continuer.' }, 400);

  const mime = file.type || 'image/jpeg';
  if (!ALLOWED_MIME.includes(mime)) return json({ error: `Nous ne prenons pas en charge ce format (${mime}). Choisissez un autre fichier.` }, 400);
  if (file.size > 8 * 1024 * 1024) return json({ error: 'Choisissez une image de 8 Mo maximum.' }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });

  // 3) Verifier l'acces de l'utilisateur a l'etablissement
  const { data: profile, error: pErr } = await admin
    .from('profiles').select('role, etablissement_ids, actif').eq('id', user.id).maybeSingle();
  if (pErr) return json({ error: `Nous n’avons pas pu ouvrir votre profil. ${pErr.message}` }, 500);
  if (profile?.actif === false) return json({ error: 'Votre compte est désactivé. Contactez votre responsable.' }, 403);
  const { ids: etabs, error: eErr } = await etablissementsOuverts(admin, profile);
  if (eErr) return json({ error: `Nous n’avons pas pu lire cet établissement. ${eErr.message}` }, 500);
  if (!etabs.includes(etabId)) return json({ error: 'Vous n’avez pas accès à cet établissement.' }, 403);

  // 4) Upload via service role (bypass RLS storage), classe Annee/Mois/Jour (heure Zurich)
  const localDate = utcToLocalDateString(new Date().toISOString(), 'Europe/Zurich');
  const [yyyy, mm, dd] = localDate.split('-');
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${etabId}/${yyyy}/${mm}/${dd}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { error: upErr } = await admin.storage.from('haccp-photos').upload(path, bytes, {
    contentType: mime, cacheControl: '31536000', upsert: true,
  });
  if (upErr) return json({ error: `Nous n’avons pas pu importer votre fichier. ${upErr.message}` }, 500);

  const { data } = admin.storage.from('haccp-photos').getPublicUrl(path);
  return json({ path, url: data.publicUrl, date: localDate });
}
