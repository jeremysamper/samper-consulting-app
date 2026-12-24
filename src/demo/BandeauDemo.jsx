// Bandeau de la démo : rappelle que les données sont fictives, change de rôle
// (la page se recharge sur la personne de ce rôle) et remet la démo à zéro.
// Une bande en haut de la page : l'app commence dessous, il ne couvre rien.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ROLES_DEMO } from './donnees/base.js';
import { choisirRole, roleCourant, oublierBase } from './fauxSupabase.js';
import { effacerStockageDemo, effacerBasesLocales } from './isolation.js';
import './bandeauDemo.css';

// Chargé au premier appel seulement.
const ServiceABlanc = lazy(() => import('./ServiceABlanc.jsx'));

// Changer de rôle déverrouille aussi la tablette de démo (mode PIN).
const CLES_PAR_ROLE = ['samper-auth', 'sc_profile_snapshot', 'sc_page', 'sc_permissions_perso', 'sc_poste_partage', 'sc_session_pin'];

// Écran étroit (téléphone, iframe du site) : le libellé se raccourcit.
function useEtroit() {
  const requete = '(max-width: 599px)';
  const [etroit, setEtroit] = useState(() => window.matchMedia(requete).matches);
  useEffect(() => {
    const mq = window.matchMedia(requete);
    const suivre = () => setEtroit(mq.matches);
    mq.addEventListener('change', suivre);
    return () => mq.removeEventListener('change', suivre);
  }, []);
  return etroit;
}

export default function BandeauDemo() {
  const [role, setRole] = useState(roleCourant);
  // Tablette verrouillée (mode PIN) : le code de chaque personne de la démo.
  const [tablette] = useState(() => Boolean(window.localStorage.getItem('sc_poste_partage')));
  const [service, setService] = useState(() => new URLSearchParams(window.location.search).get('service') === 'blanc');
  const fermerService = useCallback(() => setService(false), []);
  const etroit = useEtroit();
  // Sa hauteur, lue par bandeauDemo.css : l'app prend la place qui reste. Il peut
  // tenir sur deux lignes, ou être caché par la caisse en plein écran.
  const bande = useRef(null);
  useLayoutEffect(() => {
    const el = bande.current;
    const racine = document.documentElement;
    const poser = () => racine.style.setProperty('--demo-haut', `${el.offsetHeight}px`);
    poser();
    const observateur = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(poser);
    observateur?.observe(el);
    return () => { observateur?.disconnect(); racine.style.removeProperty('--demo-haut'); };
  }, []);

  const changer = (suivant) => {
    setRole(suivant);
    choisirRole(suivant);
    CLES_PAR_ROLE.forEach((k) => window.localStorage.removeItem(k));
    window.location.reload();
  };

  const reinitialiser = async () => {
    const garde = roleCourant();
    oublierBase();
    effacerStockageDemo();
    await effacerBasesLocales();
    choisirRole(garde);
    window.location.reload();
  };

  // Le bandeau reste monté sous le service à blanc : à la fermeture, le focus
  // revient au bouton qui l'a ouvert.
  return (
    <>
    <div ref={bande} className="demo-bandeau" role="region" aria-label="Démo" data-bandeau-demo="">
      {tablette
        ? <span>Code de démo : <span data-no-translate>1357</span></span>
        : <span>{etroit ? 'Démo' : 'Vous utilisez des données fictives pour la démonstration.'}</span>}
      <select value={role} onChange={(e) => changer(e.target.value)} aria-label="Voir l’application en tant que">
        {ROLES_DEMO.map((r) => <option key={r.role} value={r.role}>{r.libelle}</option>)}
      </select>
      <button type="button" className="demo-bandeau-suite" onClick={() => setService(true)}>Service à blanc</button>
      <button type="button" onClick={reinitialiser} title="Remettre les données de démonstration à zéro">Réinitialiser</button>
    </div>
    {service && <Suspense fallback={null}><ServiceABlanc onFermer={fermerService} /></Suspense>}
    </>
  );
}
