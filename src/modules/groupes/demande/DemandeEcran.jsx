import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { Btn, Etat } from '../../../components/ui/index.jsx';
import { BoutonActions, Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { nomClient, useResaClients } from '../../../hooks/useResaClients.js';
import { fichesCorrespondantes, useFichesClients } from '../../previsions/SuggestionsClients.jsx';
import { momentDuMenu, relierDeroule } from '../deroule.js';
import { useLargeur } from '../useLargeur.js';
import { DemandeBrigade, DemandeClient, DemandeEssentiel, DemandeNote, Resume } from './DemandeChamps.jsx';
import DemandeDate, { motEtat } from './DemandeDate.jsx';
import DemandeDeroule from './DemandeDeroule.jsx';
import DemandePrix from './DemandePrix.jsx';
import DemandeQuestions, { AussiNote, ReponsesMaison } from './DemandeQuestions.jsx';
import DemandeSuite, { FenetreEnsuite, Moment, ouvrirEmail, ouvrirSms } from './DemandeSuite.jsx';
import {
  cleTelephone, commeAvant, conclure, contactDuGroupe, dejaConnue, estFixe, estOuverte, estVide, fusionner, jourChoisi, jourRetenu, lectureDepart, manques, memeClient, menuApresType, menuDitPour,
  DOUBLON, nouvelleDemande, poser, relireLaNote, pourLaBrigade, repondre, suiteEnVigueur, texteBrigade, versGroupes,
} from './demande.js';
import { aRevoir, completerAncienne, effetsDuSejour, reprendreReporte } from './changement.js';
import { joursDe, lePire, sansReserve } from './disponibilite.js';
import { cleNeuve } from './jours.js';
import { unirDeroules } from './momentsDits.js';
import { chargerLecture } from './lecture.js';
import { civilite } from './messages.js';
import { ACompleter, DateLue, montrerManques } from './piecesDemande.jsx';
import { typeDe } from './questions.js';
import { useDisponibilite } from './useDisponibilite.js';
import { useAnciensGroupes, useTablesDuGroupe } from './useLecturesDemande.js';
import { choixDesMenus } from './menusProposes.js';
import './demande.css';

// ─────────────────────────────────────────────────────────────────────────────
// Prendre une demande de groupe pendant que le client parle : au téléphone, en
// face, ou un message collé. On écrit ce qu'il dit, les cases se remplissent, et
// l'écran répond pour lui : la date, le prix, ce qu'il reste à lui demander.
//
// Rien ne se perd : chaque frappe est gardée sur l'appareil, puis envoyée. On
// peut quitter l'écran à tout moment, la demande attend dans la liste.
// ─────────────────────────────────────────────────────────────────────────────

const GARDE_MS = 250; // sur l'appareil
const ENVOI_MS = 5000; // vers la base, sans frappe depuis

// Ce qui est noté, ou ce qui manque pour aller plus loin. Le client a déjà un
// groupe ou une demande en cours : le pied le dit, toujours en vue, avant que
// l'on en crée un deuxième.
function Bilan({ d, manquants, connue, onReprendre }) {
  if (manquants.length) return <ACompleter manquants={manquants} />;
  if (estVide(d)) return null;
  if (connue) {
    const { groupe, demande } = connue;
    return (
      <p className="phrase dmg-connue">
        <span>
          <span>{groupe ? 'Déjà au calendrier :' : 'Demande déjà en cours :'}</span>{' '}
          {groupe ? <><span data-no-translate="">{groupe.nom}</span>, <DateLue date={groupe.dateEvenement} annee={false} /></> : <Resume d={demande} />}
        </span>
        <button type="button" className="lien-geste" onClick={() => onReprendre(connue)}>{groupe ? 'Modifier ce groupe' : 'Reprendre la demande'}</button>
      </p>
    );
  }
  return (
    <>
      <p className="dmg-resume"><Resume d={d} /></p>
      {d.nom && !d.telephone && !d.email && <p className="phrase" data-ton="warning">Vous n’avez ni numéro de téléphone ni adresse e-mail pour ce contact.</p>}
    </>
  );
}

// Où en est une demande rouverte.
function OuEnEst({ demande, aujourdhui }) {
  if (!demande) return null;
  if (demande.statut === 'option' && demande.echeanceDate) {
    return demande.echeanceDate < aujourdhui
      ? <Etat ton="warning">Délai passé</Etat>
      : <span><span>Date gardée jusqu&apos;au</span> <DateLue date={demande.echeanceDate} annee={false} /></span>;
  }
  if (demande.statut === 'a_rappeler' && demande.echeanceDate) {
    if (demande.rdv && demande.echeanceDate < aujourdhui) return <Etat ton="warning">Rendez-vous passé</Etat>;
    return <Moment mot={demande.rdv ? 'Rendez-vous' : 'À rappeler'} date={demande.echeanceDate} heure={demande.echeanceHeure} aujourdhui={aujourdhui} />;
  }
  return demande.auteur ? <span><span>Commencée par</span> <span data-no-translate="">{demande.auteur}</span></span> : null;
}

// `modele` : { demande, groupeId }, un groupe que l'on refait.
export default function DemandeEcran({ demande = null, modele = null, date = null, ctx, onOuvrirGroupe, onDevis, onChoix, onRevoirDevis, onFermer }) {
  const {
    etabId, etablissementNom, auteur, aujourdhui, enLigne, groupes, menus: tousLesMenus, menuDe, voirPrix, maison, cuisine, lieux,
    creerGroupe, modifierGroupe, relireGroupes, documentsDe, onFacture, peutSupprimer, onEcrireReponses, api,
  } = ctx;
  const { demandes, garder, enregistrer, oublier, supprimer, lireClassees } = api;

  const [d, setD] = useState(() => demande || modele?.demande || nouvelleDemande({ id: cleNeuve(), date, maintenant: new Date().toISOString(), auteur }));
  const [manquants, setManquants] = useState([]);
  const [repris, setRepris] = useState(modele?.groupeId || null); // l'ancien groupe déjà recopié
  const [enCours, setEnCours] = useState(false);
  const [avis, setAvis] = useState(false); // confirmer malgré la date
  const [aSupprimer, setASupprimer] = useState(false);
  const [fin, setFin] = useState(null); // { suite, d, groupe, aRevoir }
  const [aCorriger, setACorriger] = useState({ id: null, fois: 0 }); // la question à montrer
  const [dateParCase, setDateParCase] = useState(false);
  const racine = useRef(null);
  const [mesure, largeur] = useLargeur();

  // ── Rien ne se perd ──────────────────────────────────────────────────────
  const actuelle = useRef(d);
  const aGarder = useRef(false);
  const surLaBase = useRef(Boolean(demande));
  const garde = useRef(null);
  const envoi = useRef(null);

  const envoyer = useCallback(async () => {
    clearTimeout(garde.current);
    clearTimeout(envoi.current);
    if (!aGarder.current) return;
    aGarder.current = false;
    const x = actuelle.current;
    // Tout a été effacé : il n'y a plus de demande.
    if (estVide(x)) { if (surLaBase.current) supprimer(x.id); else oublier(x.id); return; }
    if (await enregistrer(x) === 'envoyee') surLaBase.current = true;
  }, [enregistrer, oublier, supprimer]);

  const menusDe = useCallback((t) => choixDesMenus(tousLesMenus, t), [tousLesMenus]);
  const changer = useCallback((f) => {
    const avant = actuelle.current;
    let suite = f(avant);
    // Un autre type de groupe a d'autres menus.
    const type = typeDe(suite);
    const autreType = type !== typeDe(avant);
    if (autreType && suite.menuNumero && suite.menuNumero === avant.menuNumero) suite = { ...suite, ...menuApresType(avant, type, menusDe(type).siens.length > 0) };
    // « Menu 2 » dans la note : celui du type demandé.
    if (suite.menuDit !== avant.menuDit || (autreType && suite.menuDit)) {
      if (!suite.mains.includes('menuDit')) suite = { ...suite, ...menuDitPour(suite.menuDit, type, menusDe(type)) };
    }
    actuelle.current = suite;
    aGarder.current = true;
    setD(suite);
    setManquants([]);
    clearTimeout(garde.current);
    garde.current = setTimeout(() => { if (!estVide(actuelle.current)) garder(actuelle.current); }, GARDE_MS);
    clearTimeout(envoi.current);
    envoi.current = setTimeout(envoyer, ENVOI_MS);
  }, [garder, envoyer, menusDe]);

  // Les menus arrivés après la note.
  useEffect(() => {
    const x = actuelle.current;
    const dit = !x.menuNumero && !x.mains.includes('menuDit') ? menuDitPour(x.menuDit, typeDe(x), menusDe(typeDe(x))) : null;
    if (dit?.menuNumero) changer((p) => ({ ...p, ...dit }));
  }, [menusDe, changer]);

  useEffect(() => {
    const partir = () => { if (document.visibilityState === 'hidden') envoyer(); };
    document.addEventListener('visibilitychange', partir);
    window.addEventListener('pagehide', envoyer);
    return () => {
      document.removeEventListener('visibilitychange', partir);
      window.removeEventListener('pagehide', envoyer);
      envoyer();
    };
  }, [envoyer]);

  useBackLayer(true, onFermer, 'groupes-demande');

  // ── La note ──────────────────────────────────────────────────────────────
  const lire = useRef(null);
  const lueAvant = useRef(null);
  const noter = useCallback((note) => changer((p) => {
    if (!lire.current) return { ...p, note };
    const lu = lire.current(note, { aujourdhui, faits: p.faits });
    const suite = fusionner({ ...relireLaNote(p), note }, lu, lueAvant.current);
    lueAvant.current = lu;
    return suite;
  }), [changer, aujourdhui]);

  const { note: noteDepart = '', noteLue = null, faits: faitsDepart } = demande || {};
  useEffect(() => {
    let vivant = true;
    chargerLecture().then((f) => {
      if (!vivant || !f) return;
      lire.current = f;
      lueAvant.current = lectureDepart({ note: noteDepart, noteLue }, (n) => f(n, { aujourdhui, faits: faitsDepart }));
      // Ce qui a été tapé avant que la lecture n'arrive, ou sur une ancienne version.
      if (actuelle.current.note !== (noteLue ?? noteDepart)) noter(actuelle.current.note);
    });
    return () => { vivant = false; };
  }, [noter, noteDepart, noteLue, faitsDepart, aujourdhui]);

  const poserChamps = useCallback((champs) => {
    // Au téléphone, la réponse à une date se lit sous la note ; sous les cases
    // quand la date y a été écrite, pour que rien ne bouge au-dessus du doigt.
    if (champs.dates?.length && !actuelle.current.dates.length) setDateParCase(true);
    changer((p) => poser(p, champs));
  }, [changer]);
  // Un menu qui n'est pas dans la liste s'écrit dans le déroulé.
  const [aEcrire, setAEcrire] = useState({ id: null, fois: 0 });
  const ecrireMenu = () => {
    const { deroule, id } = momentDuMenu({ ...actuelle.current, type: typeDe(actuelle.current) });
    // « Menu 2 », dit dans la note, ne revient pas sur un menu que l'on écrit.
    poserChamps({ ...(deroule !== actuelle.current.deroule ? { deroule } : {}), menuNumero: null, menuType: null, menuDit: null });
    setAEcrire((p) => ({ id, fois: p.fois + 1 }));
  };
  const repondreA = useCallback((question, valeurs) => changer((p) => repondre(p, question, valeurs)), [changer]);
  // Une date touchée : la seule. Un séjour de plusieurs jours garde sa durée.
  const retenir = useCallback((jour) => changer((p) => poser(p, { dates: [jourChoisi(p, jour)], periode: null })), [changer]);

  // ── La date ──────────────────────────────────────────────────────────────
  const autres = useMemo(() => demandes.filter((x) => x.id !== d.id), [demandes, d.id]);
  const { mois, setMois, etatDe, possibles } = useDisponibilite(d, { etabId, aujourdhui, groupes, options: autres });
  const retenu = jourRetenu(d);
  const etats = (retenu ? joursDe(retenu) : []).map(etatDe);
  const reserves = etats.filter((x) => !sansReserve(x.etat));
  const vigueur = suiteEnVigueur(d, { etat: etats.length ? lePire(etats).etat : '', aujourdhui });

  // ── Le client ────────────────────────────────────────────────────────────
  const clients = useResaClients(etabId);
  const fichesClients = useFichesClients(clients, true);
  const anciens = useAnciensGroupes(etabId, aujourdhui);
  const { nom, telephone, email } = d;
  const fiches = useMemo(() => fichesCorrespondantes(fichesClients, { nom: civilite(nom).nom || nom, telephone })
    .filter((c) => !(nomClient(c) === nom && (!c.telephone || cleTelephone(c.telephone) === cleTelephone(telephone)) && (!c.email || c.email === email))),
  [fichesClients, nom, telephone, email]);
  const ancien = useMemo(() => anciens.find((g) => memeClient({ nom, telephone, email }, contactDuGroupe(g))) || null, [anciens, nom, telephone, email]);
  const [classees, setClassees] = useState([]);
  useEffect(() => {
    let vivant = true;
    lireClassees().then(({ data }) => { if (vivant && data) setClassees(data); });
    return () => { vivant = false; };
  }, [lireClassees]);
  const connue = useMemo(() => dejaConnue(d, { groupes, demandes: [...autres, ...classees], aujourdhui }), [d, groupes, autres, classees, aujourdhui]);
  const classee = connue?.demande?.statut === 'perdue' ? connue.demande : null;

  const prendreFiche = (c) => poserChamps({
    nom: nomClient(c), telephone: c.telephone || telephone, email: c.email || email,
    ...(c.allergies && !d.allergiesNote ? { allergiesNote: c.allergies } : {}),
  });

  // Cette saisie rejoint une autre demande, ou un groupe : elle ne reste pas en
  // double dans la liste.
  const laisser = () => {
    const x = actuelle.current;
    clearTimeout(garde.current);
    clearTimeout(envoi.current);
    aGarder.current = false;
    if (surLaBase.current) enregistrer({ ...x, statut: 'perdue', motif: DOUBLON });
    else oublier(x.id);
    return x;
  };
  const rejoindre = ({ genre, demande: autre, groupe }) => {
    const x = laisser();
    if (genre === 'groupe') { onOuvrirGroupe(groupe, x); return; }
    actuelle.current = estOuverte(autre) ? autre : { ...autre, statut: 'en_cours', motif: '' };
    surLaBase.current = true;
    lueAvant.current = lire.current ? lectureDepart(autre, (n) => lire.current(n, { aujourdhui, faits: autre.faits })) : null;
    noter([autre.note, x.note].filter((t) => t.trim()).join('\n'));
    // Les moments et les plats écrits à la main la rejoignent aussi.
    if (x.mains.includes('deroule') && x.deroule.length) poserChamps({ deroule: unirDeroules(actuelle.current.deroule, x.deroule).deroule });
  };

  // ── La suite ─────────────────────────────────────────────────────────────
  // Ce qui manque se montre là où on le remplit.
  const signaler = (liste) => { setManquants(liste); montrerManques(racine.current, liste); };
  const sansContact = () => !d.nom.trim() && !d.telephone && !d.email;

  const terminer = async (champs) => {
    clearTimeout(garde.current);
    clearTimeout(envoi.current);
    const x = conclure(actuelle.current, champs);
    actuelle.current = x;
    aGarder.current = false;
    setD(x);
    const bilan = await enregistrer(x);
    if (bilan === 'refusee') {
      notify("Demande gardée sur cet appareil seulement. Votre rôle ne permet pas de l’enregistrer.", 'error');
      return null;
    }
    // Table absente : la demande ne vit que sur cet appareil, et l'écran le dit.
    // Rien à garder sur un poste partagé quand elle est finie.
    if (bilan === 'absente') {
      if (estOuverte(x)) notify('Demande gardée sur cet appareil seulement. Vos collègues ne la voient pas encore.', 'info');
      else oublier(x.id);
    }
    if (bilan === 'attente') notify('Demande gardée sur cet appareil. Envoi au retour du réseau.', 'info');
    return x;
  };
  const proposer = (suite, x, groupe = null, reste = null) => {
    if (x.email || x.telephone || (onDevis && suite !== 'perdue')) setFin({ suite, d: x, groupe, aRevoir: reste });
    else if (groupe) onOuvrirGroupe(groupe);
    else onFermer(x);
  };

  const tables = useTablesDuGroupe(d.reporteDe);
  const confirmer = async (malgreTout = false) => {
    const liste = manques(d);
    if (liste.length) { signaler(liste); return; }
    if (!enLigne) {
      const x = await terminer({ statut: 'a_rappeler', suite: 'confirmee', echeanceDate: aujourdhui, echeanceHeure: '' });
      if (x) { notify("Hors ligne. Pour créer le groupe, confirmez dès que la connexion revient.", 'warning'); onFermer(x); }
      return;
    }
    if (reserves.length && malgreTout !== true) { setAvis(true); return; }
    setAvis(false);
    setEnCours(true);
    const lot = versGroupes({ ...d, deroule: relierDeroule(d.deroule, cuisine) });
    const cles = { ...d.cles };
    lot.forEach(({ groupe }) => { cles[groupe.dateEvenement] ||= cleNeuve(); });
    // Les clés d'abord : une coupure au milieu, et la reprise retrouve les mêmes.
    actuelle.current = { ...actuelle.current, cles };
    garder(actuelle.current);
    // Un groupe reporté revient, avec ses plats et son devis.
    const anciens = d.reporteDe.length ? await relireGroupes(d.reporteDe) : { data: [], error: null };
    if (anciens.error) { setEnCours(false); notify(anciens.error, 'error'); return; }
    // Le premier jour en dernier : après une coupure, un report repris compte
    // depuis le même point.
    const crees = [];
    const suites = reprendreReporte(d, anciens.data, lot);
    for (const i of [...suites.keys()].reverse()) {
      const { id: deja, contenu, groupe, convives } = suites[i];
      const id = deja || cles[groupe.dateEvenement];
      const { data, error } = contenu || groupes.some((g) => g.id === id) ? await modifierGroupe(id, contenu || groupe) : await creerGroupe({ ...groupe, id }, convives);
      if (error) { setEnCours(false); notify(error, 'error'); return; }
      crees[i] = data;
    }
    const x = await terminer({ statut: 'confirmee', cles, groupeIds: crees.map((g) => g.id), echeanceDate: null, echeanceHeure: '' });
    setEnCours(false);
    const entraine = anciens.data.length > 0 && effetsDuSejour({ ...completerAncienne(d, anciens.data[0]), type: lot[0].groupe.typeGroupe }, anciens.data, { menuDe, menus: tousLesMenus, ...documentsDe(d.reporteDe) });
    proposer('confirmee', x || actuelle.current, crees[0], entraine ? aRevoir(entraine, crees[0], tables) : null);
  };

  const garderDate = async ({ date: jusquau }) => {
    const liste = [...(d.dates.length ? [] : ['date']), ...(sansContact() ? ['contact'] : [])];
    if (liste.length) { signaler(liste); return; }
    const x = await terminer({ statut: 'option', echeanceDate: jusquau, echeanceHeure: '' });
    if (x) proposer('option', x);
  };
  const rappeler = async ({ date: jour, heure, rdv = false }) => {
    if (sansContact()) { signaler(['contact']); return; }
    const x = await terminer({ statut: 'a_rappeler', rdv, echeanceDate: jour, echeanceHeure: heure || '' });
    if (!x) return;
    if (rdv) { proposer('rdv', x); return; }
    notify('Le rappel a été noté.', 'success');
    onFermer(x);
  };
  const classer = async ({ motif }) => {
    const x = await terminer({ statut: 'perdue', motif, echeanceDate: null, echeanceHeure: '' });
    if (x) proposer('perdue', x);
  };
  const effacer = async () => {
    setASupprimer(false);
    const { error } = await supprimer(d.id);
    if (error) { notify(error, 'error'); return; }
    aGarder.current = false;
    notify('Votre demande a été supprimée.', 'success');
    onFermer(null);
  };

  // La fenêtre d'abord : son entrée d'historique part avant celle de l'écran.
  const finir = (f) => { setFin(null); f(); };

  // ── L'écran ──────────────────────────────────────────────────────────────
  const vide = estVide(d);
  const type = typeDe(d);
  // Un message ne promet que ce qui est décidé, et pas encore passé.
  const decide = demande && estOuverte(d) && d.statut !== 'en_cours' && d.echeanceDate >= aujourdhui
    ? { suite: d.rdv ? 'rdv' : d.statut, echeanceDate: d.echeanceDate, echeanceHeure: d.echeanceHeure } : { suite: '', echeanceDate: null };
  const pourEcrire = { ...decide, maison, etablissementNom };
  const ecrire = [
    d.email ? { titre: 'E-mail', detail: <span data-no-translate="">{d.email}</span>, onClick: () => ouvrirEmail(d, pourEcrire) } : null,
    d.telephone && !estFixe(d.telephone) ? { titre: 'SMS', detail: <span data-no-translate="">{d.telephone}</span>, onClick: () => ouvrirSms(d, pourEcrire) } : null,
    onDevis && !vide ? { titre: 'Devis', detail: 'Rempli avec la demande.', onClick: () => { envoyer(); onDevis(d, null); } } : null,
  ].filter(Boolean);

  return (
    <div className="dmg-page" ref={racine} data-saisie-libre="">
      <EcranTache
        titre={demande ? (d.nom ? <span data-no-translate="">{d.nom}</span> : 'Demande sans nom') : 'Nouvelle demande'}
        etat={<OuEnEst demande={demande} aujourdhui={aujourdhui} />}
        onRetour={() => onFermer(actuelle.current)} retour="Groupes"
        actions={ecrire.length > 0 && <BoutonActions id="demande-ecrire" label="Envoyer" titre="Envoyer au client" style={st.secondaire} sections={[{ items: ecrire }]} />}
      >
        <div className="dmg-cols" ref={mesure} data-date-par-case={dateParCase ? '' : undefined}>
          <div className="dmg-gauche">
            <DemandeNote note={d.note} onNote={noter} autoFocus={!demande} />
            <DemandeEssentiel d={d} aujourdhui={aujourdhui} onPoser={poserChamps} onRetenir={retenir}>
              <AussiNote d={d} onCorriger={(id) => setACorriger((p) => ({ id, fois: p.fois + 1 }))} />
            </DemandeEssentiel>
            <DemandeClient
              d={d} onPoser={poserChamps}
              connu={{
                fiches: connue ? [] : fiches, classee, ancien: connue || repris === ancien?.id ? null : ancien,
                onFiche: prendreFiche, onReprendre: () => rejoindre(connue),
                onAncien: (g) => { setRepris(g.id); changer((p) => { const x = commeAvant(p, g); return lueAvant.current ? fusionner(x, lueAvant.current, lueAvant.current) : x; }); },
              }}
            />
            <DemandeDeroule d={d} cuisine={cuisine} lieux={lieux} aEcrire={aEcrire} onPoser={poserChamps} />
            <DemandeQuestions key={`${d.id}-${aCorriger.fois}`} d={d} montrer={aCorriger.id} onPoser={poserChamps} onRepondre={repondreA} />
            {!vide && <DemandeBrigade texte={texteBrigade(d)} propose={pourLaBrigade(d)} onTexte={(t) => changer((p) => ({ ...p, brigade: t }))} />}
          </div>
          <div className="dmg-droite">
            <DemandeDate d={d} etatDe={etatDe} mois={mois} onMois={setMois} aujourdhui={aujourdhui} onRetenir={retenir} repliable={largeur > 0 && (largeur < 620 || (largeur < 900 && !d.dates.length && !possibles.length))} />
            {type && <DemandePrix key={type} d={d} type={type} choix={menusDe(type)} onMenu={(m) => changer((p) => poser(p, { ...m, menuDit: null }))} onEcrire={ecrireMenu} voirPrix={voirPrix} />}
            <ReponsesMaison maison={maison} demandes={d.demandes} onEcrire={onEcrireReponses} />
          </div>
        </div>
        <DemandeSuite
          d={d} bilan={<Bilan d={d} manquants={manquants} connue={classee ? null : connue} onReprendre={rejoindre} />} vigueur={vigueur} aujourdhui={aujourdhui} vide={vide} enCours={enCours}
          supprimable={surLaBase.current && peutSupprimer}
          onConfirmer={() => confirmer()} onGarder={garderDate} onRappeler={rappeler} onClasser={classer} onSupprimer={() => setASupprimer(true)}
        />
      </EcranTache>

      {avis && (
        <Fenetre
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          id="demande-avis" titre="Voulez-vous confirmer quand même ?" largeur={440} onClose={() => setAvis(false)}
          pied={<Btn variant="primary" onClick={() => confirmer(true)}>Confirmer quand même</Btn>}
        >
          <ul className="dmg-avis">
            {reserves.map((x) => { const m = motEtat(x); return <li key={x.date}><DateLue date={x.date} /><Etat ton={m.ton}>{m.mot}</Etat></li>; })}
          </ul>
        </Fenetre>
      )}
      {aSupprimer && (
        <Fenetre
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          id="demande-supprimer" titre="Voulez-vous supprimer cette demande ?" largeur={440} onClose={() => setASupprimer(false)}
          pied={<Btn variant="danger" onClick={effacer}>Supprimer</Btn>}
        >
          <p className="phrase">Suppression définitive.</p>
        </Fenetre>
      )}
      {fin && (
        <FenetreEnsuite
          fin={fin} contexte={{ suite: fin.suite, echeanceDate: fin.d.echeanceDate, echeanceHeure: fin.d.echeanceHeure, maison, etablissementNom }}
          onDevis={onDevis ? () => finir(() => onDevis(fin.d, fin.groupe)) : null}
          onFiche={fin.groupe ? () => finir(() => onOuvrirGroupe(fin.groupe)) : null}
          onChoix={(g) => finir(() => onChoix(g))} onRevoirDevis={(x, g) => finir(() => onRevoirDevis(x, g))} onFacture={onFacture}
          onClose={() => finir(() => onFermer(fin.d))}
        />
      )}
    </div>
  );
}
