// Index des horaires (lot E de l'audit du planning) : par personne, puis par
// jour. Une case de la grille, les heures de la semaine et celles du mois
// lisent leurs horaires sans parcourir toute la liste. Chaque liste garde
// l'ordre de la liste d'origine (le premier horaire d'une case reste le même).
// Les listes rendues sont partagées et figées : qui veut les changer les copie.
const VIDE = Object.freeze([]);

export function indexerHoraires(horaires = []) {
  const parPersonne = new Map();
  for (const s of horaires) {
    let p = parPersonne.get(s.userId);
    if (!p) {
      p = { tous: [], parJour: new Map() };
      parPersonne.set(s.userId, p);
    }
    p.tous.push(s);
    let jour = p.parJour.get(s.date);
    if (!jour) {
      jour = [];
      p.parJour.set(s.date, jour);
    }
    jour.push(s);
  }
  return {
    dePersonne: (userId) => parPersonne.get(userId)?.tous || VIDE,
    duJour: (userId, date) => parPersonne.get(userId)?.parJour.get(date) || VIDE,
  };
}
