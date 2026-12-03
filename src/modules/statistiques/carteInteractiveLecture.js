// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « Carte interactive » (lot 4) : les lectures. La RLS de
// carte_consultations laisse lire l'équipe de l'établissement ; personne
// n'écrit dans la table depuis l'app (seule carte_compter, côté serveur).
//
// Lecture vide et lecture en échec ne se confondent pas : une lecture en
// échec rend { erreur }, jamais une liste vide.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../../services/supabase.js';

const PAGE = 1000;
const PAQUET = 100;

// La pilule « Carte interactive » ne s'affiche que pour une maison qui a
// commencé une carte interactive.
export async function carteInteractiveActive(etabId) {
  if (!etabId) return false;
  try {
    const { data, error } = await supabase.from('cartes_graphiques').select('id').eq('etablissement_id', etabId).limit(1);
    return !error && (data || []).length > 0;
  } catch {
    return false;
  }
}

export async function lireConsultations(etabId, debut, fin) {
  const lignes = [];
  for (let depart = 0; depart < 50 * PAGE; depart += PAGE) {
    const { data, error } = await supabase.from('carte_consultations')
      .select('carte_graphique_id, jour, type, source, plat_id, compte')
      .eq('etablissement_id', etabId)
      .gte('jour', debut)
      .lte('jour', fin)
      .order('jour', { ascending: true })
      .range(depart, depart + PAGE - 1);
    if (error) return { erreur: error };
    lignes.push(...(data || []));
    if ((data || []).length < PAGE) break;
  }
  return { lignes };
}

// Les noms des cartes et des plats comptés. Un nom qui ne se lit pas laisse
// la ligne sans nom, jamais la vue en échec.
export async function lireNomsCarte(etabId, cartesIds, platsIds) {
  const cartes = new Map();
  const plats = new Map();
  try {
    if (cartesIds.length) {
      const { data } = await supabase.from('cartes_graphiques').select('id, nom, langue').eq('etablissement_id', etabId).in('id', cartesIds);
      (data || []).forEach((c) => cartes.set(c.id, c));
    }
    for (let i = 0; i < platsIds.length; i += PAQUET) {
      const { data } = await supabase.from('plats').select('id, nom').eq('etablissement_id', etabId).in('id', platsIds.slice(i, i + PAQUET));
      (data || []).forEach((p) => plats.set(p.id, p.nom));
    }
  } catch { /* noms manquants : la vue reste lisible */ }
  return { cartes, plats };
}
