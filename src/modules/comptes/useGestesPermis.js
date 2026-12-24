import { useEffect, useState } from 'react';
import { gestesPermis, niveauSession } from '../../services/postePartage.js';
import { estSessionPin } from '../../services/sessionAppareil.js';

// Ce que cette session peut faire des identifiants, des appareils et des codes
// PIN. permis est null tant que le niveau de la session n'est pas lu : rien
// n'est proposé ni refusé avant.
export function useGestesPermis(user) {
  const [niveau, setNiveau] = useState(null);
  useEffect(() => {
    let actif = true;
    niveauSession().then((n) => { if (actif) setNiveau(n || 'aal1'); });
    return () => { actif = false; };
  }, []);
  const sessionPin = estSessionPin(user?.id);
  return { permis: niveau === null ? null : gestesPermis(user?.role, niveau, sessionPin), sessionPin };
}
