import { useCallback, useEffect, useState } from 'react';
import { listerTaux } from '../../../services/tva.js';

// Taux de TVA de l'éditeur des devis (table tva_taux, service tva.js).
// statut : 'chargement' | 'pret' | 'erreur'. Une lecture en échec n'est jamais
// une liste vide : l'écran le dit, propose « Réessayer » et ne calcule rien.
// Une relecture qui échoue garde la dernière liste lue.
export function useTauxTva() {
  const [etat, setEtat] = useState({ taux: null, statut: 'chargement' });
  const [essai, setEssai] = useState(0);

  useEffect(() => {
    let vivant = true;
    listerTaux().then(
      (taux) => { if (vivant) setEtat({ taux, statut: 'pret' }); },
      (e) => {
        console.error('[devis] lecture des taux de TVA', e);
        if (vivant) setEtat((prec) => (prec.taux ? prec : { taux: null, statut: 'erreur' }));
      },
    );
    return () => { vivant = false; };
  }, [essai]);

  const relire = useCallback(() => {
    listerTaux.oublier();
    setEtat((prec) => (prec.taux ? prec : { taux: null, statut: 'chargement' }));
    setEssai((n) => n + 1);
  }, []);

  return { taux: etat.taux, statut: etat.statut, relire };
}
