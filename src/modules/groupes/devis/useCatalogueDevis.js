import { useCallback, useEffect, useRef, useState } from 'react';
import { catalogueDevis } from '../../../services/devisCatalogue.js';

// Catégories, prestations et modèles de devis d'un établissement (lot 4b).
// statut : 'chargement' | 'pret' | 'erreur'. Une lecture en échec n'est jamais
// un catalogue vide : l'écran le dit et propose « Réessayer ». Une relecture
// qui échoue garde la dernière lecture.
//
// Chaque écriture rend { data, error } (message en français) et remplace la
// ligne relue dans l'état ; rien n'est supprimé, tout se désactive.

const VIDE = { categories: [], prestations: [], modeles: [] };
const parOrdre = (a, b) => (a.ordre || 0) - (b.ordre || 0) || String(a.nom).localeCompare(String(b.nom), 'fr');
const parNom = (a, b) => String(a.nom).localeCompare(String(b.nom), 'fr');
const TRI = { categories: parOrdre, prestations: parOrdre, modeles: parNom };

export function useCatalogueDevis(etablissementId, { actif = true } = {}) {
  const [etat, setEtat] = useState({ statut: 'chargement', donnees: VIDE, erreur: null });
  const [essai, setEssai] = useState(0);
  const etab = useRef(etablissementId);
  etab.current = etablissementId;

  useEffect(() => {
    if (!actif || !etablissementId) return undefined;
    let vivant = true;
    catalogueDevis.lireCatalogue(etablissementId).then((r) => {
      if (!vivant) return;
      // Une relecture en échec garde la lecture d'avant, du même établissement.
      if (r.error) setEtat((p) => (p.statut === 'pret' && p.etab === etablissementId ? p : { statut: 'erreur', donnees: VIDE, erreur: r.error }));
      else setEtat({ statut: 'pret', donnees: r.data, erreur: null, etab: etablissementId });
    });
    return () => { vivant = false; };
  }, [etablissementId, actif, essai]);

  const relire = useCallback(() => {
    setEtat((p) => (p.statut === 'pret' ? p : { ...p, statut: 'chargement' }));
    setEssai((n) => n + 1);
  }, []);

  // Pose une ligne relue dans sa liste (remplace, ou ajoute à la fin).
  const poser = useCallback((liste, lignes) => {
    const neuves = (Array.isArray(lignes) ? lignes : [lignes]).filter(Boolean);
    if (!neuves.length) return;
    setEtat((p) => {
      const ids = new Set(neuves.map((l) => l.id));
      const suite = [...p.donnees[liste].filter((l) => !ids.has(l.id)), ...neuves].sort(TRI[liste]);
      return { ...p, donnees: { ...p.donnees, [liste]: suite } };
    });
  }, []);

  const appel = useCallback((liste, promesse) => promesse.then((r) => {
    if (!r.error) poser(liste, r.data);
    return r;
  }), [poser]);

  const s = catalogueDevis;
  const actions = {
    creerCategorie: (champs) => appel('categories', s.creerCategorie(etab.current, champs)),
    modifierCategorie: (id, champs) => appel('categories', s.modifierCategorie(id, champs)),
    activerCategorie: (id, oui) => appel('categories', s.activerCategorie(id, oui)),
    creerPrestation: (champs) => appel('prestations', s.creerPrestation(etab.current, champs)),
    modifierPrestation: (id, champs) => appel('prestations', s.modifierPrestation(id, champs)),
    activerPrestation: (id, oui) => appel('prestations', s.activerPrestation(id, oui)),
    dupliquerPrestation: (p) => appel('prestations', s.dupliquerPrestation(p)),
    creerModele: (champs) => appel('modeles', s.creerModele(etab.current, champs)),
    modifierModele: (id, champs) => appel('modeles', s.modifierModele(id, champs)),
    activerModele: (id, oui) => appel('modeles', s.activerModele(id, oui)),
    reordonnerCategories: (ids) => appel('categories', s.reordonner('devis_categories', ids)),
    reordonnerPrestations: (ids) => appel('prestations', s.reordonner('devis_catalogue', ids)),
    creerCatalogueDepart: () => s.creerCatalogueDepart(etab.current, etat.donnees.categories).then((r) => {
      if (!r.error) { poser('categories', r.data.categories); poser('prestations', r.data.prestations); }
      return r;
    }),
  };

  const autreEtab = etat.statut === 'pret' && etat.etab !== etablissementId;
  return {
    statut: autreEtab ? 'chargement' : etat.statut,
    erreur: etat.erreur,
    ...(autreEtab ? VIDE : etat.donnees),
    relire,
    ...actions,
  };
}
