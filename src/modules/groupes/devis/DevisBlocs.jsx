import { useRef, useState } from 'react';
import { ChevronDown, GripVertical, Link2, MoreHorizontal } from 'lucide-react';
import { BoutonActions, Choix, Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { apresDepart, jouer } from '../../../utils/mouvement.js';
import { chf, libelleTaux, normaliserPrix, normaliserQuantite } from '../facturation/calculs.js';
import { sf } from '../facturation/ui.jsx';
import { lignesParSection, plurielSection } from '../typesGroupe.js';
import { FAMILLES, LIENS_QUANTITE, UNITES, libelleFamille } from './referentiel.js';
import { categoriesAuChoix, libelleCategorie } from './catalogue.js';
import { FenetreChoixPlat } from './DevisMenus.jsx';
import * as G from './gestes.js';
import * as M from './menuPersonnalise.js';
import * as V from './variantes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Le tableau du devis : des blocs (titre, catégorie, sous-total), leurs lignes
// éditées en place, et en bas la rangée « Ajouter » (barreAjout, rendue par
// l'écran : AjoutDevis.jsx). Chaque geste
// passe par une fonction pure de gestes.js (onGeste) ; les montants viennent
// du moteur (calcul.lignesCalculees, calcul.blocs), jamais d'un calcul ici.
//
// Une ligne se déplace par sa poignée (Pointer Events, posés au pointerdown,
// touch-action: none, elle ne s'enfonce pas), par les flèches du clavier sur
// la poignée, ou par Monter et Descendre de son « Gérer ».
//
// Dès que le tableau mesure 700 px, une ligne tient sur une rangée (devis.css,
// requête de conteneur) : le détail ne prend sa rangée que s'il est rempli ou
// qu'on l'écrit, le lien de la quantité passe par « Gérer », la TVA montre son
// libellé court dans le champ fermé.
//
// Un bloc menu (lot 3) est la copie d'un menu modèle : une rangée de prix sur
// la grille des lignes (quantité liée, prix par personne ou somme des plats,
// TVA, montant), puis ses plats par rubrique. Chaque plat se retire (il reste
// barré), se rétablit, se remplace ou se déplace dans sa rubrique par son
// « Gérer » ; « Ajouter un plat » est dans la rangée de titre de la rubrique.
//
// Lot 5 : une ligne, un bloc de lignes ou un bloc menu passe en option par
// son « Gérer » ; une option porte la mention « Option » et son état sous sa
// rangée, son montant reste hors du total tant qu'elle n'est pas retenue
// (l'état se change dans le récapitulatif). Le tableau montre la variante
// affichée ; un bloc partagé entre plusieurs variantes le dit, se duplique
// pour la variante affichée ou s'en retire par son « Gérer ».
// ─────────────────────────────────────────────────────────────────────────────

const srOnly = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', borderWidth: 0 };

const champ = { ...sf.petit, minHeight: 36, padding: '6px 8px', fontSize: 'var(--t2)' };
const nombre = { ...sf.nombre, minHeight: 36, padding: '6px 8px', fontSize: 'var(--t2)' };
const s = {
  champ,
  nombre,
  lib: { ...champ, fontWeight: 'var(--g2)' },
  det: { ...champ, minHeight: 32, fontSize: 'var(--t1)', color: 'var(--text2)', borderColor: 'transparent', background: 'transparent', padding: '4px 8px' },
  tva: { ...champ, position: 'relative', display: 'flex', alignItems: 'center', gap: 4, padding: '6px 6px 6px 8px', fontSize: 'var(--t1)', overflow: 'hidden' },
  tvaAChoisir: { borderColor: 'var(--warning-bd)', background: 'var(--warning-bg)', color: 'var(--warning-text)' },
  // Taux d'un forfait : un résumé, pas un champ ; il passe à la ligne
  // plutôt que d'être coupé.
  tvaResume: { display: 'flex', alignItems: 'center', minWidth: 0, fontSize: 'var(--t1)', lineHeight: 1.25, color: 'var(--text2)', overflowWrap: 'anywhere' },
  tvaResumeAChoisir: { color: 'var(--warning-text)' },
  tvaChoix: { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', fontSize: 'var(--t2)' },
  lienPicto: { position: 'absolute', left: 6, top: '50%', marginTop: -7, color: 'var(--text2)', pointerEvents: 'none' },
  montant: { ...sf.chiffre, fontSize: 'var(--t2)', color: 'var(--text)', textAlign: 'right' },
  cercle: {
    width: 40, height: 40, borderWidth: 0, background: 'transparent', color: 'var(--text2)', cursor: 'pointer', display: 'inline-flex',
    alignItems: 'center', justifyContent: 'center', padding: 0, transition: 'scale var(--mvt-1) var(--courbe-ressort)',
  },
  poignee: {
    width: 28, height: 40, borderWidth: 0, borderRadius: 'var(--r-sm)', background: 'transparent', color: 'var(--text3)',
    cursor: 'grab', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, touchAction: 'none',
  },
  sous: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: 'var(--text2)' },
  sousChamp: { ...sf.nombre, minHeight: 32, width: 72, padding: '4px 8px', fontSize: 'var(--t1)' },
  sousChoix: { ...sf.petit, minHeight: 32, width: 72, padding: '4px 6px', fontSize: 'var(--t1)' },
  croix: { ...sf.suppr, width: 32, height: 32, fontSize: 'var(--t2)' },
  titreBloc: {
    ...champ, minHeight: 40, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', borderColor: 'transparent',
    background: 'transparent', padding: '4px 6px', marginLeft: -7, width: '100%', minWidth: 0,
  },
  famille: { flexShrink: 0, whiteSpace: 'nowrap', fontSize: 'var(--t2)', color: 'var(--text2)' },
  totalBloc: { ...sf.chiffre, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  gererBloc: { ...st.secondaire, minHeight: 40, padding: '6px 14px', fontSize: 'var(--t1)' },
  // Intitulés de colonnes alignés sur le texte des champs (marge de 8 px).
  intitule: { ...st.label, paddingLeft: 8 },
  intituleDroite: { ...st.label, textAlign: 'right', paddingRight: 8 },
  // Bloc menu.
  menuLib: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', padding: '0 8px', minWidth: 0 },
  menuUni: { fontSize: 'var(--t1)', color: 'var(--text2)', padding: '0 8px' },
  rubrique: { flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  ajoutPlat: { ...st.secondaire, minHeight: 36, padding: '4px 12px', fontSize: 'var(--t1)', flex: '0 0 auto' },
  plat: { display: 'block', fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  platRetire: { display: 'block', fontSize: 'var(--t2)', color: 'var(--text3)', textDecoration: 'line-through', overflowWrap: 'anywhere' },
  marque: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', overflowWrap: 'anywhere' },
  ajuster: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t1)', color: 'var(--text2)' },
  // Option et bloc partagé (lot 5).
  marqueOption: { flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 'var(--g3)', color: 'var(--info-text)' },
  marquePartage: { flexShrink: 0, whiteSpace: 'nowrap', fontSize: 'var(--t2)', color: 'var(--text2)' },
  horsTotal: { color: 'var(--text3)' },
};

const ORIGINE_MARQUE = { ajout: 'Ajouté au menu', remplacement: 'Remplacement' };
const ETAT_OPTION_TEXTE = {
  proposee: 'Proposée, hors du total tant qu’elle n’est pas retenue',
  retenue: 'Retenue, comptée dans le total',
  refusee: 'Refusée, hors du total',
};

// Mention d'une option sous sa rangée : « Option » et son état.
function MentionOption({ etat, id }) {
  return (
    <span style={s.sous} data-option={id}>
      <span style={s.marqueOption}>Option</span>
      <span>{ETAT_OPTION_TEXTE[etat] || ETAT_OPTION_TEXTE.proposee}</span>
    </span>
  );
}

// Prix venu dans l'autre mode (lot 6, gestes.js : prixEn), en attente de taux.
function MentionPrixEn({ de }) {
  return (
    <span style={s.sous} data-prix-en={de}>
      {de === 'ht'
        ? 'Prix hors TVA. Choisissez le taux pour le convertir.'
        : 'Prix TVA comprise. Choisissez le taux pour le convertir.'}
    </span>
  );
}

const remiseLue = (r) => (r?.type === 'montant' ? 'montant' : 'pct');

export default function DevisBlocs({
  contenu, calcul, codes, contexteTaux, lectureSeule = false, assujetti = true, nes, onGeste, onAjouterLigne,
  onDupliquerLigne, onDupliquerBloc, sources = {}, categories = [], barreAjout = null,
  nbVariantes = () => 1, onDupliquerPourVariante = null, onRetirerDeVariante = null, prixMode = 'ttc',
}) {
  // Prix hors taxes (lot 6) : les prix saisis et les montants du tableau
  // sont HT, l'en-tête des colonnes le dit.
  const ht = prixMode === 'ht';
  const suffixe = ht ? 'HT' : 'TTC';
  const racine = useRef(null);
  const [glisse, setGlisse] = useState(null); // { id, cible: { blocId, avantId } | null }
  const [deplacement, setDeplacement] = useState(null); // id de la ligne à passer dans un autre bloc
  // Plat à remplacer ou rubrique où ajouter : { blocId, mode, platId?, section? }.
  const [choixPlat, setChoixPlat] = useState(null);
  // Lignes dont le détail est ouvert sans être rempli (« Ajouter un détail »).
  const [detailsOuverts, setDetailsOuverts] = useState(() => new Set());
  const parLigne = new Map((calcul?.lignesCalculees || []).map((x) => [x.ligneId, x]));
  const parBloc = new Map((calcul?.blocs || []).map((b) => [b.id, b.total]));
  const blocs = contenu.blocs || [];

  const trouver = (sel) => racine.current?.querySelector(sel);
  const focaliser = (sel, choisir = false) => requestAnimationFrame(() => {
    const el = trouver(sel);
    if (!el) return;
    el.focus();
    if (choisir && el.select) el.select();
  });

  const ouvrirDetail = (id) => {
    setDetailsOuverts((p) => new Set(p).add(id));
    focaliser(`[data-champ-det="${id}"]`);
  };
  const fermerDetailVide = (id, valeur) => {
    if (String(valeur || '').trim()) return;
    setDetailsOuverts((p) => { const n = new Set(p); n.delete(id); return n; });
  };

  const retirerLigne = (id) => {
    const el = trouver(`[data-ligne="${id}"]`);
    const suite = () => onGeste((c) => G.retirerLigne(c, id));
    if (el) apresDepart(el, suite); else suite();
  };
  const retirerBloc = (b) => {
    const partage = nbVariantes(b.id) > 1;
    const question = partage
      ? `Voulez-vous supprimer le bloc « ${b.titre || 'sans titre'} » de toutes les variantes ?`
      : `Voulez-vous supprimer le bloc « ${b.titre || 'sans titre'} » et ses lignes ?`;
    if ((partage || (b.lignes || []).length > 0 || (b.plats || []).length > 0 || (b.composants || []).length > 0) && !window.confirm(question)) return;
    const el = trouver(`[data-bloc="${b.id}"]`);
    const suite = () => onGeste((c) => G.retirerBloc(c, b.id));
    if (el) apresDepart(el, suite); else suite();
  };
  const deplacerAuClavier = (e, id) => {
    const sens = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!sens) return;
    e.preventDefault();
    onGeste((c) => G.deplacerLigne(c, id, sens));
    focaliser(`[data-poignee="${id}"]`);
  };

  // ── Glisser une ligne par sa poignée ──
  const surPoignee = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    let cible = null;
    let dernierY = e.clientY;
    let raf = null;
    const defileur = (() => {
      let n = racine.current?.parentElement;
      while (n && n !== document.body) {
        const oy = getComputedStyle(n).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
        n = n.parentElement;
      }
      return document.scrollingElement;
    })();
    const defiler = () => {
      const r = defileur === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : defileur.getBoundingClientRect();
      if (dernierY < r.top + 48) defileur.scrollTop -= 10;
      else if (dernierY > r.bottom - 48) defileur.scrollTop += 10;
      raf = requestAnimationFrame(defiler);
    };
    raf = requestAnimationFrame(defiler);
    setGlisse({ id, cible: null });
    const bouger = (ev) => {
      if (ev.pointerId !== pointerId) return;
      dernierY = ev.clientY;
      const sous = document.elementFromPoint(ev.clientX, ev.clientY);
      let nouvelle = null;
      const ligne = sous?.closest?.('[data-ligne]');
      const fin = sous?.closest?.('[data-bloc-fin]');
      if (ligne && racine.current?.contains(ligne)) {
        const r = ligne.getBoundingClientRect();
        const blocId = ligne.dataset.blocLigne;
        if (ev.clientY < r.top + r.height / 2) nouvelle = { blocId, avantId: ligne.dataset.ligne };
        else {
          const suivante = ligne.nextElementSibling?.closest?.('[data-ligne]');
          nouvelle = { blocId, avantId: suivante && suivante.dataset.blocLigne === blocId ? suivante.dataset.ligne : null };
        }
      } else if (fin && racine.current?.contains(fin)) {
        nouvelle = { blocId: fin.dataset.blocFin, avantId: null };
      }
      if (nouvelle && nouvelle.avantId === id) nouvelle = null;
      if (JSON.stringify(nouvelle) !== JSON.stringify(cible)) { cible = nouvelle; setGlisse({ id, cible }); }
    };
    const lacher = (ev) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', lacher);
      window.removeEventListener('pointercancel', lacher);
      if (raf) cancelAnimationFrame(raf);
      if (cible && ev.type === 'pointerup') {
        const { blocId, avantId } = cible;
        onGeste((c) => G.deplacerLigneAvant(c, id, blocId, avantId));
        focaliser(`[data-poignee="${id}"]`);
      }
      setGlisse(null);
    };
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', lacher);
    window.addEventListener('pointercancel', lacher);
  };

  // Un bloc menu est toujours une prestation : ni taxe ni débours.
  const optionsTaux = (l, menu = false) => {
    const v = G.valeurTaux(l);
    const enListe = codes.some((c) => `code:${c.code}` === v);
    return (
      <>
        <option value="">TVA à choisir</option>
        {v === 'fige' && <option value="fige">{libelleTaux(l.tvaTaux)}</option>}
        {v.startsWith('code:') && !enListe && <option value={v}>{libelleTaux(l.tvaTaux)}</option>}
        {codes.map((c) => <option key={c.code} value={`code:${c.code}`}>{c.label}</option>)}
        {!menu && <option value="genre:taxe">Taxe, sans TVA</option>}
        {!menu && <option value="genre:debours">Débours, sans TVA</option>}
      </>
    );
  };

  // Champ de TVA d'une ligne ou d'un bloc menu (même id que dans le moteur).
  const champTva = (objet, aChoisir, menu = false) => (
    <span
      data-zone="tva" className="dv-tva" style={aChoisir ? { ...s.tva, ...s.tvaAChoisir } : s.tva}
      data-tva-a-choisir={aChoisir ? '' : undefined}
    >
      <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {G.libelleCourtTaux(objet, contexteTaux)}
      </span>
      <ChevronDown size={12} strokeWidth={2} aria-hidden="true" style={{ flex: '0 0 auto' }} />
      <select
        style={s.tvaChoix} value={G.valeurTaux(objet)} aria-label="Taux de TVA" data-ligne-tva={objet.id}
        onChange={(e) => onGeste((c) => G.choisirTaux(c, objet.id, e.target.value, contexteTaux))}
      >
        {optionsTaux(objet, menu)}
      </select>
    </span>
  );

  // Remise et offert sous une ligne ou sous la rangée de prix d'un menu.
  const sousRemiseOffert = ({ id, remise, offert, calc, poserRemise, basculerOffert }) => (
    <>
      {remise && (
        <div style={s.sous} data-remise={id}>
          <span>Remise</span>
          <input
            style={s.sousChamp} inputMode="decimal" value={remise.valeur ?? ''} aria-label="Valeur de la remise"
            onChange={(e) => poserRemise({ ...remise, valeur: e.target.value })}
          />
          <select
            style={s.sousChoix} value={remiseLue(remise)} aria-label="Type de remise"
            onChange={(e) => poserRemise({ ...remise, type: e.target.value })}
          >
            <option value="pct">%</option>
            <option value="montant">CHF</option>
          </select>
          <span>: moins <span data-no-translate style={sf.chiffre}>{chf(-(calc?.remise || 0))}</span></span>
          <button type="button" style={s.croix} onClick={() => poserRemise(null)} aria-label="Retirer la remise" title="Retirer la remise">×</button>
        </div>
      )}
      {offert && (
        <div style={s.sous}>
          <span>Offert : moins <span data-no-translate style={sf.chiffre}>{chf(-(calc?.offert || 0))}</span></span>
          <button type="button" style={s.croix} onClick={basculerOffert} aria-label="Ne plus offrir" title="Ne plus offrir">×</button>
        </div>
      )}
    </>
  );

  const ligneLecture = (l, calc) => {
    const morceaux = [
      `${String(calc?.quantite ?? l.quantite).replace('.', ',')} x ${chf(calc?.prixUnitaire ?? l.prixUnitaire)}`,
      l.unite ? UNITES.find((u) => u.id === l.unite)?.label : '',
      assujetti && l.genre === 'prestation' ? libelleTaux(calc?.tvaTaux ?? l.tvaTaux) : '',
    ].filter(Boolean);
    return (
      <div key={l.id} className="dv-ligne-lecture" data-ligne-lecture={l.id}>
        <span style={{ flex: '1 1 auto', minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 'var(--t2)', color: 'var(--text)' }}>{l.libelle}</span>
          {l.detail && <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text3)' }}>{l.detail}</span>}
          <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)' }}>
            <span data-no-translate>{morceaux[0]}</span>{morceaux.slice(1).map((m) => `, ${m}`).join('')}
            {l.genre === 'taxe' ? ', taxe' : l.genre === 'debours' ? ', débours' : ''}
          </span>
          {calc?.remise ? <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)' }}>Remise : moins <span data-no-translate>{chf(-calc.remise)}</span></span> : null}
          {calc?.offert ? <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)' }}>Offert : moins <span data-no-translate>{chf(-calc.offert)}</span></span> : null}
          {calc?.option ? <MentionOption etat={calc.option} id={l.id} /> : null}
        </span>
        <span style={calc && !calc.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{calc ? chf(calc.net) : ''}</span>
      </div>
    );
  };

  const ligneEditable = (l, bloc, bi, li) => {
    const calc = parLigne.get(l.id);
    const liee = Boolean(l.quantiteLien);
    const qte = liee ? G.quantiteEffective(contenu, l) : l.quantite;
    const valTaux = G.valeurTaux(l);
    const aChoisir = valTaux === '' && !G.ligneVide(l);
    const lien = LIENS_QUANTITE.find((x) => x.id === l.quantiteLien) || null;
    const detailOuvert = Boolean(String(l.detail || '').trim()) || detailsOuverts.has(l.id);
    const premier = bi === 0 && li === 0;
    const dernier = bi === blocs.length - 1 && li === bloc.lignes.length - 1;
    const classes = ['dv-ligne', nes?.has(l.id) ? 'mvt-naissance' : '', glisse?.id === l.id ? 'est-souleve' : '',
      glisse?.cible?.avantId === l.id ? 'est-cible' : ''].filter(Boolean).join(' ');
    const autres = blocs.filter((b) => b.id !== bloc.id && b.type === 'lignes');
    return (
      <div key={l.id} className={classes} data-ligne={l.id} data-bloc-ligne={bloc.id} data-detail={detailOuvert ? 'ouvert' : 'ferme'}>
        <button
          type="button" data-zone="poi" data-poignee={l.id} style={s.poignee}
          aria-labelledby={`dv-dep-${l.id} dv-lib-${l.id}`} title="Glisser pour déplacer, ou flèches haut et bas"
          onPointerDown={(e) => surPoignee(e, l.id)} onKeyDown={(e) => deplacerAuClavier(e, l.id)}
        >
          <GripVertical size={18} strokeWidth={1.8} aria-hidden="true" />
          <span id={`dv-dep-${l.id}`} style={srOnly}>Déplacer</span>
        </button>
        <input
          data-zone="lib" style={s.lib} value={l.libelle} placeholder="Désignation" aria-label="Désignation" id={`dv-lib-${l.id}`}
          data-champ-lib={l.id} onChange={(e) => onGeste((c) => G.majLigne(c, l.id, { libelle: e.target.value }))}
        />
        <input
          data-zone="det" className="dv-det" style={s.det} value={l.detail || ''} placeholder="Détail, facultatif" aria-label="Détail"
          data-champ-det={l.id} onChange={(e) => onGeste((c) => G.majLigne(c, l.id, { detail: e.target.value }))}
          onBlur={(e) => fermerDetailVide(l.id, e.target.value)}
        />
        <span data-zone="qte" style={{ position: 'relative', display: 'block', minWidth: 0 }}>
          {lien && <Link2 size={14} strokeWidth={2} aria-hidden="true" style={s.lienPicto} />}
          <input
            style={{ ...s.nombre, width: '100%', paddingLeft: lien ? 22 : 8, ...(lien ? { background: 'var(--piste)' } : null) }}
            inputMode="decimal" value={qte} data-qte={l.id}
            aria-label={lien ? lien.nom : 'Quantité'} title={lien ? lien.nom : undefined}
            onChange={(e) => {
              onGeste((c) => G.saisirQuantite(c, l.id, e.target.value));
              if (lien) jouer(e.target, 'battement');
            }}
            onBlur={(e) => { if (!liee) onGeste((c) => G.majLigne(c, l.id, { quantite: normaliserQuantite(e.target.value) })); }}
          />
        </span>
        <select
          data-zone="uni" style={{ ...s.champ, fontSize: 'var(--t1)' }} value={l.unite || ''} aria-label="Unité"
          onChange={(e) => onGeste((c) => G.majLigne(c, l.id, { unite: e.target.value || null }))}
        >
          <option value="">Unité</option>
          {UNITES.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
        <input
          data-zone="prix" style={s.nombre} inputMode="decimal" value={l.prixUnitaire} aria-label={`Prix unitaire ${suffixe}`}
          onChange={(e) => onGeste((c) => G.majLigne(c, l.id, { prixUnitaire: e.target.value }))}
          onBlur={(e) => onGeste((c) => G.majLigne(c, l.id, { prixUnitaire: normaliserPrix(e.target.value) }))}
        />
        {champTva(l, aChoisir)}
        <span data-zone="mont" style={calc && !calc.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{calc ? chf(calc.brut) : ''}</span>
        <span data-zone="gerer">
          <BoutonActions
            id={`dv-gerer-${l.id}`} label={<MoreHorizontal size={18} strokeWidth={1.8} aria-hidden="true" />}
            ariaLabel="Gérer la ligne" style={s.cercle} titre={l.libelle || 'Ligne sans désignation'}
            sections={[
              { items: [
                { titre: 'Dupliquer', onClick: () => onDupliquerLigne(l.id) },
                l.option
                  ? { titre: 'Retirer des options', detail: 'Comptée de nouveau dans le total', onClick: () => onGeste((c) => V.retirerOption(c, l.id)) }
                  : { titre: 'Passer en option', detail: 'Proposée au client, hors du total', onClick: () => onGeste((c) => V.passerEnOption(c, l.id)) },
                !premier ? { titre: 'Monter', onClick: () => onGeste((c) => G.deplacerLigne(c, l.id, -1)) } : null,
                !dernier ? { titre: 'Descendre', onClick: () => onGeste((c) => G.deplacerLigne(c, l.id, 1)) } : null,
                l.remise
                  ? { titre: 'Retirer la remise', onClick: () => onGeste((c) => G.poserRemise(c, l.id, null)) }
                  : { titre: 'Poser une remise', detail: 'En pourcentage ou en montant, sous la ligne', onClick: () => { onGeste((c) => G.poserRemise(c, l.id, { type: 'pct', valeur: '' })); focaliser(`[data-remise="${l.id}"] input`); } },
                l.offert
                  ? { titre: 'Ne plus offrir', onClick: () => onGeste((c) => G.basculerOffert(c, l.id)) }
                  : { titre: 'Offrir', detail: 'La ligne reste sur le devis et ne compte pas dans le total', onClick: () => onGeste((c) => G.basculerOffert(c, l.id)) },
                !detailOuvert ? { titre: 'Ajouter un détail', onClick: () => ouvrirDetail(l.id) } : null,
                autres.length ? { titre: 'Passer dans un autre bloc', onClick: () => setDeplacement(l.id) } : null,
              ] },
              { titre: 'Lier la quantité à', items: [
                { titre: 'Aucun lien', detail: 'Vous pouvez saisir la quantité à la main.', actif: !lien, onClick: () => onGeste((c) => G.lierQuantite(c, l.id, null)) },
                ...LIENS_QUANTITE.map((x) => {
                  const v = G.valeurConvives(contenu.convives, x.id);
                  return {
                    titre: x.label, actif: l.quantiteLien === x.id, detail: v !== null ? String(v) : undefined,
                    onClick: () => onGeste((c) => G.lierQuantite(c, l.id, x.id)),
                  };
                }),
              ] },
              { items: [{ titre: 'Supprimer la ligne', danger: true, onClick: () => retirerLigne(l.id) }] },
            ]}
          />
        </span>
        {(l.remise || l.offert || l.option || l.prixEn) && (
          <div data-zone="sous" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {l.prixEn && <MentionPrixEn de={l.prixEn} />}
            {sousRemiseOffert({
              id: l.id, remise: l.remise, offert: l.offert, calc,
              poserRemise: (r) => onGeste((c) => G.poserRemise(c, l.id, r)),
              basculerOffert: () => onGeste((c) => G.basculerOffert(c, l.id)),
            })}
            {l.option && <MentionOption etat={calc?.option || 'proposee'} id={l.id} />}
          </div>
        )}
      </div>
    );
  };

  // ── Bloc menu ──
  const quantiteMenu = (b) => {
    const q = b.quantite && typeof b.quantite === 'object' ? b.quantite : { lien: null, valeur: b.quantite };
    const lien = LIENS_QUANTITE.find((x) => x.id === q.lien) || null;
    return { lien, valeur: lien ? (G.valeurConvives(contenu.convives, q.lien) ?? q.valeur) : q.valeur };
  };
  const ajusterPrix = (b) => focaliser(`[data-prix-menu="${b.id}"]`, true);

  // Un plat choisi dans la fenêtre : ajouté au pied de sa rubrique, ou à la
  // place du plat visé. Remplacer un plat ajouté ou un remplacement, c'est
  // reprendre ce geste (le plat du modèle reste le seul barré).
  const surChoixPlat = (choisi, section) => {
    const ch = choixPlat;
    setChoixPlat(null);
    if (!ch) return;
    let r;
    if (ch.mode === 'ajouter') r = M.ajouterPlat(contenu, ch.blocId, section, choisi);
    else {
      const t = M.trouverPlat(contenu, ch.blocId, ch.platId);
      if (!t) return;
      if (t.plat.origine === 'ajout') r = M.ajouterPlat(M.supprimerPlat(contenu, ch.blocId, ch.platId), ch.blocId, t.plat.section, choisi);
      else if (t.plat.origine === 'remplacement') r = M.remplacerPlat(M.supprimerPlat(contenu, ch.blocId, ch.platId), ch.blocId, t.plat.remplace, choisi);
      else r = M.remplacerPlat(contenu, ch.blocId, ch.platId, choisi);
    }
    if (!r?.id) return;
    nes?.add(r.id);
    onGeste(() => r.contenu);
  };
  const supprimerPlat = (b, p) => {
    const el = trouver(`[data-plat="${p.id}"]`);
    const suite = () => onGeste((c) => M.supprimerPlat(c, b.id, p.id));
    if (el) apresDepart(el, suite); else suite();
  };

  const platEditable = (b, p, i, n, detaille) => {
    const origine = p.origine || 'modele';
    const remplace = origine === 'remplacement' ? (b.plats || []).find((x) => x.id === p.remplace) : null;
    const remplacant = p.retire ? (b.plats || []).find((x) => x.origine === 'remplacement' && x.remplace === p.id && !x.retire) : null;
    const marque = p.retire
      ? (remplacant ? `Retiré, remplacé par « ${remplacant.libelle} »` : 'Retiré du menu')
      : remplace ? `À la place de « ${remplace.libelle} »` : ORIGINE_MARQUE[origine] || '';
    const classes = ['dv-plat', nes?.has(p.id) ? 'mvt-naissance' : ''].filter(Boolean).join(' ');
    const items = p.retire
      ? [remplacant
        ? { titre: 'Annuler le remplacement', detail: `« ${remplacant.libelle} » part, ce plat revient`, onClick: () => supprimerPlat(b, remplacant) }
        : { titre: 'Rétablir', detail: 'Le plat revient dans le menu', onClick: () => onGeste((c) => M.retablirPlat(c, b.id, p.id)) }]
      : [
        { titre: 'Remplacer', detail: 'Par un plat d’un autre menu ou une fiche', onClick: () => setChoixPlat({ blocId: b.id, mode: 'remplacer', platId: p.id }) },
        origine === 'modele' ? { titre: 'Retirer du menu', detail: 'Le plat reste barré sur le devis', onClick: () => onGeste((c) => M.retirerPlat(c, b.id, p.id)) } : null,
        i > 0 ? { titre: 'Monter', onClick: () => onGeste((c) => M.deplacerPlat(c, b.id, p.id, -1)) } : null,
        i < n - 1 ? { titre: 'Descendre', onClick: () => onGeste((c) => M.deplacerPlat(c, b.id, p.id, 1)) } : null,
      ];
    const fin = !p.retire && origine === 'ajout' ? [{ titre: 'Supprimer le plat', danger: true, onClick: () => supprimerPlat(b, p) }]
      : !p.retire && origine === 'remplacement' ? [{ titre: 'Annuler le remplacement', detail: remplace ? `« ${remplace.libelle} » revient` : undefined, onClick: () => supprimerPlat(b, p) }]
        : [];
    return (
      <div key={p.id} className={classes} data-plat={p.id} data-retire={p.retire ? '' : undefined}>
        <span data-zone="lib">
          <span style={p.retire ? s.platRetire : s.plat}>{p.libelle}</span>
          {marque && <span style={s.marque}>{marque}</span>}
        </span>
        {detaille && !p.retire ? (
          <input
            data-zone="prix" style={{ ...s.nombre, width: '100%' }} inputMode="decimal" value={p.prix ?? ''} placeholder="0.00"
            aria-label={`Prix par personne, ${p.libelle}`}
            onChange={(e) => onGeste((c) => M.prixPlat(c, b.id, p.id, e.target.value))}
            onBlur={(e) => onGeste((c) => M.prixPlat(c, b.id, p.id, e.target.value === '' ? null : normaliserPrix(e.target.value)))}
          />
        ) : <span data-zone="prix" />}
        <span data-zone="gerer">
          <BoutonActions
            id={`dv-plat-${p.id}`} label={<MoreHorizontal size={18} strokeWidth={1.8} aria-hidden="true" />}
            ariaLabel="Gérer le plat" style={s.cercle} titre={p.libelle}
            sections={[{ items }, { items: fin }]}
          />
        </span>
      </div>
    );
  };

  const blocMenuEditable = (b) => {
    const calc = parLigne.get(b.id);
    const { lien, valeur } = quantiteMenu(b);
    const detaille = b.prix?.mode === 'detaille';
    const aChoisir = G.valeurTaux(b) === '';
    const aAjuster = M.prixAAjuster(b);
    const rubriques = lignesParSection(b.plats);
    return (
      <>
        <div className="dv-ligne dv-menu-prix" data-menu-prix={b.id} data-detail="ferme">
          <span data-zone="poi" />
          <span data-zone="lib" style={s.menuLib}>{detaille ? 'Somme des plats, par personne' : 'Prix du menu par personne'}</span>
          <span data-zone="qte" style={{ position: 'relative', display: 'block', minWidth: 0 }}>
            {lien && <Link2 size={14} strokeWidth={2} aria-hidden="true" style={s.lienPicto} />}
            <input
              style={{ ...s.nombre, width: '100%', paddingLeft: lien ? 22 : 8, ...(lien ? { background: 'var(--piste)' } : null) }}
              inputMode="decimal" value={valeur ?? ''} aria-label={lien ? lien.nom : 'Quantité'} title={lien ? lien.nom : undefined}
              onChange={(e) => {
                onGeste((c) => M.majBlocMenu(c, b.id, { quantite: { lien: null, valeur: e.target.value } }));
                if (lien) jouer(e.target, 'battement');
              }}
              onBlur={(e) => { if (!lien) onGeste((c) => M.majBlocMenu(c, b.id, { quantite: { lien: null, valeur: normaliserQuantite(e.target.value) } })); }}
            />
          </span>
          <span data-zone="uni" style={s.menuUni}>personne</span>
          {detaille ? (
            <span data-zone="prix" style={{ ...s.montant, padding: '0 8px' }} data-no-translate>{calc ? chf(calc.prixUnitaire) : ''}</span>
          ) : (
            <input
              data-zone="prix" style={s.nombre} inputMode="decimal" value={b.prix?.parPersonne ?? ''} aria-label={`Prix du menu par personne ${suffixe}`}
              data-prix-menu={b.id}
              onChange={(e) => onGeste((c) => M.poserPrixMenu(c, b.id, e.target.value))}
              onBlur={(e) => onGeste((c) => M.poserPrixMenu(c, b.id, normaliserPrix(e.target.value)))}
            />
          )}
          {champTva(b, aChoisir, true)}
          <span data-zone="mont" style={calc && !calc.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{calc ? chf(calc.brut) : ''}</span>
          <span data-zone="gerer" />
          {(aAjuster || b.remise || b.offert || b.option || b.prixEn) && (
            <div data-zone="sous" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {b.prixEn && <MentionPrixEn de={b.prixEn} />}
              {aAjuster && (
                <div style={s.ajuster} data-ajuster={b.id}>
                  <span style={{ flex: '1 1 0', minWidth: 0 }}>Un plat est retiré : le prix par personne n’a pas changé.</span>
                  <button type="button" style={s.ajoutPlat} onClick={() => ajusterPrix(b)}>Ajuster le prix</button>
                </div>
              )}
              {sousRemiseOffert({
                id: b.id, remise: b.remise, offert: b.offert, calc,
                poserRemise: (r) => onGeste((c) => M.majBlocMenu(c, b.id, { remise: r || null })),
                basculerOffert: () => onGeste((c) => M.majBlocMenu(c, b.id, { offert: !b.offert })),
              })}
              {b.option && <MentionOption etat={calc?.option || 'proposee'} id={b.id} />}
            </div>
          )}
        </div>
        {rubriques.map((r) => (
          <div key={r.id} className="dv-rubrique" data-rubrique={r.id}>
            <div className="dv-rubrique-tete">
              <span style={s.rubrique}>{plurielSection(r.id)}</span>
              <button type="button" style={s.ajoutPlat} onClick={() => setChoixPlat({ blocId: b.id, mode: 'ajouter', section: r.id })}>Ajouter un plat</button>
            </div>
            {r.lignes.map((p, i) => platEditable(b, p, i, r.lignes.length, detaille))}
          </div>
        ))}
        {!rubriques.length && (
          <div className="dv-rubrique-tete">
            <span style={s.rubrique}>Ce menu n’a aucun plat.</span>
            <button type="button" style={s.ajoutPlat} onClick={() => setChoixPlat({ blocId: b.id, mode: 'ajouter', section: 'plat' })}>Ajouter un plat</button>
          </div>
        )}
      </>
    );
  };

  const blocMenuLecture = (b) => {
    const calc = parLigne.get(b.id);
    const { valeur } = quantiteMenu(b);
    const ligne = {
      id: b.id, genre: 'prestation', unite: 'personne', tvaTaux: b.tvaTaux, quantite: valeur,
      prixUnitaire: b.prix?.parPersonne, libelle: b.prix?.mode === 'detaille' ? 'Somme des plats, par personne' : 'Prix du menu par personne',
    };
    return (
      <>
        {ligneLecture(ligne, calc)}
        {lignesParSection(b.plats).map((r) => (
          <div key={r.id} className="dv-rubrique" data-rubrique={r.id}>
            <div className="dv-rubrique-tete"><span style={s.rubrique}>{plurielSection(r.id)}</span></div>
            {r.lignes.map((p) => {
              const remplace = p.origine === 'remplacement' ? (b.plats || []).find((x) => x.id === p.remplace) : null;
              const remplacant = p.retire ? (b.plats || []).find((x) => x.origine === 'remplacement' && x.remplace === p.id && !x.retire) : null;
              const marque = p.retire
                ? (remplacant ? `Retiré, remplacé par « ${remplacant.libelle} »` : 'Retiré du menu')
                : remplace ? `À la place de « ${remplace.libelle} »` : ORIGINE_MARQUE[p.origine] || '';
              return (
                <div key={p.id} className="dv-plat dv-plat-lecture" data-plat={p.id} data-retire={p.retire ? '' : undefined}>
                  <span data-zone="lib">
                    <span style={p.retire ? s.platRetire : s.plat}>{p.libelle}</span>
                    {marque && <span style={s.marque}>{marque}</span>}
                  </span>
                  {b.prix?.mode === 'detaille' && !p.retire
                    ? <span data-zone="prix" style={s.montant} data-no-translate>{chf(p.prix)}</span>
                    : <span data-zone="prix" />}
                </div>
              );
            })}
          </div>
        ))}
      </>
    );
  };

  const gererMenu = (b, bi) => {
    const { lien } = quantiteMenu(b);
    const detaille = b.prix?.mode === 'detaille';
    return [
      { items: [
        { titre: 'Renommer', onClick: () => focaliser(`[data-titre-bloc="${b.id}"]`, true) },
        { titre: 'Ajouter un plat', detail: 'Dans la rubrique de votre choix', onClick: () => setChoixPlat({ blocId: b.id, mode: 'ajouter', section: lignesParSection(b.plats)[0]?.id || 'plat' }) },
        bi > 0 ? { titre: 'Monter le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, -1)) } : null,
        bi < blocs.length - 1 ? { titre: 'Descendre le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, 1)) } : null,
        { titre: 'Dupliquer le bloc', onClick: () => onDupliquerBloc(b.id) },
      ] },
      ...sectionsOptionVariantes(b),
      { titre: 'Prix', items: [
        { titre: 'Prix global par personne', actif: !detaille, onClick: () => onGeste((c) => M.changerModePrix(c, b.id, 'global')) },
        { titre: 'Prix détaillé par plat', detail: 'Le prix par personne est la somme des plats gardés', actif: detaille, onClick: () => onGeste((c) => M.changerModePrix(c, b.id, 'detaille')) },
        b.remise
          ? { titre: 'Retirer la remise', onClick: () => onGeste((c) => M.majBlocMenu(c, b.id, { remise: null })) }
          : { titre: 'Poser une remise', detail: 'En pourcentage ou en montant, sous le prix', onClick: () => { onGeste((c) => M.majBlocMenu(c, b.id, { remise: { type: 'pct', valeur: '' } })); focaliser(`[data-remise="${b.id}"] input`); } },
        b.offert
          ? { titre: 'Ne plus offrir', onClick: () => onGeste((c) => M.majBlocMenu(c, b.id, { offert: false })) }
          : { titre: 'Offrir', detail: 'Le menu reste sur le devis et ne compte pas dans le total', onClick: () => onGeste((c) => M.majBlocMenu(c, b.id, { offert: true })) },
      ] },
      { titre: 'Lier la quantité à', items: [
        { titre: 'Aucun lien', detail: 'Vous pouvez saisir la quantité à la main.', actif: !lien, onClick: () => onGeste((c) => M.lierQuantiteMenu(c, b.id, null)) },
        ...LIENS_QUANTITE.map((x) => {
          const v = G.valeurConvives(contenu.convives, x.id);
          return {
            titre: x.label, actif: lien?.id === x.id, detail: v !== null ? String(v) : undefined,
            onClick: () => onGeste((c) => M.lierQuantiteMenu(c, b.id, x.id)),
          };
        }),
      ] },
      sectionCategorie(b),
      { items: [{ titre: 'Supprimer le bloc', danger: true, onClick: () => retirerBloc(b) }] },
    ];
  };

  // Option et variantes d'un bloc (lot 5), dans son « Gérer ».
  const sectionsOptionVariantes = (b) => {
    const menu = b.type === 'menu';
    const forfait = b.type === 'forfait';
    const option = { items: [
      !V.blocEnOption(b) ? {
        titre: 'Passer en option',
        detail: menu ? 'Vous pouvez proposer cette option au client sans l’inclure dans le total.'
          : forfait ? 'Vous pouvez proposer cette option au client sans l’inclure dans le total.'
            : 'Chaque ligne proposée au client, hors du total',
        onClick: () => onGeste((c) => V.passerBlocEnOption(c, b.id)),
      } : null,
      V.blocAUneOption(b) ? {
        titre: 'Retirer des options',
        detail: menu ? 'Le menu compte de nouveau dans le total' : forfait ? 'Le forfait compte de nouveau dans le total' : 'Ses lignes comptent de nouveau dans le total',
        onClick: () => onGeste((c) => V.retirerOptionsDuBloc(c, b.id)),
      } : null,
    ] };
    if (nbVariantes(b.id) < 2 || !onDupliquerPourVariante || !onRetirerDeVariante) return [option];
    return [option, { titre: 'Variantes', items: [
      { titre: 'Dupliquer pour cette variante', detail: 'Copie pour la variante affichée seulement', onClick: () => onDupliquerPourVariante(b.id) },
      { titre: 'Retirer de cette variante', detail: 'Le bloc reste dans les autres variantes', onClick: () => onRetirerDeVariante(b.id) },
    ] }];
  };

  // Catégorie d'un bloc (lot 4b) : celles de l'établissement ; sans
  // catégorie, les familles d'avant. Les lignes du bloc en héritent.
  const sectionCategorie = (b) => {
    const choix = categoriesAuChoix(categories, b.categorieId);
    if (!choix.length) {
      return { titre: 'Famille', items: FAMILLES.map((f) => ({
        titre: f.label, actif: f.id === b.categorieId,
        onClick: () => onGeste((c) => G.changerFamille(c, b.id, f.id)),
      })) };
    }
    return { titre: 'Catégorie', items: choix.map((cat) => ({
      // La famille ne se redit pas quand le nom de la catégorie la porte déjà.
      titre: cat.nom, detail: cat.actif ? (cat.nom.startsWith(libelleFamille(cat.famille)) ? null : libelleFamille(cat.famille)) : 'Désactivée', actif: cat.id === b.categorieId,
      onClick: () => onGeste((c) => G.changerFamille(c, b.id, cat.id)),
    })) };
  };

  // ── Forfait mixte (lot 6, D9) ──
  // Une rangée de prix sur la grille des lignes (prix par personne ou global,
  // quantité liée), puis ses composants : désignation, part en CHF ou en
  // pourcentage, taux de TVA, montant réparti par le moteur. Le pied dit ce
  // qui reste à répartir et porte « Ajouter un composant ».
  const quantiteForfait = (b) => {
    const q = b.quantite && typeof b.quantite === 'object' ? b.quantite : { lien: null, valeur: b.quantite };
    const lien = LIENS_QUANTITE.find((x) => x.id === q.lien) || null;
    return { lien, valeur: lien ? (G.valeurConvives(contenu.convives, q.lien) ?? q.valeur) : q.valeur };
  };
  const composantsDuForfait = (b) => (Array.isArray(b.composants) ? b.composants : []);
  const calcComposant = (b, c) => parLigne.get(`${b.id}-${c.id}`);
  // Montant du forfait : la somme de ses composants calculés, sinon le prix
  // fois la quantité (forfait incomplet, compté « à choisir »).
  const montantForfait = (b) => {
    const calcs = composantsDuForfait(b).map((c) => calcComposant(b, c)).filter(Boolean);
    if (calcs.length) return { brut: calcs.reduce((x, c) => x + Number(c.brut || 0), 0), compte: calcs[0].compte };
    const p = parLigne.get(b.id);
    return p ? { brut: p.brut, compte: p.compte } : null;
  };
  const tauxForfait = (b) => {
    const pleins = composantsDuForfait(b).filter((c) => !G.composantVide(c));
    if (!pleins.length) return { texte: 'Par composant', aChoisir: false };
    if (pleins.some((c) => G.valeurTaux(c) === '')) return { texte: 'À choisir', aChoisir: true };
    const libelles = [...new Set(pleins.map((c) => G.libelleCourtTaux(c, contexteTaux)))];
    return { texte: libelles.length > 1 ? 'Mixte' : libelles[0], aChoisir: false };
  };
  const ajouterComposant = (b) => {
    const id = G.nouveauComposant().id;
    nes?.add(id);
    onGeste((c) => G.ajouterComposant(c, b.id, { id }).contenu);
    focaliser(`[data-composant-lib="${id}"]`);
  };
  const retirerComposant = (b, c) => {
    const el = trouver(`[data-composant="${c.id}"]`);
    const suite = () => onGeste((x) => G.retirerComposant(x, b.id, c.id));
    if (el) apresDepart(el, suite); else suite();
  };

  const champTvaComposant = (b, c) => {
    const aChoisir = G.valeurTaux(c) === '' && !G.composantVide(c);
    return (
      <span
        data-zone="tva" className="dv-tva" style={aChoisir ? { ...s.tva, ...s.tvaAChoisir } : s.tva}
        data-tva-a-choisir={aChoisir ? '' : undefined}
      >
        <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {G.libelleCourtTaux(c, contexteTaux)}
        </span>
        <ChevronDown size={12} strokeWidth={2} aria-hidden="true" style={{ flex: '0 0 auto' }} />
        <select
          style={s.tvaChoix} value={G.valeurTaux(c)} aria-label="Taux de TVA du composant"
          onChange={(e) => onGeste((x) => G.choisirTauxComposant(x, b.id, c.id, e.target.value, contexteTaux))}
        >
          {optionsTaux(c, true)}
        </select>
      </span>
    );
  };

  const piedForfait = (b) => {
    const pleins = composantsDuForfait(b).filter((c) => !G.composantVide(c));
    const reste = G.resteForfait(b, contenu.convives);
    const global = b.prix?.mode === 'global';
    let texte;
    let alerte = true;
    if (!pleins.length) texte = <>Vous n’avez pas encore de composant. Ajoutez-en un pour chaque taux de TVA.</>;
    else if (reste === null) texte = <>Nous n’avons pas pu lire cette part.</>;
    else if (reste === 0) { texte = <>Les parts égalent le prix du forfait.</>; alerte = false; }
    else if (reste > 0) texte = <>Reste à répartir : <span data-no-translate>CHF {chf(reste)}</span> {global ? 'sur le prix' : 'par personne'}.</>;
    else texte = <>Les parts dépassent le prix de <span data-no-translate>CHF {chf(-reste)}</span>.</>;
    return (
      <div className="dv-forfait-pied" data-forfait-reste={b.id} data-juste={alerte ? undefined : ''}>
        <span style={{ ...s.rubrique, color: alerte ? 'var(--warning-text)' : 'var(--text2)' }}>{texte}</span>
        <button type="button" style={s.ajoutPlat} onClick={() => ajouterComposant(b)}>Ajouter un composant</button>
      </div>
    );
  };

  const composantEditable = (b, c) => {
    const calc = calcComposant(b, c);
    const pct = c.part?.type === 'pct';
    return (
      <div key={c.id} className={`dv-composant${nes?.has(c.id) ? ' mvt-naissance' : ''}`} data-composant={c.id}>
        <input
          data-zone="lib" style={s.lib} value={c.libelle || ''} placeholder="Composant, par exemple repas" aria-label="Composant"
          data-composant-lib={c.id} onChange={(e) => onGeste((x) => G.majComposant(x, b.id, c.id, { libelle: e.target.value }))}
        />
        <select
          data-zone="type" style={{ ...s.champ, fontSize: 'var(--t1)' }} value={pct ? 'pct' : 'montant'} aria-label="Part en CHF ou en pourcentage"
          onChange={(e) => onGeste((x) => G.majComposant(x, b.id, c.id, { part: { type: e.target.value, valeur: c.part?.valeur ?? null } }))}
        >
          <option value="montant">CHF</option>
          <option value="pct">%</option>
        </select>
        <input
          data-zone="part" style={s.nombre} inputMode="decimal" value={c.part?.valeur ?? ''} placeholder="0"
          aria-label={pct ? 'Part en pourcentage du prix' : `Part en CHF ${suffixe}`} data-composant-part={c.id}
          onChange={(e) => onGeste((x) => G.majComposant(x, b.id, c.id, { part: { type: pct ? 'pct' : 'montant', valeur: e.target.value } }))}
        />
        {champTvaComposant(b, c)}
        <span data-zone="mont" style={calc && !calc.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{calc ? chf(calc.brut) : ''}</span>
        <span data-zone="gerer">
          <button type="button" style={s.croix} onClick={() => retirerComposant(b, c)} aria-label="Retirer le composant" title="Retirer le composant">×</button>
        </span>
      </div>
    );
  };

  const blocForfaitEditable = (b) => {
    const { lien, valeur } = quantiteForfait(b);
    const global = b.prix?.mode === 'global';
    const montant = montantForfait(b);
    const taux = tauxForfait(b);
    return (
      <>
        <div className="dv-ligne dv-menu-prix" data-forfait-prix={b.id} data-detail="ferme">
          <span data-zone="poi" />
          <span data-zone="lib" style={s.menuLib}>{global ? 'Prix global du forfait' : 'Prix du forfait par personne'}</span>
          {global ? <span data-zone="qte" style={{ ...s.menuUni, textAlign: 'right' }} data-no-translate>1</span> : (
            <span data-zone="qte" style={{ position: 'relative', display: 'block', minWidth: 0 }}>
              {lien && <Link2 size={14} strokeWidth={2} aria-hidden="true" style={s.lienPicto} />}
              <input
                style={{ ...s.nombre, width: '100%', paddingLeft: lien ? 22 : 8, ...(lien ? { background: 'var(--piste)' } : null) }}
                inputMode="decimal" value={valeur ?? ''} aria-label={lien ? lien.nom : 'Quantité'} title={lien ? lien.nom : undefined}
                onChange={(e) => {
                  onGeste((c) => G.majForfait(c, b.id, { quantite: { lien: null, valeur: e.target.value } }));
                  if (lien) jouer(e.target, 'battement');
                }}
                onBlur={(e) => { if (!lien) onGeste((c) => G.majForfait(c, b.id, { quantite: { lien: null, valeur: normaliserQuantite(e.target.value) } })); }}
              />
            </span>
          )}
          <span data-zone="uni" style={s.menuUni}>{global ? 'forfait' : 'personne'}</span>
          <input
            data-zone="prix" style={s.nombre} inputMode="decimal" value={b.prix?.montant ?? ''} placeholder="0.00"
            aria-label={global ? `Prix global du forfait ${suffixe}` : `Prix du forfait par personne ${suffixe}`} data-prix-forfait={b.id}
            onChange={(e) => onGeste((c) => G.majForfait(c, b.id, { prix: { ...(b.prix || {}), montant: e.target.value } }))}
            onBlur={(e) => onGeste((c) => G.majForfait(c, b.id, { prix: { ...(b.prix || {}), montant: e.target.value === '' ? null : normaliserPrix(e.target.value) } }))}
          />
          <span data-zone="tva" style={taux.aChoisir ? { ...s.tvaResume, ...s.tvaResumeAChoisir } : s.tvaResume}>{taux.texte}</span>
          <span data-zone="mont" style={montant && !montant.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{montant ? chf(montant.brut) : ''}</span>
          <span data-zone="gerer" />
          {(b.option || b.prixEn) && (
            <div data-zone="sous" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {b.prixEn && (
                <span style={s.sous}>
                  {b.prixEn === 'ht' ? "Les parts viennent d’un modèle en prix HT : vérifiez-les." : "Les parts viennent d’un modèle en prix TTC : vérifiez-les."}
                </span>
              )}
              {b.option && <MentionOption etat={calcComposant(b, composantsDuForfait(b)[0] || {})?.option || parLigne.get(b.id)?.option || 'proposee'} id={b.id} />}
            </div>
          )}
        </div>
        {composantsDuForfait(b).map((c) => composantEditable(b, c))}
        {piedForfait(b)}
      </>
    );
  };

  const blocForfaitLecture = (b) => {
    const { valeur } = quantiteForfait(b);
    const global = b.prix?.mode === 'global';
    const montant = montantForfait(b);
    const taux = tauxForfait(b);
    const option = calcComposant(b, composantsDuForfait(b)[0] || {})?.option;
    return (
      <>
        <div className="dv-ligne-lecture" data-ligne-lecture={b.id}>
          <span style={{ flex: '1 1 auto', minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 'var(--t2)', color: 'var(--text)' }}>{global ? 'Prix global du forfait' : 'Prix du forfait par personne'}</span>
            <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)' }}>
              <span data-no-translate>{`${String(global ? 1 : (valeur ?? '')).replace('.', ',')} x ${chf(b.prix?.montant)}`}</span>
              {assujetti ? <>, {taux.texte}</> : null}
            </span>
            {option ? <MentionOption etat={option} id={b.id} /> : null}
          </span>
          <span style={montant && !montant.compte ? { ...s.montant, ...s.horsTotal } : s.montant} data-no-translate>{montant ? chf(montant.brut) : ''}</span>
        </div>
        {composantsDuForfait(b).map((c) => {
          const calc = calcComposant(b, c);
          return (
            <div key={c.id} className="dv-plat dv-plat-lecture" data-composant={c.id}>
              <span data-zone="lib">
                <span style={s.plat}>{c.libelle || 'Composant'}</span>
                {assujetti && <span style={s.marque}>{G.libelleCourtTaux(c, contexteTaux)}</span>}
              </span>
              <span data-zone="prix" style={s.montant} data-no-translate>{calc ? chf(calc.brut) : ''}</span>
            </div>
          );
        })}
      </>
    );
  };

  const gererForfait = (b, bi) => {
    const { lien } = quantiteForfait(b);
    const global = b.prix?.mode === 'global';
    return [
      { items: [
        { titre: 'Renommer', onClick: () => focaliser(`[data-titre-bloc="${b.id}"]`, true) },
        { titre: 'Ajouter un composant', detail: 'Une part du prix, à son taux de TVA', onClick: () => ajouterComposant(b) },
        bi > 0 ? { titre: 'Monter le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, -1)) } : null,
        bi < blocs.length - 1 ? { titre: 'Descendre le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, 1)) } : null,
        { titre: 'Dupliquer le bloc', onClick: () => onDupliquerBloc(b.id) },
      ] },
      ...sectionsOptionVariantes(b),
      { titre: 'Prix', items: [
        { titre: 'Prix par personne', detail: 'La quantité suit les convives', actif: !global, onClick: () => onGeste((c) => G.majForfait(c, b.id, { prix: { ...(b.prix || {}), mode: 'personne' } })) },
        { titre: 'Prix global', detail: 'Un prix pour tout le forfait', actif: global, onClick: () => onGeste((c) => G.majForfait(c, b.id, { prix: { ...(b.prix || {}), mode: 'global' } })) },
      ] },
      !global ? { titre: 'Lier la quantité à', items: [
        { titre: 'Aucun lien', detail: 'Vous pouvez saisir la quantité à la main.', actif: !lien, onClick: () => onGeste((c) => G.lierQuantiteForfait(c, b.id, null)) },
        ...LIENS_QUANTITE.map((x) => {
          const v = G.valeurConvives(contenu.convives, x.id);
          return {
            titre: x.label, actif: lien?.id === x.id, detail: v !== null ? String(v) : undefined,
            onClick: () => onGeste((c) => G.lierQuantiteForfait(c, b.id, x.id)),
          };
        }),
      ] } : null,
      sectionCategorie(b),
      { items: [{ titre: 'Supprimer le bloc', danger: true, onClick: () => retirerBloc(b) }] },
    ].filter(Boolean);
  };

  const blocDuChoix = choixPlat ? blocs.find((b) => b.id === choixPlat.blocId) : null;
  const platDuChoix = choixPlat?.platId ? (blocDuChoix?.plats || []).find((p) => p.id === choixPlat.platId) || null : null;

  const ligneADeplacer = deplacement ? G.trouverLigne(contenu, deplacement) : null;

  return (
    <div ref={racine} className="dv-blocs" data-glisse={glisse ? '' : undefined}>
      {!lectureSeule && blocs.some((b) => (b.lignes || []).length > 0 || b.type === 'menu' || b.type === 'forfait') && (
        <div className="dv-entete" aria-hidden="true">
          <span />
          <span style={s.intitule}>Désignation</span>
          <span style={s.intituleDroite}>Quantité</span>
          <span style={s.intitule}>Unité</span>
          <span style={s.intituleDroite}>{ht ? 'Prix HT' : 'Prix TTC'}</span>
          <span style={s.intitule}>TVA</span>
          <span style={{ ...s.intituleDroite, paddingRight: 0 }}>{ht ? 'Montant HT' : 'Montant'}</span>
          <span />
        </div>
      )}
      {blocs.map((b, bi) => {
        const lignes = Array.isArray(b.lignes) ? b.lignes : [];
        const total = parBloc.get(b.id);
        return (
          <section key={b.id} className={`dv-bloc${nes?.has(b.id) ? ' mvt-naissance' : ''}`} data-bloc={b.id}>
            <div className="dv-bloc-tete">
              {lectureSeule ? (
                <span data-zone="titre" style={{ ...s.titreBloc, padding: '4px 0', marginLeft: 0 }}>{b.titre || 'Bloc sans titre'}</span>
              ) : (
                <input
                  data-zone="titre" style={s.titreBloc} value={b.titre || ''} placeholder="Titre du bloc" aria-label="Titre du bloc"
                  data-titre-bloc={b.id} onChange={(e) => onGeste((c) => G.renommerBloc(c, b.id, e.target.value))}
                />
              )}
              <span data-zone="meta" className="dv-bloc-meta">
                {V.blocEnOption(b) && <span style={s.marqueOption}>Option</span>}
                {nbVariantes(b.id) > 1 && <span style={s.marquePartage}>Bloc partagé</span>}
                <span style={s.famille}>{libelleCategorie(b.categorieId, categories)}</span>
                <span style={s.totalBloc} data-no-translate>{total !== undefined ? chf(total) : ''}</span>
              </span>
              {!lectureSeule && b.type === 'menu' && (
                <span data-zone="gerer">
                  <BoutonActions id={`dv-bloc-${b.id}`} label="Gérer" style={s.gererBloc} titre={b.titre || 'Menu sans titre'} sections={gererMenu(b, bi)} />
                </span>
              )}
              {!lectureSeule && b.type === 'forfait' && (
                <span data-zone="gerer">
                  <BoutonActions id={`dv-bloc-${b.id}`} label="Gérer" style={s.gererBloc} titre={b.titre || 'Forfait sans titre'} sections={gererForfait(b, bi)} />
                </span>
              )}
              {!lectureSeule && b.type === 'lignes' && (
                <span data-zone="gerer">
                <BoutonActions
                  id={`dv-bloc-${b.id}`} label="Gérer" style={s.gererBloc} titre={b.titre || 'Bloc sans titre'}
                  sections={[
                    { items: [
                      { titre: 'Renommer', onClick: () => focaliser(`[data-titre-bloc="${b.id}"]`, true) },
                      { titre: 'Ajouter une ligne dans ce bloc', onClick: () => onAjouterLigne(b.id) },
                      bi > 0 ? { titre: 'Monter le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, -1)) } : null,
                      bi < blocs.length - 1 ? { titre: 'Descendre le bloc', onClick: () => onGeste((c) => G.deplacerBloc(c, b.id, 1)) } : null,
                      { titre: 'Dupliquer le bloc', onClick: () => onDupliquerBloc(b.id) },
                    ] },
                    ...sectionsOptionVariantes(b),
                    sectionCategorie(b),
                    { items: [{ titre: 'Supprimer le bloc', danger: true, onClick: () => retirerBloc(b) }] },
                  ]}
                />
                </span>
              )}
            </div>
            {b.type === 'menu' ? (lectureSeule ? blocMenuLecture(b) : blocMenuEditable(b))
              : b.type === 'forfait' ? (lectureSeule ? blocForfaitLecture(b) : blocForfaitEditable(b)) : b.type !== 'lignes' ? (
              <p style={{ ...sf.remarque, margin: '6px 0' }}>Pour modifier ce bloc, mettez d’abord Jouanet à jour.</p>
            ) : lignes.map((l, li) => (lectureSeule
              ? ligneLecture(l, parLigne.get(l.id))
              : ligneEditable(l, b, bi, li)))}
            {!lectureSeule && b.type === 'lignes' && (
              <div
                className={`dv-bloc-fin${glisse?.cible && !glisse.cible.avantId && glisse.cible.blocId === b.id ? ' est-cible' : ''}`}
                data-bloc-fin={b.id}
              >
                {lignes.length === 0 ? 'Vous n’avez aucune ligne dans ce bloc.' : ''}
              </div>
            )}
          </section>
        );
      })}

      {!lectureSeule && barreAjout}

      {choixPlat && blocDuChoix && (
        <FenetreChoixPlat
          mode={choixPlat.mode} plat={platDuChoix} section={choixPlat.section || platDuChoix?.section}
          menus={sources.menus} exclure={blocDuChoix.source} plats={sources.plats} recettes={sources.recettes}
          onChoisir={surChoixPlat} onClose={() => setChoixPlat(null)}
        />
      )}

      {ligneADeplacer && (
        <Fenetre id="dv-passer-bloc" titre="Passer dans un autre bloc" sousTitre={ligneADeplacer.ligne.libelle || undefined} onClose={() => setDeplacement(null)}>
          <div style={st.section}>
            {blocs.filter((b) => b.id !== ligneADeplacer.bloc.id && b.type === 'lignes').map((b) => (
              <Choix
                key={b.id} titre={b.titre || 'Bloc sans titre'} detail={libelleCategorie(b.categorieId, categories)}
                onClick={() => { const id = deplacement; setDeplacement(null); onGeste((c) => G.passerDansBloc(c, id, b.id)); }}
              />
            ))}
          </div>
        </Fenetre>
      )}
    </div>
  );
}
