import React from 'react';
import BandeCoque from '../BandeCoque.jsx';
import { Btn } from '../ui/index.jsx';
import { garderVues, lireVues } from '../nouveautes/vuesCompte.js';
import { marquerVues } from '../nouveautes/nouveautesLogique.js';
import { PAGES_TUTORIEL, SANS_INVITATION } from './pagesTutoriel.js';

// ─── Le tutoriel dans la coque ──────────────────────────────────────────────
//   useTutoriel      dit si la page ouverte a un tutoriel, lequel se joue
//   HoteTutoriel     le joue, chargé à la demande (il n'alourdit pas le départ)
//   InvitationTutoriel  la bande qui le propose, une fois par personne et par
//                    module, à sa première visite. Montrée, elle est vue : elle
//                    ne revient pas, qu'on y touche ou non.
// ─────────────────────────────────────────────────────────────────────────────

const Tutoriel = React.lazy(() => import('./Tutoriel.jsx'));

const CLE = 'tutoriels_vus';
const cleLocale = (userId) => `sc_tutoriels_vus_${userId || ''}`;

const noter = (userId, page, vues) => garderVues(CLE, cleLocale(userId), marquerVues(vues, [page], new Date().toISOString()));

export function useTutoriel({ page, userId, donneesPretes, permise, onPage }) {
  const [joue, setJoue] = React.useState(null);
  const [invitation, setInvitation] = React.useState(null);
  const existe = permise && PAGES_TUTORIEL.includes(page);

  // La page dont le tutoriel attend l'arrivée (module Tutoriels, « Essayer pas à pas »).
  const attendue = React.useRef(null);

  // Changer de page arrête le tutoriel et retire la bande.
  React.useEffect(() => {
    setJoue(null);
    setInvitation(null);
    if (attendue.current !== page) attendue.current = null;
  }, [page]);

  React.useEffect(() => {
    if (!existe || !donneesPretes || !userId || SANS_INVITATION.has(page)) return;
    if (attendue.current === page) return;
    const { vues, aRenvoyer } = lireVues(CLE, cleLocale(userId));
    if (vues.vues[page]) { if (aRenvoyer) garderVues(CLE, cleLocale(userId), vues); return; }
    noter(userId, page, vues);
    setInvitation(page);
  }, [existe, donneesPretes, userId, page]);

  const ouvrir = React.useCallback(() => {
    setInvitation(null);
    setJoue(page);
    if (userId) noter(userId, page, lireVues(CLE, cleLocale(userId)).vues);
  }, [page, userId]);
  const fermer = React.useCallback(() => setJoue(null), []);

  // Depuis un autre écran : on y va, puis le tutoriel se joue. Une autre page
  // ouverte entre-temps annule l'attente.
  const lancer = React.useCallback((vers) => {
    if (vers === page) { ouvrir(); return; }
    attendue.current = vers;
    onPage?.(vers);
  }, [page, ouvrir, onPage]);
  React.useEffect(() => {
    if (!existe || attendue.current !== page) return;
    attendue.current = null;
    ouvrir();
  }, [page, existe, ouvrir]);

  return {
    ouvrir: existe ? ouvrir : null,
    lancer,
    invite: existe && invitation === page && !joue,
    plusTard: React.useCallback(() => setInvitation(null), []),
    joue: joue === page ? joue : null,
    fermer,
  };
}

// Un tutoriel en échec ne casse pas l'écran : il se retire.
class Filet extends React.Component {
  state = { tombe: false };

  static getDerivedStateFromError() { return { tombe: true }; }

  componentDidCatch(err) {
    console.warn('[tutoriel]', err?.message || err);
    this.props.onEchec();
  }

  render() { return this.state.tombe ? null : this.props.children; }
}

export default function HoteTutoriel({ tutoriel }) {
  if (!tutoriel.joue) return null;
  return (
    <Filet key={tutoriel.joue} onEchec={tutoriel.fermer}>
      <React.Suspense fallback={null}>
        <Tutoriel page={tutoriel.joue} onFermer={tutoriel.fermer} />
      </React.Suspense>
    </Filet>
  );
}

export function InvitationTutoriel({ tutoriel }) {
  if (!tutoriel.invite) return null;
  return (
    <BandeCoque
      className="tuto-invitation"
      gestes={(
        <>
          <Btn onClick={tutoriel.ouvrir}>Commencer</Btn>
          <Btn onClick={tutoriel.plusTard}>Plus tard</Btn>
        </>
      )}
    >
      Découvrez cet écran en quelques étapes.
    </BandeCoque>
  );
}
