import React from 'react';
import { getDemoData, canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { pdfUtils } from '../../services/pdf.js';
import { alertLegacy, confirmLegacy, notifyLegacy, readLegacyStorage, writeLegacyStorage } from '../../legacy/legacyApi.js';
import { ChevronDown, Download, ListChecks } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { useSelection } from '../../hooks/useSelection.js';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { exportRowsToXlsx } from '../../utils/exportXlsx.js';
import { userDisplay } from '../../utils/userDisplay.js';
import GestesTete from '../../components/ui/GestesTete.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { Btn, ChoixFiltre, Panneau } from '../../components/ui/index.jsx';
import { CouleursPertes } from './CartesPertes.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import './pertes.css';
import PastillePoints, { porteurPoints } from '../points/PastillePoints.jsx';
import { usePastillesPoints } from '../points/IndicateursPoints.jsx';
import { BoutonActions, Choix, Fenetre, fen, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import { normalizeSearch } from '../../utils/searchText.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { datePerte, periodePertes, totauxPertes, unitePerte } from './calculPertes.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { peutValider } from '../../utils/reglagesModules.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { PertesFrequentes } from './DeclarationRapide.jsx';

// Choix exclusif en mots (motif, unité) : un toucher au lieu des deux d'une
// liste déroulante, même valeur écrite. data-choix-<nom> : crochet du banc.
function ChoixTuiles({ nom, libelle, valeur, options, onChange }) {
  const idLibelle = `pertes-${nom}`;
  return (
    <div style={{ ...pts.field, gridColumn: '1/-1' }}>
      <div id={idLibelle} style={pts.fieldLabel}>{libelle}</div>
      <div role="radiogroup" aria-labelledby={idLibelle} className="mots">
        {options.map(o => {
          const choisi = valeur === o;
          return (
            <button key={o} type="button" role="radio" aria-checked={choisi} {...{ [`data-choix-${nom}`]: o }} onClick={() => onChange(o)}>{o}</button>
          );
        })}
      </div>
    </div>
  );
}

// PERTES
// Le module s'ouvre sur le registre. En tête, « Déclarer une perte » (le formulaire de
// déclaration) et « Exporter » (la fenêtre de choix) ; puis la rangée de
// couleur (CartesPertes.jsx), les produits fréquents, à déclarer en deux
// touches, et le registre. Au téléphone, les produits fréquents passent avant
// les chiffres (pertes.css). Valider, supprimer et sélectionner restent au
// droit « gérer ». La zone capturée par l'export (pertes-print) ne change pas.
const Pertes = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  // Jour de Zurich, pas d'UTC : une perte déclarée entre minuit et 1 h (2 h en
  // été) prenait la date de la veille, et la date est repliée depuis le lot B.
  const todayStr = zurichToday();
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  // Pastille « +N » du geste qui rapporte (lot P3), seulement si le système
  // des points est allumé et que la personne participe.
  const pastilles = usePastillesPoints();
  const [pertes, setPertes] = React.useState(() => legacySB ? [] : readLegacyStorage('sc_pertes', demoData.pertes));
  const [showForm, setShowForm] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [motifFilter, setMotifFilter] = React.useState('Tous');
  // Motifs et valideurs de la maison (Réglages > Pertes) ; sans réglage, ceux
  // d'avant : la liste d'origine et le droit « Modifier » des Pertes.
  const { reglages: reglagesPertes } = useReglagesModule(etablissement?.id || null, 'pertes');
  const motifDefaut = reglagesPertes.motifs[0] || 'Autre';
  const [form, setForm] = React.useState({ date: todayStr, produit:'', quantite:'', unite:'kg', valeurUnit:'', motif: motifDefaut, categorie:'Légumes', commentaire:'' });
  // Lot B (moitié des gestes) : un produit pris dans le catalogue apporte son
  // prix et son unité ; la valeur unitaire, la date, la catégorie et le
  // commentaire se replient alors sous « Plus de détails ».
  const [prixDuCatalogue, setPrixDuCatalogue] = React.useState(false);
  const [details, setDetails] = React.useState(false);
  const perms = getPermissionsForRole(user.role);
  const sel = useSelection();
  const [bulkBusy, setBulkBusy] = React.useState(false);

  // ─── Catalogue produits (pour autocomplétion à la déclaration de perte) ───
  const [catalogue, setCatalogue] = React.useState([]);
  const [autocompleteFocus, setAutocompleteFocus] = React.useState(-1);
  const [autocompleteOpen, setAutocompleteOpen] = React.useState(false);
  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    legacySB.db.listProduits(etabId)
      .then(ps => { if (mounted) setCatalogue(ps || []); })
      .catch(err => console.warn('[Pertes] catalogue load failed', err));
    const unsub = legacySB.realtime.subscribeReload('produits', async () => {
      try {
        const ps = await legacySB.db.listProduits(etabId);
        if (mounted) setCatalogue(ps || []);
      } catch(e) {}
    });
    return () => { mounted = false; unsub && unsub(); };
  }, [etabId]);

  // ═══ Load Supabase + Realtime ═══
  React.useEffect(() => {
    if (!legacySB) return;
    let unsub = null, mounted = true;
    (async () => {
      try {
        const ps = await legacySB.db.listPertes(etabId);
        if (mounted) setPertes(ps);
      } catch (err) { console.error('[Pertes load]', err); }
    })();
    unsub = legacySB.realtime.subscribeReload('pertes', async () => {
      try { const ps = await legacySB.db.listPertes(etabId); if (mounted) setPertes(ps); } catch(e) {}
    });
    return () => { mounted = false; unsub && unsub(); };
  }, [etabId]);

  React.useEffect(() => { demoData.pertes = pertes; if (!legacySB) writeLegacyStorage('sc_pertes', pertes); }, [pertes]);

  // Un motif retiré par la maison ne reste pas choisi dans le formulaire.
  React.useEffect(() => {
    setForm(f => (reglagesPertes.motifs.includes(f.motif) ? f : { ...f, motif: reglagesPertes.motifs[0] || 'Autre' }));
  }, [reglagesPertes.motifs]);
  const canManage = canManageModule(user.role, 'pertes');
  const peutValiderPertes = peutValider(reglagesPertes.valideurs, user.role, canManage);
  const colonnesAction = canManage || peutValiderPertes;

  const supprimer = async (id) => {
    if (!canManage || !confirmLegacy('Voulez-vous supprimer cette perte ?')) return;
    if (legacySB) {
      try { await legacySB.db.deletePerte(id); }
      catch (err) { notifyLegacy(messageErreur(err, 'pertes'), 'error'); return; }
    }
    setPertes(prev => prev.filter(p => p.id !== id));
  };

  // ─── Mode sélection : suppression et export en lot ───
  const supprimerSelection = async () => {
    if (!canManage || sel.count === 0) return;
    if (!confirmLegacy(sel.count > 1 ? `Voulez-vous supprimer ${sel.count} pertes ?` : 'Voulez-vous supprimer cette perte ?')) return;
    setBulkBusy(true);
    const faites = new Set();
    for (const id of Array.from(sel.ids)) {
      if (legacySB) {
        try { await legacySB.db.deletePerte(id); faites.add(id); }
        catch (err) { console.error('[deletePerte]', err); }
      } else { faites.add(id); }
    }
    const echecs = sel.count - faites.size;
    setPertes(prev => prev.filter(p => !faites.has(p.id)));
    setBulkBusy(false);
    sel.exit();
    notifyLegacy(echecs ? `Pertes supprimées : ${faites.size}. Échecs : ${echecs}.` : `Pertes supprimées : ${faites.size}.`, echecs ? 'warning' : 'success');
  };

  const exporterSelection = async () => {
    const rows = pertesEtab.filter(p => sel.ids.has(p.id));
    if (!rows.length) return;
    setBulkBusy(true);
    const headers = ['Date', 'Produit', 'Motif', 'Catégorie', 'Quantité', 'Unité', 'Valeur unitaire (CHF)', 'Valeur totale (CHF)', 'Statut', 'Commentaire'];
    const data = rows.map(p => [
      p.date, p.produit, p.motif, p.categorie, p.quantite, p.unite,
      p.valeurUnit, Number((p.quantite * p.valeurUnit).toFixed(2)),
      p.valide ? 'Validé' : 'À valider', p.commentaire || '',
    ]);
    try {
      await exportRowsToXlsx(`pertes-${todayStr}.xlsx`, 'Pertes', headers, data, [12, 28, 18, 16, 10, 10, 18, 18, 12, 30]);
      notifyLegacy(`Pertes exportées en Excel : ${rows.length}.`, 'success');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu exporter vos données. ${messageErreur(err, 'pertes')}`, 'error');
    }
    setBulkBusy(false);
  };

  // Filtre : les motifs de la maison, plus ceux des pertes déjà déclarées
  // sous un motif retiré depuis (elles restent trouvables).
  const MOTIFS = ['Tous', ...reglagesPertes.motifs, ...[...new Set(pertes.map(p => p.motif).filter(Boolean))].filter(m => !reglagesPertes.motifs.includes(m))];
  const CATS = ['Viandes','Poissons','Légumes','Fruits','Épicerie sèche','Produits laitiers','Préparations','Fonds & sauces','Vins & alcools','Autres'];
  const UNITES = ['kg','g','L','ml','portions','pièces','bottes','unités'];

  // Mapping des catégories du catalogue (CATEGORIES_PRODUITS) vers celles de Pertes (CATS).
  // Les libellés diffèrent légèrement : on ramène toujours sur une catégorie existante de Pertes
  // pour éviter qu'une valeur "Viandes & Volailles" ne casse le select.
  const mapCatalogueToPertesCat = (catalogueCat) => {
    if (!catalogueCat) return 'Autres';
    const map = {
      'Viandes & Volailles': 'Viandes',
      'Poissons & Fruits de mer': 'Poissons',
      'Légumes & Fruits': 'Légumes',
      'Produits laitiers': 'Produits laitiers',
      'Épicerie sèche': 'Épicerie sèche',
      'Épices & Condiments': 'Épicerie sèche',
      'Vins & Spiritueux': 'Vins & alcools',
      'Boissons': 'Vins & alcools',
      'Pâtisserie & Boulangerie': 'Épicerie sèche',
      'Autres': 'Autres',
    };
    return map[catalogueCat] || 'Autres';
  };

  // Filtrer par établissement courant
  const pertesEtab = pertes.filter(p => (p.etablissementId || 'etab-1') === etabId);

  const filtered = pertesEtab.filter(p =>
    (motifFilter === 'Tous' || p.motif === motifFilter) &&
    (search === '' || normalizeSearch(p.produit).includes(normalizeSearch(search)))
  );

  // Total et répartition sur le même ensemble filtré : la répartition divisait
  // toutes les pertes par le total filtré (« Infinity% » sur un filtre vide).
  // Calcul partagé avec les Statistiques (calculPertes.js, D3).
  const { valeur: totalValeur, parCategorie } = totauxPertes(filtered);

  const handleSubmit = async () => {
    if (!form.produit || !form.quantite || !form.valeurUnit) { alertLegacy('Il vous reste des champs obligatoires à remplir.'); return; }
    const newPerte = { id:`pt${Date.now()}`, ...form, etablissementId: etabId, quantite:parseFloat(form.quantite), valeurUnit:parseFloat(form.valeurUnit), declarePar:user.id, valide:false };
    if (legacySB) {
      try { await legacySB.db.upsertPerte(newPerte); }
      catch (err) { notifyLegacy(messageErreur(err, 'pertes'), 'error'); return; }
    }
    setPertes([newPerte, ...pertes]);
    setShowForm(false);
    setForm({ date: todayStr, produit:'', quantite:'', unite:'kg', valeurUnit:'', motif: motifDefaut, categorie:'Légumes', commentaire:'' });
    setPrixDuCatalogue(false);
    setDetails(false);
  };

  const valider = async (id) => {
    const p = pertes.find(x => x.id === id);
    if (!p || !peutValiderPertes) return;
    const updated = { ...p, valide: true, validePar: user.id };
    if (legacySB) {
      try { await legacySB.db.upsertPerte(updated); }
      catch (err) { notifyLegacy(messageErreur(err, 'pertes'), 'error'); return; }
    }
    setPertes(pertes.map(x => x.id===id ? updated : x));
  };

  const printPertes = () => {
    if (!pdfUtils?.printElement) {
      notifyLegacy('L’export PDF n’est pas disponible pour le moment.', 'error');
      return;
    }
    pdfUtils.printElement('pertes-print', 'Registre des pertes', { etablissement });
  };

  const exportPertes = () => {
    if (!pdfUtils?.exportElementToPdf) {
      notifyLegacy('L’export PDF n’est pas disponible pour le moment.', 'error');
      return;
    }
    pdfUtils.exportElementToPdf('pertes-print', 'pertes.pdf', { etablissement, title: 'Registre des pertes' });
  };
  const exportsRegistre = [
    { titre: 'Télécharger le PDF', detail: 'Le registre de la période affichée.', onClick: exportPertes },
    { titre: 'Imprimer', detail: "Le même registre, envoyé à l’imprimante.", onClick: printPertes },
  ];

  return (
    <div style={pts.root}>
      <div className="pertes-page">
      <div className="pile pertes-pile">
      <div className="pile-tete pertes-tete no-print">
        <span className="couleur-sous">{formatDateLongue(zurichToday())}</span>
        {Boolean(perms.pertes) && (
          <Btn variant="primary" data-tuto="pertes-declarer" onClick={() => setShowForm(true)}>
            Déclarer une perte<PastillePoints n={pastilles.pastille('perte_declaree')} coin="plein" />
          </Btn>
        )}
      </div>

      <CouleursPertes
        pertes={filtered}
        aujourdhui={zurichToday()}
        totalValeur={totalValeur}
        periode={periodePertes(filtered)}
        declarations={filtered.length}
        nonValidees={pertesEtab.filter(p=>!p.valide).length}
        parCategorie={parCategorie}
      />

      {/* Deux touches : le produit, puis « Déclarer » (plan 15, lot 4). */}
      {Boolean(perms.pertes) && <PertesFrequentes etablissement={etablissement} user={user} />}

      {/* Filtres du registre : la loupe et le motif dans une liste. */}
      <div style={pts.header} className="pertes-filtres">
        <div style={pts.headerLeft}>
          <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher un produit…" />
          <ChoixFiltre
            libelle="Motif"
            valeur={motifFilter}
            defaut="Tous"
            onChange={setMotifFilter}
            options={MOTIFS.map(m => ({ id: m, label: m === 'Tous' ? 'Tous les motifs' : m }))}
          />
        </div>
        {!sel.active && (
          <div className="module-actions">
            <GestesTete id="pertes-gestes" titre="Pertes" gestes={[
              canManage && { titre: 'Sélectionner', Icone: ListChecks, onClick: sel.enter },
              { titre: 'Exporter le registre', Icone: Download, choix: exportsRegistre },
            ]}>
              {canManage && <Btn onClick={sel.enter}>Sélectionner</Btn>}
              <BoutonActions id="pertes-exporter" className="ui-btn ui-btn--ghost" style={stFenetre.secondaire} label="Exporter" titre="Exporter le registre des pertes" sections={[{ items: exportsRegistre }]} />
            </GestesTete>
            <BoutonRegler section="pertes" user={user} etablissement={etablissement} />
          </div>
        )}
      </div>
      {/* Barre d'outils du mode sélection */}
      {sel.active && (
        <SelectionToolbar
          count={sel.count}
          total={filtered.length}
          allSelected={sel.count > 0 && sel.count === filtered.length}
          onToggleAll={() => (sel.count === filtered.length ? sel.clear() : sel.selectAll(filtered.map(p => p.id)))}
          onDelete={supprimerSelection}
          onExport={exporterSelection}
          exportLabel="Exporter Excel"
          onCancel={sel.exit}
          busy={bulkBusy}
        />
      )}

      {/* Registre : la zone capturée par l'export, dont le contenu et les
          styles en ligne ne changent pas. */}
      <Panneau style={pts.registre}>
      <div
        style={{ ...pts.tableWrap, ...(sel.active ? { '--c-choix': '44px' } : null), ...(colonnesAction ? { '--c-gestes': '64px 58px' } : null) }}
        id="pertes-print" className="grid-table-scroll grid-table-scroll--fiches pertes-registre"
      >
        {/* Colonnes dynamiques : les 2 colonnes d'action n'existent que pour les
            rôles gestionnaires, sinon les cellules débordent sur une ligne implicite. */}
        <div className="grid-table-row" style={{ ...pts.tableHead, gridTemplateColumns: (sel.active ? '44px ' : '') + '90px 2fr 1.2fr 1fr 90px 100px 100px 90px' + (colonnesAction ? ' 80px 80px' : '') }}>
          {sel.active && <span className="no-print" />}
          <span>Date</span>
          <span>Produit</span>
          <span>Motif</span>
          <span>Catégorie</span>
          <span style={{textAlign:'right'}}>Quantité</span>
          <span style={{textAlign:'right'}}>Valeur</span>
          <span>Déclaré par</span>
          <span>Statut</span>
          {colonnesAction && <span/>}
          {colonnesAction && <span/>}
        </div>
        {filtered.length === 0 && <div style={{padding:'20px 18px', color:'var(--text2)', fontSize: 'var(--t2)'}}>Nous n’avons trouvé aucune perte pour ces critères.</div>}
        {(filtered || []).map(p => {
          const emp = userDisplay(p.declarePar);
          const role = emp.role ? demoData.roles[emp.role] : null;
          const valeur = (p.quantite * p.valeurUnit).toFixed(2);
          const canVal = peutValiderPertes && !p.valide;
          return (
            <div key={p.id} className="grid-table-row" style={{
              ...pts.tableRow,
              gridTemplateColumns: (sel.active ? '44px ' : '') + '90px 2fr 1.2fr 1fr 90px 100px 100px 90px' + (colonnesAction ? ' 80px 80px' : ''),
              ...(sel.active && sel.isSelected(p.id) ? { background: 'var(--bg)' } : {}),
            }}>
              {sel.active && (
                <label className="no-print" data-col="choix" style={pts.caseCible}>
                  <input
                    type="checkbox"
                    aria-label={p.produit}
                    checked={sel.isSelected(p.id)}
                    onChange={() => sel.toggle(p.id)}
                    style={{ width: 24, height: 24, margin: 0, cursor: 'pointer' }}
                  />
                </label>
              )}
              <span data-col="detail" style={pts.cell} data-no-translate>{datePerte(p.date, todayStr)}</span>
              <span data-col="nom" style={{...pts.cellBold, flex:2}}>
                {p.produit}
                {p.commentaire && <div style={{fontSize: 'var(--t1)',color:'var(--text2)',fontWeight: 'var(--g1)',marginTop:1}} data-no-translate>{p.commentaire}</div>}
              </span>
              <span data-col="detail" style={pts.cell}><span style={pts.motifTag}>{p.motif}</span></span>
              <span data-col="detail" style={pts.cell}>{p.categorie}</span>
              <span data-col="detail" style={{...pts.cell,textAlign:'right'}}>{p.quantite} {unitePerte(p.quantite, p.unite)}</span>
              <span data-col="chiffre" style={{...pts.cell,textAlign:'right',color:'var(--danger-strong)',fontWeight: 'var(--g2)'}}>−CHF {valeur}</span>
              <span data-col="detail" style={pts.cell}>
                <div style={{display:'flex',alignItems:'center',gap:6}}>
                  <div style={{...pts.empDot, background:role?.couleur}} data-role-couleur="initiales" data-no-translate>{emp.avatar}</div>
                  <span style={{fontSize: 'var(--t1)'}} data-no-translate>{emp.found ? emp.prenom : emp.name}</span>
                </div>
              </span>
              <span data-col="detail" style={pts.cell}>
                <span data-statut={p.valide ? 'valide' : 'attente'} style={{...pts.badge, background:p.valide?'var(--success-bg)':'var(--warning-bg)', color:p.valide?'var(--success-text)':'var(--warning-text)'}}>
                  {p.valide ? 'Validé' : 'À valider'}
                </span>
              </span>
              {colonnesAction && (
                <span data-col="action">
                  {canVal && <button style={pts.valBtn} onClick={()=>valider(p.id)}>Valider</button>}
                </span>
              )}
              {colonnesAction && !canManage && <span data-col="action-fin"/>}
              {canManage && (
                <span data-col="action-fin">
                  <BoutonActions
                    id={`perte-${p.id}`}
                    label="Gérer"
                    style={pts.gererBtn}
                    titre="Gérer"
                    sousTitre={<span data-no-translate="">{p.produit}, {datePerte(p.date, todayStr)}</span>}
                    sections={[{ items: [{ titre: 'Supprimer', detail: 'Retire cette perte de la liste.', onClick: () => supprimer(p.id) }] }]}
                  />
                </span>
              )}
            </div>
          );
        })}
      </div>

      </Panneau>

      </div>
      </div>

      {/* Modal saisie perte */}
      {showForm && (
        <div className="modal-full-overlay" style={pts.overlay} onClick={() => setShowForm(false)}>
          <div className="modal-full" style={pts.modal} onClick={e=>e.stopPropagation()}>
            <div style={pts.modalHeader}>
              <div style={fen.titre}>Déclarer une perte</div>
              <button type="button" className="ui-fermer" data-tuto="pertes-fermer" aria-label="Fermer" style={pts.closeBtn} onClick={()=>setShowForm(false)}>×</button>
            </div>
            <div style={pts.modalBody}>
              {/* Les champs obligatoires d'abord (produit, quantité, valeur), puis
                  l'unité et le motif en tuiles, la date et le reste : la barre
                  « Enregistrer » reste en bas de la fenêtre, sans défilement. */}
              <div style={pts.formGrid}>
                <div data-tuto="pertes-produit" style={{...pts.field, gridColumn:'1/-1', position: 'relative'}}>
                  <label style={pts.fieldLabel}>
                    Produit *
                  </label>
                  <input
                    style={pts.fieldInput}
                    placeholder="Nom du produit"
                    value={form.produit}
                    autoComplete="off"
                    onChange={e => {
                      setForm({...form, produit: e.target.value});
                      setPrixDuCatalogue(false);
                      setAutocompleteOpen(true);
                      setAutocompleteFocus(-1);
                    }}
                    onFocus={() => setAutocompleteOpen(true)}
                    onBlur={() => setTimeout(() => setAutocompleteOpen(false), 150)}
                    onKeyDown={e => {
                      const q = normalizeSearch(form.produit).trim();
                      const matches = catalogue
                        .filter(p => p.nom && normalizeSearch(p.nom).includes(q))
                        .slice(0, 8);
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setAutocompleteFocus(i => Math.min(i + 1, matches.length - 1));
                        setAutocompleteOpen(true);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setAutocompleteFocus(i => Math.max(i - 1, -1));
                      } else if (e.key === 'Enter' && autocompleteFocus >= 0 && matches[autocompleteFocus]) {
                        e.preventDefault();
                        const p = matches[autocompleteFocus];
                        setForm({
                          ...form,
                          produit: p.nom,
                          categorie: mapCatalogueToPertesCat(p.categorie),
                          unite: p.uniteRef || form.unite,
                          valeurUnit: p.prixUnitaire || form.valeurUnit,
                        });
                        setPrixDuCatalogue(Boolean(p.prixUnitaire));
                        setAutocompleteOpen(false);
                        setAutocompleteFocus(-1);
                      } else if (e.key === 'Escape') {
                        setAutocompleteOpen(false);
                      }
                    }}
                  />
                  {/* Dropdown suggestions */}
                  {autocompleteOpen && form.produit.trim() && catalogue.length > 0 && (() => {
                    const q = normalizeSearch(form.produit).trim();
                    const matches = catalogue
                      .filter(p => p.nom && normalizeSearch(p.nom).includes(q))
                      .slice(0, 8);
                    if (matches.length === 0) return null;
                    return (
                      <div style={{
                        position: 'absolute', top: '100%', left: 0, right: 0,
                        background: 'var(--surface)',
                        borderRadius: 'var(--r)', maxHeight: 280, overflowY: 'auto',
                        boxShadow: 'var(--sh-lg)', zIndex: 10,
                        marginTop: 2,
                      }}>
                        {matches.map((p, i) => (
                          <div
                            key={p.id}
                            onMouseDown={e => {
                              e.preventDefault();
                              setForm({
                                ...form,
                                produit: p.nom,
                                categorie: mapCatalogueToPertesCat(p.categorie),
                                unite: p.uniteRef || form.unite,
                                valeurUnit: p.prixUnitaire || form.valeurUnit,
                              });
                              setPrixDuCatalogue(Boolean(p.prixUnitaire));
                              setAutocompleteOpen(false);
                              setAutocompleteFocus(-1);
                            }}
                            onMouseEnter={() => setAutocompleteFocus(i)}
                            style={{
                              padding: '9px 14px',
                              cursor: 'pointer',
                              background: i === autocompleteFocus ? 'var(--selection)' : 'transparent',
                              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
                            }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' }}>{p.nom}</div>
                              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 1 }}>
                                {p.categorie || 'Autres'}
                                {p.uniteRef && `, ${p.uniteRef}`}
                                {p.fournisseurNom && `, ${p.fournisseurNom}`}
                              </div>
                            </div>
                            {p.prixUnitaire != null && p.prixUnitaire > 0 && (
                              <div style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--lien)', whiteSpace: 'nowrap' }}>
                                {p.prixUnitaire.toFixed(p.prixUnitaire < 1 ? 4 : 2)} CHF/{p.uniteRef}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
                <div style={pts.field}>
                  <label style={pts.fieldLabel}>Quantité *</label>
                  <input type="number" style={pts.fieldInput} placeholder="0" value={form.quantite} onChange={e=>setForm({...form,quantite:e.target.value})}/>
                </div>
                {(!prixDuCatalogue || details) && (
                <div style={pts.field}>
                  <label style={pts.fieldLabel}>Valeur unitaire (CHF) *</label>
                  <input type="number" step="0.01" style={pts.fieldInput} placeholder="0.00" value={form.valeurUnit} onChange={e=>setForm({...form,valeurUnit:e.target.value})}/>
                </div>
                )}
                <ChoixTuiles nom="unite" libelle="Unité" valeur={form.unite} options={UNITES} onChange={u => setForm({ ...form, unite: u })} />
                <ChoixTuiles nom="motif" libelle="Motif *" valeur={form.motif} options={reglagesPertes.motifs} onChange={m => setForm({ ...form, motif: m })} />
                <button type="button" style={pts.plusDetails} aria-expanded={details} onClick={() => setDetails((v) => !v)} data-pertes-details="">
                  <span>Date, catégorie, commentaire</span>
                  <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" style={details ? { transform: 'rotate(180deg)' } : undefined} />
                </button>
                {details && <>
                <div style={pts.field}>
                  <label style={pts.fieldLabel}>Date *</label>
                  <input type="date" style={pts.fieldInput} value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/>
                </div>
                <div style={pts.field}>
                  <label style={pts.fieldLabel}>Catégorie</label>
                  <select style={pts.fieldInput} value={form.categorie} onChange={e=>setForm({...form,categorie:e.target.value})}>
                    {CATS.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div style={{...pts.field, gridColumn:'1/-1'}}>
                  <label style={pts.fieldLabel}>Commentaire</label>
                  <textarea style={{...pts.fieldInput, resize:'vertical', minHeight:70}} value={form.commentaire} onChange={e=>setForm({...form,commentaire:e.target.value})} placeholder="Précisions éventuelles…"/>
                </div>
                </>}
              </div>
              {form.quantite && form.valeurUnit && (
                <div style={pts.previewVal}>
                  Valeur estimée : <strong style={{color:'var(--danger-strong)'}}>−CHF {(parseFloat(form.quantite||0)*parseFloat(form.valeurUnit||0)).toFixed(2)}</strong>
                </div>
              )}
            </div>
            <div style={pts.barreForm}>
              <Btn variant="ghost" onClick={()=>setShowForm(false)}>Annuler</Btn>
              <Btn variant="primary" data-tuto="pertes-enregistrer" onClick={handleSubmit}>Enregistrer la perte</Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const pts = {
  // Case de sélection : le label est la cible, 44 x 44 (règle de l'iPad).
  caseCible:{display:'flex',alignItems:'center',justifyContent:'center',width:44,height:44,cursor:'pointer'},
  plusDetails:{gridColumn:'1/-1',justifySelf:'start',display:'inline-flex',alignItems:'center',gap:8,minHeight:44,padding:0,background:'transparent',borderWidth:0,borderStyle:'none',color:'var(--text2)',fontSize:'var(--t2)',fontWeight:'var(--g2)',fontFamily:'var(--font)',cursor:'pointer'},
  root:{display:'flex',flexDirection:'column',gap:16},
  // Bandeau du registre (Panneau) : le tableau défile dedans.
  registre:{padding:0,minWidth:0},
  header:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'},
  // Une seule ligne : loupe + onglets de motifs qui coulissent (pas d'empilement).
  headerLeft:{display:'flex',alignItems:'center',gap:8,minWidth:0,maxWidth:'100%'},
  tableWrap:{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--r)', boxShadow: 'var(--sh-xs)',overflow:'hidden'},
  tableHead:{display:'grid',gridTemplateColumns:'90px 2fr 1.2fr 1fr 90px 100px 100px 90px 80px',padding:'9px 18px',background:'var(--bg)',fontSize: 'var(--t1)',fontWeight: 'var(--g3)',color:'var(--text2)',borderBottom:'1px solid var(--rule-soft)',gap:10},
  tableRow:{display:'grid',gridTemplateColumns:'90px 2fr 1.2fr 1fr 90px 100px 100px 90px 80px',padding:'12px 18px',borderBottom:'1px solid var(--rule-soft)',gap:10,alignItems:'center'},
  cell:{fontSize: 'var(--t2)',color:'var(--text)'},
  cellBold:{fontSize: 'var(--t2)',fontWeight: 'var(--g2)',color:'var(--text)'},
  badge:{display:'inline-block',padding:'3px 9px',borderRadius: 'var(--r)',fontSize: 'var(--t1)',fontWeight: 'var(--g2)'},
  motifTag:{fontSize: 'var(--t1)',background:'var(--selection)',color:'var(--text2)',padding:'2px 8px',borderRadius: 'var(--r)',fontWeight: 'var(--g2)'},
  empDot:{width:22,height:22,borderRadius: 'var(--r)',display:'flex',alignItems:'center',justifyContent:'center',color:'#fff',fontWeight: 'var(--g3)',fontSize: 'var(--t1)',flexShrink:0},
  valBtn:{background: 'transparent',border: 'none',color:'var(--success-text)',borderRadius: 'var(--r)',padding:'4px 0',fontSize: 'var(--t2)',fontWeight: 'var(--g3)',cursor:'pointer',fontFamily:'var(--font)'},
  gererBtn:{background: 'transparent',border: 'none',color:'var(--lien)',borderRadius: 'var(--r)',padding:'4px 0',fontSize: 'var(--t2)',fontWeight: 'var(--g3)',cursor:'pointer',fontFamily:'var(--font)'},
  overlay:{position:'fixed',inset:0,background:'rgba(0,0,0,0.4)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:1000},
  // Les champs défilent, la barre d'action reste au bas de la fenêtre (les
  // tuiles allongent le formulaire) ; sur téléphone, .modal-full la passe en
  // plein écran.
  modal:{...fen.cadre,width:520,maxWidth:'90vw'},
  barreForm:fen.pied,
  modalHeader:fen.entete,
  closeBtn:fen.fermer,
  modalBody:fen.corps,
  // Plancher a 200px : un input[type=date] rendu par iOS occupe ~192px et
  // refuse de rétrécir sous cette taille. Avec deux colonnes cote a cote sur
  // un telephone, la colonne de droite (Motif, Unite, Categorie) partait hors
  // ecran. Au-dessus de 200px de place par colonne on garde deux colonnes,
  // en dessous elles s'empilent.
  formGrid:{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))',gap:14},
  field:{display:'flex',flexDirection:'column',gap:6},
  fieldLabel:{fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--text2)'},
  fieldInput:{padding:'9px 12px',borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',color:'var(--text)',background:'var(--surface)',fontFamily:'var(--font)',outline:'none'},
  previewVal:{fontSize: 'var(--t3)',color:'var(--text)',marginTop:16},
};

export default Pertes;
