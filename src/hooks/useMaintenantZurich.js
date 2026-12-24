import React from 'react';
import { zurichNowMinutes, zurichToday } from '../utils/zurichTime.js';

// Heure de Zurich, rafraîchie toutes les 30 s et au retour sur l'app :
// { jour (ISO), minutes (du jour) }. Le jour suit : passé minuit, tout se
// relit sur le nouveau. Lu par la carte « Mon service du jour » du tableau de bord
// (durée en poste, retards, bascule) et par l'accueil du module Planning
// (bascule du pointage, lot D).
export function useMaintenantZurich() {
  const lire = () => ({ jour: zurichToday(), minutes: zurichNowMinutes() });
  const [m, setM] = React.useState(lire);
  React.useEffect(() => {
    const maj = () => setM((prec) => {
      const n = lire();
      return n.jour === prec.jour && n.minutes === prec.minutes ? prec : n;
    });
    const id = setInterval(maj, 30000);
    const surVisible = () => { if (document.visibilityState === 'visible') maj(); };
    document.addEventListener('visibilitychange', surVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', surVisible); };
  }, []);
  return m;
}
