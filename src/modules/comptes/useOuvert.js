import { useEffect, useRef } from 'react';

// Vrai tant que la fenêtre est montée : une écriture finie après sa fermeture
// dit son issue par un message et ne touche plus l'écran.
export function useOuvert() {
  const ouvert = useRef(true);
  useEffect(() => {
    ouvert.current = true;
    return () => { ouvert.current = false; };
  }, []);
  return ouvert;
}
