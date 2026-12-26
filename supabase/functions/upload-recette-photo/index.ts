// ================================================================
// Edge Function « upload-recette-photo »
//
// Upload des photos de plats/recettes cote serveur. Le client envoie le
// fichier + (etabId, type, id) en multipart avec son JWT. La fonction :
//   1. valide le token (getUser)
//   2. verifie l'acces de l'utilisateur a l'etablissement (profiles) ; un
//      compte desactive (actif = false) est refuse
//   3. ecrit dans le bucket recette-photos avec la cle SERVICE (bypass RLS)
//   4. renvoie l'URL publique permanente
//
// verify_jwt=false : auth geree manuellement (getUser) pour pouvoir renvoyer
// un message clair si le token a expire (comme pos-oauth/pos-sync).
// ================================================================
import { createClient } from 'jsr:@supabase/supabase-js@2';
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

  // 2) Lire le formulaire multipart
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ error: 'Body invalide (multipart attendu)' }, 400); }
  const file = form.get('file');
  const etabId = String(form.get('etabId') ?? '').trim();
  const type = String(form.get('type') ?? 'plat').trim();
  const id = String(form.get('id') ?? '').trim();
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

  // 4) Upload via service role (bypass RLS storage)
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${etabId}/${type}-${id}-${Date.now()}.${ext}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { error: upErr } = await admin.storage.from('recette-photos').upload(path, bytes, {
    contentType: mime, cacheControl: '31536000', upsert: true,
  });
  if (upErr) return json({ error: `Nous n’avons pas pu importer votre fichier. ${upErr.message}` }, 500);

  const { data } = admin.storage.from('recette-photos').getPublicUrl(path);
  return json({ path, url: data.publicUrl });
}
