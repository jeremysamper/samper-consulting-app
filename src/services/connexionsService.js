import { supabase } from './supabase.js';

// ─────────────────────────────────────────────────────────────────────────────
// Connexions d'une maison (Réglages, tuile Connexions), Edge Function
// connexions. Le navigateur ne parle qu'à Supabase : la clé Brevo part une
// fois vers la fonction, qui la range au coffre de la base, et ne revient
// jamais. Toute réponse est { data, error } avec un message affichable.
// ─────────────────────────────────────────────────────────────────────────────

const INJOIGNABLE = 'Le serveur des connexions ne répond pas. Réessayez dans un instant.';

async function appeler(action, etablissementId, charge = {}) {
  try {
    const { data, error } = await supabase.functions.invoke('connexions', { body: { action, etablissementId, ...charge } });
    if (error) {
      // FunctionsHttpError : le message utile est dans le corps de la réponse.
      let message = null;
      try { message = (await error.context?.json?.())?.error || null; } catch { /* corps illisible */ }
      return { data: null, error: message || INJOIGNABLE };
    }
    if (data?.error) return { data: null, error: data.error };
    return { data, error: null };
  } catch (e) {
    console.error('[connexionsService]', action, e?.name || 'Error');
    return { data: null, error: INJOIGNABLE };
  }
}

export const lireConnexions = (etablissementId) => appeler('etat', etablissementId);
export const relierBrevo = (etablissementId, cle) => appeler('brevo_relier', etablissementId, { cle });
export const lireExpediteursBrevo = (etablissementId) => appeler('brevo_expediteurs', etablissementId);
export const reglerBrevo = (etablissementId, reglages) => appeler('brevo_regler', etablissementId, reglages);
export const essayerBrevo = (etablissementId, telephone) => appeler('brevo_essai', etablissementId, telephone ? { telephone } : {});
export const delierBrevo = (etablissementId) => appeler('brevo_retirer', etablissementId);
