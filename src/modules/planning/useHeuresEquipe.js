import React from 'react';
import { calcHeures } from './soldesHeures.js';

// Heures de la semaine et du mois par personne (lot E : sorties de
// Planning.jsx). Appelée à la même place, l'ordre des hooks ne change pas.
export function useHeuresEquipe({
  DAYS, employees, indexEtab, selectedDate
}) {
  // ─── Calculs heures par employé ───
  // Semaine = total des 7 jours affichés (DAYS) - change avec la navigation hebdo.
  // Mois = total du mois calendaire de selectedDate - change avec la navigation hebdo.
  // Tous les hooks doivent rester au top niveau du composant (pas après early return).
  const weeklyHoursByUser = React.useMemo(() => {
    const out = {};
    employees.forEach(emp => {
      let total = 0;
      DAYS.forEach(d => {
        indexEtab.duJour(emp.id, d.date).forEach(sh => {
          const h = parseFloat(calcHeures(sh.debut, sh.fin, sh.pause));
          if (!isNaN(h)) total += h;
        });
      });
      out[emp.id] = total;
    });
    return out;
  }, [employees, DAYS, indexEtab]);

  const monthlyHoursByUser = React.useMemo(() => {
    // Mois calendaire de selectedDate (premier jour de la semaine affichée)
    const ref = new Date(selectedDate + 'T12:00:00');
    const year = ref.getFullYear();
    const month = ref.getMonth(); // 0-indexed
    const out = {};
    employees.forEach(emp => {
      let total = 0;
      indexEtab.dePersonne(emp.id).forEach(sh => {
        const d = new Date(sh.date + 'T12:00:00');
        if (d.getFullYear() === year && d.getMonth() === month) {
          const h = parseFloat(calcHeures(sh.debut, sh.fin, sh.pause));
          if (!isNaN(h)) total += h;
        }
      });
      out[emp.id] = total;
    });
    return out;
  }, [employees, indexEtab, selectedDate]);
  return {
    monthlyHoursByUser, weeklyHoursByUser
  };
}
