// ─────────────────────────────────────────────────────────────────────────────
// File d'écriture de la commande, sans React ni Supabase.
//
// Un produit touché cinq fois de suite fait une seule écriture : la dernière.
// Une ligne par produit : son état voulu, et l'état d'avant, rendu à l'écran si
// la base refuse. Deux écritures d'une même ligne ne se croisent jamais, la
// suivante attend la fin de la première. La file vit hors de l'écran : quitter
// le module n'arrête pas ce qui reste à écrire (vider()).
//
//   ecrire(ligne)  -> la ligne rendue par la base (son id peut changer)
//   effacer(id)
//   file.poser(id, voulu, avant)   voulu null : la ligne s'efface
// ─────────────────────────────────────────────────────────────────────────────

export function creerFile({ ecrire, effacer, delai = 500 }) {
  const entrees = new Map();
  let tour = 0;
  let ecoute = {};

  const envoyer = async (idDepart) => {
    let id = idDepart;
    const e = entrees.get(id);
    if (!e || e.enVol) return;
    clearTimeout(e.minuterie);
    // Créée puis retirée avant d'avoir été écrite : la base n'en saura rien.
    if (!e.voulu && !e.avant) { entrees.delete(id); return; }
    e.enVol = true;
    for (;;) {
      const { version, voulu } = e;
      let rendu = null;
      try {
        if (voulu) rendu = (await ecrire(voulu)) || voulu;
        else if (e.avant) await effacer(id);
      } catch (erreur) {
        entrees.delete(id);
        tour += 1;
        ecoute.onEchec?.({ id, avant: e.avant, erreur });
        return;
      }
      tour += 1;
      e.avant = rendu;
      const aJour = e.version === version;
      if (rendu && rendu.id !== id) {
        entrees.delete(id);
        entrees.set(rendu.id, e);
        if (e.voulu) e.voulu = { ...e.voulu, id: rendu.id };
      }
      if (rendu) ecoute.onEcrit?.({ id, ligne: rendu, aJour });
      if (rendu) id = rendu.id;
      if (aJour) { entrees.delete(id); return; }
    }
  };

  return {
    poser(id, voulu, avant) {
      let e = entrees.get(id);
      if (!e) { e = { avant: avant || null, version: 0, enVol: false }; entrees.set(id, e); }
      e.voulu = voulu || null;
      e.version += 1;
      tour += 1;
      clearTimeout(e.minuterie);
      if (!e.enVol) e.minuterie = setTimeout(() => envoyer(id), delai);
    },
    // Tout de suite, sans attendre le délai.
    vider() { return Promise.all([...entrees.keys()].map(envoyer)); },
    // Ce qui n'est pas encore en base : Map(id -> ligne voulue, ou null).
    enAttente() { return new Map([...entrees].map(([id, e]) => [id, e.voulu])); },
    // Change à chaque écriture demandée ou finie : une lecture commencée avant
    // peut rendre une liste périmée.
    tour: () => tour,
    ecouter(suivante) {
      ecoute = suivante;
      return () => { if (ecoute === suivante) ecoute = {}; };
    },
  };
}

// La liste lue en base, avec ce qui attend encore d'y partir.
export function fusionner(lues, attente) {
  if (!attente.size) return lues;
  const vues = new Set(lues.map(l => l.id));
  return [
    ...lues.filter(l => attente.get(l.id) !== null).map(l => attente.get(l.id) || l),
    ...[...attente].filter(([id, voulu]) => voulu && !vues.has(id)).map(([, voulu]) => voulu),
  ];
}
