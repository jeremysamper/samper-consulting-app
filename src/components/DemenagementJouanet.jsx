import { useEffect, useState } from 'react';
import BandeCoque from './BandeCoque.jsx';
import { Btn } from './ui/index.jsx';
import { Fenetre, fen } from './ui/Fenetres.jsx';
import { ADRESSE_JOUANET, compterBrouillons, estAncienneAdresse, resumerAttente } from '../utils/demenagement.js';
import { PREFIXE_BROUILLON } from '../utils/brouillonRecette.js';
import { punchQueue } from '../services/offline/punchQueue.js';
import { inventaireQueue } from '../services/offline/inventaireQueue.js';
import { haccpReleveQueue } from '../services/offline/haccpReleveQueue.js';
import { etagesQueue } from '../services/offline/etagesQueue.js';
import { caisseQueue } from '../services/offline/caisseQueue.js';
import { fileDeLaBorne } from '../modules/planning/borne/borneService.js';

/**
 * DemenagementJouanet
 *
 * Sur l'ancienne adresse seulement (samperconsulting-app.com), un bandeau
 * propose de passer l'appareil sur jouanet.com. La fenêtre compte ce qui
 * attend encore le réseau sur cet appareil, lu dans les files elles-mêmes, et
 * n'allume « Ouvrir Jouanet » qu'une fois tout parti : ces files restent liées
 * à l'ancienne adresse et ne se liraient plus depuis jouanet.com.
 * Étape 4 du plan de bascule du 27.11.2026. Ailleurs, le composant ne rend rien.
 */
const ANCIENNE_ADRESSE = typeof window !== 'undefined' && estAncienneAdresse(window.location);

const lireFile = async (file) => {
  try { return await file.count(); } catch { return null; }
};

async function compterEnAttente() {
  const [pointages, inventaire, haccp, etages, ventes] = await Promise.all(
    [punchQueue, inventaireQueue, haccpReleveQueue, etagesQueue, caisseQueue].map(lireFile)
  );
  let borne = null;
  try { borne = fileDeLaBorne().length; } catch { borne = null; }
  let brouillons = null;
  try { brouillons = compterBrouillons(window.localStorage, PREFIXE_BROUILLON); } catch { brouillons = null; }
  return { pointages, borne, inventaire, haccp, etages, ventes, brouillons };
}

export default function DemenagementJouanet() {
  const [ouvert, setOuvert] = useState(false);
  if (!ANCIENNE_ADRESSE) return null;
  return (
    <>
      <BandeCoque ton="info" gestes={<Btn onClick={() => setOuvert(true)}><span>Passer sur <span data-no-translate="">Jouanet</span></span></Btn>}>
        L&apos;app s&apos;appelle maintenant <span data-no-translate="">Jouanet</span> et change d&apos;adresse.
      </BandeCoque>
      {ouvert && <FenetreDemenagement onClose={() => setOuvert(false)} />}
    </>
  );
}

function FenetreDemenagement({ onClose }) {
  const [comptes, setComptes] = useState(null);

  // Relu toutes les trois secondes : les files se vident seules dès que le
  // réseau revient, et le bouton s'allume sans rien toucher.
  useEffect(() => {
    let vivant = true;
    const relire = () => compterEnAttente().then((c) => { if (vivant) setComptes(c); });
    relire();
    const minuteur = setInterval(relire, 3000);
    return () => { vivant = false; clearInterval(minuteur); };
  }, []);

  const resume = comptes ? resumerAttente(comptes) : null;
  const pret = Boolean(resume?.pret);

  const ouvrirJouanet = () => {
    // Un nouvel onglet : sur l'iPad, l'app installée l'ouvre dans Safari, où
    // l'on peut ajouter jouanet.com à l'écran d'accueil.
    window.open(ADRESSE_JOUANET, '_blank', 'noopener');
  };

  const pied = (
    <>
      <Btn onClick={onClose}>Plus tard</Btn>
      <Btn variant="primary" onClick={ouvrirJouanet} disabled={!pret}>
        {/* Un seul enfant : Btn espace ses enfants, deux nœuds doubleraient l'espace. */}
        <span>Ouvrir <span data-no-translate="">Jouanet</span></span>
      </Btn>
    </>
  );

  return (
    <Fenetre id="demenagement-jouanet" titre="Passer sur Jouanet" onClose={onClose} largeur={520} pied={pied}>
      <p style={s.texte}>
        <span>Nouvelle adresse de l&apos;app :</span> <span data-no-translate="">jouanet.com</span>. <span>Faites le changement en dehors du service.</span>
      </p>

      <div className="phrase" role="status" style={pret ? { color: 'var(--success-text)' } : undefined}>
        {!resume && <span>Lecture des envois en attente.</span>}
        {resume?.illisible && (
          <span>Envois en attente non lus. Rechargez l&apos;app, puis rouvrez cette fenêtre.</span>
        )}
        {resume && !resume.illisible && resume.enAttente.length > 0 && (
          <span>
            <span>En attente d&apos;envoi :</span> {resume.enAttente.join(', ')}. <span>Gardez l&apos;appareil connecté. Le bouton s&apos;active quand tout est envoyé.</span>
          </span>
        )}
        {pret && <span>Tout est envoyé. Vous pouvez changer.</span>}
      </div>

      {resume?.brouillons && (
        <p className="phrase" data-ton="warning">
          {resume.brouillons} sur cet appareil. Enregistrez-la avant de changer, sinon elle sera perdue.
        </p>
      )}

      <ol style={s.etapes}>
        <li>Touchez « Ouvrir Jouanet ». La nouvelle adresse s&apos;ouvre dans Safari.</li>
        <li>Connectez-vous avec votre e-mail et votre mot de passe. En cas d&apos;oubli, touchez « Mot de passe oublié ».</li>
        <li>Touchez Partager, puis « Sur l&apos;écran d&apos;accueil ».</li>
        <li>Refaites les réglages de cet appareil : établissement, poste, borne de pointage, langue et notifications.</li>
        <li>Supprimez l&apos;ancienne icône de l&apos;écran d&apos;accueil : appui long, puis Supprimer.</li>
      </ol>
    </Fenetre>
  );
}
const s = {
  texte: { ...fen.texte, margin: 0 },
  etapes: { margin: 0, paddingLeft: 20, display: 'grid', gap: 8, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text)' },
};
