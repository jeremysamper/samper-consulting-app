import React from 'react';
import { grouperParCategorie, categorieDuPlat } from '../../../utils/categoriesPlat.js';
import { makeSearchMatcher, normalizeSearch } from '../../../utils/searchText.js';
import { Btn } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { LigneACocher, TeteACocher } from '../ListeACocher.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// PlatPicker - modale « Rattacher à un plat », rangée comme une carte.
// Venue des Outils consultant avec l'éditeur de fiches (27.10.2026) : sans
// prix de plat (aucun montant dans Cartes & Recettes), refermable par le geste
// retour.
//
// Remplace les deux listes à plat (une recette / une sélection de recettes) qui
// déroulaient tous les plats de l'établissement dans l'ordre de la base : sans
// repère de carte ni de rubrique, choisir la bonne entrée relevait du hasard dès
// la deuxième carte.
//
// Rangement : carte (dossier repliable) ▸ catégorie (Entrées → Boissons, ordre
// de service du référentiel partagé) ▸ plat. Un plat présent sur deux cartes
// apparaît dans les deux dossiers, avec la même case à cocher.
//
// Sélection multiple : on coche autant de plats qu'on veut, on valide une fois.
// Le parent reçoit la sélection FINALE et calcule lui-même ce qu'il faut lier
// ou délier - le picker ne déclenche aucune écriture.
//
// Props :
//   title / subtitle : en-tête (le sous-titre peut être un nœud)
//   plats / cartes   : plats de l'établissement, cartes actives
//   initialSelected  : ids pré-cochés, décochables (= liens existants)
//   lockedIds        : ids pré-cochés NON décochables (déjà liés en mode masse)
//   badgeFor         : (plat) => noeud React | null - pastille de droite
//   confirmLabel     : (nbChangements) => libellé du bouton de validation (nœud)
//   emptyHint        : texte affiché quand l'établissement n'a aucun plat
//   busy             : une écriture est en cours ; la fenêtre reste refermable
//   onConfirm        : (ids: string[]) => void - sélection finale
//   onClose          : () => void
//   onCreatePlat     : () => void | undefined - bouton « + Nouveau plat »
// ─────────────────────────────────────────────────────────────────────────────

const HORS_CARTE = '__hors_carte__';

export default function PlatPicker({
  title,
  subtitle,
  plats = [],
  cartes = [],
  initialSelected = [],
  lockedIds = [],
  badgeFor,
  confirmLabel = () => 'Enregistrer',
  emptyHint = 'Vous n’avez pas encore de plat. Vous pouvez en créer un dans Cartes & Recettes.',
  busy = false,
  onConfirm,
  onClose,
  onCreatePlat,
}) {
  const locked = React.useMemo(() => new Set(lockedIds), [lockedIds]);
  // Point de départ figé : la sélection de l'utilisateur ne doit pas être
  // réinitialisée par un rafraîchissement realtime pendant qu'il coche.
  const [depart] = React.useState(() => new Set([...initialSelected, ...lockedIds]));
  const [sel, setSel] = React.useState(() => new Set(depart));
  const [query, setQuery] = React.useState('');
  const [replies, setReplies] = React.useState(() => new Set());

  const q = normalizeSearch(query.trim());

  // Un plat matche sur son nom ou sa catégorie (« boisson » sort la rubrique),
  // mot par mot et dans n'importe quel ordre.
  const platsVisibles = React.useMemo(() => {
    const match = makeSearchMatcher(q);
    return (plats || []).filter(p => match(p.nom, categorieDuPlat(p)));
  }, [plats, q]);

  // Dossiers : une carte active par menu + « Hors carte » pour les plats qui
  // n'en ont aucune (ou dont toutes les cartes sont archivées) - sans quoi ils
  // seraient injoignables depuis le picker.
  const dossiers = React.useMemo(() => {
    const carteIdsActives = new Set((cartes || []).map(c => c.id));
    const parCarte = (cartes || []).map(c => ({
      id: c.id,
      nom: c.nom,
      plats: platsVisibles.filter(p => (p.carteIds || []).includes(c.id)),
    }));
    const horsCarte = platsVisibles.filter(p => !(p.carteIds || []).some(id => carteIdsActives.has(id)));
    if (horsCarte.length) parCarte.push({ id: HORS_CARTE, nom: 'Plats sans carte', plats: horsCarte });
    return parCarte.filter(d => d.plats.length > 0);
  }, [cartes, platsVisibles]);

  const toggle = (id) => {
    if (busy || locked.has(id)) return;
    setSel(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Cocher / décocher toute une rubrique d'un coup (les verrouillés restent).
  const toggleGroupe = (platsGroupe) => {
    if (busy) return;
    const ids = platsGroupe.map(p => p.id).filter(id => !locked.has(id));
    if (!ids.length) return;
    const tousCoches = ids.every(id => sel.has(id));
    setSel(prev => {
      const next = new Set(prev);
      ids.forEach(id => (tousCoches ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  // Nombre de changements réels : c'est ce que le bouton de validation annonce.
  const ajouts = [...sel].filter(id => !depart.has(id)).length;
  const retraits = [...depart].filter(id => !sel.has(id)).length;
  const changements = ajouts + retraits;

  const replier = (id) => setReplies(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <Fenetre
      id="plat-picker"
      titre={title}
      sousTitre={subtitle}
      onClose={() => onClose?.()}
      largeur={560}
      pied={(
        <>
          {onCreatePlat && <Btn onClick={onCreatePlat} disabled={busy} style={{ marginRight: 'auto' }}>Nouveau plat</Btn>}
          <Btn onClick={() => onClose?.()}>Annuler</Btn>
          <Btn variant="primary" onClick={() => onConfirm?.([...sel])} disabled={changements === 0 || busy}>
            {busy ? 'Enregistrement…' : confirmLabel(changements)}
          </Btn>
        </>
      )}
    >
      {/* Champ toujours ouvert : dans une fenêtre, la loupe repliable cacherait
          le seul moyen de retrouver un plat dans une longue carte. */}
      {plats.length > 0 && (
        <ChampRecherche value={query} onChange={setQuery} placeholder="Rechercher un plat ou une rubrique…" disabled={busy} style={{ flex: 'none', maxWidth: 'none' }} />
      )}
      <div className="cocher">
        {plats.length === 0 && <p className="phrase">{emptyHint}</p>}
        {plats.length > 0 && dossiers.length === 0 && (
          <p className="phrase"><span>Nous n’avons trouvé aucun plat correspondant à</span> <span data-no-translate="">« {query.trim()} »</span>.</p>
        )}
        {dossiers.map(dossier => {
          // Pendant une recherche, tout est déplié : le résultat se voit sans toucher.
          const ouvert = Boolean(q) || !replies.has(dossier.id);
          return (
            <div key={dossier.id}>
              <TeteACocher titre={dossier.nom} n={dossier.plats.length} pli={{ ouvert, basculer: () => replier(dossier.id) }} />
              {ouvert && grouperParCategorie(dossier.plats).map(([categorie, platsCat]) => {
                const selectionnables = platsCat.filter(p => !locked.has(p.id));
                return (
                  <div key={dossier.id + '-' + categorie}>
                    <TeteACocher
                      sous
                      titre={categorie}
                      n={platsCat.length}
                      tout={selectionnables.length > 1 ? { coche: selectionnables.every(p => sel.has(p.id)), basculer: () => toggleGroupe(platsCat), eteint: busy } : null}
                    />
                    {platsCat.map(p => {
                      const n = (p.recettes || []).length;
                      return (
                        <LigneACocher
                          key={dossier.id + '-' + p.id}
                          nom={p.nom}
                          detail={badgeFor ? badgeFor(p) : null}
                          droite={<><span data-no-translate="">{n}</span> <span>{n > 1 ? 'fiches' : 'fiche'}</span></>}
                          coche={sel.has(p.id)}
                          fige={busy || locked.has(p.id)}
                          onBasculer={() => toggle(p.id)}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </Fenetre>
  );
}
