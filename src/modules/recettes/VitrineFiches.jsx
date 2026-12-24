import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Tag } from 'lucide-react';
import ColonnesFiches, { BandeauFiches, LigneFiche, TexteAllergenes, hauteurLigne, longueurAllergenes } from '../../components/fiches/ColonnesFiches.jsx';
import { NomsDesPlats } from './VitrineCarte.jsx';
import {
  platsDeRecette, platsACompleter, platsAEcrire, sectionsDeFiches,
} from '../../components/fiches/rangementFiches.js';
import { categorieDuPlat } from '../../utils/categoriesPlat.js';

// ─── VitrineFiches : la bibliothèque, en colonnes ───────────────────────────
// L'onglet « Bibliothèque recettes » de l'écran d'arrivée, et le résultat de
// sa recherche. Chaque fiche visible est une ligne, rangée par catégorie
// dans l'ordre de service (les préparations de base ensuite, en une seule
// section), et dit dans quel plat elle sert quand ce plat ne porte pas déjà
// son nom. La recherche porte sur le nom de la fiche ET des plats qui la
// contiennent.
// Droit « fiches » seulement : « Plats à compléter » (sans fiche visible ou
// sur aucune carte, avec Modifier), « Tous les plats » (repliée : chaque plat
// de l'établissement et son Modifier, y compris celui qu'aucun onglet ne
// montre, sur une carte archivée ou désactivé), puis « Archivées », repliée,
// ouverte d'office par une recherche qui en trouve.
// Sélection (droit « fiches », menu Gérer) : une case sur chaque ligne,
// toucher coche au lieu d'ouvrir ; les sections de plats et les archivées
// laissent la place.
// Aucun montant.
export const cleFiche = (r) => `fiche:${r.id}`;

const parNom = (a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr');

// Fiches que montre la bibliothèque pour une recherche : celles dont le nom,
// ou le nom d'un plat qui les contient, correspond. Même règle pour la grille
// et pour « Tout sélectionner », qui ne coche que ce qui est à l'écran.
export function fichesTrouvees(recettesEtab, plats, match) {
  return (recettesEtab || []).filter((r) => match(r.nom, platsDeRecette(r.id, plats).map((p) => p.nom)));
}

export default function VitrineFiches({
  recettesEtab, recettesArchivees, plats, match, q, recherche,
  canFiches, canEtiqueter, voirArchivees, onBasculerArchivees,
  voirPlats = false, onBasculerPlats, selection = null,
  onOuvrir, onEtiquette, onModifierPlat, ficheQuitteeId, refQuittee,
  onImporter = null, importParPhoto = false, largeur,
}) {
  const visiblesParId = React.useMemo(() => new Map((recettesEtab || []).map((r) => [r.id, r])), [recettesEtab]);
  const platsParRecette = React.useMemo(() => {
    const m = new Map();
    [...(recettesEtab || []), ...(recettesArchivees || [])].forEach((r) => m.set(r.id, platsDeRecette(r.id, plats)));
    return m;
  }, [recettesEtab, recettesArchivees, plats]);
  const platsDe = (r) => platsParRecette.get(r.id) || [];
  // Préfixe des ids des lignes de plats (bouton Modifier nommé par le nom du
  // plat, comme dans les vignettes).
  const idLignes = React.useId();

  const fiches = (recettesEtab || []).filter((r) => match(r.nom, platsDe(r).map((p) => p.nom)));
  const groupes = sectionsDeFiches(fiches);
  const gere = canFiches && !selection;
  const aCompleter = gere ? platsACompleter(plats, visiblesParId).filter(({ plat }) => match(plat.nom)) : [];
  const tousLesPlats = gere && onBasculerPlats ? (plats || []).filter((p) => p && match(p.nom)) : [];
  const archivees = gere ? (recettesArchivees || []).filter((r) => match(r.nom)).sort(parNom) : [];
  const archiveesOuvertes = Boolean(voirArchivees || q);

  // Étiquette : au survol et au clavier ; pendant une recherche, sur chaque
  // ligne (peu de fiches, et c'est le geste que l'on vient faire). La fiche
  // ouverte et le menu la portent aussi.
  const ligneFiche = (r, archivee = false) => {
    const cle = cleFiche(r);
    const ailleurs = platsAEcrire(r, platsDe(r));
    const etat = archivee ? 'Archivée' : (r.statut === 'brouillon' ? 'Brouillon' : null);
    return (
      <LigneFiche
        key={r.id}
        refLigne={cle === ficheQuitteeId ? refQuittee : undefined}
        nom={r.nom}
        attenuee={archivee}
        precisions={(
          <>
            {etat && <span className="cf-detail cf-marque">{etat}</span>}
            <TexteAllergenes ids={r.allergenesIds} />
            {ailleurs.length > 0 && <NomsDesPlats plats={ailleurs} avant={<><span>{ailleurs.length > 1 ? 'Plats :' : 'Plat :'}</span>{' '}</>} />}
          </>
        )}
        onOuvrir={() => onOuvrir(r, cle)}
        selection={selection ? { coche: selection.isSelected(r.id), onBasculer: () => selection.toggle(r.id) } : null}
        action={canEtiqueter && !archivee ? { libelle: 'Étiquette', Icone: Tag, onClick: () => onEtiquette(r) } : null}
      />
    );
  };
  const hauteurFiche = (r, piste) => hauteurLigne({ nom: r.nom, detail: longueurAllergenes(r.allergenesIds) + platsAEcrire(r, platsDe(r)).slice(0, 2).reduce((s, p) => s + String(p.nom || '').length + 4, 0) }, piste);

  // Une ligne de plat : nom, une précision, Modifier.
  const lignePlat = (plat, precision, prefixe) => (
    <li key={plat.id} className="cf-ligne">
      <span>
        <span className="cf-nom" id={`${idLignes}-${prefixe}-${plat.id}`}>{plat.nom}</span>
        <span className="cf-detail">{precision}</span>
      </span>
      <button
        type="button"
        className="cf-ligne-bouton"
        id={`${idLignes}-${prefixe}-${plat.id}-modifier`}
        aria-labelledby={`${idLignes}-${prefixe}-${plat.id}-modifier ${idLignes}-${prefixe}-${plat.id}`}
        onClick={() => onModifierPlat(plat)}
      >Modifier</button>
    </li>
  );
  // « Entrées, 2 fiches » : les fiches visibles du plat (ni cachées ni
  // archivées, comme partout dans le module). Le nombre dans son nœud : la
  // phrase autour reste au glossaire.
  const compositionDuPlat = (plat) => {
    const n = (plat.recettes || []).filter((pr) => visiblesParId.has(pr.recetteId)).length;
    return <><span>{categorieDuPlat(plat)}</span>, <span data-no-translate="">{n}</span> <span>{n > 1 ? 'fiches' : 'fiche'}</span></>;
  };

  // Rien à montrer : une recherche sans résultat le dit avec son texte ; sans
  // recherche (toutes les fiches cachées, plats créés avant leurs fiches, rôle
  // sans droit fiches), l'écran le dit aussi au lieu de rester blanc.
  const rien = !fiches.length && !aCompleter.length && !tousLesPlats.length && !archivees.length;

  return (
    <>
      {rien && q && (
        <p className="cf-vide">
          Nous n’avons trouvé aucune fiche correspondant à « <span data-no-translate="">{String(recherche || '').trim()}</span> ».
        </p>
      )}
      {rien && !q && (
        // Écran vide d'un établissement neuf (lot A2) : la prochaine action,
        // importer les fiches qui existent déjà, plutôt que les retaper.
        <div className="cf-vide" data-vide-fiches="">
          <p style={{ margin: 0 }}>
            {!canFiches
              ? 'Vous n’avez pas encore de recette pour cet établissement.'
              : importParPhoto
                ? "Vous n’avez pas encore de fiche. Vous pouvez photographier vos fiches papier ou importer un fichier Excel."
                : "Pour votre première fiche, importez le modèle Excel ou touchez « Ajouter », puis « Nouvelle fiche »."}
          </p>
          {canFiches && onImporter && (
            <div style={{ marginTop: 12 }}><Btn onClick={onImporter}>Importer des fiches</Btn></div>
          )}
        </div>
      )}

      <ColonnesFiches
        groupes={groupes.map(([cat, items]) => [cat, items.slice().sort(parNom)])}
        largeur={largeur}
        compter
        crayons={Boolean(q) && canEtiqueter}
        hauteur={hauteurFiche}
      >
        {(r) => ligneFiche(r)}
      </ColonnesFiches>

      {aCompleter.length > 0 && (
        <BandeauFiches titre="Plats à compléter" nombre={aCompleter.length}>
          {aCompleter.map(({ plat, raison }) => lignePlat(plat, raison === 'sansFiche' ? 'Vous n’avez pas encore de fiche.' : 'sur aucune carte', 'c'))}
        </BandeauFiches>
      )}

      {tousLesPlats.length > 0 && (
        <BandeauFiches titre="Tous les plats" nombre={tousLesPlats.length} repliable={{ ouvert: voirPlats, onBasculer: onBasculerPlats }}>
          {tousLesPlats.map((plat) => lignePlat(plat, compositionDuPlat(plat), 'p'))}
        </BandeauFiches>
      )}

      {archivees.length > 0 && (
        <BandeauFiches titre="Archivées" nombre={archivees.length} repliable={{ ouvert: archiveesOuvertes, onBasculer: onBasculerArchivees }}>
          {archivees.map((r) => ligneFiche(r, true))}
        </BandeauFiches>
      )}
    </>
  );
}
