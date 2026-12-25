import React from 'react';
import { CalendarClock, Plus } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { quandRetoursArrives } from '../../services/historyNav.js';
import { canManageModule } from '../../data/demoData.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useCartes } from '../../hooks/useCartes.js';
import { useResumeRefresh } from '../../hooks/useResumeRefresh.js';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { Anneau, Btn, Compte } from '../../components/ui/index.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import { useEcranModule } from '../../components/parcours/useEcranModule.js';
import { dateEnClair } from '../../i18n/enClair.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import ComposerListe from './ComposerListe.jsx';
import FenetreListe from './FenetreListe.jsx';
import MepDetail from './MepDetail.jsx';
import PreparerDemain from './PreparerDemain.jsx';
import { AUTRES, cartesAChoisir, rangerListes, sectionsHorsCarte } from './choixParCarte.js';
import { listesEcrites, oublierDisparues } from './useListeMep.js';
import { useRecettesParCarte } from './useRecettesParCarte.js';
import { s, formatDateService } from './MiseEnPlace.styles.js';
import './mep.css';

// Une fenêtre se ferme et un écran s'ouvre dans le même geste : l'écran attend
// que l'historique ait repris l'entrée de la fenêtre.
const apresFenetre = (fn) => { setTimeout(() => quandRetoursArrives(fn), 0); };

// ─────────────────────────────────────────────────────────────────────────────
// MISE EN PLACE
// Les listes de préparations d'un service, qui séparent l'urgent (au plus près du
// service) de la grosse production (en avance, ce qui se congèle).
//
// L'accueil montre les cartes de la maison, puis les listes (24.12.2026, demande
// de Jérémy : « un clic sur la carte, un clic sur la recette »). Une carte ouvre
// ses recettes et remplit la liste du jour (ComposerListe.jsx) ; une liste
// s'ouvre pour être cochée (MepDetail.jsx).
//
// Écrire est réglé par le droit « gérer » du module (Rôles & accès, case
// « Modifier ») : resp_cuisine et cuisinier par défaut. Les autres lisent les
// listes, sans les cartes. Les cartes cachées restent au seul consultant.
// ─────────────────────────────────────────────────────────────────────────────
const MiseEnPlace = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const pont = dbService.getBridge();
  const canEdit = canManageModule(user?.role, 'mep');

  // ── Les listes ── une lecture en échec garde à l'écran les dernières connues.
  const [listes, setListes] = React.useState([]);
  const [statut, setStatut] = React.useState('loading');
  const [enEchec, setEnEchec] = React.useState(false);
  const poserListes = React.useCallback((suite, depuis) => { oublierDisparues(etabId, suite, depuis); setListes(suite); }, [etabId]);
  const reload = React.useCallback(async () => {
    if (!pont) { setStatut('ready'); return; }
    const depuis = Date.now();
    try {
      poserListes(await pont.db.listMepListes(etabId, { strict: true }), depuis);
      setEnEchec(false);
    } catch {
      setEnEchec(true);
    }
    setStatut('ready');
  }, [pont, etabId, poserListes]);
  React.useEffect(() => {
    setListes([]);
    setStatut('loading');
    reload();
    return pont?.realtime.subscribeReload(['mep_listes', 'mep_items'], reload);
  }, [reload, pont]);
  useResumeRefresh(reload);

  // ── Les cartes et leurs recettes, pour qui remplit les listes ──
  const { cartes, status: statutCartes, reload: relireCartes } = useCartes(etabId, { role: user?.role, genre: 'tous' });
  const recettes = useRecettesParCarte(canEdit ? etabId : null);
  const lecture = React.useMemo(() => ({
    ...recettes,
    statut: [recettes.statut, statutCartes].find((x) => x !== 'ready') || 'ready',
    relire: () => { relireCartes(); recettes.relire(); },
  }), [recettes.blocs, recettes.recettes, recettes.statut, recettes.relire, statutCartes, relireCartes]);
  const choix = React.useMemo(() => {
    if (!lecture.blocs) return [];
    const siennes = cartesAChoisir(cartes, lecture.blocs).map((carte) => ({
      id: carte.id, carte, label: <>{carte.nom || 'Carte sans nom'}{carte.masquee ? ' (cachée)' : ''}</>,
    }));
    return sectionsHorsCarte(lecture.recettes, lecture.blocs).length ? [...siennes, { id: AUTRES, label: 'Autres recettes' }] : siennes;
  }, [cartes, lecture]);

  // ── Les écrans ── 'composer' et 'detail' partagent une entrée d'historique ;
  // composer depuis une liste en pose une seconde, le retour ramène à la liste.
  const [activeId, setActiveId] = React.useState(null);
  const [depart, setDepart] = React.useState(null); // { carteId }, ou { listeId, retour, surListe }
  const [fenetre, setFenetre] = React.useState(null); // 'demain', 'nouvelle' ou 'nom'
  const { ecran, setEcran, retourAccueil } = useEcranModule('mep', {
    surRetour: () => { setActiveId(null); setDepart(null); listesEcrites().then(reload); },
  });
  const depuisListe = Boolean(depart?.retour);
  useBackLayer(ecran === 'composer' && depuisListe, () => setEcran('detail'), 'mep-composer');
  const ouvrirListe = React.useCallback((id) => { setActiveId(id); setEcran('detail'); }, [setEcran]);
  useDemandeEcran('mep', React.useCallback((d) => { if (d?.listeId) ouvrirListe(d.listeId); }, [ouvrirListe]));
  const composer = (d) => { recettes.relire(); setDepart(d); setEcran('composer'); };

  const fermer = () => setFenetre(null);
  const autresListes = (liste) => listes.filter((l) => l.id !== liste.id);
  const enregistree = (liste) => {
    const nouvelle = fenetre === 'nouvelle';
    fermer();
    poserListes([...autresListes(liste), liste]);
    if (nouvelle) apresFenetre(() => composer({ listeId: liste.id }));
  };
  // Une liste née d'une carte porte son nom dès l'ouverture, avant sa relecture.
  const voirListe = (liste) => {
    setListes((avant) => (avant.some((l) => l.id === liste.id) ? avant : [...avant, liste]));
    reload();
    ouvrirListe(liste.id);
  };
  const supprimerListe = async (liste) => {
    if (!window.confirm(`Voulez-vous supprimer la liste « ${liste.nom} » et toutes ses préparations ?`)) return;
    try {
      await pont.db.deleteMepListe(liste.id);
      notifyLegacy('Votre liste a été supprimée.', 'success');
      apresFenetre(() => { poserListes(autresListes(liste)); retourAccueil(); });
    } catch (err) {
      notifyLegacy(messageErreur(err, 'mise en place', 'Nous n’avons pas pu terminer la suppression.'), 'error');
    }
  };

  // ── L'accueil ── il se lit depuis son début, d'où que l'on revienne.
  const [search, setSearch] = React.useState('');
  const [toutes, setToutes] = React.useState(false);
  const langue = useLangueAffichee();
  const racine = React.useRef(null);
  React.useLayoutEffect(() => { racine.current?.closest('main')?.scrollTo(0, 0); }, [ecran]);

  if (ecran === 'composer' && depart) {
    if (statut === 'loading') return <p className="phrase">Nous chargeons les listes…</p>;
    return (
      <ComposerListe
        depart={depart} listes={listes} choix={choix} lecture={lecture} etabId={etabId} user={user}
        onRetour={depuisListe ? () => setEcran('detail') : retourAccueil} onVoirListe={voirListe}
      />
    );
  }

  if (ecran === 'detail') {
    const liste = listes.find((l) => l.id === activeId);
    return (
      <>
        <MepDetail
          listeId={activeId} listeMeta={liste} user={user} etablissement={etablissement} canEdit={canEdit}
          onBack={retourAccueil}
          onAjouter={() => composer({ listeId: activeId, retour: true })}
          onModifier={() => apresFenetre(() => composer({ listeId: activeId, retour: true, surListe: true }))}
          onNommer={() => liste && setFenetre('nom')}
          onDelete={() => liste && supprimerListe(liste)}
        />
        {fenetre === 'nom' && liste && <FenetreListe liste={liste} etabId={etabId} user={user} onClose={fermer} onEnregistree={enregistree} />}
      </>
    );
  }

  // Une liste vide ne dit rien à qui ne peut pas la remplir.
  const jour = zurichToday();
  const { enCours, passees } = rangerListes(canEdit ? listes : listes.filter((l) => l.itemsCount > 0), jour, zurichAjouterJours(jour, -7));
  const va = makeSearchMatcher(search);
  const vues = va.active ? [...enCours, ...passees].filter((l) => va(l.nom)) : toutes ? [...enCours, ...passees] : enCours;

  return (
    <div className="mep-page" ref={racine}>
      <div className="pile">
        <div className="pile-tete">
          <span className="couleur-sous mep-jour" data-no-translate="">{dateEnClair(jour, langue, { annee: false })}</span>
          <div style={s.moduleActions} className="module-actions">
            <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher une liste…" />
            {/* Postes et modèles de liste : Réglages > Mise en place. */}
            <BoutonRegler section="mep" user={user} etablissement={etablissement} />
          </div>
        </div>

        {canEdit && (lecture.statut !== 'ready' || choix.length > 0) && (
          <section className="mep-accueil-cartes">
            <h2 className="groupe-titre">Cartes</h2>
            {lecture.statut === 'error' ? (
              <div className="bandeau-alerte">
                <span>Les recettes n'ont pas pu être lues.</span>
                <Btn onClick={lecture.relire}>Réessayer</Btn>
              </div>
            ) : lecture.statut === 'loading' ? <p className="phrase">Nous chargeons les cartes…</p> : (
              <div className="touches touches--libres">
                {choix.map((c) => <button key={c.id} type="button" onClick={() => composer({ carteId: c.id })}>{c.label}</button>)}
              </div>
            )}
          </section>
        )}

        <section className="groupe">
          <div className="groupe-tete">
            <h2 className="groupe-titre">Listes</h2>
            {canEdit && (
              <div className="module-actions">
                <Btn data-tuto="mep-demain" onClick={() => setFenetre('demain')}><CalendarClock size={18} strokeWidth={1.75} aria-hidden="true" /><span>Mise en place de demain</span></Btn>
                <Btn data-tuto="mep-nouvelle" onClick={() => setFenetre('nouvelle')}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Nouvelle liste</span></Btn>
              </div>
            )}
          </div>
          {enEchec && (
            <div className="bandeau-alerte">
              <span>Les listes n'ont pas pu être lues.</span>
              <Btn onClick={reload}>Réessayer</Btn>
            </div>
          )}
          {statut === 'loading' ? <p className="phrase">Nous chargeons les listes…</p>
            : vues.length === 0 ? (!enEchec && (
              <p className="phrase">{va.active ? 'Nous n’avons trouvé aucune liste correspondant à votre recherche.' : 'Vous n’avez aucune liste de mise en place pour le moment.'}</p>
            )) : (
              <div className="grille">
                {vues.map((l) => {
                  const total = l.itemsCount || 0;
                  const faits = l.itemsFaits || 0;
                  return (
                    <button key={l.id} type="button" data-cadre="" data-tuto={total > 0 ? 'mep-liste' : undefined} style={s.listeCard} onClick={() => ouvrirListe(l.id)}>
                      {total > 0 && <Anneau part={faits / total} />}
                      <span style={s.listeTexte}>
                        <span style={s.listeNom}>{l.nom}</span>
                        <span style={s.listeDate}>{formatDateService(l.dateService)}</span>
                        {total > 0
                          ? <span style={s.progressLabel}><span data-no-translate="">{faits} / {total}</span> <span>{total > 1 ? 'préparations faites' : 'préparation faite'}</span></span>
                          : <span style={s.progressLabel}>Préparer la liste</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          {!va.active && passees.length > 0 && (
            <Btn aria-expanded={toutes} onClick={() => setToutes(!toutes)}><Compte titre="Listes passées" n={passees.length} /></Btn>
          )}
        </section>
      </div>

      {fenetre === 'nouvelle' && <FenetreListe etabId={etabId} user={user} onClose={fermer} onEnregistree={enregistree} />}
      {fenetre === 'demain' && (
        <PreparerDemain
          etablissement={etablissement} user={user} onClose={fermer}
          onCreee={(id) => { fermer(); reload(); ouvrirListe(id); }}
        />
      )}
    </div>
  );
};

export default MiseEnPlace;
