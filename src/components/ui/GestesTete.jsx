import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useGestesCoque } from '../../layouts/gestesCoque.js';
import { BoutonActions, Choix, Fenetre, st } from './Fenetres.jsx';
import { Btn } from './index.jsx';

// Les gestes rares d'une tête d'écran. Au téléphone, la tête tient sur une
// rangée (ce que l'on choisit à gauche, le bouton plein à droite) : ces gestes
// passent dans le « … » de la barre du haut (gestesCoque.js). À la tablette et à
// l'ordinateur, ils restent écrits.
//   id, titre : la fenêtre que le « … » ouvre quand la coque ne le porte pas
//               (fenêtre étroite de l'ordinateur) ; son titre nomme l'écran
//   gestes    : [{ titre, detail?, Icone?, onClick, disabled? } | null] ; `choix`
//               à la place d'`onClick` : une liste du même genre, ouverte en
//               fenêtre ; `picto` : le signe suffit quand le geste est seul
//   children  : ce qu'on lit quand il y a la place (« Gérer » et son menu) ;
//               sans eux, un bouton par geste
// Un geste seul ne se cache pas.
export default function GestesTete({ id, titre, gestes, children = null }) {
  const telephone = useIsMobile();
  const [ouvert, setOuvert] = React.useState(null);
  const liste = gestes.filter(Boolean).map((g) => (g.choix ? { ...g, onClick: () => setOuvert(g.titre) } : g));
  const auMenu = telephone && liste.length > 1;
  const dansLaCoque = useGestesCoque('gestes', auMenu ? liste : null);
  if (!liste.length) return null;

  const enMot = (g) => (
    <Btn key={g.titre} onClick={g.onClick} disabled={g.disabled} data-tuto={g.tuto}>
      {g.picto && <g.Icone size={18} strokeWidth={1.75} aria-hidden="true" />}
      <span>{g.titre}</span>
    </Btn>
  );
  const enSigne = (g) => (
    <button key={g.titre} type="button" className="picto" data-tuto={g.tuto} aria-label={g.titre} title={g.titre} disabled={g.disabled} onClick={g.onClick}>
      <g.Icone size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
  const aChoisir = liste.find((g) => g.choix && g.titre === ouvert);
  const fermer = () => setOuvert(null);
  return (
    <>
      {!telephone && (children || liste.map(enMot))}
      {telephone && !auMenu && liste.map((g) => (g.picto ? enSigne(g) : enMot(g)))}
      {auMenu && !dansLaCoque && (
        <BoutonActions
          id={id} className="picto" titre={titre} ariaLabel="Autres actions" sections={[{ items: liste }]}
          label={<MoreHorizontal size={22} strokeWidth={1.75} aria-hidden="true" />}
        />
      )}
      {aChoisir && (
        <Fenetre id={`${id}-choix`} titre={aChoisir.titre} onClose={fermer}>
          <div style={st.section}>
            {aChoisir.choix.filter(Boolean).map((c) => <Choix key={c.titre} {...c} onClick={() => { fermer(); c.onClick(); }} />)}
          </div>
        </Fenetre>
      )}
    </>
  );
}
