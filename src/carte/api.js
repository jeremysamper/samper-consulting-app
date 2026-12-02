import { estAdresseDemo } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique : un seul appel, la RPC anonyme carte_publique,
// avec la clé publique du projet. Aucune session, aucun client supabase-js :
// la page reste légère. La sécurité est côté serveur (liste blanche).
// L'adresse « demo » ne touche jamais la base : la carte de la démo est
// dessinée depuis les jeux de src/demo (chargés seulement dans ce cas).
// ─────────────────────────────────────────────────────────────────────────────

const URL_BASE = import.meta.env.VITE_SUPABASE_URL || 'https://ppmtoiqgajwcdkbnrcll.supabase.co';
const CLE = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Vp4K1VX34PBe4lID0qFS1w_JD2sc5Ov';

export async function lireCartePublique(adresse) {
  if (estAdresseDemo(adresse)) return (await import('./demo.js')).carteDemoPublique();
  let r;
  try {
    r = await fetch(`${URL_BASE}/rest/v1/rpc/carte_publique`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CLE },
      body: JSON.stringify({ p_adresse: adresse }),
    });
  } catch {
    return { erreur: 'reseau' };
  }
  if (!r.ok) return { erreur: 'reseau' };
  return r.json().catch(() => ({ erreur: 'reseau' }));
}
