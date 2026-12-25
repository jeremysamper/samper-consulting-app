import React from 'react';
import { Check, ChevronDown, ChevronUp, ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Settings, Store, X } from 'lucide-react';
import SamperMark from '../brand/SamperMark.jsx';
import SigneBeta from '../brand/SigneBeta.jsx';
import NavBadge from './NavBadge.jsx';
import { getModuleIcon } from '../../modules/moduleIcons.js';
import { ENTREE_SIGNALEMENTS, ENTREE_TUTORIELS } from '../../modules/moduleConfig.js';
import { ACCUEIL_ESPACE, decouperEntrees, entreeOuverte, idPageEspace } from '../../utils/espaces.js';
import { ICONES_ACCUEIL } from './iconesEspaces.js';
import { MOD_LABEL } from '../shortcuts/KeyboardShortcuts.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Barre latérale des quatre espaces (22.12.2026). Trois zones :
//   haut fixe      logo (mène à l'accueil permis), repli, établissement
//   centre         l'espace ouvert : son accueil, puis ses modules
//   pied fixe      Bugs et idées, Réglages, puis la personne
// Fixe à gauche, elle se replie en icônes ; jusqu'à 1000 px, c'est un tiroir
// (`tiroir`), fermé par le voile, Échap, sa croix ou le geste retour.
//
// Espace Salle : la Caisse est un bouton clair en tête de liste, le geste le
// plus pressé du service. Il garde sa place, menu déplié ou replié.
//
// Au-delà de neuf modules, sept restent en vue et « Autres modules » déplie la
// suite, espace par espace. Le module ouvert se montre toujours.
//
// Repliée, chaque ligne garde son nom pour le lecteur d'écran et en infobulle.
// Apparence : espaces.css, jetons --barre-* d'app.css.
// ─────────────────────────────────────────────────────────────────────────────

// Sur le fond de la barre, l'ambre des cartes ne se lit pas.
const PASTILLE = { background: 'var(--barre-pastille)', color: 'var(--barre-pastille-texte)', boxShadow: 'none' };
// Barre repliée : la pastille se range dans le coin, à côté du dessin.
const PASTILLE_REPLIEE = { position: 'absolute', top: 1, right: -2, padding: '1px 5px', minWidth: 10 };

function Ligne({ Icone, libelle, actif, repliee, badge = null, ...reste }) {
  return (
    <button type="button" className="sc-barre-ligne" title={repliee ? libelle : undefined} {...reste} aria-current={actif ? 'page' : undefined}>
      <Icone size={18} strokeWidth={1.75} aria-hidden="true" className="sc-barre-icone" />
      <span className="sc-barre-texte">{libelle}</span>
      {badge}
    </button>
  );
}

// Établissement ouvert : son nom et son type. Plusieurs : la liste s'ouvre
// dessous (à droite quand la barre est repliée).
function Etablissement({ etabs, courant, onChoisir, repliee }) {
  const [ouvert, setOuvert] = React.useState(false);
  const racine = React.useRef(null);
  const bouton = React.useRef(null);
  const liste = React.useRef(null);
  const plusieurs = Boolean(courant) && etabs.length > 1;

  React.useEffect(() => { setOuvert(false); }, [courant?.id]);
  React.useEffect(() => {
    if (!ouvert) return undefined;
    (liste.current?.querySelector('[aria-checked="true"]') || liste.current?.querySelector('button'))?.focus();
    const dehors = (e) => { if (racine.current && !racine.current.contains(e.target)) setOuvert(false); };
    document.addEventListener('pointerdown', dehors, true);
    return () => document.removeEventListener('pointerdown', dehors, true);
  }, [ouvert]);

  const auClavier = (e) => {
    if (!ouvert) return;
    const entrees = [...(liste.current?.querySelectorAll('button') || [])];
    const i = entrees.indexOf(document.activeElement);
    const cible = { ArrowDown: entrees[(i + 1) % entrees.length], ArrowUp: entrees[(i - 1 + entrees.length) % entrees.length], Home: entrees[0], End: entrees[entrees.length - 1] }[e.key];
    if (cible) { e.preventDefault(); cible.focus(); return; }
    // Échap ferme la liste seule, pas le tiroir derrière elle.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOuvert(false); bouton.current?.focus(); }
    if (e.key === 'Tab') setOuvert(false);
  };

  if (!courant) return null;
  const corps = (
    <>
      {courant.logo_url
        ? <img src={courant.logo_url} alt="" className="sc-barre-etab-logo" />
        : <Store size={18} strokeWidth={1.75} aria-hidden="true" className="sc-barre-icone" />}
      <span className="sc-barre-texte sc-barre-etab-noms">
        <span className="sc-barre-etab-nom" data-no-translate="">{courant.nom}</span>
        {courant.type ? <span className="sc-barre-etab-type">{courant.type}</span> : null}
      </span>
    </>
  );
  return (
    <div ref={racine} className="sc-barre-etab-cadre" onKeyDown={auClavier}>
      {plusieurs ? (
        <button
          ref={bouton}
          type="button"
          className="sc-barre-ligne sc-barre-etab"
          aria-haspopup="menu"
          aria-expanded={ouvert}
          title="Changer d’établissement"
          onClick={(e) => { e.stopPropagation(); setOuvert((v) => !v); }}
        >
          {corps}
          <ChevronsUpDown size={15} aria-hidden="true" className="sc-barre-icone sc-barre-chevron" />
        </button>
      ) : (
        <div className="sc-barre-ligne sc-barre-etab" title={repliee ? courant.nom : undefined} data-no-translate={repliee ? '' : undefined}>{corps}</div>
      )}
      {ouvert ? (
        <div ref={liste} role="menu" aria-label="Établissement" className="sc-barre-liste">
          {etabs.map((etab) => {
            const choisi = etab.id === courant.id;
            return (
              <button
                key={etab.id}
                type="button"
                role="menuitemradio"
                aria-checked={choisi}
                className="sc-pop-item sc-barre-choix"
                onClick={(e) => { e.stopPropagation(); setOuvert(false); if (!choisi) onChoisir(etab); }}
              >
                <span className="sc-barre-etab-noms">
                  <span className="sc-barre-etab-nom" data-no-translate="">{etab.nom}</span>
                  {etab.type ? <span className="sc-barre-choix-type">{etab.type}</span> : null}
                </span>
                {choisi ? <Check size={16} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function BarreEspaces({
  espace, page, pageLogo, onPage, getLabel, badges,
  etabs, etablissement, onEtablissement,
  personne, role, onCompte,
  repliee, onRepli, tiroir, ouverte, onFermer, cachee = false,
}) {
  const barre = React.useRef(null);
  // Un dépli par espace : ouvrir la suite de la Cuisine ne déplie pas la Salle.
  const [deplies, setDeplies] = React.useState({});
  const rail = repliee && !tiroir;
  const deplie = Boolean(espace && deplies[espace.id]);
  const rapide = espace?.id === 'salle' ? espace.items.find((i) => i.id === 'caisse') : null;
  const { enVue, reste } = decouperEntrees((espace?.items || []).filter((i) => i !== rapide), { page, deplie });
  const fermee = tiroir && !ouverte;

  // Tiroir ouvert : le focus y entre et y reste. Le bouton qui l'a ouvert le
  // reprend à la fermeture (CoqueEspaces).
  React.useEffect(() => {
    if (tiroir && ouverte) (barre.current?.querySelector('[aria-current="page"]') || barre.current?.querySelector('button'))?.focus();
  }, [tiroir, ouverte]);
  // La sélection reste sous les yeux dans une longue liste.
  React.useEffect(() => {
    if (!fermee) barre.current?.querySelector('.sc-barre-centre [aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [page, espace?.id, fermee, rail]);

  const auClavier = (e) => {
    if (!tiroir || !ouverte) return;
    if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onFermer(); return; }
    if (e.key !== 'Tab') return;
    const boutons = [...barre.current.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
    const premier = boutons[0];
    const dernier = boutons[boutons.length - 1];
    if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier.focus(); }
    else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
  };

  const nom = [personne?.prenom, personne?.nom].filter(Boolean).join(' ') || personne?.email || 'Mon compte';
  const initiales = personne?.avatar || nom.split(/\s+/).map((m) => m[0]).join('').slice(0, 2).toUpperCase();
  const aller = (cible) => (e) => { e.stopPropagation(); onPage(cible); };

  return (
    <aside
      ref={barre}
      id="app-sidebar-espaces"
      className="sc-barre-espaces"
      aria-label="Menu principal"
      // Fermé, le tiroir n'est pas une fenêtre : les écrans cherchent un
      // `role="dialog"` pour savoir s'ils laissent passer Échap.
      role={tiroir && ouverte ? 'dialog' : undefined}
      aria-modal={tiroir && ouverte ? 'true' : undefined}
      aria-hidden={fermee ? 'true' : undefined}
      data-tiroir={tiroir ? '' : undefined}
      data-ouverte={tiroir && ouverte ? '' : undefined}
      data-repliee={rail ? '' : undefined}
      data-no-edge-swipe={tiroir && ouverte ? '' : undefined}
      hidden={cachee}
      onKeyDown={auClavier}
    >
      <div className="sc-barre-haut">
        <div className="sc-barre-tete">
          <button type="button" className="sc-barre-logo" onClick={aller(pageLogo)} aria-label="Accueil" title="Accueil" aria-current={page === pageLogo ? 'page' : undefined}>
            <SamperMark size={34} background="none" scale={1.2} color="var(--barre-actif-texte)" title={null} />
            <span className="sc-barre-texte sc-barre-marque" data-no-translate="" aria-hidden="true">Jouanet</span>
            <SigneBeta />
          </button>
          {tiroir ? (
            <button type="button" className="sc-barre-repli" onClick={(e) => { e.stopPropagation(); onFermer(); }} aria-label="Fermer le menu" title="Fermer le menu">
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="sc-barre-repli"
              onClick={(e) => { e.stopPropagation(); onRepli(); }}
              aria-expanded={!repliee}
              aria-controls="app-sidebar-espaces"
              aria-label={repliee ? 'Déplier le menu' : 'Replier le menu'}
              aria-keyshortcuts={MOD_LABEL === '⌘' ? 'Meta+B' : 'Control+B'}
              title={`${repliee ? 'Déplier le menu' : 'Replier le menu'} (${MOD_LABEL} B)`}
            >
              {repliee ? <PanelLeftOpen size={18} strokeWidth={1.75} aria-hidden="true" /> : <PanelLeftClose size={18} strokeWidth={1.75} aria-hidden="true" />}
            </button>
          )}
        </div>
        <Etablissement etabs={etabs} courant={etablissement} onChoisir={onEtablissement} repliee={rail} />
      </div>

      <nav className="sc-barre-centre" aria-label="Modules" data-nav-scroll="">
        {espace ? (
          <>
            <div className="sc-barre-espace"><span className="sc-barre-texte">{espace.label}</span></div>
            {rapide ? (
              <Ligne className="sc-barre-ligne sc-barre-rapide" Icone={getModuleIcon(rapide.id)} libelle={getLabel(rapide.id, rapide.label)} repliee={rail} actif={page === rapide.id} data-module-id={rapide.id}
                badge={<NavBadge itemId={rapide.id} badges={badges} style={rail ? PASTILLE_REPLIEE : undefined} />} onClick={aller(rapide.id)} />
            ) : null}
            <Ligne Icone={ICONES_ACCUEIL[espace.icone || espace.id]} libelle={espace.accueil || ACCUEIL_ESPACE[espace.id]} repliee={rail} actif={page === idPageEspace(espace.id)} onClick={aller(idPageEspace(espace.id))} />
            {enVue.map((item) => (
              <Ligne
                key={item.id}
                Icone={getModuleIcon(item.id)}
                libelle={getLabel(item.id, item.label)}
                repliee={rail}
                actif={entreeOuverte(item, page)}
                data-module-id={item.id}
                badge={<NavBadge itemId={item.id} badges={badges} style={{ ...(item.id === 'groupes' ? PASTILLE : null), ...(rail ? PASTILLE_REPLIEE : null) }} />}
                onClick={aller(item.id)}
              />
            ))}
            {reste > 0 || deplie ? (
              <button
                type="button"
                className="sc-barre-ligne"
                aria-expanded={deplie}
                title={rail ? (deplie ? 'Moins de modules' : 'Autres modules') : undefined}
                onClick={(e) => { e.stopPropagation(); setDeplies((d) => ({ ...d, [espace.id]: !deplie })); }}
              >
                {deplie ? <ChevronUp size={18} strokeWidth={1.75} aria-hidden="true" className="sc-barre-icone" /> : <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="sc-barre-icone" />}
                <span className="sc-barre-texte">
                  <span>{deplie ? 'Moins de modules' : 'Autres modules'}</span>
                  {deplie ? null : <span data-no-translate="">{` (${reste})`}</span>}
                </span>
              </button>
            ) : null}
          </>
        ) : null}
      </nav>

      <div className="sc-barre-pied">
        <Ligne Icone={getModuleIcon(ENTREE_TUTORIELS.id)} libelle={ENTREE_TUTORIELS.label} repliee={rail} actif={page === ENTREE_TUTORIELS.id} onClick={aller(ENTREE_TUTORIELS.id)} />
        <Ligne
          Icone={getModuleIcon(ENTREE_SIGNALEMENTS.id)} libelle={ENTREE_SIGNALEMENTS.label} repliee={rail} actif={page === ENTREE_SIGNALEMENTS.id}
          badge={<NavBadge itemId={ENTREE_SIGNALEMENTS.id} badges={badges} style={{ ...PASTILLE, ...(rail ? PASTILLE_REPLIEE : null) }} />}
          onClick={aller(ENTREE_SIGNALEMENTS.id)}
        />
        <Ligne Icone={Settings} libelle="Réglages" repliee={rail} actif={page === 'compte'} onClick={aller('compte')} />
        <button type="button" className="sc-barre-ligne sc-barre-personne" title="Mon compte" onClick={(e) => { e.stopPropagation(); onCompte(); }}>
          <span className="sc-barre-avatar" aria-hidden="true" data-no-translate="">{initiales}</span>
          <span className="sc-barre-texte sc-barre-etab-noms">
            <span className="sc-barre-etab-nom" data-no-translate="">{nom}</span>
            {role ? <span className="sc-barre-etab-type">{role}</span> : null}
          </span>
        </button>
      </div>
    </aside>
  );
}
