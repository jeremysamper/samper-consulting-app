// ================================================================
// api/q.ts : redirection des QR permanents (lot 1b, 16.12.2026).
//
// https://jouanet.com/q/<espace>/<code> arrive ici par la réécriture de
// vercel.json. La destination vit en base (qr_liens) et se change depuis
// Réglages > QR codes et liens, sans réimprimer le QR.
//
// Toute la logique est dans src/qr/redirectionQr.js (testée) : ce fichier
// lit la requête, appelle qr_resoudre et rend la réponse décidée là-bas.
//
// Clé publique seulement (celle que sert déjà le navigateur), jamais la clé
// de service. Délai de garde de 2,5 s. Exécutée près de Francfort, où vit la
// base : runtime edge, région fra1.
// ================================================================
import {
  DELAI_RESOLUTION_MS, corpsResolution, lireResolution, preparerQr, reponseQr,
} from '../src/qr/redirectionQr.js';

export const config = {
  runtime: 'edge',
  regions: ['fra1'],
};

declare const process: { env: Record<string, string | undefined> };

// Valeurs publiques de src/services/supabase.js (FALLBACK_CONFIG), en repli
// si les variables d'environnement manquent : un QR imprimé ne dépend pas
// d'un réglage oublié.
const URL_PUBLIQUE = 'https://ppmtoiqgajwcdkbnrcll.supabase.co';
const CLE_PUBLIQUE = 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov';

// Dernière destination connue de cette instance, par lien : servie si la
// base ne répond pas.
const memoire = new Map<string, string>();

async function resoudre(prep: ReturnType<typeof preparerQr>) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || URL_PUBLIQUE;
  const cle = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || CLE_PUBLIQUE;
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), DELAI_RESOLUTION_MS);
  try {
    const r = await fetch(`${url}/rest/v1/rpc/qr_resoudre`, {
      method: 'POST',
      headers: { apikey: cle, Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
      body: corpsResolution(prep as { lien: { espace: string; code: string }; compter: boolean }),
      signal: arret.signal,
    });
    if (!r.ok) return null;
    return lireResolution(await r.json());
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

export default async function handler(request: Request): Promise<Response> {
  const prep = preparerQr({
    methode: request.method,
    url: request.url,
    hote: request.headers.get('x-forwarded-host') || request.headers.get('host') || '',
    agent: request.headers.get('user-agent') || '',
  });
  let resolution: ReturnType<typeof lireResolution> = { statut: 'introuvable' };
  let derniere: string | null = null;
  if (prep.lien) {
    const cle = `${prep.lien.espace}/${prep.lien.code}`;
    resolution = await resoudre(prep);
    if (resolution?.statut === 'ok') memoire.set(cle, resolution.cible as string);
    else if (resolution) memoire.delete(cle);
    else derniere = memoire.get(cle) || null;
  }
  const r = reponseQr({ resolution, derniere, tete: prep.tete });
  return new Response(r.corps, { status: r.statut, headers: r.entetes });
}
