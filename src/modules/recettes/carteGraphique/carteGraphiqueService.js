// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : lectures et écritures de l'éditeur.
//
// Tables : cartes_graphiques, cartes_graphiques_pages, cartes_graphiques_zones
// (migration 20261202_cartes_graphiques.sql). La RLS laisse lire l'équipe de
// l'établissement et écrire qui gère les cartes (droit « Modifier » de Cartes
// & Recettes) : l'écran ne s'ouvre qu'à eux, la base le refuse aux autres.
//
// Lecture vide et lecture en échec ne se confondent pas : lireCarteGraphique
// rend { erreur } quand une des trois lectures échoue, jamais une carte vide.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../../../services/supabase.js';

const MESSAGES = {
  '23505': 'Cette adresse est déjà prise par une autre carte. Changez-la.',
  '23514': 'Adresse refusée : 3 à 40 signes, lettres minuscules, chiffres et traits d\'union.',
  '42501': 'Seuls ceux qui gèrent les cartes peuvent modifier la carte interactive.',
};

export function messageErreur(error, repli = 'L\'enregistrement a échoué. Réessayez.') {
  return MESSAGES[error?.code] || repli;
}

export async function lireCarteGraphique(etabId, carteId) {
  const { data: cartes, error } = await supabase.from('cartes_graphiques')
    .select('*')
    .eq('etablissement_id', etabId)
    .eq('carte_id', carteId)
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) return { erreur: error };
  const carte = (cartes || [])[0] || null;
  if (!carte) return { carte: null, pages: [], zones: [] };

  const { data: pages, error: e2 } = await supabase.from('cartes_graphiques_pages')
    .select('*')
    .eq('carte_graphique_id', carte.id)
    .order('ordre', { ascending: true });
  if (e2) return { erreur: e2 };
  const ids = (pages || []).map((p) => p.id);
  if (!ids.length) return { carte, pages: [], zones: [] };

  const { data: zones, error: e3 } = await supabase.from('cartes_graphiques_zones')
    .select('*')
    .in('page_id', ids);
  if (e3) return { erreur: e3 };
  return { carte, pages: pages || [], zones: zones || [] };
}

export async function creerCarteGraphique({ etabId, carteId, nom }) {
  return supabase.from('cartes_graphiques')
    .insert({ etablissement_id: etabId, carte_id: carteId, nom: String(nom || 'Carte').trim().slice(0, 80) || 'Carte' })
    .select()
    .single();
}

export async function ajouterPage({ carteGraphiqueId, etabId, ordre, image_url, largeur, hauteur }) {
  return supabase.from('cartes_graphiques_pages')
    .insert({ carte_graphique_id: carteGraphiqueId, etablissement_id: etabId, ordre, image_url, largeur, hauteur })
    .select()
    .single();
}

// Nouvelle image d'une page, mêmes zones : une carte réimprimée avec la même
// mise en page garde ses zones (elles sont en fractions de la page).
export async function remplacerImagePage(pageId, { image_url, largeur, hauteur }) {
  return supabase.from('cartes_graphiques_pages')
    .update({ image_url, largeur, hauteur })
    .eq('id', pageId)
    .select()
    .single();
}

export async function supprimerPage(pageId) {
  return supabase.from('cartes_graphiques_pages').delete().eq('id', pageId);
}

const CHAMPS_ZONE = ['id', 'page_id', 'etablissement_id', 'x', 'y', 'largeur', 'hauteur', 'plat_id', 'fiche_salle_id'];

export async function enregistrerZone(zone) {
  const ligne = Object.fromEntries(CHAMPS_ZONE.map((k) => [k, zone[k] ?? null]));
  return supabase.from('cartes_graphiques_zones').upsert(ligne).select().single();
}

export async function supprimerZone(id) {
  return supabase.from('cartes_graphiques_zones').delete().eq('id', id);
}

export async function publier(carteGraphiqueId, adresse) {
  return supabase.from('cartes_graphiques')
    .update({ adresse, statut: 'publiee', publiee_le: new Date().toISOString() })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}

export async function retirerPublication(carteGraphiqueId) {
  return supabase.from('cartes_graphiques')
    .update({ statut: 'brouillon' })
    .eq('id', carteGraphiqueId)
    .select()
    .single();
}
