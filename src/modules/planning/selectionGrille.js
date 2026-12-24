// Sélection rapide du planning : les règles, sans React. Un lot est ce qu'un
// seul toucher prend ou rend : la semaine d'une personne, un jour, une
// catégorie, ou tout ce qui est à l'écran.

// Les horaires à l'écran, rangés par personne et par jour. `shifts` ne porte que
// les lignes affichées (filtre de catégorie posé, personnes masquées retirées) :
// un horaire qu'on ne voit pas n'entre dans aucun lot.
export function lotsDeLaGrille(shifts, jours) {
  const affiches = new Set(jours);
  const tous = [];
  const parPersonne = {};
  const parJour = {};
  for (const s of shifts) {
    if (!affiches.has(s.date)) continue;
    tous.push(s.id);
    (parPersonne[s.userId] ||= []).push(s.id);
    (parJour[s.date] ||= []).push(s.id);
  }
  return { tous, parPersonne, parJour };
}

// Où en est un lot : 'aucun', 'partie' ou 'tout'. Un lot vide n'est jamais pris.
export function etatDuLot(choisis, ids) {
  const pris = ids.filter((id) => choisis.has(id)).length;
  if (!pris) return 'aucun';
  return pris === ids.length ? 'tout' : 'partie';
}

// Toucher un lot le prend en entier ; le toucher de nouveau le rend. Ce qui est
// choisi ailleurs (une autre semaine, une autre catégorie) ne bouge pas.
export function basculerLot(choisis, ids) {
  const suite = new Set(choisis);
  const rendre = etatDuLot(choisis, ids) === 'tout';
  for (const id of ids) {
    if (rendre) suite.delete(id); else suite.add(id);
  }
  return suite;
}

// « Tout sélectionner » ajoute ce qui est à l'écran ; quand tout y est déjà
// pris, le même bouton vide la sélection entière, comme son nom le dit.
export function basculerTout(choisis, ids) {
  return etatDuLot(choisis, ids) === 'tout' ? new Set() : new Set([...choisis, ...ids]);
}
