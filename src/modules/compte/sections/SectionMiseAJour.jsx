import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import PetitMot from '../../../components/ui/PetitMot.jsx';
import { notify } from '../../../components/toast/index.js';
import { demanderATous, retelechargerApp } from '../../../pwa/registerPwa.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { zurichDateHeure, zurichToday } from '../../../utils/zurichTime.js';
import { GesteVersion, phraseVersion, useVersion } from './EtatMiseAJour.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Mise à jour » (Cet appareil), ouverte à tout le monde (23.12.2026) :
// l'app se met à jour seule la nuit (src/pwa/majAuto.js), on vient ici pour ne
// pas attendre. Le consultant peut aussi demander la version à tous les
// appareils, pour une correction qui presse.
// ─────────────────────────────────────────────────────────────────────────────

// Date et heure en Suisse, « aujourd'hui » quand c'est le cas.
function Quand({ iso }) {
  const { jour, date, heure } = zurichDateHeure(iso);
  return (
    <>
      {jour === zurichToday() ? <span>aujourd&apos;hui</span> : <><PetitMot mot="le" /> <span data-no-translate="">{date}</span></>}
      {' '}<PetitMot mot="heure" /> <span data-no-translate="">{heure}</span>
    </>
  );
}

// Un nom et ce qu'il veut dire, et au bout le geste qui va avec.
function Rang({ titre, children, geste = null }) {
  return (
    <div className="regl-ligne regl-ligne--geste">
      <div className="regl-ligne-texte">
        <div className="regl-ligne-titre">{titre}</div>
        <div className="regl-ligne-aide">{children}</div>
      </div>
      {geste && <div className="regl-ligne-controle">{geste}</div>}
    </div>
  );
}

export default function SectionMiseAJour({ user }) {
  const version = useVersion();
  const [reprise, setReprise] = React.useState(false);
  // La demande à tous : 'repos', 'confirmer', 'envoi' ou 'faite'.
  const [demande, setDemande] = React.useState('repos');
  const consultant = user?.role === 'consultant';

  const retelecharger = async () => {
    setReprise(true);
    try {
      await retelechargerApp();
    } catch (err) {
      console.warn('[Mise à jour] Téléchargement impossible', err);
      notify("L'app n'a pas pu se télécharger. Vérifiez le réseau, puis recommencez.", 'error');
      setReprise(false);
    }
  };

  const demander = async () => {
    setDemande('envoi');
    try {
      await demanderATous();
      setDemande('faite');
    } catch (err) {
      notify(`Demande non envoyée. ${messageErreur(err, 'réglages')}`, 'error');
      setDemande('repos');
    }
  };

  return (
    <div className="regl-mise-a-jour" data-reglage-ancre="mise_a_jour">
      <Rang titre={<span aria-live="polite">{phraseVersion(version)}</span>} geste={<GesteVersion version={version} />}>
        {version.prete && <span>Installation automatique cette nuit à 4 h.</span>}
        {!version.prete && version.echec && <span>Vérifiez le réseau, puis recommencez.</span>}
        {!version.prete && !version.echec && version.verifieeLe && (
          <><span>Dernière recherche</span> <Quand iso={version.verifieeLe} />.</>
        )}
      </Rang>
      <Rang titre="Chaque nuit, à 4 h">
        Mise à jour automatique quand personne n&apos;utilise l&apos;app. Un appareil éteint se met à jour à la réouverture.
      </Rang>
      {version.nom && (
        <Rang titre="Version installée">
          <span data-no-translate="">{version.nom}</span>
          {version.installeeLe && <>, <Quand iso={version.installeeLe} /></>}
        </Rang>
      )}
      <Rang
        titre="Retélécharger l'app"
        geste={<Btn onClick={retelecharger} disabled={reprise || version.phase === 'installation'}>Retélécharger</Btn>}
      >
        À utiliser si un écran reste blanc. Vos données et votre connexion sont gardées.
      </Rang>
      {consultant && (
        <Rang
          titre="Demander à tous les appareils"
          geste={demande === 'confirmer' ? (
            <span className="regl-maj-geste">
              <Btn onClick={() => setDemande('repos')}>Annuler</Btn>
              <Btn variant="primary" onClick={demander}>Demander à tous</Btn>
            </span>
          ) : (
            <Btn onClick={() => setDemande('confirmer')} disabled={version.prete || version.phase !== 'repos' || demande === 'envoi'}>Demander</Btn>
          )}
        >
          {version.prete && "Installez d'abord la nouvelle version sur cet appareil."}
          {!version.prete && demande === 'faite' && "Demande envoyée. Les appareils inutilisés se mettent à jour sous dix minutes."}
          {!version.prete && demande !== 'faite' && "Pour une correction urgente, dans tous les établissements. Un appareil en cours d'utilisation affiche d'abord un message."}
        </Rang>
      )}
    </div>
  );
}
