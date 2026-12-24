import { useCallback, useState } from 'react';
import FactureFenetre from './FactureFenetre.jsx';
import PlanFacturation from './PlanFacturation.jsx';
import { notify } from '../../../components/toast/index.js';

// Ce qui s'ouvre depuis l'onglet « Devis et factures » comme depuis la fiche
// d'un groupe. Un devis s'ouvre en écran plein (devis/DevisEcran.jsx, rendu
// par Groupes.jsx à la place du module) ; une facture dans sa fenêtre ; le
// plan de facturation par-dessus son devis. Un seul devis ou une seule
// facture à la fois : passer de l'un à l'autre en ferme un et en ouvre un
// (une entrée d'historique chacun).

export function useFenetresFacturation() {
  const [ouvert, setOuvert] = useState(null); // { type: 'devis' | 'facture', doc }
  const [plan, setPlan] = useState(null); // devis à facturer
  const fermer = useCallback(() => setOuvert(null), []);
  return {
    ouvert,
    fermer,
    plan,
    ouvrirDevis: useCallback((doc) => setOuvert({ type: 'devis', doc }), []),
    ouvrirFacture: useCallback((doc) => setOuvert({ type: 'facture', doc }), []),
    ouvrirPlan: useCallback((devis) => setPlan(devis), []),
    fermerPlan: useCallback(() => setPlan(null), []),
  };
}

export default function FenetresFacturation({ fenetres, ctx }) {
  const { ouvert, fermer, ouvrirFacture, plan, fermerPlan } = fenetres;
  if (ouvert?.type !== 'facture' && !plan) return null;

  return (
    <>
      {ouvert?.type === 'facture' && (
        <FactureFenetre key={ouvert.doc.id} facture={ouvert.doc} ctx={ctx} onClose={fermer} />
      )}
      {plan && (
        <PlanFacturation
          devis={plan}
          ctx={ctx}
          onClose={fermerPlan}
          onCree={(factures) => {
            fermerPlan();
            // Une facture créée seule s'ouvre (un solde à ajuster, une facture
            // à envoyer) ; plusieurs : le devis reste ouvert sur son suivi.
            if (factures.length === 1) ouvrirFacture(factures[0]);
            else if (!factures.length) notify('Aucune facture n’a été créée.', 'warning');
          }}
        />
      )}
    </>
  );
}
