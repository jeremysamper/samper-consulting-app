import React from 'react';
import { ChevronDown, ChevronRight, Pencil } from 'lucide-react';
import { ALLERGENES_LABELS, partitionAllergenes, sortAllergenes } from '../../utils/allergenes.js';
import { nombreDePistes, rangerColonnes } from './colonnesFiches.js';
import './colonnes.css';

// ─── Les fiches en colonnes, comme une carte de restaurant ──────────────────
// Partagé par Cartes & Recettes (plats, sous-recettes, bibliothèque) et par
// Fiches salle (22.12.2026, composition choisie par Jérémy). Ni vignette, ni
// contour, ni filet : le nom en gras ouvre chaque fiche, le blanc les sépare,
// et chaque colonne a son fond. Une fiche est une ligne (LigneFiche) : son nom,
// une précision, puis ses sous-recettes, chacune un lien.
// La répartition vient de colonnesFiches.js ; la feuille est colonnes.css.

// Largeur réelle d'un élément (menu ouvert ou non, volet ouvert ou non). Un
// module gardé monté derrière un autre mesure zéro : il garde sa largeur.
export function useLargeur() {
  const [largeur, setLargeur] = React.useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth));
  const observateur = React.useRef(null);
  const ref = React.useCallback((el) => {
    observateur.current?.disconnect();
    observateur.current = null;
    if (!el) return;
    const mesurer = () => { const l = el.clientWidth; if (l > 0) setLargeur(l); };
    mesurer();
    if (typeof ResizeObserver === 'undefined') return;
    observateur.current = new ResizeObserver(mesurer);
    observateur.current.observe(el);
  }, []);
  return [ref, largeur];
}

// Allergènes d'une fiche en une ligne de texte, dans l'ordre du référentiel,
// tous écrits. Chaque nom dans son nœud : il se traduit par le glossaire.
export function TexteAllergenes({ ids, className = 'cf-detail' }) {
  const { valides, inconnus } = partitionAllergenes(ids);
  const noms = [...sortAllergenes(valides).map((id) => ALLERGENES_LABELS[id]), ...inconnus.map(String)];
  if (!noms.length) return null;
  return (
    <span className={`cf-allergenes ${className}`}>
      {noms.map((n, i) => <React.Fragment key={n}>{i > 0 && ', '}<span>{n}</span></React.Fragment>)}
    </span>
  );
}

// La même ligne dans une fiche ouverte, annoncée par son libellé. Une fiche
// qui ne déclare rien le dit : à la place de la ligne, ou après le libellé
// quand l'appelant donne ses mots (`vide`).
export function LigneAllergenes({ ids, libelle = 'Allergènes :', vide = null, className = '' }) {
  const { valides, inconnus } = partitionAllergenes(ids);
  if (!valides.length && !inconnus.length && !vide) return <p className={className}>Aucun allergène déclaré</p>;
  return (
    <p className={className}>
      <span>{libelle}</span>{' '}
      <strong>{valides.length || inconnus.length ? <TexteAllergenes ids={ids} className="" /> : <span>{vide}</span>}</strong>
    </p>
  );
}

// Hauteur estimée d'une ligne, pour répartir les colonnes (jamais écrite dans
// la page : une estimation un peu fausse déplace un plat, elle ne coupe rien).
export const hauteurLigne = ({ nom, detail = 0, sousRecettes = [] }, piste) => {
  const place = Math.max(120, piste - 72);
  const lignes = (n, l) => Math.max(1, Math.ceil((n * l) / place));
  return 14
    + lignes(String(nom || '').length, 9) * 22
    + (detail ? lignes(detail, 6.4) * 17 : 0)
    + sousRecettes.reduce((s, x) => s + 12 + lignes(String(x || '').length, 7.6) * 18, sousRecettes.length ? 14 : 0);
};
export const longueurAllergenes = (ids) => (ids || []).reduce((s, id) => s + String(ALLERGENES_LABELS[id] || id).length + 2, 0);

// groupes : [[titre, items], …] dans l'ordre voulu ; largeur : celle du
// conteneur ; hauteur(item, largeurPiste) ; children(item) rend un <li>.
// compter écrit le nombre de fiches à côté de chaque titre ; titres à faux les
// retire (une seule catégorie, déjà nommée au-dessus).
export default function ColonnesFiches({ groupes, largeur, hauteur, compter = false, titres = true, crayons = false, children }) {
  const pistes = nombreDePistes(largeur);
  const piste = largeur / pistes;
  const { mode, panneaux } = rangerColonnes(groupes, pistes, (item) => hauteur(item, piste));
  if (!panneaux.length) return null;
  return (
    <div className="cf-colonnes" data-mode={mode} data-crayons={crayons ? '' : undefined}>
      {panneaux.map((p) => (
        <div key={p.groupes[0].titre} className="cf-panneau" style={{ '--cf-k': mode === 'bandeaux' ? pistes : p.pistes }}>
          {p.groupes.map(({ titre, items, colonnes }) => (
            <section key={titre} className="cf-groupe">
              {titres && (
                <h2 className="cf-groupe-titre">
                  <span>{titre}</span>
                  {compter && <span className="cf-groupe-nombre" data-no-translate="">{items.length}</span>}
                </h2>
              )}
              <div className="cf-pistes">
                {colonnes.map((c, i) => <ul key={i} className="cf-liste">{c.map((item) => children(item))}</ul>)}
              </div>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

// Un bandeau sous les colonnes : une liste à part (plats à compléter,
// archivées), repliable quand repliable = { ouvert, onBasculer }.
export function BandeauFiches({ titre, nombre, repliable = null, children }) {
  const contenu = <><span>{titre}</span>{nombre != null && <span className="cf-groupe-nombre" data-no-translate="">{nombre}</span>}</>;
  const Fleche = repliable?.ouvert ? ChevronDown : ChevronRight;
  return (
    <section className="cf-bandeau">
      <h2 className="cf-groupe-titre">
        {repliable
          ? <button type="button" className="cf-replier" aria-expanded={Boolean(repliable.ouvert)} onClick={repliable.onBasculer}><Fleche size={18} strokeWidth={1.75} aria-hidden="true" />{contenu}</button>
          : contenu}
      </h2>
      {(!repliable || repliable.ouvert) && <ul className="cf-liste">{children}</ul>}
    </section>
  );
}

// Une fiche dans une colonne.
//   nom, precisions : le nom, puis ce qui l'accompagne en gris (nœuds)
//   onOuvrir        : touche le nom ; absent, le nom est un texte
//   onApproche      : le doigt se pose, avant le clic (lire la photo d'avance)
//   choisie         : ligne en cours (volet de Fiches salle)
//   sousRecettes    : [{ cle, nom, onOuvrir }]
//   action          : { libelle, onClick, Icone } : un picto au bout de la
//                     ligne, montré au survol, au clavier et par « crayons »
//   selection       : { coche, onBasculer } : une case, toucher coche
export function LigneFiche({ nom, precisions = null, onOuvrir = null, onApproche, choisie = null, sousRecettes = [], action = null, selection = null, refLigne, attenuee = false }) {
  const id = React.useId();
  const Icone = action?.Icone || Pencil;
  const texte = <><span className="cf-nom" id={id}>{nom}</span>{precisions}</>;
  return (
    <li className="cf-fiche" ref={refLigne} data-vignette="" data-attenuee={attenuee ? '' : undefined} data-coche={selection?.coche ? '' : undefined}>
      {selection ? (
        <label className="cf-tete-fiche cf-cochable">
          <input type="checkbox" checked={Boolean(selection.coche)} onChange={selection.onBasculer} aria-labelledby={id} />
          <span>{texte}</span>
        </label>
      ) : onOuvrir ? (
        <button type="button" className="cf-tete-fiche" onClick={onOuvrir} onPointerDown={onApproche} aria-current={choisie == null ? undefined : (choisie ? 'true' : 'false')}>{texte}</button>
      ) : <div className="cf-tete-fiche">{texte}</div>}
      {action && !selection && (
        <button type="button" className="cf-action mini" id={`${id}-a`} aria-label={action.libelle} aria-labelledby={`${id}-a ${id}`} title={action.libelle} onClick={action.onClick}>
          <Icone size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {sousRecettes.length > 0 && !selection && (
        <ul className="cf-sous">
          {sousRecettes.map((s) => <li key={s.cle}><button type="button" className="cf-lien" onClick={s.onOuvrir}>{s.nom}</button></li>)}
        </ul>
      )}
    </li>
  );
}

// La tête de la page : le nom de la carte (pilule déroulante), ce qu'elle
// contient, puis les commandes, sur une seule barre. nomImprime : le nom écrit
// à l'impression, où la pilule ne sort pas.
export function TeteFiches({ choix, sousTitre, nomImprime, children }) {
  return (
    <header className="cf-tete">
      <div className="cf-tete-nom">
        {choix}
        {nomImprime && <p className="cf-imprime">{nomImprime}</p>}
        {sousTitre && <p className="cf-tete-sous">{sousTitre}</p>}
      </div>
      {children}
    </header>
  );
}
