import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../../services/supabase.js';
import { normaliserFond } from './fond.mjs';

const Contexte = createContext(null);
export const useApparenceCompte = () => useContext(Contexte);
const VIDE = { mode: 'opaque', image: null };

export function ContexteApparence({ compteId, children }) {
  const [choix, setChoix] = useState(VIDE);
  const [statut, setStatut] = useState('chargement');
  const [revision, relire] = useState(0);
  const vivant = useRef(false);
  const operation = useRef(false);
  useEffect(() => {
    vivant.current = true;
    let actif = true;
    async function charger() {
      if (!compteId) return;
      try {
        const { data, error } = await supabase.from('apparence_compte')
          .select('mode,image').eq('user_id', compteId).maybeSingle();
        if (error) throw error;
        if (actif) { setChoix(normaliserFond(data)); setStatut('pret'); }
      } catch {
        if (actif) setStatut('erreur');
      }
    }
    void charger();
    return () => { actif = false; vivant.current = false; };
  }, [compteId, revision]);
  const sauver = useCallback(async (valeur) => {
    if (!vivant.current || !compteId || operation.current) return false;
    operation.current = true;
    const normalisee = normaliserFond(valeur);
    try {
      const { error } = await supabase.from('apparence_compte')
        .upsert({ user_id: compteId, ...normalisee }, { onConflict: 'user_id' });
      if (error) return false;
      if (vivant.current) setChoix(normalisee);
      return true;
    } catch {
      return false;
    } finally {
      operation.current = false;
    }
  }, [compteId]);

  return <Contexte.Provider value={compteId ? { choix, statut, sauver, reessayer: () => {
    setStatut('chargement');
    relire((n) => n + 1);
  } } : null}>{children}</Contexte.Provider>;
}
