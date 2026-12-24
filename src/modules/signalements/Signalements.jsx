import React from 'react';
import { Btn, ChoixFiltre, Compte, Etat, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import { getDemoData } from '../../data/demoData.js';
import { useShell } from '../../layouts/ShellContext.js';
import { ESPACES, idPageEspace } from '../../utils/espaces.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import { navItems } from '../moduleConfig.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import FenetreSignalement, { FenetreNouveau } from './FenetreSignalement.jsx';
import { ChampsSignalement, useFormulaire } from './FormulaireSignalement.jsx';
import { dateDe, dernierRetour, etatDe, libelleGenre, optionsEcran, sectionsConsultant, triEquipe } from './regles.js';
import { marquerVus, useSignalements } from './signalementsService.js';
import './signalements.css';

// ─────────────────────────────────────────────────────────────────────────────
// Bugs et idées (24.12.2026) : toute personne connectée, quel que soit son rôle,
// signale un bug, une gêne ou ce qui manque à l'application. L'entrée est au
// pied du menu, au-dessus des réglages ; aucun droit ne la retire.
//
// L'équipe arrive sur le formulaire, ses envois dessous avec leur état et la
// réponse. Le consultant arrive sur la liste de tous ses établissements : à
// traiter (bandeau pétrole), en cours, traités. Le patron ne lit que ses propres
// envois, comme toute l'équipe ; la base tient la même règle (migration
// 20261224_signalements).
// ─────────────────────────────────────────────────────────────────────────────

const VISIBLES = 20;
// L'accueil d'un espace est un écran comme un autre, sous le nom de l'espace.
const accueils = (espaces) => (espaces || []).map((e) => ({ id: idPageEspace(e.id), label: e.label }));
const PAGES = optionsEcran([...accueils(ESPACES), ...navItems]);

export default function Signalements({ user, etablissement, isActive = true }) {
  const shell = useShell();
  const userId = user?.id || null;
  const consultant = user?.role === 'consultant';
  const { statut, liste, echec, relire } = useSignalements(userId);
  const [ouvert, setOuvert] = React.useState(null);

  // Le consultant qui regarde l'app en tant qu'un autre rôle ne voit que les
  // siens, alors que la base lui rend tout.
  const visibles = React.useMemo(() => (consultant ? liste : liste.filter((s) => s.creePar === userId)), [liste, consultant, userId]);
  const dernier = React.useMemo(() => dernierRetour(visibles), [visibles]);
  React.useEffect(() => { if (!consultant && isActive) marquerVus(dernier); }, [consultant, isActive, dernier]);

  const getLabel = shell?.getLabelForModule;
  const espaces = shell?.espaces?.menu?.espaces;
  const options = React.useMemo(() => optionsEcran([...accueils(espaces), ...(shell?.visibleNav || [])], getLabel), [espaces, shell?.visibleNav, getLabel]);
  const nomEcran = (page) => {
    const o = options.find((x) => x.id === page) || PAGES.find((x) => x.id === page) || PAGES[0];
    return o.label;
  };
  const etabs = getDemoData()?.etablissements || [];
  const nomEtab = (id) => etabs.find((e) => e.id === id)?.nom || (id === etablissement?.id ? etablissement.nom : '');

  if (statut === 'absent') {
    return <div className="sig-page"><p className="phrase">Vous ne pouvez pas ouvrir « Bugs et idées » pour le moment.</p></div>;
  }

  const formulaire = { etabId: etablissement?.id, options, pageAvant: shell?.pageAvant, mode: shell?.mode, onEnvoye: relire };
  const commun = { statut, relire, nomEcran, nomEtab, onOuvrir: setOuvert };
  return (
    <div className="sig-page">
      <div className="pile">
        {echec && statut === 'pret' && <BandeauNonActualise onRetry={relire} />}
        {consultant
          ? <VueConsultant {...commun} liste={visibles} formulaire={formulaire} />
          : <VueEquipe {...commun} liste={visibles} formulaire={formulaire} />}
      </div>
      {ouvert && (
        <FenetreSignalement
          key={ouvert.id} signalement={ouvert} consultant={consultant} userId={userId}
          nomEcran={nomEcran} nomEtab={consultant || user?.etablissementIds?.length > 1 ? nomEtab(ouvert.etablissementId) : ''}
          onClose={() => setOuvert(null)} onEcrit={relire}
        />
      )}
    </div>
  );
}

function VueEquipe({ statut, relire, liste, formulaire: props, nomEcran, onOuvrir }) {
  const formulaire = useFormulaire(props);
  const tries = React.useMemo(() => triEquipe(liste), [liste]);
  return (
    <>
      <section className="bandeau" aria-label="Nouveau signalement" data-sig="formulaire">
        <h2 className="groupe-titre">Nouveau signalement</h2>
        <p className="phrase">Seul votre consultant peut lire vos messages. Vous trouverez sa réponse ici.</p>
        <ChampsSignalement formulaire={formulaire} />
        <div className="sig-pied">
          <span className="rangee-detail">Votre message précise aussi l’appareil que vous utilisez et la taille de votre écran.</span>
          <Btn variant="primary" onClick={formulaire.envoyer} disabled={formulaire.enCours}>{formulaire.enCours ? 'Envoi…' : 'Envoyer'}</Btn>
        </div>
      </section>
      <Liste titre="Signalements envoyés" vide="Vous n’avez pas encore envoyé de signalement." statut={statut} relire={relire} liste={tries} data-sig="envoyes">
        {(s) => <Ligne key={s.id} s={s} nomEcran={nomEcran} onOuvrir={onOuvrir} droite={<Etat ton={etatDe(s).ton}>{etatDe(s).label}</Etat>} />}
      </Liste>
    </>
  );
}

function VueConsultant({ statut, relire, liste, formulaire, nomEcran, nomEtab, onOuvrir }) {
  const [etab, setEtab] = React.useState('');
  const [nouveau, setNouveau] = React.useState(false);
  const maisons = React.useMemo(() => [...new Set(liste.map((s) => s.etablissementId))], [liste]);
  const filtre = maisons.length > 1;
  const choisi = maisons.includes(etab) ? etab : '';
  const { aTraiter, enCours, traites } = React.useMemo(
    () => sectionsConsultant(choisi ? liste.filter((s) => s.etablissementId === choisi) : liste),
    [liste, choisi],
  );
  const bouton = <Btn variant="primary" onClick={() => setNouveau(true)}>Nouveau signalement</Btn>;
  const ligne = (s) => (
    <Ligne
      key={s.id} s={s} nomEcran={nomEcran} onOuvrir={onOuvrir}
      source={[userDisplayName(s.creePar), filtre && !choisi ? nomEtab(s.etablissementId) : null]}
      droite={s.statut === 'fait' || s.statut === 'sans_suite' ? <Etat ton={etatDe(s).ton}>{etatDe(s).label}</Etat>
        : s.bloquant ? <Etat ton="danger">Bloque le travail</Etat> : null}
    />
  );
  let phrase = null;
  if (statut === 'erreur') phrase = "Nous n’avons pas pu récupérer les signalements. Nouvel essai en cours.";
  else if (statut === 'chargement') phrase = 'Chargement…';
  else if (!aTraiter.length) phrase = 'Vous n’avez aucun signalement à traiter.';

  return (
    <>
      {filtre && (
        <div className="pile-tete">
          <ChoixFiltre
            libelle="Établissement" valeur={choisi} defaut="" onChange={setEtab}
            options={[{ id: '', label: 'Tous les établissements' }, ...maisons.map((id) => ({ id, label: nomEtab(id) || id, brut: true }))]}
          />
          {bouton}
        </div>
      )}
      <section className={`bandeau${phrase ? '' : ' ton-nuit'}`} aria-label="À traiter" data-sig="a-traiter">
        <div className="sig-tete">
          <div>
            <h2 className="groupe-titre">{phrase ? 'À traiter' : <Compte titre="À traiter" n={aTraiter.length} />}</h2>
            {phrase && <p className="couleur-sous">{phrase}</p>}
          </div>
          {statut === 'erreur' && <Btn onClick={relire}>Réessayer</Btn>}
          {!filtre && bouton}
        </div>
        {!phrase && <div className={aTraiter.length > 1 ? 'deux-colonnes' : undefined}>{aTraiter.map(ligne)}</div>}
      </section>
      {enCours.length > 0 && <Liste titre="En cours" statut="pret" liste={enCours} data-sig="en-cours">{ligne}</Liste>}
      {traites.length > 0 && <Liste titre="Traités" statut="pret" liste={traites} data-sig="traites">{ligne}</Liste>}
      {nouveau && <FenetreNouveau {...formulaire} onClose={() => setNouveau(false)} />}
    </>
  );
}

function Liste({ titre, vide = null, statut, relire, liste, children, ...props }) {
  const [tout, setTout] = React.useState(false);
  let phrase = null;
  if (statut === 'erreur') phrase = "Nous n’avons pas pu récupérer les signalements. Nouvel essai en cours.";
  else if (statut === 'chargement') phrase = 'Chargement…';
  else if (!liste.length) phrase = vide;
  return (
    <GroupeListe titre={liste.length ? <Compte titre={titre} n={liste.length} /> : titre} outils={statut === 'erreur' ? <Btn onClick={relire}>Réessayer</Btn> : null} {...props}>
      {phrase ? <p className="phrase">{phrase}</p> : (tout ? liste : liste.slice(0, VISIBLES)).map(children)}
      {!phrase && !tout && liste.length > VISIBLES && <Rangee titre="Afficher tous les signalements" droite={liste.length} onClick={() => setTout(true)} />}
    </GroupeListe>
  );
}

// Une ligne : le message sur deux lignes au plus, d'où il vient, puis la
// réponse. Elle s'ouvre au toucher.
function Ligne({ s, nomEcran, onOuvrir, droite, source = [] }) {
  return (
    <Rangee
      className="sig-ligne" data-signalement={s.id} onClick={() => onOuvrir(s)} droite={droite}
      titre={<span className="sig-extrait">{s.message}</span>}
      detail={(
        <>
          <span>{libelleGenre(s.genre)}</span>, <span>{nomEcran(s.page)}</span>, <span data-no-translate="">{[...source, dateDe(s.creeLe)].filter(Boolean).join(', ')}</span>
          {s.reponse && <span className="sig-reponse"><span className="sig-reponse-mot">Réponse</span> <span>{s.reponse}</span></span>}
        </>
      )}
    />
  );
}
