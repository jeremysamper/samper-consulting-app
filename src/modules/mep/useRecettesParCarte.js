import React from 'react';
import { supabase } from '../../services/supabase.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import { toutesLesPages } from '../../utils/lirePages.js';
import { blocsDesPlats } from './choixParCarte.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les plats et les recettes d'une maison, juste ce qu'il faut pour les choisir :
// les étapes, les ingrédients et les coûts d'une fiche pèsent seize fois plus et
// ne servent pas ici.
//   blocs, recettes : null tant que rien n'est lu
//   statut          : 'loading', 'ready', 'error' (rien n'a encore pu être lu)
// Une lecture en échec garde à l'écran la dernière réussie.
// ─────────────────────────────────────────────────────────────────────────────

async function lire(etabId) {
  const [r, p] = await Promise.all([
    toutesLesPages((de, a) => supabase.from('recettes')
      .select('id, nom, categorie, statut, congelable')
      .eq('etablissement_id', etabId).order('nom').order('id').range(de, a)),
    toutesLesPages((de, a) => supabase.from('plats')
      .select('id, nom, categorie, actif, plat_recettes(recette_id, role, ordre), carte_plats(carte_id)')
      .eq('etablissement_id', etabId).order('ordre').order('nom').order('id').range(de, a)),
  ]);
  if (r.error || p.error) throw r.error || p.error;
  const recettes = r.data.filter((x) => x.statut !== 'archivée');
  const plats = p.data.map((x) => ({
    id: x.id, nom: x.nom, categorie: x.categorie || 'Plats', actif: x.actif,
    recettes: (x.plat_recettes || []).map((l) => ({ recetteId: l.recette_id, role: l.role, ordre: l.ordre || 0 })),
    carteIds: (x.carte_plats || []).map((l) => l.carte_id),
  }));
  return { recettes, blocs: blocsDesPlats(plats, recettes) };
}

// etabId null : rien n'est lu (qui ne remplit pas de liste n'en a pas besoin).
export function useRecettesParCarte(etabId) {
  const [lecture, setLecture] = React.useState(null);
  const [echec, setEchec] = React.useState(false);
  const enCours = React.useRef(0);

  const relire = React.useCallback(async () => {
    if (!etabId) return;
    enCours.current += 1;
    const tour = enCours.current;
    try {
      const lue = await lire(etabId);
      if (tour !== enCours.current) return;
      setLecture({ etabId, ...lue });
      setEchec(false);
    } catch (erreur) {
      console.error('[mise en place] recettes', erreur);
      if (tour === enCours.current) setEchec(true);
    }
  }, [etabId]);

  React.useEffect(() => {
    relire();
    return () => { enCours.current += 1; };
  }, [relire]);
  useResumeRefresh(relire);

  const lue = lecture?.etabId === etabId ? lecture : null;
  return { blocs: lue?.blocs || null, recettes: lue?.recettes || null, statut: lue ? 'ready' : echec ? 'error' : 'loading', relire };
}
