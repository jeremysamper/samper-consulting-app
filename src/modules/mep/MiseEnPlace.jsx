import React from 'react';
import { CalendarClock, ClipboardCheck, ClipboardList, ListChecks, ListPlus } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { useDemandeEcran } from '../../services/demandeEcran.js';
import { canManageModule } from '../../data/demoData.js';
import { getBrowserWindow, notifyLegacy } from '../../legacy/legacyApi.js';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { Anneau, CarteRepere, Panneau } from '../../components/ui/index.jsx';
import './mep.css';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import { useEcranModule } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { zurichToday } from '../../utils/zurichTime.js';
import MepDetail from './MepDetail.jsx';
import MepEditor from './MepEditor.jsx';
import PreparerDemain from './PreparerDemain.jsx';
import { s, formatDateService, jourEnLettres } from './MiseEnPlace.styles.js';
import { messageErreur } from '../../utils/messageErreur.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';

// Lance `fn` une fois arrivé le retour d'historique d'une fenêtre refermée
// (l'entrée en tête est encore la sienne), sinon tout de suite ; filet de
// 500 ms si le retour n'arrive pas.
function apresRetourEnCours(fn) {
  const win = getBrowserWindow();
  const tete = win?.history?.state;
  if (!tete?.layer || tete.layer === 'mep-ecran') { fn(); return; }
  let fait = false;
  const une = () => { if (fait) return; fait = true; win.removeEventListener('popstate', une); fn(); };
  win.addEventListener('popstate', une);
  setTimeout(une, 500);
}

// La liste du service : celle d'aujourd'hui (Zurich), sinon la prochaine
// datée. Les listes arrivent triées par date de service.
// Nombres dans leurs propres nœuds : la phrase autour reste une entrée du
// glossaire.
const N = ({ children }) => <span data-no-translate="">{children}</span>;

const listeDuService = (listes) => {
  const jour = zurichToday();
  return (listes || []).find(l => l.dateService && String(l.dateService).slice(0, 10) >= jour) || null;
};

// MISE EN PLACE
// Listes de production separant la grosse production (congelable, batch en
// avance) des preparations urgentes (non congelable, J-1/J-0).
// Ecriture regie par le droit « gerer » du module mep (Roles & acces,
// case « Modifier ») ; defaut resp_cuisine / cuisinier, consultant / patron = lecture.
// Parcours : le module s'ouvre sur les listes, comme avant ; au-dessus, deux
// gros boutons : « Ma liste du service » (la liste du jour, à un geste comme
// sa carte) et « Nouvelle liste » (mêmes droits qu'avant). Le détail d'une
// liste est un écran de tâche (Retour, geste retour, Échap) ; l'éditeur aussi,
// sans Échap.
// Direction Galet : le contexte et la loupe posés sur la page, deux repères
// (préparations à faire sur toutes les listes, nombre de listes), les gros
// boutons gardés, chaque liste en carte blanche avec son anneau d'avancement
// (mep.css pour la grille). Aucun montant. Le nombre de préparations urgentes
// n'est pas lu à l'accueil (les préparations ne se chargent qu'à l'ouverture
// d'une liste) : il se lit dans la liste, par section.
const MiseEnPlace = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const canEdit = canManageModule(user?.role, 'mep');

  const [listes, setListes] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [activeId, setActiveId] = React.useState(null);
  const [editing, setEditing] = React.useState(null); // liste en cours d'edition (null = nouvelle)
  const [demainOuvert, setDemainOuvert] = React.useState(false);

  const reload = React.useCallback(async () => {
    if (!legacySB) { setLoading(false); return; }
    try {
      const rows = await legacySB.db.listMepListes(etabId);
      setListes(rows || []);
    } catch (err) {
      console.error('[MEP listMepListes]', err);
    } finally {
      setLoading(false);
    }
  }, [legacySB, etabId]);

  React.useEffect(() => {
    let mounted = true;
    setLoading(true);
    (async () => { await reload(); if (!mounted) return; })();
    let unsub = null;
    if (legacySB) {
      unsub = legacySB.realtime.subscribeReload(['mep_listes', 'mep_items'], () => { if (mounted) reload(); });
    }
    return () => { mounted = false; unsub && unsub(); };
  }, [reload, legacySB]);

  // Écrans : 'detail' et 'editeur' partagent une seule entrée d'historique
  // (passer du détail à l'éditeur n'en pose pas une seconde, qui resterait
  // orpheline au retour). Aucun écran repris : le module s'ouvre sur les listes.
  const { ecran, setEcran, retourAccueil } = useEcranModule('mep', {
    surRetour: () => { setActiveId(null); setEditing(null); reload(); },
  });

  // Échap ne quitte pas l'éditeur : la saisie en cours serait perdue (le
  // crochet partagé ignore un Échap déjà annulé).
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || ecran !== 'editeur') return undefined;
    const garde = (e) => { if (e.key === 'Escape') e.preventDefault(); };
    document.addEventListener('keydown', garde, true);
    return () => document.removeEventListener('keydown', garde, true);
  }, [ecran, pageActive]);

  const openDetail = (id) => { setActiveId(id); setEcran('detail'); };
  const servirDemande = React.useCallback((d) => {
    if (d?.listeId) { setActiveId(d.listeId); setEcran('detail'); }
  }, [setEcran]);
  useDemandeEcran('mep', servirDemande);
  const openNew = () => { setEditing(null); setEcran('editeur'); };
  const openEdit = (liste) => { setEditing(liste); setEcran('editeur'); };
  const backToList = retourAccueil;

  const supprimerListe = async (liste) => {
    if (!canEdit) return;
    if (!window.confirm(`Supprimer la liste « ${liste.nom} » et toutes ses préparations ?`)) return;
    try {
      await legacySB.db.deleteMepListe(liste.id);
      notifyLegacy('Liste supprimée.', 'success');
      // La fenêtre « Gérer » refermée dans le même geste a lancé un retour de
      // l'historique : quitter l'écran avant son arrivée laisserait l'entrée
      // de l'écran derrière lui.
      apresRetourEnCours(backToList);
    } catch (err) {
      notifyLegacy(messageErreur(err, 'mise en place', 'Suppression impossible.'), 'error');
    }
  };

  if (ecran === 'editeur') {
    return (
      <MepEditor
        liste={editing}
        user={user}
        etablissement={etablissement}
        onClose={backToList}
      />
    );
  }

  if (ecran === 'detail') {
    const liste = listes.find(l => l.id === activeId);
    return (
      <MepDetail
        listeId={activeId}
        listeMeta={liste}
        user={user}
        etablissement={etablissement}
        canEdit={canEdit}
        onBack={backToList}
        onEdit={() => liste && openEdit(liste)}
        onDelete={() => liste && supprimerListe(liste)}
      />
    );
  }

  // ─── Vue liste des listes ───
  // Une liste vide (« 0 / 0 préparation faite ») ne dit rien à qui ne peut pas
  // la remplir : elle n'est montrée qu'à qui l'édite, avec « Préparer la liste ».
  const listesVues = canEdit ? (listes || []) : (listes || []).filter(l => (l.itemsCount || 0) > 0);
  const q = search.trim().toLowerCase();
  const filtered = listesVues.filter(l => q === '' || (l.nom || '').toLowerCase().includes(q));
  const duService = loading ? null : listeDuService(listesVues);
  const tuiles = [
    { id: 'service', Icone: ClipboardCheck, libelle: 'Ma liste du service', etat: duService && <span data-no-translate>{duService.nom}</span>, visible: Boolean(duService), onClick: () => openDetail(duService.id) },
    { id: 'demain', Icone: CalendarClock, libelle: 'Mise en place de demain', etat: <>selon les ventes et la prévision</>, visible: canEdit, onClick: () => setDemainOuvert(true) },
    { id: 'nouvelle', Icone: ListPlus, libelle: 'Nouvelle liste', etat: <>pour un service</>, visible: canEdit, onClick: openNew },
  ];

  // Repères : sur toutes les listes de l'établissement, comme la grille dessous.
  const totalPreparations = listesVues.reduce((n, l) => n + (l.itemsCount || 0), 0);
  const aFaire = listesVues.reduce((n, l) => n + Math.max(0, (l.itemsCount || 0) - (l.itemsFaits || 0)), 0);

  return (
    <div className="mep-page">
      <div className="pile mep-pile">
        <div className="pile-tete">
          <span className="couleur-sous" data-no-translate>{jourEnLettres(zurichToday())}</span>
          <div style={s.moduleActions} className="module-actions">
            <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher une liste…" />
            {/* Postes et modèles de liste : Réglages > Mise en place. */}
            <BoutonRegler section="mep" user={user} etablissement={etablissement} />
          </div>
        </div>

          {/* Les autres tâches, en gros boutons au-dessus des listes ; « Nouvelle
              liste » remplace aussi l'appel de la liste vide (un seul bouton principal). */}
          {tuiles.some(t => t.visible) && <div className="mep-tuiles"><AccueilModule tuiles={tuiles} /></div>}
          {demainOuvert && (
            <PreparerDemain
              etablissement={etablissement}
              user={user}
              onClose={() => setDemainOuvert(false)}
              onCreee={(id) => { setDemainOuvert(false); reload(); openDetail(id); }}
            />
          )}
          {!loading && listesVues.length > 0 && (
            <div className="mep-reperes" data-mep-reperes="">
              <CarteRepere
                Icone={ListChecks}
                valeur={aFaire}
                libelle={aFaire > 1 ? 'préparations à faire' : 'préparation à faire'}
                detail={<>sur <N>{totalPreparations}</N></>}
              />
              <CarteRepere Icone={ClipboardList} valeur={listesVues.length} libelle={listesVues.length > 1 ? 'listes' : 'liste'} />
            </div>
          )}

        {loading ? (
          <Panneau style={s.empty}>Chargement des listes…</Panneau>
        ) : filtered.length === 0 ? (
          <Panneau style={s.empty}>
            {q ? 'Aucune liste pour cette recherche.' : 'Aucune liste de mise en place pour le moment.'}
          </Panneau>
        ) : (
          <div className="grille">
            {filtered.map(l => {
              const total = l.itemsCount || 0;
              const faits = l.itemsFaits || 0;
              return (
                <button key={l.id} type="button" data-cadre="" style={s.listeCard} onClick={() => openDetail(l.id)}>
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
      </div>
    </div>
  );
};

export default MiseEnPlace;
