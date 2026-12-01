import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import SamperMark from '../components/brand/SamperMark.jsx';
import AccountButton from '../components/nav/AccountButton.jsx';
import CompteButton from '../components/nav/CompteButton.jsx';
import NavBadge from '../components/nav/NavBadge.jsx';
import { getModuleIcon } from '../modules/moduleIcons.js';
import { zurichNowMinutes } from '../utils/zurichTime.js';
import { useShell } from './ShellContext.js';

// ─────────────────────────────────────────────────────────────────────────────
// Page d'accueil de la coque tactile (tablette, téléphone) : un gros bouton par
// module visible, rangés dans les cinq catégories du menu (useVisibleNav :
// mêmes règles de rôle, d'établissement et d'ordre que le menu de
// l'ordinateur). En tête : l'établissement, le bonjour, le compte, puis le
// tableau de bord ; chaque catégorie est une ligne qui déplie sa grille, une
// à la fois (refonte de la navigation, 01.12.2026).
//
// Un bouton : pictogramme au trait (moduleIcons), libellé court
// (module_labels, sinon mobileLabel, sinon label), badge dans le coin. Hauteur
// minimale 72 px posée en inline : la règle tactile globale (44 px) ne peut pas
// la rabaisser. Les colonnes (2, 3, 4 selon la largeur) sont dans app.css
// (.accueil-grille). La tuile est une carte blanche (rayon --r-lg, ombre
// --sh), son picto dans un cercle --piste (.accueil-tuile-picto, app.css).
// data-cadre : le bouton garde son fond (règle « Plus de carrés »). Aucun
// filter ni transform inline : l'affordance au tap est globale.
//
// Sur ordinateur, la page « accueil » affiche le tableau de bord
// (LegacyModuleHost) : ce composant n'y est jamais monté.
// ─────────────────────────────────────────────────────────────────────────────

export default function AccueilTactile() {
  const shell = useShell();
  // Une grille dépliée après l'arrivée sur la page entre en mouvement ; celle
  // de l'arrivée est posée sans mouvement.
  const monteRef = React.useRef(false);
  React.useEffect(() => { monteRef.current = true; }, []);
  if (!shell) return null;
  const { mode, menu, categorieOuverte, basculerCategorie, badges, getLabelForModule, setPage, etablissement, accountUser, openAccount, openCompte, compteActif, carteAlertes } = shell;
  const salutation = zurichNowMinutes() >= 18 * 60 ? 'Bonsoir' : 'Bonjour';
  const logo = etablissement?.logo_url || null;
  const prenom = accountUser?.prenom || '';
  const toutOuvert = menu.categories.length <= 2;

  const rendreTuile = (item) => {
    const Icone = getModuleIcon(item.id);
    return (
      <button
        key={item.id}
        type="button"
        className="accueil-tuile"
        data-cadre=""
        data-module-id={item.id}
        style={s.tuile}
        onClick={() => setPage(item.id)}
      >
        <span className="accueil-tuile-picto" aria-hidden="true"><Icone size={24} strokeWidth={1.75} /></span>
        <span style={s.libelle}>{getLabelForModule(item.id, item.mobileLabel || item.label)}</span>
        <NavBadge itemId={item.id} badges={badges} style={s.badge} />
      </button>
    );
  };

  return (
    <div style={s.page}>
      <header style={s.entete}>
        <div style={s.logo} aria-hidden="true">
          {logo
            ? <img src={logo} alt="" style={s.logoImg} />
            : <SamperMark size={48} radius={0} title="Jouanet" style={{ width: '100%', height: '100%', display: 'block' }} />}
        </div>
        <div style={s.qui}>
          <h2 style={s.nomEtab} data-no-translate="">{etablissement?.nom || ''}</h2>
          {/* Salutation et prénom dans deux nœuds : le traducteur du DOM
              trouve « Bonjour » au glossaire, le prénom ne part jamais à l'IA. */}
          <p style={s.bonjour}>
            <span>{salutation}</span>
            {prenom && <>{' '}<span data-no-translate="">{prenom}</span></>}
          </p>
        </div>
        {openCompte ? (
          // Espace Compte sur la ligne de « Mon compte » : aucune tuile de
          // plus, rien ne descend sous le pli.
          <div style={{ ...s.ligneCompte, ...(mode === 'telephone' ? { width: '100%' } : null) }}>
            <AccountButton user={accountUser} variant="accueil" onOpen={openAccount} style={s.compteFlexible} />
            <CompteButton variant="accueil" onOpen={openCompte} actif={compteActif} />
          </div>
        ) : (
          <AccountButton
            user={accountUser}
            variant="accueil"
            onOpen={openAccount}
            style={mode === 'telephone' ? { width: '100%' } : undefined}
          />
        )}
      </header>

      {/* Carte d'activation des alertes (AppLayout), tant qu'elle a lieu d'être. */}
      {carteAlertes}

      {menu.tete.length > 0 && (
        <div className="accueil-grille">
          {menu.tete.map(rendreTuile)}
        </div>
      )}

      {/* Les catégories : une seule dépliée à la fois (useCategorieOuverte),
          celle du dernier module ouvert. Deux catégories ou moins : toutes
          dépliées, sous un simple titre. */}
      <div style={s.categories}>
        {menu.categories.map((categorie) => {
          const deplie = toutOuvert || categorieOuverte === categorie.id;
          return (
            <section key={categorie.id} role="group" aria-labelledby={`accueil-cat-${categorie.id}`}>
              {toutOuvert ? (
                <h3 id={`accueil-cat-${categorie.id}`} style={s.rubriqueTitre}>{categorie.label}</h3>
              ) : (
                <button
                  id={`accueil-cat-${categorie.id}`}
                  type="button"
                  className="accueil-categorie"
                  data-cadre=""
                  aria-expanded={deplie}
                  aria-controls={`accueil-cat-liste-${categorie.id}`}
                  style={s.categorie}
                  onClick={() => basculerCategorie(categorie.id)}
                >
                  <span style={s.categorieLibelle}>{categorie.label}</span>
                  <span style={s.categorieNombre} data-no-translate="">{categorie.items.length}</span>
                  {deplie
                    ? <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" style={s.chevron} />
                    : <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" style={s.chevron} />}
                </button>
              )}
              {deplie && (
                <Grille id={`accueil-cat-liste-${categorie.id}`} animer={!toutOuvert && monteRef.current} style={toutOuvert ? undefined : s.grilleDepliee}>
                  {categorie.items.map(rendreTuile)}
                </Grille>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// Grille d'une catégorie dépliée. Le mouvement d'entrée se décide au montage :
// une grille déjà là ne le rejoue pas.
function Grille({ id, animer, style, children }) {
  const [anime] = React.useState(animer);
  return <div id={id} className={anime ? 'accueil-grille mvt-naissance' : 'accueil-grille'} style={style}>{children}</div>;
}

const s = {
  page: { display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 900, margin: '0 auto', width: '100%', minWidth: 0 },
  entete: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '4px 2px 2px' },
  logo: { width: 48, height: 48, borderRadius: 'var(--r-sm)', overflow: 'hidden', flexShrink: 0 },
  logoImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  qui: { flex: '1 1 200px', minWidth: 0 },
  nomEtab: {
    margin: 0, fontFamily: 'var(--font)', fontWeight: 'var(--g2)', fontSize: 22, lineHeight: 1.15, color: 'var(--text)',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  bonjour: { margin: '3px 0 0', fontSize: 15, lineHeight: 1.4, color: 'var(--text2)' },
  ligneCompte: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  compteFlexible: { flex: '1 1 auto', minWidth: 0 },
  rubriqueTitre: { margin: '0 0 8px 2px', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text3)', letterSpacing: 0.2 },
  categories: { display: 'flex', flexDirection: 'column', gap: 12 },
  // Ligne d'une catégorie : une carte blanche comme les tuiles, son nom, le
  // nombre de modules qu'elle range, le chevron.
  categorie: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 56, padding: '0 16px', boxSizing: 'border-box',
    borderRadius: 'var(--r-lg)', background: 'var(--surface)', color: 'var(--text)', border: 'none',
    boxShadow: 'inset 0 0 0 1px var(--rule-soft), var(--sh)', fontFamily: 'var(--font)', textAlign: 'left', cursor: 'pointer',
  },
  categorieLibelle: { flex: 1, minWidth: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)' },
  categorieNombre: { fontFamily: 'var(--font-num)', fontSize: 'var(--t2)', color: 'var(--text3)' },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
  grilleDepliee: { marginTop: 12 },
  tuile: {
    position: 'relative', display: 'flex', alignItems: 'center', gap: 8, minHeight: 72, width: '100%',
    padding: '22px 10px', borderRadius: 'var(--r-lg)', background: 'var(--surface)', color: 'var(--lien)',
    border: 'none', boxShadow: 'inset 0 0 0 1px var(--rule-soft), var(--sh)', fontFamily: 'var(--font)', fontSize: 15, fontWeight: 'var(--g3)', lineHeight: 1.2, textAlign: 'left', cursor: 'pointer',
  },
  libelle: { flex: 1, minWidth: 0 },
  badge: { position: 'absolute', top: 8, right: 8 },
};
