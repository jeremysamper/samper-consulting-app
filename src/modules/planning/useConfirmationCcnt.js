import React from 'react';
import { estSaisonnier, heuresContractuelles } from './gardesPlanning.js';
import { infractionsCreees } from './conformiteCcnt.js';

// Confirmation CCNT avant une écriture d'horaires (lot E : sortie de
// Planning.jsx). Appelée à la même place, l'ordre des hooks ne change pas.
export function useConfirmationCcnt({
  absencesEtab, etablissement, planningEtab
}) {
  // ─── Conformité CCNT (conformiteCcnt.js) ───
  // Avant chaque écriture d'horaires : les infractions que l'écriture crée.
  // Aucune : true tout de suite, l'écriture part comme avant. Sinon la fenêtre
  // ConfirmationCcnt les nomme et la promesse rend la réponse. Ni blocage ni
  // motif stocké. Toutes les absences comptent (une personne masquée garde ses
  // règles).
  const absencesCcnt = absencesEtab.status === 'absent' ? [] : absencesEtab.absences;
  const reglagesCcnt = { heuresSemaine: heuresContractuelles(etablissement), saisonnier: estSaisonnier(etablissement) };
  const ccntRef = React.useRef(null);
  ccntRef.current = { existants: planningEtab, absences: absencesCcnt, ...reglagesCcnt };
  const [confirmationCcnt, setConfirmationCcnt] = React.useState(null);
  const confirmationCcntRef = React.useRef(null);
  const confirmerCcnt = React.useCallback((projet) => {
    const infractions = infractionsCreees({ ...ccntRef.current, ...projet });
    if (!infractions.length) return true;
    // Une demande encore ouverte (double geste) vaut un retour sans enregistrer.
    confirmationCcntRef.current?.resolve(false);
    return new Promise((resolve) => {
      confirmationCcntRef.current = { infractions, resolve };
      setConfirmationCcnt(confirmationCcntRef.current);
    });
  }, []);
  const repondreCcnt = React.useCallback((ok) => {
    const demande = confirmationCcntRef.current;
    confirmationCcntRef.current = null;
    setConfirmationCcnt(null);
    demande?.resolve(ok);
  }, []);
  return {
    absencesCcnt, confirmationCcnt, confirmerCcnt, reglagesCcnt, repondreCcnt
  };
}
