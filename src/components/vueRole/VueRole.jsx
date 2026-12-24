// « Voir en tant que » du consultant : la liste des rôles dans une fenêtre,
// ouverte depuis la barre du haut (ou « Plus d'options » au téléphone) ; la
// coque d'avant les quatre espaces garde son bouton en bas à gauche. Tant
// qu'une autre vue est active, un bandeau le dit, rappelle que les données et
// les actions restent celles du consultant, et ramène à sa vue. Rendu seulement
// pour un consultant confirmé (useVueRole).
import { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { EVENEMENT_VUE_ROLE, ROLES_VUE, libelleRole } from '../../services/vueRole.js';
import { Choix, Fenetre } from '../ui/Fenetres.jsx';

const base = {
  position: 'fixed',
  bottom: 'calc(env(safe-area-inset-bottom, 0px) + var(--bas-coque, 0px) + 12px)',
  zIndex: 900,
  fontFamily: 'var(--font)',
  fontSize: 'var(--t2)',
  lineHeight: 1.3,
  background: 'var(--toast-fond)',
  color: 'var(--toast-texte)',
  boxShadow: 'var(--sh-lg)',
};

const st = {
  rond: {
    ...base,
    width: 44,
    height: 44,
    borderRadius: 'var(--r-full)',
    borderWidth: 0,
    borderStyle: 'solid',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  bloc: {
    ...base,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: '10px 10px 10px 16px',
    borderRadius: 'var(--r-lg)',
    maxWidth: 'min(640px, calc(100vw - 24px))',
  },
  ligne: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  libelle: { fontWeight: 'var(--g2)', whiteSpace: 'nowrap' },
  aide: { margin: 0, fontSize: 'var(--t1)', opacity: 0.85 },
  choix: {
    minHeight: 44,
    borderRadius: 'var(--r-full)',
    borderWidth: 0,
    borderStyle: 'solid',
    padding: '0 12px',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t2)',
    background: 'var(--surface)',
    color: 'var(--text)',
    cursor: 'pointer',
    maxWidth: 240,
  },
  bouton: {
    minHeight: 44,
    borderWidth: 0,
    borderStyle: 'solid',
    padding: '0 8px',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t2)',
    fontWeight: 'var(--g3)',
    background: 'transparent',
    color: 'inherit',
    textDecoration: 'underline',
    textUnderlineOffset: 4,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
};

// Largeur du menu de l'ordinateur, posée par la coque sur sa racine (0 sur la
// coque tactile) : le bandeau se cale à sa droite, sans couvrir le rail. Et la
// coque des quatre espaces, qui porte déjà le bouton dans sa barre.
function useCoque() {
  const [largeur, setLargeur] = useState('0px');
  const [dansLaBarre, setDansLaBarre] = useState(false);
  useEffect(() => {
    const lire = () => {
      const el = document.querySelector('[style*="--largeur-menu"]');
      const v = el ? getComputedStyle(el).getPropertyValue('--largeur-menu').trim() : '';
      setLargeur(v || '0px');
      setDansLaBarre(Boolean(document.querySelector('[data-coque-espaces]')));
    };
    lire();
    const id = setInterval(lire, 700);
    return () => clearInterval(id);
  }, []);
  return { largeur, dansLaBarre };
}

function ChoixRole({ valeur, onChoisir }) {
  return (
    <select style={st.choix} value={valeur} onChange={(e) => onChoisir(e.target.value)} aria-label="Voir l'app en tant que">
      {ROLES_VUE.map((r) => <option key={r} value={r}>{libelleRole(r)}</option>)}
    </select>
  );
}

export default function VueRole({ roleVu, autreVue, onChoisir }) {
  const [ouvert, setOuvert] = useState(false);
  const { largeur: largeurMenu, dansLaBarre } = useCoque();
  useEffect(() => {
    const ouvrir = () => setOuvert(true);
    window.addEventListener(EVENEMENT_VUE_ROLE, ouvrir);
    return () => window.removeEventListener(EVENEMENT_VUE_ROLE, ouvrir);
  }, []);
  // Sur /demo, le bandeau de la démo tient déjà ce coin : le bouton passe au-dessus.
  const auDessus = typeof document !== 'undefined' && document.getElementById('demo-bandeau') ? 68 : 12;
  const gauche = { left: `calc(${largeurMenu} + 12px)`, bottom: `calc(env(safe-area-inset-bottom, 0px) + var(--bas-coque, 0px) + ${auDessus}px)` };

  const choisir = (role) => {
    setOuvert(false);
    onChoisir(role);
  };

  if (autreVue) {
    return (
      <div style={{ ...st.bloc, ...gauche }} role="region" aria-label="Vue d'un autre rôle" data-vue-role="">
        <div style={st.ligne}>
          <span style={st.libelle}>Vous voyez l'app comme :</span>
          <ChoixRole valeur={roleVu} onChoisir={choisir} />
          <button type="button" style={st.bouton} onClick={() => choisir('consultant')}>Revenir à ma vue</button>
        </div>
        <p style={st.aide}>Aperçu avec vos données. Vos actions restent à votre nom.</p>
      </div>
    );
  }

  if (!ouvert) {
    if (dansLaBarre) return null;
    return (
      <button type="button" style={{ ...st.rond, ...gauche }} onClick={() => setOuvert(true)} aria-label="Voir l'app en tant que" title="Voir l'app en tant que" data-vue-role="">
        <Eye size={20} aria-hidden="true" />
      </button>
    );
  }

  return (
    <Fenetre id="vue-role" titre="Voir l'app en tant que" sousTitre="Les données et les droits restent ceux de votre compte." onClose={() => setOuvert(false)} largeur={420}>
      <div data-vue-role="">
        {ROLES_VUE.filter((r) => r !== roleVu).map((r) => <Choix key={r} titre={libelleRole(r)} onClick={() => choisir(r)} />)}
      </div>
    </Fenetre>
  );
}
