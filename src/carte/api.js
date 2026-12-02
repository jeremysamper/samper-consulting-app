import { estAdresseDemo } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique : un seul appel, la RPC anonyme carte_publique,
// avec la clé publique du projet. Aucune session, aucun client supabase-js :
// la page reste légère. La sécurité est côté serveur (liste blanche).
// L'adresse « demo » ne touche jamais la base : la carte de la démo est
// dessinée depuis les jeux de src/demo (chargés seulement dans ce cas).
//
// Le jeton de la table (lot 2) part dans le corps de la requête, jamais dans
// une adresse ni dans le stockage de l'appareil. Une base qui n'a pas encore
// le paramètre p_jeton refuse l'appel : la carte est alors relue sans table.
// ─────────────────────────────────────────────────────────────────────────────

const URL_BASE = import.meta.env.VITE_SUPABASE_URL || 'https://ppmtoiqgajwcdkbnrcll.supabase.co';
const CLE = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov';

async function appeler(corps) {
  try {
    return await fetch(`${URL_BASE}/rest/v1/rpc/carte_publique`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CLE },
      body: JSON.stringify(corps),
    });
  } catch {
    return null;
  }
}

export async function lireCartePublique(adresse, jeton = '') {
  if (estAdresseDemo(adresse)) return (await import('./demo.js')).carteDemoPublique(jeton);
  let r = await appeler(jeton ? { p_adresse: adresse, p_jeton: jeton } : { p_adresse: adresse });
  if (r && !r.ok && jeton && r.status === 404) r = await appeler({ p_adresse: adresse });
  if (!r || !r.ok) return { erreur: 'reseau' };
  return r.json().catch(() => ({ erreur: 'reseau' }));
}
