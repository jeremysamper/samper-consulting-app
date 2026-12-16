// ================================================================
// api/menu.ts : la page publique de la carte digitale (lot 3, D-2).
//
// https://jouanet.com/menu/<espace>[/en|/de] arrive ici par la réécriture de
// vercel.json. La carte vit en base (cartes_digitales et leurs états) et se
// lit par carte_digitale_publique, seule porte anonyme de la carte.
//
// Toute la logique est dans src/carteDigitale/ (testée) : ce fichier lit la
// requête, appelle la base et rend la réponse décidée là-bas.
//
// Clé publique seulement (celle que sert déjà le navigateur), jamais la clé
// de service. Délai de garde de 2,5 s. Exécutée près de Francfort, où vit la
// base : runtime edge, région fra1.
//
// Les trois langues sont lues en même temps : la page ne propose une langue
// que si chacun de ses textes du jour est traduit. Une lecture d'une autre
// langue en échec retire seulement son lien.
// ================================================================
import {
  DELAI_LECTURE_MS, corpsLecture, lireAdresseMenu, lireCarte, reponseMenu, siteDeLecture,
} from '../src/carteDigitale/routeMenu.js';
import { langueComplete, pageCarte } from '../src/carteDigitale/pageCarte.js';
import { LANGUES_CARTE } from '../src/carteDigitale/langues.js';

export const config = {
  runtime: 'edge',
  regions: ['fra1'],
};

declare const process: { env: Record<string, string | undefined> };

// Valeurs publiques de src/services/supabase.js (FALLBACK_CONFIG), en repli
// si les variables d'environnement manquent.
const URL_PUBLIQUE = 'https://ppmtoiqgajwcdkbnrcll.supabase.co';
const CLE_PUBLIQUE = 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov';

// Dernier site connu de chaque maison, pour la page de panne.
const sites = new Map<string, string>();

type Adresse = { espace: string; langue: string };

async function lire(adresse: Adresse): Promise<Record<string, unknown> | null> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || URL_PUBLIQUE;
  const cle = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || CLE_PUBLIQUE;
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), DELAI_LECTURE_MS);
  try {
    const r = await fetch(`${url}/rest/v1/rpc/carte_digitale_publique`, {
      method: 'POST',
      headers: { apikey: cle, Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
      body: corpsLecture(adresse),
      signal: arret.signal,
    });
    if (!r.ok) return null;
    return lireCarte(await r.json());
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

export default async function handler(request: Request): Promise<Response> {
  const adresse = lireAdresseMenu(request.url) as Adresse | null;
  const lectures = adresse
    ? await Promise.all(LANGUES_CARTE.map((langue) => (langue === adresse.langue ? lire(adresse) : lire({ espace: adresse.espace, langue }))))
    : [];
  const lecture = adresse ? lectures[LANGUES_CARTE.indexOf(adresse.langue)] : null;
  const langues = LANGUES_CARTE.filter((l, i) => langueComplete(lectures[i]));
  if (adresse) {
    const site = siteDeLecture(lecture);
    if (site) sites.set(adresse.espace, site);
  }
  const r = reponseMenu({
    adresse,
    lecture,
    site: adresse ? sites.get(adresse.espace) || null : null,
    tete: request.method.toUpperCase() === 'HEAD',
    rendre: pageCarte,
    origine: new URL(request.url).origin,
    langues,
  });
  return new Response(r.corps, { status: r.statut, headers: r.entetes });
}
