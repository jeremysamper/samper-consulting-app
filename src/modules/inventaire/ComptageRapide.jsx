import React from 'react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { estCompte } from './inventaireLignes.js';
import { zonesOf, estMultiZone, quantiteZone, zoneSuggeree, SANS_ZONE } from './zones.js';
import './inventaire.css';

// Comptage d'une zone (lot B, B1) : ce qu'on fait vraiment en chambre froide,
// et rien d'autre.
//
// Les produits de la zone ouverte, une bande par catégorie. Une ligne porte le
// nom, le rappel du dernier comptage écrit sous lui (un toucher le reprend,
// L-4), le champ et l'unité en texte. Une case encadrée attend sa quantité ;
// comptée, la quantité se pose sans contour. Le champ vide reste vide : pas de
// valeur grise qui ferait croire à un produit compté. Entrée passe au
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
    if (i === ordre.length - 1) finRef.current?.querySelector('button')?.focus();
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

  const renderCarte = (c, { recente = false } = {}) => {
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
      <><span>Dernier comptage :</span> <span className="cpt-rappel-valeur" data-no-translate>{precedent} {l.unite}</span></>
    );
    return (
      <div key={cle} className="cpt-ligne">
        <div className="cpt-gauche">
          <div id={`${idCarte}-nom`} data-no-translate className="cpt-nom">{l.produit}</div>
          {rappel && (canEdit ? (
            <button
              type="button"
              className="cpt-rappel"
              data-compte={compte ? '' : undefined}
              style={{ minHeight: 0 }}
              onClick={() => commit(String(precedent))}
            >{rappel}</button>
          ) : <div className="rangee-detail">{rappel}</div>)}
        </div>
        {canEdit ? (
          <div className="cpt-saisie">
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
              className="cpt-champ"
              data-compte={compte ? '' : undefined}
            />
            <span id={`${idCarte}-unite`} className="cpt-unite">{l.unite}</span>
          </div>
        ) : (
          <div className="cpt-valeur">{valeur != null ? <span data-no-translate>{valeur} {l.unite}</span> : '-'}</div>
        )}
      </div>
    );
  };

  const finie = toutes.length > 0 && restants === 0;
  const titreBande = (titre, cs) => (
    <h3 className="groupe-titre cpt-titre">
      {titre} <span className="rangee-detail" data-no-translate="">{cs.filter(carteComptee).length} / {cs.length}</span>
    </h3>
  );
  return (
    <div className="inv-ecran">
      <span id="comptage-libelle-quantite" hidden>Quantité comptée</span>
      {/* Une seule barre : le filtre, la recherche, le produit oublié. */}
      <div className="cpt-barre">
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
        <SearchToggle value={recherche} onChange={setRecherche} placeholder="Chercher dans la zone" />
        {canEdit && (
          <div className="cpt-ajout">
            <input
              ref={ajoutRef}
              type="text"
              list="inventaire-ajout-rapide"
              value={ajout}
              onChange={e => setAjout(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } }}
              placeholder="Un produit oublié ?"
              aria-label="Ajouter un produit"
              enterKeyHint="go"
              className="cpt-ajout-champ"
              autoComplete="off"
            />
            <datalist id="inventaire-ajout-rapide">
              {(catalogue || []).filter(p => p?.nom && p.actif !== false).slice(0, 2000).map(p => <option key={p.id} value={p.nom} />)}
            </datalist>
            <Btn onClick={ajouter} disabled={!ajout.trim()}>Ajouter</Btn>
            {ajout.trim() && (
              <span className="cpt-ajout-aide">
                {zoneProposee ? <><span>Rangé dans</span> <span data-no-translate>{zoneProposee}</span></> : <span>Sans zone</span>}
              </span>
            )}
          </div>
        )}
      </div>

      {visibles.length === 0 && recentes.length === 0 && (
        <p className="phrase" style={{ paddingTop: 14 }}>
          {toutes.length === 0
            ? 'Vous n’avez aucun produit dans cette zone.'
            : filtre === 'a_compter' ? 'Tout est compté dans cette zone.' : 'Nous n’avons pas trouvé de produit correspondant à votre recherche.'}
        </p>
      )}

      <div className="bandeaux">
        {recentes.length > 0 && (
          <section className="bandeau">
            {titreBande('Ajoutés à l\'instant', recentes)}
            <div className="cpt-grille">{recentes.map(c => renderCarte(c, { recente: true }))}</div>
          </section>
        )}
        {categories.map(([cat, cs]) => (
          <section key={cat} className="bandeau">
            {titreBande(<span data-no-translate>{cat}</span>, cs)}
            <div className="cpt-grille">{cs.map(c => renderCarte(c))}</div>
          </section>
        ))}
      </div>

      {canEdit && toutes.length > 0 && (onZoneSuivante || onRetourZones) && (
        <div className="cpt-fin">
          <p className="phrase">
            {finie ? 'Cette zone est comptée.' : <><span data-no-translate="">{restants}</span> <span>{restants > 1 ? 'produits restent à compter dans cette zone.' : 'produit reste à compter dans cette zone.'}</span></>}
          </p>
          <span ref={finRef}>
            {suivante && onZoneSuivante ? (
              <Btn variant="primary" onClick={() => onZoneSuivante(suivante.zone)}>
                <span><span>Zone suivante :</span> {suivante.zone === SANS_ZONE ? <span>{SANS_ZONE}</span> : <span data-no-translate>{suivante.zone}</span>}</span>
              </Btn>
            ) : onRetourZones ? (
              <Btn variant="primary" onClick={onRetourZones}>Retour aux zones</Btn>
            ) : null}
          </span>
        </div>
      )}
    </div>
  );
}
