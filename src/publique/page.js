// ─────────────────────────────────────────────────────────────────────────────
// Ce que toute page de réservation en ligne partage : ses paramètres d'adresse,
// l'appel au serveur, et le mot au site qui l'affiche.
//
// Paramètres d'adresse :
//   mode=modal | integre        affichée par un bouton de site (widget-*.js)
//   accent=RRGGBB               couleur du site du client
//   theme=light | dark          clair par défaut
// ─────────────────────────────────────────────────────────────────────────────

export const URL_BASE = import.meta.env.VITE_SUPABASE_URL || 'https://ppmtoiqgajwcdkbnrcll.supabase.co';

// `motif` : où lire l'adresse de la maison dans le chemin de la page.
// `nom`   : le paramètre qui peut aussi la porter (?spa=mizukii).
export function lireParametres(motif, nom) {
  const q = new URLSearchParams(window.location.search);
  const accent = (q.get('accent') || '').replace('#', '');
  return {
    slug: (window.location.pathname.match(motif)?.[1] || (nom && q.get(nom)) || '').toLowerCase(),
    mode: ['modal', 'integre'].includes(q.get('mode')) ? q.get('mode') : 'page',
    accent: /^[0-9a-f]{6}$/i.test(accent) ? `#${accent}` : null,
    theme: q.get('theme') === 'dark' ? 'dark' : 'light',
  };
}

// Aucune session, aucun accès direct à la base : tout passe par la fonction.
export async function appeler(action, charge) {
  const r = await fetch(`${URL_BASE}/functions/v1/spa-mailer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...charge }),
  });
  const corps = await r.json().catch(() => ({}));
  return { ok: r.ok, statut: r.status, corps };
}

// La page parle au site qui l'affiche : hauteur du contenu, fermeture, envoi.
// Rien de personnel dans ces messages.
export const parlerAuSite = (source) => (type, valeur) => {
  if (window.parent === window) return;
  try { window.parent.postMessage({ source, type, valeur }, '*'); } catch { /* site fermé */ }
};

export const defilement = () => (
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
);
