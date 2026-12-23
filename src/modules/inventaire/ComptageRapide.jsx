import React from 'react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Panneau, ligneStyle } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { estCompte } from './inventaireLignes.js';
import { zonesOf, estMultiZone, quantiteZone, zoneSuggeree, SANS_ZONE } from './zones.js';

// Comptage d'une zone (lot B, B1) : ce qu'on fait vraiment en chambre froide,
// et rien d'autre.
//
// Les produits de la zone ouverte, rangés par catégorie. Une carte porte le
// nom, le rappel du dernier comptage écrit à côté du champ (un toucher le
// reprend, L-4), le champ et l'unité en texte. Le champ vide reste vide : pas
// de valeur grise qui ferait croire à un produit compté. Entrée passe au
// produit suivant ; à la fin de la zone, l'écran propose la zone suivante.
//
// En tête : filtre « À compter » ou « Comptés », recherche dans la zone, ajout
// d'un produit oublié dans la zone (L-3). La gestion de la liste (Modifier,
// cases de zone, ajout en nombre) vit dans « Préparer la liste ».
//
// `zone` : le nom d'une zone, SANS_ZONE, ou '' quand l'inventaire n'a aucune
// zone (tous les produits). Un produit rangé dans deux zones a une carte dans
// chacune, avec sa propre quantité : la ligne vaut la somme.
//
// La saisie elle-même (brouillon, blur, file hors-ligne) reste dans le parent :
// ce composant ne fait qu'afficher et relayer.

const FILTRES = [
  { id: 'tous', label: 'Tous' },
  { id: 'a_compter', label: 'À compter' },
  { id: 'comptes', label: 'Comptés' },
];

// Une carte = un produit dans une zone. `cle` sert au brouillon et au focus.
const carteDans = (l, zone) => {
  const multi = estMultiZone(l) && !!zone && zone !== SANS_ZONE;
  return { l, zone: multi ? zone : (zonesOf(l)[0] || ''), multi, cle: multi ? `${l.id}::${zone}` : l.id };
};
const dansZone = (l, zone) => (!zone ? true : zone === SANS_ZONE ? !zonesOf(l).length : zonesOf(l).includes(zone));
const carteComptee = (c) => (c.multi ? quantiteZone(c.l, c.zone) != null : estCompte(c.l));

export default function ComptageRapide({
  lignes, zone = '', canEdit, stockDraft, setStockDraft, stockRefs, commitStockReel,
  onAjoutRapide, catalogue, ajoutsRecents = [], focusDemande = null, onFocusFait,
  suivante = null, onZoneSuivante, onRetourZones,
}) {
  const [filtre, setFiltre] = React.useState('tous');
  const [recherche, setRecherche] = React.useState('');
  const [ajout, setAjout] = React.useState('');
  const [focusApres, setFocusApres] = React.useState(null);
  const ajoutRef = React.useRef(null);
  const finRef = React.useRef(null);

  const parId = new Map(lignes.map(l => [l.id, l]));
  const toutes = lignes.filter(l => dansZone(l, zone)).map(l => carteDans(l, zone));
  const nbComptes = toutes.filter(carteComptee).length;
  const restants = toutes.length - nbComptes;

  // Produits ajoutés pendant ce comptage : en tête, quels que soient filtre et
  // recherche, le plus récent d'abord, même rangés ailleurs par leur nom.
  const idsRecents = new Set(ajoutsRecents);
  const recentes = ajoutsRecents.map(id => parId.get(id)).filter(Boolean).map(l => carteDans(l, dansZone(l, zone) ? zone : ''));

  const match = makeSearchMatcher(recherche);
  const visibles = toutes.filter(c => (
    !idsRecents.has(c.l.id)
    && (filtre === 'tous' || (filtre === 'comptes' ? carteComptee(c) : !carteComptee(c)))
    && match(c.l.produit, c.l.categorie)
  ));

  // Par catégorie, chaque catégorie dans l'ordre d'apparition (celui de
  // l'étagère quand l'inventaire vient d'un classeur). La liste plate sert à
  // Entrée.
  const categories = [];
  const index = new Map();
  visibles.forEach(c => {
    const cat = c.l.categorie || 'Autres';
    if (!index.has(cat)) { index.set(cat, []); categories.push([cat, index.get(cat)]); }
    index.get(cat).push(c);
  });
  const ordre = categories.flatMap(([, cs]) => cs);

  // Un produit ajouté, ou demandé depuis « Avant de valider », prend le focus
  // dès qu'il est à l'écran. Une demande ne sert qu'une fois : sans ce verrou,
  // la saisie de la quantité ramenait le curseur dans le champ juste après que
  // Entrée l'a envoyé au champ d'ajout.
  const cibleFocus = focusApres || focusDemande;
  const dejaFocalise = React.useRef(null);
  // Un produit demandé peut être caché par le filtre ou la recherche en cours :
  // ils sont levés pour le montrer.
  React.useEffect(() => {
    const ligne = focusDemande && parId.get(focusDemande);
    if (!ligne || stockRefs.current[carteDans(ligne, zone).cle]) return;
    setFiltre('tous');
    setRecherche('');
  }, [focusDemande]);
  React.useEffect(() => {
    if (!cibleFocus || dejaFocalise.current === cibleFocus) return;
    const ligne = parId.get(cibleFocus);
    const cle = ligne ? carteDans(ligne, dansZone(ligne, zone) ? zone : '').cle : cibleFocus;
    const champ = stockRefs.current[cle];
    if (champ) {
      dejaFocalise.current = cibleFocus;
      champ.focus();
      champ.select?.();
      champ.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      setFocusApres(null);
      if (focusDemande) onFocusFait?.();
    }
  }, [lignes, cibleFocus, filtre, recherche]);

  // Dernier produit de la zone : Entrée mène à la proposition de fin.
  const focusSuivant = (cle) => {
    const i = ordre.findIndex(c => c.cle === cle);
    const suivanteCarte = ordre[i + 1];
    const champ = suivanteCarte && stockRefs.current[suivanteCarte.cle];
    if (champ) { champ.focus(); champ.select?.(); return; }
    if (i === ordre.length - 1) finRef.current?.focus();
  };

  // Aucune attente : la ligne est à l'écran au retour, l'enregistrement suit.
  const ajouter = async () => {
    const nom = ajout.trim();
    if (!nom) return;
    // Ajouté dans la zone qu'on est en train de compter.
    const zoneAjout = zone && zone !== SANS_ZONE ? zone : '';
    setAjout('');
    if (filtre === 'comptes') setFiltre('tous');
    const id = await onAjoutRapide(nom, zoneAjout);
    // Unité pas choisie (lot A, A4) : rien n'est créé, le nom revient dans le champ.
    if (!id) setAjout(a => a || nom);
    // Retaper un produit déjà là redonne le focus à son champ, même deux fois de suite.
    dejaFocalise.current = null;
    if (id) setFocusApres(id);
  };
  const zoneProposee = zone && zone !== SANS_ZONE ? zone : zoneSuggeree({ produit: ajout });

  const renderCarte = (c, { recente = false, derniere = false } = {}) => {
    const { l, zone: zoneCarte, multi, cle } = c;
    const compte = carteComptee(c);
    const brouillon = stockDraft[cle];
    const valeur = multi ? quantiteZone(l, zoneCarte) : (estCompte(l) ? l.stockReel : null);
    const precedent = multi ? (l.precedentParZone?.[zoneCarte] ?? null) : l.precedent;
    const commit = (v) => commitStockReel(l.id, v, multi ? zoneCarte : '');
    // Nom accessible du champ composé de nœuds (libellé, nom, unité) : jamais
    // une chaîne assemblée qui partirait au traducteur pour chaque produit.
    const idCarte = `comptage-${String(cle).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const rappel = precedent != null && (
      <><span>Dernier comptage :</span> <span data-no-translate>{precedent} {l.unite}</span></>
    );
    return (
      <div key={cle} style={{ ...ligneStyle({ derniere }), ...st.carte }}>
        <div style={st.gauche}>
          <div id={`${idCarte}-nom`} data-no-translate style={st.nom}>{l.produit}</div>
          {rappel && (canEdit ? (
            <button
              type="button"
              style={st.rappel}
              onClick={() => commit(String(precedent))}
            >{rappel}</button>
          ) : <div style={st.rappelTexte}>{rappel}</div>)}
        </div>
        {canEdit ? (
          <div style={st.saisie}>
            <input
              // type="text" + inputMode="decimal" et non type="number" :
              // sur iOS le pavé numérique français propose une virgule que
              // type="number" rejette en silence (champ vidé au tap).
              type="text"
              inputMode="decimal"
              enterKeyHint={recente ? 'done' : 'next'}
              aria-labelledby={`comptage-libelle-quantite ${idCarte}-nom ${idCarte}-unite`}
              data-quantite=""
              data-saisie-libre=""
              ref={el => { if (el) stockRefs.current[cle] = el; else delete stockRefs.current[cle]; }}
              value={brouillon ?? (valeur != null ? String(valeur) : '')}
              onChange={e => setStockDraft(d => ({ ...d, [cle]: e.target.value }))}
              onFocus={e => e.target.select()}
              onBlur={e => commit(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commit(e.target.value);
                  // Produit qu'on vient de créer : retour au champ d'ajout pour
                  // enchaîner le suivant.
                  if (recente && ajoutRef.current) ajoutRef.current.focus();
                  else focusSuivant(cle);
                } else if (e.key === 'Escape') {
                  setStockDraft(d => { const suite = { ...d }; delete suite[cle]; return suite; });
                  e.target.blur();
                }
              }}
              style={{ ...st.champ, ...(compte ? st.champCompte : {}) }}
            />
            <span id={`${idCarte}-unite`} style={st.unite}>{l.unite}</span>
          </div>
        ) : (
          <div style={st.valeur}>{valeur != null ? <span data-no-translate>{valeur} {l.unite}</span> : '-'}</div>
        )}
      </div>
    );
  };

  const finie = toutes.length > 0 && restants === 0;
  return (
    <div style={st.root}>
      <span id="comptage-libelle-quantite" hidden>Quantité comptée</span>
      <div style={st.barre}>
        <SegmentedTabs
          size="sm"
          active={filtre}
          onChange={setFiltre}
          tabs={FILTRES.map(f => ({
            id: f.id,
            // Le compte dans son nœud : le libellé reste une entrée du glossaire.
            label: f.id === 'tous' ? f.label : <><span>{f.label}</span> <span data-no-translate>{f.id === 'a_compter' ? restants : nbComptes}</span></>,
          }))}
        />
        <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher dans la zone…" />
      </div>

      {canEdit && (
        <div style={st.ajoutBloc}>
          <div style={st.ajoutRapide}>
            <input
              ref={ajoutRef}
              type="text"
              list="inventaire-ajout-rapide"
              value={ajout}
              onChange={e => setAjout(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }}
              placeholder="Produit oublié : tapez son nom, Entrée"
              aria-label="Ajouter un produit"
              enterKeyHint="go"
              style={st.ajoutInput}
              autoComplete="off"
            />
            <datalist id="inventaire-ajout-rapide">
              {(catalogue || []).filter(p => p?.nom && p.actif !== false).slice(0, 2000).map(p => <option key={p.id} value={p.nom} />)}
            </datalist>
            <button type="button" style={st.ajoutBtn} onClick={ajouter} disabled={!ajout.trim()}>
              Ajouter
            </button>
          </div>
          {ajout.trim() && (
            <div style={st.ajoutAide}>
              {zoneProposee ? <>Rangé dans <span data-no-translate>{zoneProposee}</span></> : <>Sans zone</>}
            </div>
          )}
        </div>
      )}

      {recentes.length > 0 && (
        <Panneau style={st.panneau}>
          <div style={st.catTitre}>
            Ajoutés à l'instant
            <span style={st.catCompte}><span>{recentes.filter(carteComptee).length}</span>/<span>{recentes.length}</span></span>
          </div>
          <div style={st.lignes}>
            {recentes.map((c, i) => renderCarte(c, { recente: true, derniere: i === recentes.length - 1 }))}
          </div>
        </Panneau>
      )}

      {visibles.length === 0 && recentes.length === 0 && (
        <div style={st.vide}>
          {toutes.length === 0
            ? 'Aucun produit dans cette zone.'
            : filtre === 'a_compter' ? 'Tout est compté dans cette zone.' : 'Aucun produit ne correspond.'}
        </div>
      )}

      {categories.length > 0 && (
        <Panneau style={st.panneau}>
          {categories.map(([cat, cs]) => (
            <div key={cat}>
              <div style={st.catTitre}>
                <span data-no-translate>{cat}</span>
                <span style={st.catCompte}><span>{cs.filter(carteComptee).length}</span>/<span>{cs.length}</span></span>
              </div>
              <div style={st.lignes}>
                {cs.map((c, i) => renderCarte(c, { derniere: i === cs.length - 1 }))}
              </div>
            </div>
          ))}
        </Panneau>
      )}

      {canEdit && toutes.length > 0 && (onZoneSuivante || onRetourZones) && (
        <div style={st.fin}>
          <span style={st.finTexte}>
            {finie ? 'Cette zone est comptée.' : <><span>{restants}</span> {restants > 1 ? 'produits restent à compter dans cette zone.' : 'produit reste à compter dans cette zone.'}</>}
          </span>
          {suivante && onZoneSuivante ? (
            <button ref={finRef} type="button" style={st.finBtn} onClick={() => onZoneSuivante(suivante.zone)}>
              Zone suivante : {suivante.zone === SANS_ZONE ? SANS_ZONE : <span data-no-translate>{suivante.zone}</span>}
            </button>
          ) : onRetourZones ? (
            <button ref={finRef} type="button" style={st.finBtn} onClick={onRetourZones}>Retour aux zones</button>
          ) : null}
        </div>
      )}
    </div>
  );
}

const st = {
  root: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 },
  barre: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 },
  ajoutBloc: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  ajoutRapide: { display: 'flex', gap: 8, minWidth: 0 },
  ajoutInput: { flex: 1, minWidth: 0, padding: '11px 14px', borderWidth: 1, borderStyle: 'dashed', borderColor: 'var(--border)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', color: 'var(--text)', background: 'var(--surface)', fontFamily: 'var(--font)', boxSizing: 'border-box', minHeight: 44 },
  ajoutAide: { fontSize: 'var(--t1)', color: 'var(--text2)', padding: '0 4px' },
  // Bouton secondaire : l'action principale de l'écran est ailleurs. Son état
  // éteint (rien à ajouter) est dans app.css.
  ajoutBtn: { flexShrink: 0, padding: '0 18px', borderRadius: 'var(--r-full)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44 },
  vide: { padding: '30px 0', textAlign: 'center', color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.5 },
  // Retrait latéral resserré au téléphone, pour que le nom, la quantité et
  // l'unité tiennent sur une ligne.
  panneau: { display: 'flex', flexDirection: 'column', gap: 4, padding: '8px clamp(8px, 2vw, 16px) 4px', minWidth: 0 },
  catTitre: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text2)', margin: '8px 0 0' },
  catCompte: { fontWeight: 'var(--g2)', color: 'var(--text3)' },
  // Les produits d'une catégorie : des lignes de liste, sur autant de colonnes
  // que la largeur en offre.
  lignes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', columnGap: 24, rowGap: 0 },
  carte: { gap: 10, padding: '6px 0', boxSizing: 'border-box' },
  gauche: { flex: '1 1 124px', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  nom: { minWidth: 0, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', wordBreak: 'break-word', lineHeight: 1.3 },
  // Le rappel du dernier comptage, en lien : la cible fait 44 px de haut au
  // doigt sans agrandir la ligne (retrait compensé par une marge négative).
  rappel: { background: 'none', border: 'none', padding: '12px 0', margin: '-12px 0', color: 'var(--lien)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', cursor: 'pointer', textAlign: 'left', lineHeight: 1.4 },
  rappelTexte: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  saisie: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 'auto' },
  // Le contour vert d'une quantité comptée reste : c'est l'état de la ligne.
  champ: { width: 92, height: 44, padding: '0 10px', textAlign: 'right', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)', boxSizing: 'border-box' },
  champCompte: { borderColor: 'var(--success-bd)' },
  unite: { minWidth: 36, color: 'var(--text2)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', whiteSpace: 'nowrap' },
  valeur: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', whiteSpace: 'nowrap' },
  fin: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '4px 0 12px' },
  finTexte: { flex: '1 1 220px', minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
  finBtn: { padding: '0 20px', minHeight: 44, borderRadius: 'var(--r-full)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)' },
};
