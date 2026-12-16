// Toutes les pages d'une lecture PostgREST : le serveur rend 1000 lignes au
// plus par réponse, une lecture d'un seul tenant serait tronquée sans le dire.
// `requete(de, a)` construit la requête d'une page, avec un ordre stable (une
// colonne unique en dernier). Rend { data, error } comme une requête simple.
// `max` borne le total quand une limite est voulue : une limite écrite plus
// haut que 1000 sur une seule requête ne valait jamais que 1000.
// Seule version de cette boucle : services, hooks et modules l'importent.
export const TAILLE_PAGE = 1000;

export async function toutesLesPages(requete, { max = Infinity } = {}) {
  const lignes = [];
  for (let de = 0; de < max; de += TAILLE_PAGE) {
    const a = Math.min(de + TAILLE_PAGE, max) - 1;
    const { data, error } = await requete(de, a);
    if (error) return { data: null, error };
    lignes.push(...(data || []));
    if (!data || data.length < a - de + 1) break;
  }
  return { data: lignes, error: null };
}
