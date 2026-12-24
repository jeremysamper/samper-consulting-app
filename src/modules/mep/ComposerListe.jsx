import React from 'react';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { Btn, Compte, SegmentedTabs } from '../../components/ui/index.jsx';
import ChoixFiltre from '../../components/ui/ChoixFiltre.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { dateEnClair } from '../../i18n/enClair.js';
import { zurichAjouterJours, zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { nouvelUuid } from '../messages/vocal.js';
import {
  AUTRES, ajouter, chercher, dansLaListe, jourARemplir, listeDuJour, listesARemplir, preparationEcrite, preparationsDe,
  sectionsDeCarte, sectionsHorsCarte, toucher,
} from './choixParCarte.js';
import { NOM_DU_JOUR, idEnBase, listeProvisoire, listesEcrites, useListeMep } from './useListeMep.js';
import DansLaListe from './DansLaListe.jsx';
import RecettesAToucher from './RecettesAToucher.jsx';
import './mep.css';

// ─────────────────────────────────────────────────────────────────────────────
// Remplir une liste de mise en place (24.12.2026) : une carte, un toucher par
// recette. Les autres cartes restent à un toucher, la liste reste en vue à
// droite ; au téléphone elle est à un toucher, au pied de l'écran.
//
// Ouvert depuis une carte, l'écran remplit la liste du jour : la dernière créée,
// ou une nouvelle que le premier ajout crée ; celle de demain se choisit à droite
// du titre. Ouvert depuis une liste, il remplit celle-là. Tout s'écrit au geste
// (useListeMep.js), « Terminé » mène à la liste à cocher.
//   depart : { carteId }, ou { listeId, surListe } (au téléphone, la liste d'abord)
//   choix  : [{ id, label, carte }], sans carte pour « Autres recettes »
// ─────────────────────────────────────────────────────────────────────────────

// Une petite carte se lit d'un regard : pas de catégories à choisir en plus.
const PLATS_SANS_TRI = 12;

export default function ComposerListe({ depart, listes, choix, lecture, etabId, user, onRetour, onVoirListe }) {
  const { blocs, recettes } = lecture;
  const langue = useLangueAffichee();

  // ── La liste que l'on remplit ──
  const [duJour] = React.useState(() => {
    const jour = zurichToday();
    return new Map([jour, zurichAjouterJours(jour, 1)].map((j) => [j, listeProvisoire({ etabId, jour: j, auteur: user?.id })]));
  });
  const jours = [...duJour.keys()];
  const idDuJour = (jour) => (listeDuJour(listes, jour) || duJour.get(jour)).id;
  const [cible, setCible] = React.useState(() => depart.listeId || idDuJour(jourARemplir(...jours, zurichNowMinutes())));
  const { lignes, statut, changer, lire, relancer } = useListeMep(cible);
  const aRemplir = listesARemplir(listes, jours, (j) => duJour.get(j));
  const enCours = aRemplir.find((c) => c.id === cible || c.id === idEnBase(cible));
  const liste = depart.listeId ? listes.find((l) => l.id === cible) : enCours?.liste;
  const jour = String(liste?.dateService || '').slice(0, 10);
  const date = jour && dateEnClair(jour, langue, { annee: false });
  // Supprimée, déplacée, ou ouverte entre-temps sur une autre tablette : celle du
  // même jour prend sa place.
  const dernierJour = React.useRef(jour);
  React.useLayoutEffect(() => {
    if (depart.listeId) return;
    if (enCours) dernierJour.current = jour;
    else setCible(idDuJour(dernierJour.current));
  });
  // Depuis une carte, le titre est le jour : la liste se lit dans le choix d'à
  // côté. Une liste ouverte pour elle-même se présente par son nom.
  const parSonNom = !date || (Boolean(depart.listeId) && liste.nom !== NOM_DU_JOUR);

  // ── Ce que l'écran vient de faire, et de quoi revenir en arrière ──
  const [message, setMessage] = React.useState(null);
  const minuterie = React.useRef(null);
  React.useEffect(() => () => clearTimeout(minuterie.current), []);
  const dire = React.useCallback((contenu, retour = null) => {
    clearTimeout(minuterie.current);
    setMessage(contenu ? { contenu, retour } : null);
    if (contenu) minuterie.current = setTimeout(() => setMessage(null), retour ? 9000 : 4000);
  }, []);
  const annuler = () => { changer(message.retour); dire(null); };
  const remplir = (id) => { dire(null); setCible(id); };

  // ── Toucher, écrire, régler ──
  const [neuve, setNeuve] = React.useState(null);
  const direRetrait = React.useCallback((nom, retour) => dire(<><span>Retiré de la liste :</span> <span>{nom}</span></>, retour), [dire]);
  const onToucher = React.useCallback((preparation) => {
    const changements = toucher(lire(), cible, preparation, nouvelUuid);
    const retour = changer(changements);
    if (!changements[0].apres) { direRetrait(preparation.nom, retour); return; }
    setNeuve(changements[0].id);
    dire(null);
  }, [cible, lire, changer, dire, direRetrait]);
  const onRetirer = React.useCallback((ligne) => direRetrait(ligne.label, changer([{ id: ligne.id, apres: null }])), [changer, direRetrait]);
  // La ligne la plus à jour, pas celle du dernier rendu.
  const onRegler = React.useCallback((id, suite) => {
    const ligne = lire().find((l) => l.id === id);
    if (ligne) changer([{ id, apres: { ...ligne, ...suite } }]);
  }, [lire, changer]);
  const toutAjouter = (preparations) => {
    const changements = ajouter(lire(), cible, preparations, nouvelUuid);
    if (!changements.length) { dire('Tout est déjà dans la liste.'); return; }
    const retour = changer(changements);
    setNeuve(changements[changements.length - 1].id);
    dire(<><span data-no-translate="">{changements.length}</span> <span>{changements.length > 1 ? 'préparations ajoutées' : 'préparation ajoutée'}</span></>, retour);
  };
  const onEcrire = (nom) => {
    const preparation = preparationEcrite(nom, recettes || []);
    if (!preparation) return false;
    const changements = ajouter(lire(), cible, [preparation], nouvelUuid);
    if (!changements.length) { dire(<><span>Déjà dans la liste :</span> <span>{preparation.nom}</span></>); return true; }
    changer(changements);
    setNeuve(changements[0].id);
    dire(null);
    return true;
  };

  // ── La carte à toucher ──
  const [vue, setVue] = React.useState({ carteId: depart.carteId, categorie: null });
  const [recherche, setRecherche] = React.useState('');
  const carte = choix.find((c) => c.id === vue.carteId) || choix[0] || null;
  const dedans = React.useMemo(() => dansLaListe(lignes), [lignes]);
  const toutes = React.useMemo(() => {
    if (!blocs || !carte) return [];
    return carte.id === AUTRES ? sectionsHorsCarte(recettes, blocs) : sectionsDeCarte(blocs, carte.carte);
  }, [blocs, recettes, carte]);
  const cherche = Boolean(recherche.trim());
  const sections = React.useMemo(() => {
    if (cherche) return chercher(recherche, blocs || [], recettes || [], new Set(choix.map((c) => c.id)));
    return toutes.filter(([titre]) => !vue.categorie || titre === vue.categorie);
  }, [cherche, recherche, blocs, recettes, choix, toutes, vue.categorie]);
  const parCategorie = !cherche && toutes.length > 1 && toutes.reduce((n, [, b]) => n + b.length, 0) > PLATS_SANS_TRI;
  const choisirCarte = (carteId) => { setRecherche(''); setVue({ carteId, categorie: null }); };

  // ── Ce qui se voit : la rangée des cartes reste en haut ; au téléphone, la
  //    carte ou la liste, et le geste retour ramène à la première des deux ──
  const premiere = Boolean(depart.surListe);
  const [surListe, setSurListe] = React.useState(premiere);
  const racine = React.useRef(null);
  const barre = React.useRef(null);
  const colonnes = React.useRef(null);
  const hauteurCarte = React.useRef(0);
  const zone = () => racine.current?.closest('main');
  React.useLayoutEffect(() => {
    const el = barre.current;
    if (!el) return undefined;
    const poser = () => { if (el.offsetHeight) racine.current?.style.setProperty('--mep-barre', `${el.offsetHeight}px`); };
    poser();
    const observateur = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(poser);
    observateur?.observe(el);
    return () => observateur?.disconnect();
  }, []);
  // Une autre carte se lit depuis son début, sa rangée restant sous le doigt.
  React.useLayoutEffect(() => {
    const ecart = colonnes.current.getBoundingClientRect().top - barre.current.getBoundingClientRect().bottom;
    if (ecart < 0 && zone()) zone().scrollTop += ecart;
  }, [vue, cherche]);
  const ouvrirListe = (oui) => {
    if (oui) hauteurCarte.current = zone()?.scrollTop || 0;
    setSurListe(oui);
  };
  React.useLayoutEffect(() => {
    if (zone()) zone().scrollTop = surListe ? 0 : hauteurCarte.current;
  }, [surListe]);
  const pageActive = usePageActive();
  useBackLayer(surListe !== premiere && pageActive, () => ouvrirListe(premiere), 'mep-feuille');

  const [fin, setFin] = React.useState(false);
  const terminer = async () => {
    if (!lire().length) { onRetour(); return; }
    setFin(true);
    await listesEcrites();
    if (!racine.current) return; // l'écran a été quitté entre-temps
    // Rien n'est encore parti : on reste sur l'écran, avec ses préparations.
    if (idEnBase(cible)) onVoirListe({ ...liste, id: idEnBase(cible) });
    else setFin(false);
  };

  return (
    <div className="mep-page mep-composer" ref={racine} data-vue={surListe ? 'liste' : 'carte'}>
      <EcranTache
        titre={parSonNom ? liste?.nom || 'Liste' : <span className="mep-jour" data-no-translate="">{date}</span>}
        etat={parSonNom && date && <span data-no-translate="">{date}</span>}
        onRetour={onRetour}
        actions={!depart.listeId && <ChoixFiltre libelle="Liste à remplir" valeur={enCours?.id || ''} options={aRemplir} onChange={remplir} />}
      />
      <div className="mep-cartes ligne-choix no-print" ref={barre}>
        <SegmentedTabs tabs={choix} active={cherche ? null : carte?.id} onChange={choisirCarte} retourLigne deroulant={false} />
        <SearchToggle key={carte?.id} value={recherche} onChange={setRecherche} placeholder="Rechercher une recette" />
      </div>
      <div className="mep-colonnes" ref={colonnes}>
        <section className="mep-carte" aria-label="Recettes">
          {parCategorie && (
            <SegmentedTabs
              size="sm" className="mep-categories" titre="Catégories" active={vue.categorie || ''}
              tabs={[{ id: '', label: 'Tout' }, ...toutes.map(([titre]) => ({ id: titre, label: titre }))]}
              onChange={(categorie) => setVue({ carteId: carte.id, categorie: categorie || null })}
            />
          )}
          {lecture.statut === 'error' ? (
            <div className="bandeau-alerte">
              <span>Les recettes n'ont pas pu être lues.</span>
              <Btn onClick={lecture.relire}>Réessayer</Btn>
            </div>
          ) : lecture.statut === 'loading' ? <p className="phrase">Nous chargeons les recettes…</p> : (
            <RecettesAToucher sections={sections} dedans={dedans} onToucher={onToucher} />
          )}
          {!cherche && lecture.statut === 'ready' && !carte && <p className="phrase">Vous n’avez pas encore de recette pour cet établissement.</p>}
          {cherche && !sections.length && (
            <div className="mep-rien">
              <p className="phrase">Nous n’avons trouvé aucune recette correspondant à votre recherche.</p>
              <Btn onClick={() => onEcrire(recherche)}>Ajouter à la liste</Btn>
            </div>
          )}
          {!cherche && sections.length > 0 && <Btn className="mep-tout" onClick={() => toutAjouter(preparationsDe(sections))}>Tout ajouter</Btn>}
        </section>
        <DansLaListe lignes={lignes} statut={statut} neuve={neuve} onAjouter={onEcrire} onRegler={onRegler} onRetirer={onRetirer} onRelancer={relancer} />
      </div>
      <div className="barre-bas mep-pied no-print">
        <div className="mep-message" role="status">
          {message && <span>{message.contenu}</span>}
          {message?.retour && <Btn onMouseDown={(e) => e.preventDefault()} onClick={annuler}>Annuler</Btn>}
        </div>
        <Btn className="mep-vue" onClick={() => ouvrirListe(!surListe)}>
          {!surListe ? <Compte titre="Dans la liste" n={statut === 'ready' ? lignes.length : ''} /> : premiere ? 'Ajouter des préparations' : 'Revenir à la carte'}
        </Btn>
        <Btn variant="primary" onClick={terminer} disabled={fin}>Terminé</Btn>
      </div>
    </div>
  );
}
