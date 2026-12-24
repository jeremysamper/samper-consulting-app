import React from 'react';
import { Menu } from 'lucide-react';
import '../components/nav/espaces.css';
import BarreEspaces from '../components/nav/BarreEspaces.jsx';
import BandeauEspaces from '../components/nav/BandeauEspaces.jsx';
import { useBarreEspaces } from '../hooks/useBarreEspaces.js';
import { useBackLayer } from '../hooks/useBackLayer.js';

// ─────────────────────────────────────────────────────────────────────────────
// Coque des quatre espaces (22.12.2026), à la place des trois présentations
// d'avant dans les établissements qui l'ont allumée (utils/espaces.js). Une
// seule structure, du téléphone à l'ordinateur :
//   barre latérale    BarreEspaces, fixe, ou tiroir jusqu'à 1000 px
//   barre du haut     titre, bandeau des espaces, outils (`outils`)
//   <main>            la page, seule à défiler
//   pied              au téléphone : les espaces, sous le pouce, ou la barre
//                     d'action du module ouvert (BordsTelephone.jsx)
// AppLayout garde tout l'état (menu, badges, alertes, messagerie) et passe ici
// ce qui s'affiche. Rien n'est lu en base ici.
//
// `repliForce` : écran de service sur tablette (caisse, KDS). La barre y est
// repliée d'office pour laisser la place aux tables et aux bons ; la déplier
// vaut pour cette page seulement et n'écrit pas le choix de la personne.
//
// `teteModule` : au téléphone, le module porte sa propre tête, la barre du
// haut lui laisse sa place. Jamais sans les espaces en bas : il faut toujours
// une sortie à l'écran.
// ─────────────────────────────────────────────────────────────────────────────
export default function CoqueEspaces({
  espaces, barre, deplie, onDeplier, repliForce = false, tiroirOuvert, onTiroir,
  page, onPage, titre, beta, surtitre, outils, bandeaux, pleinEcran, tactile,
  telephone = false, teteModule = false, onHotePied, aLire = false, mainRef, mainProps, racine, onFond, apres, children,
}) {
  const [deplieIci, setDeplieIci] = React.useState(false);
  React.useEffect(() => { setDeplieIci(false); }, [page]);
  const depliee = repliForce ? deplieIci : deplie;
  const { tiroir, largeur, bandeauDessous } = useBarreEspaces(depliee);
  const { menu, courant } = espaces;
  const plusieurs = menu.espaces.length > 1;
  const dessous = bandeauDessous && plusieurs && !telephone;
  const sansTete = pleinEcran || (telephone && plusieurs && teteModule);

  const ouvreur = React.useRef(null);
  const ouvert = tiroir && tiroirOuvert && !pleinEcran;
  const fermer = React.useCallback(() => onTiroir(false), [onTiroir]);
  useBackLayer(ouvert, fermer, 'menu_espaces');
  // Fermé sans changer de page, le tiroir rend le focus à son bouton.
  const etaitOuvert = React.useRef(false);
  React.useEffect(() => {
    if (etaitOuvert.current && !ouvert) ouvreur.current?.focus({ preventScroll: true });
    etaitOuvert.current = ouvert;
  }, [ouvert]);
  const aller = (cible) => { if (ouvert) fermer(); onPage(cible); };

  // La hauteur du pied, lue par ce qui flotte en bas d'écran (--bas-coque) :
  // messages, sélection du planning, bandeau de la démo.
  const pied = React.useRef(null);
  const avecPied = telephone && !pleinEcran;
  React.useLayoutEffect(() => {
    const el = pied.current;
    if (!avecPied || !el) return undefined;
    const page = document.documentElement;
    const poser = () => page.style.setProperty('--bas-coque', `${el.offsetHeight}px`);
    poser();
    const observateur = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(poser);
    observateur?.observe(el);
    return () => { observateur?.disconnect(); page.style.removeProperty('--bas-coque'); };
  }, [avecPied]);

  const hauteur = sansTete ? '0px' : dessous ? '108px' : tactile || tiroir ? '60px' : '56px';
  const place = pleinEcran ? 0 : largeur;
  // La place du menu, lue par les messages (.toast-stack), qui vivent hors de
  // la coque.
  React.useEffect(() => {
    const page = document.documentElement;
    page.style.setProperty('--place-menu', `${place}px`);
    return () => page.style.removeProperty('--place-menu');
  }, [place]);
  return (
    <div {...racine} data-coque-espaces="" data-pied={avecPied ? '' : undefined} style={{ ...s.racine, ...racine?.style, paddingLeft: place, '--largeur-menu': `${place}px` }} onClick={onFond}>
      {ouvert ? <button type="button" className="sc-barre-voile mvt-voile mini" tabIndex={-1} aria-label="Fermer le menu" onClick={(e) => { e.stopPropagation(); fermer(); }} /> : null}
      <BarreEspaces
        {...barre}
        espace={menu.espaces.find((e) => e.id === courant) || null}
        page={page}
        pageLogo={espaces.pageLogo}
        onPage={aller}
        onCompte={() => { if (ouvert) fermer(); barre.onCompte(); }}
        repliee={!depliee}
        onRepli={() => (repliForce ? setDeplieIci((v) => !v) : onDeplier())}
        tiroir={tiroir}
        ouverte={ouvert}
        onFermer={fermer}
        cachee={pleinEcran}
      />
      <div style={s.colonne}>
        {bandeaux}
        <div style={{ ...s.scene, '--app-header-h': hauteur }}>
          <header className="sc-tete-espaces app-glass-bar" data-dessous={dessous ? '' : undefined} data-tiroir={tiroir ? '' : undefined} hidden={sansTete}>
            {tiroir ? (
              <>
                <button ref={ouvreur} type="button" className="app-bar-btn" style={s.bouton} onClick={(e) => { e.stopPropagation(); onTiroir(true); }} aria-label="Ouvrir le menu" title="Ouvrir le menu" aria-expanded={ouvert} aria-controls="app-sidebar-espaces">
                  <Menu size={22} strokeWidth={2} aria-hidden="true" />
                </button>
                {surtitre}
              </>
            ) : (
              <h1 key={titre} className="sc-tete-titre sc-titre-page" title={titre}>
                <span>{titre}</span>{beta ? <span className="sc-badge-beta">Bêta</span> : null}
              </h1>
            )}
            {!dessous && !tiroir ? <BandeauEspaces espaces={menu.espaces} courant={courant} onPage={aller} /> : null}
            <div className="sc-tete-outils" style={dessous || tiroir ? undefined : { gridColumn: 3 }}>{outils}</div>
            {dessous ? <BandeauEspaces espaces={menu.espaces} courant={courant} onPage={aller} place="dessous" /> : null}
          </header>
          <main ref={mainRef} {...mainProps}>{children}</main>
        </div>
        {avecPied ? (
          <div className="sc-pied" ref={pied}>
            <div className="sc-pied-module" ref={onHotePied} />
            <BandeauEspaces espaces={menu.espaces} courant={courant} onPage={aller} place="bas" aLire={sansTete && aLire} />
          </div>
        ) : null}
      </div>
      {apres}
    </div>
  );
}

const s = {
  // height 100% et non 100vh : #root porte déjà les zones de sécurité iOS.
  // isolation : le fond des bandeaux (z-index -1, app.css) se peint au-dessus
  // de celui de la coque.
  racine: { display: 'flex', height: '100%', boxSizing: 'border-box', fontFamily: 'var(--font)', background: 'transparent', overflow: 'hidden', isolation: 'isolate', transition: 'padding-left var(--mvt-menu) var(--courbe)' },
  colonne: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  scene: { position: 'relative', flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' },
  bouton: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text)', cursor: 'pointer', padding: 0 },
};
