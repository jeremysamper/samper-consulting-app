import { Fragment, useState } from 'react';
import { CalendarPlus, ClipboardList, RotateCw, Undo2, Ungroup, UserPlus, Users } from 'lucide-react';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { Fenetre, fen } from '../../components/ui/Fenetres.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { GrilleCouverts } from './SaisieMobile.jsx';
import { metaStatut } from './statutsReservation.js';
import './reservations.css';

// ════════════════════════════════════════════════════════════════════════════
// Ce qui s'ouvre quand on touche une table du plan pendant le service.
//
// Trois façons de donner une table, dans l'ordre où elles arrivent au coup de
// feu :
//   - Client de passage : on demande seulement le nombre de couverts. La
//     réservation est créée « arrivée », à l'heure qu'il est, et posée sur la
//     table.
//   - Réserver la table : le formulaire de réservation habituel, pré-rempli
//     sur le jour et le service ; la réservation enregistrée est posée ici.
//   - Placer une réservation : choisir une réservation du service. Celles qui
//     n'ont pas de table d'abord ; une réservation déjà placée ailleurs est
//     déplacée ici.
//
// Au-dessus, les clients déjà à cette table, avec leurs gestes du service
// (arrivé, parti, libérer la table). Une tablée rapprochée (tables fusionnées)
// s'ouvre comme une seule table, sous le numéro choisi parmi les siens
// (« Numéro de la tablée ») : c'est lui qu'on annonce au passe. Une réservation
// de groupe porte dessous « Ouvrir le groupe », pour qui a accès à Groupes.
//
// En mode « Déplacer des tables », la même fiche ne propose que les gestes sur
// la table elle-même : la séparer de sa tablée, la remettre à sa place.
// ════════════════════════════════════════════════════════════════════════════

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const couverts = (n) => (n > 1 ? 'couverts' : 'couvert');
const picto = (Icone) => <Icone size={20} strokeWidth={1.75} aria-hidden="true" />;

function Rubrique({ titre, children }) {
  return (
    <section className="fenetre-bandes">
      <h3 style={{ ...fen.rubrique, margin: '0 0 8px' }}>{titre}</h3>
      {children}
    </section>
  );
}

export default function TableServiceSheet({
  titre, composition = '', numeros = [], numeroActuel, onChoisirNumero,
  places, occupants = [], resasService = [], tablesParResa,
  canEdit, ajuster = false, groupe = false, deplacee = false, verticale = false,
  onClose, onPassage, onReserver, onAssigner, onOpenResa, onStatut, onLiberer,
  onSeparer, onRemettre, onTourner, onOuvrirGroupe = null,
}) {
  const [etape, setEtape]         = useState('menu');   // menu | passage | assigner
  const [nombre, setNombre]       = useState(2);
  const [recherche, setRecherche] = useState('');

  // Retour (geste, Alt et flèche gauche) : revient au menu depuis une étape ; depuis le menu,
  // la couche de Fenetre ferme.
  const auMenu = () => setEtape('menu');
  useBackLayer(etape !== 'menu', auMenu, 'table-service-etape');

  const assis = occupants.reduce((s, r) => s + (r.nb_couverts || 0), 0);
  const idsIci = new Set(occupants.map((r) => r.id));
  const match = makeSearchMatcher(recherche);
  const candidates = resasService
    .filter((r) => !idsIci.has(r.id) && r.statut !== 'parti' && r.statut !== 'no_show')
    .filter((r) => match(`${r.nom} ${r.telephone || ''}`));
  const sansTable = candidates.filter((r) => !(tablesParResa.get(r.id) || []).length);
  const placees   = candidates.filter((r) => (tablesParResa.get(r.id) || []).length);
  const puisFermer = (geste) => () => { geste(); onClose(); };

  const nom = (r) => <><N>{r.nom}</N> <span className="resa-nb"><N>{r.nb_couverts}</N> <span>{couverts(r.nb_couverts)}</span></span></>;
  const candidate = (r) => {
    const ailleurs = tablesParResa.get(r.id) || [];
    return (
      <Rangee
        key={r.id} onClick={puisFermer(() => onAssigner(r))}
        avant={<span className="resa-heure" data-no-translate="">{(r.heure_arrivee || '').slice(0, 5)}</span>}
        titre={nom(r)}
        detail={(
          <span className="resa-details">
            {r.statut === 'arrive' && <span>Déjà arrivé</span>}
            {ailleurs.length > 0 && <span><span>Quitte la table</span> <N>{ailleurs.join(' + ')}</N></span>}
            {r.nb_couverts > places && places > 0 && <span className="resa-serre">Cette table n’a pas assez de places pour le nombre de couverts prévu.</span>}
          </span>
        )}
      />
    );
  };
  const tourner = onTourner ? (
    <Rangee
      avant={picto(RotateCw)} titre="Tourner la table" onClick={puisFermer(onTourner)}
      detail={verticale ? 'La remettre à l’horizontale, pour ce service seulement.' : 'La mettre à la verticale, pour ce service seulement.'}
    />
  ) : null;

  let corps;
  let pied = null;
  if (ajuster) {
    // ── Déplacer des tables : gestes sur le meuble ──
    corps = (
      <>
        {!groupe && !deplacee && (
          <p className="phrase" style={{ paddingBlock: 0 }}>
            Glissez la table pour la déplacer ou la coller à une autre.
          </p>
        )}
        {(groupe || deplacee || tourner) && (
          <div className="fenetre-bandes">
            <div className="bandes">
              {groupe && <Rangee avant={picto(Ungroup)} titre="Séparer cette table" detail="Retour à sa place habituelle" onClick={puisFermer(onSeparer)} />}
              {!groupe && deplacee && <Rangee avant={picto(Undo2)} titre="Remettre à sa place" detail="Comme sur le plan de base." onClick={puisFermer(onRemettre)} />}
              {tourner}
            </div>
          </div>
        )}
      </>
    );
  } else if (etape === 'passage') {
    // ── Client de passage : le nombre de couverts, rien d'autre ──
    corps = (
      <div>
        <h3 style={{ ...fen.rubrique, margin: '0 0 10px' }}>Couverts</h3>
        <GrilleCouverts value={nombre} onChange={setNombre} />
        {nombre > places && places > 0 && (
          <p className="phrase" data-ton="warning" style={{ paddingBottom: 0 }}>
            <N>{nombre}</N> <span>couverts pour</span> <N>{places}</N> <span>places : rapprochez une autre table si besoin.</span>
          </p>
        )}
      </div>
    );
    pied = (
      <>
        <Btn style={{ marginRight: 'auto' }} onClick={auMenu}>Retour</Btn>
        <Btn variant="primary" onClick={puisFermer(() => onPassage(nombre))}>
          <span><span>Installer</span> <N>{nombre}</N> <span>{couverts(nombre)}</span></span>
        </Btn>
      </>
    );
  } else if (etape === 'assigner') {
    // ── Placer une réservation du service ──
    corps = (
      <>
        <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Nom ou téléphone" libelle="Chercher une réservation" />
        {sansTable.length > 0 && <Rubrique titre="Sans table"><div className="bandes">{sansTable.map(candidate)}</div></Rubrique>}
        {placees.length > 0 && <Rubrique titre="Réservations placées"><div className="bandes">{placees.map(candidate)}</div></Rubrique>}
        {candidates.length === 0 && (
          <p className="phrase">{recherche ? 'Nous n’avons trouvé aucune réservation qui corresponde à votre recherche.' : 'Vous n’avez aucune autre réservation sur ce service.'}</p>
        )}
      </>
    );
    pied = <Btn style={{ marginRight: 'auto' }} onClick={auMenu}>Retour</Btn>;
  } else {
    corps = (
      <>
        {/* Tablée rapprochée : le numéro qu'elle porte au passe. */}
        {numeros.length > 1 && onChoisirNumero && (
          <section>
            <h3 style={{ ...fen.rubrique, margin: '0 0 8px' }}>Numéro de la tablée</h3>
            <div className="touches resa-cases" style={{ '--n': Math.min(5, numeros.length) }} role="radiogroup" aria-label="Numéro de la tablée">
              {numeros.map((n) => (
                <button
                  key={n.id} type="button" role="radio" aria-checked={n.id === numeroActuel} aria-pressed={n.id === numeroActuel}
                  data-no-translate="" onClick={() => { if (n.id !== numeroActuel) onChoisirNumero(n.id); }}
                >
                  {n.nom}
                </button>
              ))}
            </div>
          </section>
        )}

        {occupants.length > 0 && (
          <Rubrique titre="Réservations de la table">
            <div className="bandes">
              {occupants.map((r) => (
                <Fragment key={r.id}>
                  <Rangee
                    titre={nom(r)} onClick={puisFermer(() => onOpenResa?.(r))}
                    detail={<><N>{(r.heure_arrivee || '').slice(0, 5)}</N>, <span>{metaStatut(r.statut || 'confirme').label}</span></>}
                    geste={canEdit ? (
                      <>
                        {onStatut && (r.statut === 'confirme' || r.statut === 'demande') && <Btn variant="success" onClick={() => onStatut(r, 'arrive')}>Arrivé</Btn>}
                        {onStatut && r.statut === 'arrive' && <Btn onClick={() => onStatut(r, 'parti')}>Parti</Btn>}
                        <Btn variant="danger" onClick={puisFermer(() => onLiberer(r))}>Libérer</Btn>
                      </>
                    ) : null}
                  />
                  {r.groupe_evenement_id && onOuvrirGroupe && (
                    <Rangee avant={picto(Users)} titre="Ouvrir le groupe" onClick={puisFermer(() => onOuvrirGroupe(r))} />
                  )}
                </Fragment>
              ))}
            </div>
          </Rubrique>
        )}

        {(canEdit || tourner) && (
          <Rubrique titre={occupants.length ? 'Ajouter à cette table' : 'Attribuer la table'}>
            <div className="bandes">
              {canEdit && <Rangee avant={picto(UserPlus)} titre="Client de passage" detail="Sans réservation, installé maintenant." onClick={() => setEtape('passage')} />}
              {canEdit && <Rangee avant={picto(CalendarPlus)} titre="Réserver la table" detail="Une nouvelle réservation, posée sur cette table." onClick={puisFermer(onReserver)} />}
              {canEdit && <Rangee avant={picto(ClipboardList)} titre="Placer une réservation" detail="À choisir parmi celles du service." onClick={() => setEtape('assigner')} />}
              {tourner}
            </div>
          </Rubrique>
        )}
        {!canEdit && occupants.length === 0 && <p className="phrase">Cette table est libre.</p>}
      </>
    );
  }

  return (
    <Fenetre
      id="table-service" titre={titre} onClose={onClose} pied={pied}
      sousTitre={(
        <>
          {composition && <>{composition}, </>}
          <N>{places}</N> <span>{places > 1 ? 'places' : 'place'}</span>
          {occupants.length > 0
            ? <>, <N>{assis}</N> <span>{assis > 1 ? 'couverts ici' : 'couvert ici'}</span></>
            : <>, <span>libre</span></>}
        </>
      )}
    >
      {corps}
    </Fenetre>
  );
}
