import { useMemo, useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { ChoixFiltre, Compte, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { SAISONS, cleLibelle, cleLiaison, ligneReliee, metaSaison, propagerLiaison } from './choixMenu.js';
import SelecteurFiche, { liaisonDeValeur, valeurLiaison } from './SelecteurFiche.jsx';
import { NUMERO_COMPLEMENTS, metaType, plurielSection } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Plats à relier : chaque plat des menus de groupe, une seule fois par
// saison, avec le nombre de menus qui le servent. Le relier ici à son plat de
// la carte ou à sa fiche technique le relie dans TOUS les menus qui portent
// le même libellé à la même saison : « même plat qu'au mariage à 95 » se
// relie une fois. Un libellé servi en plusieurs saisons (« Mini tartelette de
// saison ») a une entrée par saison, saison affichée : chacune vise sa fiche
// (voir cleLiaison dans choixMenu.js).
//
// C'est la liaison qui fait la liste de courses : un plat non relié s'imprime
// sur le menu mais se commande à la main, et ses allergènes restent non
// vérifiés. La liste s'ouvre donc sur ce qui reste à relier, les plus servis
// en tête.
// ─────────────────────────────────────────────────────────────────────────────

// Été, hiver, puis toute l'année.
const rangSaison = (id) => {
  const i = SAISONS.findIndex((s) => s.id === id);
  return i < 0 ? SAISONS.length : i;
};

export default function PlatsARelier({ menus, plats, recettes, enregistrerPlusieurs }) {
  const [recherche, setRecherche] = useState('');
  const [tous, setTous] = useState(false);
  const [enCours, setEnCours] = useState(null); // clé en cours d'enregistrement

  const platById = useMemo(() => new Map((plats || []).map((p) => [p.id, p])), [plats]);
  const recetteById = useMemo(() => new Map((recettes || []).map((r) => [r.id, r])), [recettes]);

  const entrees = useMemo(() => {
    const map = new Map();
    const saisonsDuLibelle = new Map(); // libellé : saisons où il est servi
    (menus || []).forEach((m) => {
      (m.lignes || []).forEach((l) => {
        const cle = cleLiaison(l);
        if (!cle) return;
        const libelle = cleLibelle(l.libelle);
        if (!saisonsDuLibelle.has(libelle)) saisonsDuLibelle.set(libelle, new Set());
        saisonsDuLibelle.get(libelle).add(l.saison || '');
        if (!map.has(cle)) {
          map.set(cle, {
            cle, libelle: l.libelle, cleDuLibelle: libelle, saison: l.saison || '',
            sections: new Set(), menus: new Set(), ligne: l, reliee: false,
          });
        }
        const e = map.get(cle);
        e.sections.add(l.section);
        e.menus.add(m.numero === NUMERO_COMPLEMENTS
          ? `${metaType(m.typeGroupe).label} compléments`
          : `${metaType(m.typeGroupe).label} n°${m.numero}`);
        if (ligneReliee(l)) { e.reliee = true; e.ligne = l; }
      });
    });
    // La saison ne s'affiche que là où elle distingue deux entrées.
    return [...map.values()]
      .map((e) => ({ ...e, saisonAffichee: saisonsDuLibelle.get(e.cleDuLibelle).size > 1 }))
      .sort((a, b) => (a.reliee - b.reliee) || (b.menus.size - a.menus.size)
        || a.libelle.localeCompare(b.libelle, 'fr') || rangSaison(a.saison) - rangSaison(b.saison));
  }, [menus]);

  const match = makeSearchMatcher(recherche);
  const visibles = entrees.filter((e) => (tous || !e.reliee) && match(e.libelle));
  const restants = entrees.filter((e) => !e.reliee).length;

  async function relier(entree, valeur) {
    const modifies = propagerLiaison(menus, entree.cle, liaisonDeValeur(valeur));
    if (!modifies.length) return;
    setEnCours(entree.cle);
    try {
      const { faits, error } = await enregistrerPlusieurs(modifies);
      if (error) { notify(error, 'error'); return; }
      notify(valeur
        ? `Relié dans ${faits} menu${faits > 1 ? 's' : ''}.`
        : `Liaison retirée dans ${faits} menu${faits > 1 ? 's' : ''}.`, 'success');
    } finally {
      setEnCours(null);
    }
  }

  // Ce que la liste ne peut pas montrer : un plat sorti de la carte, ou
  // plusieurs fiches sur la même ligne.
  const liaisonHorsListe = (l) => (l.platId
    ? !platById.has(l.platId) || platById.get(l.platId).actif === false
    : (l.recetteIds || []).length > 1);
  const nomLiaison = (l) => {
    if (l.platId) return platById.get(l.platId) ? `Carte : ${platById.get(l.platId).nom}` : 'Plat supprimé de la carte';
    const r = (l.recetteIds || []).map((id) => recetteById.get(id)).filter(Boolean);
    return r.length ? `Fiche : ${r.map((x) => x.nom).join(', ')}` : '';
  };
  return (
    <>
      <GroupeListe
        style={{ paddingTop: 0 }}
        titre={<Compte titre={tous ? 'Plats des menus' : 'Plats à relier'} n={tous ? entrees.length : restants} />}
        outils={(
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 16 }}>
            <ChoixFiltre
              libelle="Plats affichés" valeur={tous ? 'tous' : 'a_relier'} onChange={(v) => setTous(v === 'tous')} defaut="a_relier"
              options={[{ id: 'a_relier', label: 'À relier' }, { id: 'tous', label: 'Tous les plats' }]}
            />
            <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher un plat" />
          </span>
        )}
      >
        {!visibles.length && <p>{recherche ? 'Nous n’avons trouvé aucun plat qui corresponde à votre recherche.' : 'Tous les plats des menus sont reliés à une fiche.'}</p>}
        {visibles.map((e) => (
          <Rangee
            key={e.cle} titre={e.libelle}
            detail={(
              <>
                {e.saisonAffichee && <><span>{metaSaison(e.saison).label}</span>, </>}
                <span>{[...e.sections].map(plurielSection).join(', ')}</span>, <span>{[...e.menus].join(', ')}</span>
                {e.reliee && liaisonHorsListe(e.ligne) && <span style={{ display: 'block' }}>{nomLiaison(e.ligne)}</span>}
              </>
            )}
            geste={(
              <SelecteurFiche
                className="grp-relier" valeur={valeurLiaison(e.ligne)} plats={plats} recettes={recettes}
                libelleVide={enCours === e.cle ? 'Enregistrement…' : 'Relier à une fiche'}
                disabled={enCours != null} onChange={(v) => relier(e, v)}
              />
            )}
          />
        ))}
      </GroupeListe>
      <Precisions titre="Effets de la liaison">
        <p>Reliez le plat pour l’ajouter aux courses et vérifier ses allergènes. Ce lien vaut pour tous vos menus.</p>
      </Precisions>
    </>
  );
}
