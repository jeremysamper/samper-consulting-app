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

async function appeler(corps, nom = 'carte_publique', keepalive = false) {
  try {
    return await fetch(`${URL_BASE}/rest/v1/rpc/${nom}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CLE },
      body: JSON.stringify(corps),
      keepalive,
    });
  } catch {
    return null;
  }
}

export async function lireCartePublique(adresse, jeton = '') {
  if (estAdresseDemo(adresse)) return (await import('./demo.js')).carteDemoPublique(jeton, adresse);
  let r = await appeler(jeton ? { p_adresse: adresse, p_jeton: jeton } : { p_adresse: adresse });
  if (r && !r.ok && jeton && r.status === 404) r = await appeler({ p_adresse: adresse });
  if (!r || !r.ok) return { erreur: 'reseau' };
  return r.json().catch(() => ({ erreur: 'reseau' }));
}

// Lot 3 : « Appeler le serveur » (serveur) ou « Demander l'addition »
// (addition), depuis la carte ouverte par le QR d'une table. La base exige le
// jeton d'une table active de la maison et le geste allumé ; sinon elle rend
// la même réponse neutre, sans dire pourquoi.
export async function appelerTable({ adresse, jeton, type, appareil }) {
  if (estAdresseDemo(adresse)) return (await import('./demo.js')).appelDemo({ jeton, type });
  const r = await appeler({ p_adresse: adresse, p_jeton: jeton, p_type: type, p_appareil: appareil }, 'carte_appeler');
  if (!r || !r.ok) return { erreur: 'reseau' };
  return r.json().catch(() => ({ erreur: 'reseau' }));
}

// Lot 4 : les consultations anonymes (ouverture, fiche d'un plat), par lots
// de comptage.js. Rien n'est attendu ni montré : un échec reste muet et ne
// retarde rien. keepalive laisse partir le dernier lot quand la page se ferme.
// La démo ne compte rien.
export function compterConsultations({ adresse, jeton, evenements, keepalive = false }) {
  if (!adresse || estAdresseDemo(adresse) || !Array.isArray(evenements) || !evenements.length) return;
  const corps = { p_adresse: adresse, p_evenements: evenements };
  if (jeton) corps.p_jeton = jeton;
  appeler(corps, 'carte_compter', keepalive).catch(() => {});
}
