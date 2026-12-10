import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { normalizeSearch } from '../../utils/searchText.js';
import { dateCH, estCompte } from './inventaireLignes.js';
import { libelleZones } from './zones.js';
import ChoixZone from './ChoixZone.jsx';
import { dernierComptage, difference, syntheseDifferences } from './reglesLotB.js';

// ─────────────────────────────────────────────────────────────────────────────
// Écarts & valeur : le bloc `#inventaire-print` du module Inventaire, extrait
// tel quel d'Inventaire.jsx (titre du document, cartes de synthèse, filtres,
// sélection, tableau des lignes). C'est aussi le document imprimé
// (pdfUtils.printElement) : son id et sa structure ne bougent pas.
//
// Les données, les droits et toutes les écritures restent dans Inventaire.jsx
// et arrivent en props : ce composant n'écrit rien de lui-même. Les filtres
// (catégorie, type, recherche) sont les siens.
// ─────────────────────────────────────────────────────────────────────────────

// Feuilles du format d'import Samper, en mots : la valeur brute ne parle pas.
const TYPES_LIGNE = { sec: 'sec', positif: 'froid positif', negatif: 'froid négatif' };
const chfKpi = (n) => (Number(n) || 0).toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nbProduits = (n) => `${n} produit${n > 1 ? 's' : ''}`;

export default function EcartsPanel({
  inv, previousInv, perimetreActif, perimetres, estValide, validateurNom, valeurTousPerimetres, nbPerimetresValides = 0,
  canManage, canEditLignes, canGererLignes, sel, bulkBusy,
  onDeleteLine, onSupprimerSelection, onExporterSelection, onChangerZone,
}) {
  const [catFilter, setCatFilter] = React.useState('Tous');
  const [typeFilter, setTypeFilter] = React.useState('Tous');
  const [search, setSearch] = React.useState('');

  const cats = ['Tous', ...Array.from(new Set((inv.lignes || []).map(l => l.categorie)))];
  const filtered = (inv.lignes || []).filter(l =>
    (catFilter === 'Tous' || l.categorie === catFilter) &&
    (typeFilter === 'Tous' || (l.type || '') === typeFilter) &&
    (search === '' || normalizeSearch(l.produit).includes(normalizeSearch(search)))
  );
  // Liste des types présents dans l'inventaire (pour afficher le filtre si au moins 1 ligne a un type)
  const hasTypes = inv.lignes.some(l => l.type);

  // Gabarit de colonnes partagé par l'en-tête et les lignes : deux chaînes
  // séparées finissaient toujours par diverger. Lot B, B6 : on compte dans
  // « Je compte » seulement, « Stock réel » s'affiche ici sans champ. Tant que
  // l'inventaire n'est pas validé, les colonnes de différence ne sont pas
  // rendues : le comptage n'est pas fini.
  const colonnesTableau = (sel.active ? '34px ' : '')
    + (estValide ? '2fr 1fr 1fr 1fr 1fr 1.2fr 1.2fr' : '2fr 1fr 1fr 1fr 1.2fr')
    + (canManage ? ' 90px' : '');

  // Différences avec le dernier comptage (lot B, B5) : seules les lignes
  // comptées qui ont un dernier comptage en ont une. La baisse et la hausse
  // sont chiffrées séparément : leur somme mêlerait les deux.
  const synthese = syntheseDifferences(inv.lignes);
  const totPositif = synthese.hausse;
  const totNegatif = synthese.baisse;
  const totNul = synthese.egal;
  const valeurEcartsMoins = synthese.valeurBaisse;
  const valeurEcartsPlus = synthese.valeurHausse;
  const nbNonComptes = (inv.lignes || []).filter(l => !estCompte(l)).length;

  const deltaValeur = previousInv ? (inv.valeurTotale - previousInv.valeurTotale) : null;
  const deltaPct = (previousInv && previousInv.valeurTotale > 0)
    ? (deltaValeur / previousInv.valeurTotale * 100)
    : null;

  return (
      <div id="inventaire-print">
        {/* Identité du document : reprise telle quelle dans l'impression et le PDF,
            où l'en-tête de l'écran (no-print) a disparu. */}
        <div style={st.docTitle}>
          <span style={st.docTitlePerimetre}>{perimetreActif}</span>
          <span style={st.docTitleDate}>Inventaire du {inv.date}</span>
          {/* Sur un document imprimé, « validé » sans nom de valideur ne prouve rien. */}
          <span style={st.docTitleDate}>
            {estValide ? `Validé${validateurNom ? ' par ' + validateurNom : ''}` : 'En cours'}
          </span>
        </div>

        {/* Chaque carte dit en clair ce qu'elle compte : un chiffre seul sous
            « Écarts positifs » ne disait ni par rapport à quoi, ni en quoi. */}
        <div style={st.kpiBar}>
          <div style={st.kpiCard} className="inv-kpi" data-cadre="">
            <div style={st.kpiLabel}>Valeur du stock ({perimetreActif})</div>
            <div style={st.kpiVal}>CHF {(Number(inv.valeurTotale) || 0).toLocaleString('fr-CH', {minimumFractionDigits:2})}</div>
            <div style={st.kpiNote}>
              {nbNonComptes > 0
                ? `Produits comptés × prix unitaire. ${nbProduits(nbNonComptes)} pas encore compté${nbNonComptes > 1 ? 's' : ''}, à 0 ici.`
                : 'Produits comptés × prix unitaire.'}
            </div>
          </div>
          {/* Consolidé : dernier inventaire VALIDÉ de chaque périmètre (lot A,
              A5). Additionner toute la liste compterait plusieurs fois le même
              stock ; un comptage en cours n'y entre pas. */}
          {perimetres.length > 1 && nbPerimetresValides > 0 && (
            <div style={st.kpiCard} className="inv-kpi" data-cadre="">
              <div style={st.kpiLabel}>
                <span>Stock total</span> (<span data-no-translate>{nbPerimetresValides}</span> <span>{nbPerimetresValides > 1 ? 'périmètres validés' : 'périmètre validé'}</span>)
              </div>
              <div style={st.kpiVal}>CHF {valeurTousPerimetres.toLocaleString('fr-CH', {minimumFractionDigits:2})}</div>
              <div style={st.kpiNote}>Le dernier inventaire validé de chaque périmètre, additionnés.</div>
            </div>
          )}
          {/* Évolution face au dernier inventaire validé d'avant, du même
              périmètre ; rendue pour un inventaire validé seulement (A5). */}
          {previousInv && deltaValeur != null && (
            <div style={st.kpiCard} className="inv-kpi" data-cadre="">
              <div style={st.kpiLabel}>Depuis le {dateCH(previousInv.date)}</div>
              <div style={{
                ...st.kpiVal,
                color: deltaValeur > 0 ? 'var(--success-strong)' : deltaValeur < 0 ? 'var(--danger-strong)' : 'var(--text2)',
              }}>
                <span style={{ whiteSpace: 'nowrap' }}>{deltaValeur > 0 ? '+' : ''}CHF {deltaValeur.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                {deltaPct != null && (
                  <span style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g2)', marginLeft: 6, opacity: 0.85 }}>
                    ({deltaPct > 0 ? '+' : ''}{deltaPct.toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %)
                  </span>
                )}
              </div>
              <div style={st.kpiNote}>
                {deltaValeur > 0
                  ? `Le stock vaut plus qu'à l'inventaire « ${perimetreActif} » du ${dateCH(previousInv.date)}.`
                  : deltaValeur < 0
                    ? `Le stock vaut moins qu'à l'inventaire « ${perimetreActif} » du ${dateCH(previousInv.date)}.`
                    : `Même valeur qu'à l'inventaire « ${perimetreActif} » du ${dateCH(previousInv.date)}.`}
              </div>
            </div>
          )}
          {/* Lot B, B6 : ni chiffres d'écart ni consommation avant la validation. */}
          {!estValide && (
            <div style={st.kpiCard} className="inv-kpi" data-cadre="">
              <div style={st.kpiNote}>Les écarts et la consommation s'affichent quand l'inventaire est validé.</div>
            </div>
          )}
          {estValide && (<>
          <div style={st.kpiCard} className="inv-kpi" data-cadre="">
            <div style={st.kpiLabel}>En baisse</div>
            <div style={{...st.kpiVal, color: totNegatif ? 'var(--danger-strong)' : 'var(--text2)'}}>
              {valeurEcartsMoins < 0 ? '−' : ''}CHF {chfKpi(Math.abs(valeurEcartsMoins))}
            </div>
            <div style={st.kpiNote}>{nbProduits(totNegatif)} sous le dernier comptage.</div>
          </div>
          <div style={st.kpiCard} className="inv-kpi" data-cadre="">
            <div style={st.kpiLabel}>En hausse</div>
            <div style={{...st.kpiVal, color: totPositif ? 'var(--success-strong)' : 'var(--text2)'}}>
              {valeurEcartsPlus > 0 ? '+' : ''}CHF {chfKpi(valeurEcartsPlus)}
            </div>
            <div style={st.kpiNote}>{nbProduits(totPositif)} au-dessus du dernier comptage.</div>
          </div>
          <div style={st.kpiCard} className="inv-kpi" data-cadre="">
            <div style={st.kpiLabel}>Sans changement</div>
            <div style={{...st.kpiVal, color:'var(--success-text)'}}>{totNul} / {synthese.avecDifference}</div>
            <div style={st.kpiNote}>Produits comptés comme au dernier comptage.</div>
          </div>
          </>)}
        </div>

        <div style={st.filters} className="no-print">
          <SegmentedTabs
            size="sm"
            active={catFilter}
            onChange={setCatFilter}
            tabs={cats.map(c => ({ id: c, label: c }))}
          />
          {hasTypes && (
            <div style={{display:'flex', gap:6, alignItems:'center'}}>
              <span style={{fontSize: 'var(--t1)', color:'var(--text2)', fontWeight: 'var(--g2)'}}>Type :</span>
              <SegmentedTabs
                size="sm"
                active={typeFilter}
                onChange={setTypeFilter}
                tabs={['Tous', 'sec', 'positif', 'negatif'].map(t => ({ id: t, label: t === 'negatif' ? 'Négatif' : t === 'sec' ? 'Sec' : t === 'positif' ? 'Positif' : 'Tous' }))}
              />
            </div>
          )}
          <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher un produit…" />
        </div>

        {sel.active && (
          <SelectionToolbar
            count={sel.count}
            total={filtered.length}
            allSelected={sel.count > 0 && sel.count === filtered.length}
            onToggleAll={() => (sel.count === filtered.length ? sel.clear() : sel.selectAll(filtered.map(l => l.id)))}
            onDelete={canGererLignes ? onSupprimerSelection : undefined}
            onExport={onExporterSelection}
            exportLabel="Exporter Excel"
            onCancel={sel.exit}
            busy={bulkBusy}
          />
        )}
        {sel.active && canEditLignes && sel.count > 0 && (
          <div style={st.rangement} className="no-print">
            <span>Ranger {sel.count > 1 ? `les ${sel.count} lignes sélectionnées` : 'la ligne sélectionnée'} dans :</span>
            <ChoixZone
              value=""
              lignes={inv.lignes || []}
              videLabel="Choisir une zone…"
              ariaLabel="Zone des lignes sélectionnées"
              style={st.invSelect}
              onChange={async (zone) => {
                if (!zone) return;
                const n = sel.count;
                await onChangerZone([...sel.ids], zone);
                notifyLegacy(`${n} ligne${n > 1 ? 's' : ''} rangée${n > 1 ? 's' : ''} dans « ${zone} ».`, 'success');
              }}
            />
          </div>
        )}

        <div style={st.tableWrap} className="grid-table-scroll inv-tableau" data-cadre="">
          <div className="grid-table-row" style={{...st.tableHead, gridTemplateColumns: colonnesTableau}}>
            {sel.active && <span className="no-print"/>}
            <span>Produit</span><span>Catégorie</span><span style={{textAlign:'right'}}>Dernier comptage</span><span style={{textAlign:'right'}}>Stock réel</span>{estValide && <span style={{textAlign:'right'}}>Différence</span>}<span style={{textAlign:'right'}}>Valeur (CHF)</span>{estValide && <span style={{textAlign:'right'}}>Différence (CHF)</span>}{canManage && <span className="no-print"/>}
          </div>
          {(filtered || []).map(l => {
            const diff = difference(l);
            const dernier = dernierComptage(l);
            const ecartColor = !diff ? 'var(--text2)' : l.ecart < 0 ? 'var(--danger-strong)' : l.ecart > 0 ? 'var(--success-strong)' : 'var(--text2)';
            // Type de la ligne (format d'import Samper) en mots, en texte simple.
            const typeBadge = l.type ? (
              <span style={{ marginLeft: 6, fontSize: 'var(--t1)', fontWeight: 'var(--g1)', color: 'var(--text2)' }}>
                {TYPES_LIGNE[l.type] || l.type}
              </span>
            ) : null;
            return (
              <div key={l.id} className="grid-table-row" style={{
                ...st.tableRow,
                gridTemplateColumns: colonnesTableau,
                ...(sel.active && sel.isSelected(l.id) ? { background: 'var(--bg)' } : {}),
              }}>
                {sel.active && (
                  <span className="no-print" style={{ display: 'flex', alignItems: 'center' }}>
                    <input type="checkbox" checked={sel.isSelected(l.id)} onChange={() => sel.toggle(l.id)} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  </span>
                )}
                <span style={st.prodName}>{l.produit}{typeBadge}</span>
                <span style={st.cell}>
                  <span style={st.catTag}>{l.categorie}</span>
                  {libelleZones(l) && <span style={st.zoneTag}>{libelleZones(l)}</span>}
                </span>
                <span style={{...st.cell, textAlign:'right'}}>{dernier == null ? '-' : `${dernier} ${l.unite}`}</span>
                <span style={{...st.cellBold, textAlign:'right'}}>
                  {estCompte(l) ? `${l.stockReel} ${l.unite}` : '-'}
                </span>
                {estValide && <span style={{...st.cell, textAlign:'right', color:ecartColor, fontWeight: 'var(--g2)'}}>{!diff ? '-' : <>{l.ecart > 0 ? '+' : ''}{l.ecart} {l.unite}</>}</span>}
                {/* Number(...) || 0 : une ligne relue de la base n'est pas
                    recalculée au chargement, un champ absent ne doit pas faire
                    tomber tout le module. */}
                <span style={{...st.cellBold, textAlign:'right'}}>{(Number(l.valeur) || 0).toLocaleString('fr-CH', {minimumFractionDigits:2})}</span>
                {estValide && <span style={{...st.cell, textAlign:'right', color:ecartColor, fontWeight: 'var(--g2)'}}>{!diff ? '-' : <>{l.ecartValeur > 0 ? '+' : ''}{(Number(l.ecartValeur) || 0).toFixed(2)}</>}</span>}
                {canManage && <span className="no-print">{canGererLignes && <button className="btn-suppr-discret" style={st.deleteBtn} onClick={() => onDeleteLine(l.id)}>Supprimer</button>}</span>}
              </div>
            );
          })}
        </div>
      </div>
  );
}

const st = {
  docTitle: {display:'flex',alignItems:'baseline',gap:10,flexWrap:'wrap',marginBottom:4},
  docTitlePerimetre: {fontSize: 'var(--t3)',fontWeight: 'var(--g3)',fontFamily:'var(--font)',color:'var(--text)'},
  docTitleDate: {fontSize: 'var(--t1)',color:'var(--text2)'},
  zoneTag: {display:'inline-block',marginLeft:4,fontSize: 'var(--t1)',color:'var(--text2)'},
  rangement: {display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',fontSize: 'var(--t2)',color:'var(--text2)',padding:'8px 12px',background:'var(--bg)',border:'1px dashed var(--border)',borderRadius: 'var(--r)'},
  invSelect: {padding:'8px 12px',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',color:'var(--text)',background:'var(--surface)',fontFamily:'var(--font)',cursor:'pointer'},
  // Supprimer, sur chaque ligne : discret au repos, rouge au survol et au focus (classe btn-suppr-discret, app.css).
  deleteBtn:{padding:'6px 10px',background:'transparent',border:'1px solid transparent',color:'var(--text3)',borderRadius: 'var(--r)',fontSize: 'var(--t1)',fontWeight: 'var(--g2)',cursor:'pointer',fontFamily:'var(--font)'},
  kpiBar: {display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(160px,1fr))',gap:12}, kpiCard: {background:'var(--surface)',border:'1px solid var(--border)',borderRadius: 'var(--r)',padding:'14px 16px'}, kpiLabel: {fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--text2)',marginBottom:6}, kpiVal: {fontSize: 'var(--t4)',fontWeight: 'var(--g-chiffre)',fontFamily:'var(--font-num)',color:'var(--text)'},
  kpiNote: {fontSize: 'var(--t1)',color:'var(--text2)',marginTop:6,lineHeight:1.4},
  filters: {display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',minWidth:0},
  tableWrap: {background:'var(--surface)',border:'1px solid var(--border)',borderRadius: 'var(--r)',overflow:'hidden'}, tableHead: {display:'grid',padding:'10px 18px',background:'var(--bg)',fontSize: 'var(--t1)',fontWeight: 'var(--g3)',color:'var(--text2)',borderBottom:'1px solid var(--border)',gap:12}, tableRow: {display:'grid',padding:'11px 18px',borderBottom:'1px solid var(--border)',gap:12,alignItems:'center'}, prodName: {fontSize: 'var(--t2)',lineHeight:1.2,fontWeight: 'var(--g2)',color:'var(--text)'}, cell: {fontSize: 'var(--t2)',lineHeight:1.2,color:'var(--text)'}, cellBold: {fontSize: 'var(--t2)',lineHeight:1.2,fontWeight: 'var(--g2)',color:'var(--text)'}, catTag: {fontSize: 'var(--t1)',fontWeight: 'var(--g2)',background:'var(--bg)',border:'1px solid var(--border)',color:'var(--text2)',padding:'2px 8px',borderRadius: 'var(--r)'},
};
