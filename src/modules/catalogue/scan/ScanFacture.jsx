import React from 'react';
import { notifyLegacy } from '../../../legacy/legacyApi.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { buildProduitIndex, resolvePrixProduit } from '../../../services/prixResolution.js';
import {
  buildAliasIndex, rapprocherLigne, calculerImpact, estApplicable,
  planScanWrites, prixUnitaireDepuisLigne, SEUIL_ECART_PCT,
} from './scanFactureLogic.js';
import { estPdf } from './pdfFacture.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { prixAffiche } from '../prixAffiche.js';
import { Anneau, Btn, Etat } from '../../../components/ui/index.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import SegmentedTabs from '../../../components/ui/SegmentedTabs.jsx';
import { jouer } from '../../../utils/mouvement.js';

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Écran de lecture d'une facture fournisseur par photo.
//
// Principe de sûreté : l'IA propose, la personne tranche, et RIEN n'est écrit avant
// le bouton de validation. Un OCR qui écrirait seul dans le catalogue de
// production serait une bombe : un chiffre mal lu se propage aux recettes.
//
// Props : etabId, fournisseurs, catalogue, legacySB, user, onClose, onDone

const PILES = [
  { id: 'reconnues', label: 'Reconnues',    hint: 'Ces produits sont dans votre catalogue. Vérifiez les prix, puis mettez-les à jour.' },
  { id: 'confirmer', label: 'À confirmer',  hint: 'Choisissez le bon produit. Votre choix est retenu pour les prochaines factures.' },
  { id: 'nouveaux',  label: 'Nouveaux',     hint: 'Ces produits ne sont pas dans votre catalogue. Créez leur fiche s’ils doivent y entrer.' },
  { id: 'ignorees',  label: 'Ignorées',     hint: 'Frais de port, consigne, TVA : rien à mettre à jour.' },
];

const francs = (n) => (Number.isFinite(Number(n)) ? `CHF\u00a0${Number(n).toFixed(2)}` : '');

export default function ScanFacture({ etabId, fournisseurs, catalogue, legacySB, user, onClose, onDone }) {
  const [etape, setEtape] = React.useState('capture'); // capture | analyse | revue
  const [fichiers, setFichiers] = React.useState([]);
  const [apercus, setApercus] = React.useState([]);
  const [fournisseurId, setFournisseurId] = React.useState('');
  const [entete, setEntete] = React.useState(null);
  const [lignes, setLignes] = React.useState([]);
  const [pile, setPile] = React.useState('reconnues');
  const [erreur, setErreur] = React.useState('');
  const [progress, setProgress] = React.useState(null);
  const [extra, setExtra] = React.useState([]); // produits créés en séance
  const fileRef = React.useRef(null);
  const cameraRef = React.useRef(null);
  const abortRef = React.useRef(false);
  const [aChanger, setAChanger] = React.useState(null); // ligne reconnue dont on change le produit
  const choixFournisseur = React.useRef(null);
  // Fermée pendant l'écriture, la fenêtre laisse les prix finir : la fin se dit
  // par un message, sans refermer un scan ouvert entre-temps.
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);

  const catalogueComplet = React.useMemo(() => [...(catalogue || []), ...extra], [catalogue, extra]);
  const produitIndex = React.useMemo(() => buildProduitIndex(catalogueComplet), [catalogueComplet]);
  const produitParNom = React.useMemo(() => {
    const m = new Map();
    catalogueComplet.forEach(p => { if (p?.nom && !m.has(p.nom)) m.set(p.nom, p); });
    return m;
  }, [catalogueComplet]);
  const nomsCatalogue = React.useMemo(
    () => [...produitParNom.keys()].sort((a, b) => a.localeCompare(b)),
    [produitParNom],
  );

  // Les aperçus sont des URL d'objet : sans révocation, chaque photo reprise
  // laisse un blob en mémoire pour toute la session. Un PDF n'a pas d'aperçu
  // image, on affiche une vignette de fichier à la place.
  React.useEffect(() => () => apercus.forEach(a => a.url && URL.revokeObjectURL(a.url)), [apercus]);

  const rafraichirApercus = (nouveaux) => {
    setFichiers(nouveaux);
    setApercus(prev => {
      prev.forEach(a => a.url && URL.revokeObjectURL(a.url));
      return nouveaux.map(f => (estPdf(f)
        ? { pdf: true, nom: f.name, url: null }
        : { pdf: false, nom: f.name, url: URL.createObjectURL(f) }));
    });
  };
  const ajouterPhotos = (liste) => rafraichirApercus([...fichiers, ...liste].slice(0, 5));
  const retirerPhoto = (idx) => rafraichirApercus(fichiers.filter((_, i) => i !== idx));

  // ── Analyse ──
  const analyser = async () => {
    if (!fichiers.length) return;
    setEtape('analyse');
    setErreur('');
    try {
      const { parseFacture } = await import('../../../services/aiService.js');
      const fournHint = fournisseurs.find(f => f.id === fournisseurId)?.nom || '';
      const res = await parseFacture(fichiers, fournHint ? { fournisseurHint: fournHint } : {});

      // Le fournisseur choisi prime : c'est lui qui porte les alias et les
      // références. Celui lu sur la facture ne sert qu'à le deviner.
      let fId = fournisseurId;
      if (!fId && res.fournisseur) {
        const q = normalizeSearch(res.fournisseur);
        const trouve = (fournisseurs || []).find(f => normalizeSearch(f.nom) === q)
          || (fournisseurs || []).find(f => normalizeSearch(f.nom).includes(q) || q.includes(normalizeSearch(f.nom)));
        if (trouve) { fId = trouve.id; setFournisseurId(trouve.id); }
      }

      const alias = await legacySB.db.listProduitAliasEtab(etabId).catch(() => []);
      const aliasIndex = buildAliasIndex(alias);
      const ctx = { catalogue: catalogueComplet, aliasIndex, produitIndex, fournisseurId: fId };
      const rapprochees = res.lignes.map(l => {
        const r = rapprocherLigne(l, ctx);
        // Pré-cochée seulement si le produit est certain ET le prix exploitable.
        return { ...r, applique: (r.statut === 'alias' || r.statut === 'auto') && estApplicable(r) };
      });

      setEntete(res);
      setLignes(rapprochees);
      const premiere = PILES.find(p => rapprochees.some(l => pileDe(l) === p.id));
      setAChanger(null);
      setPile(premiere ? premiere.id : 'reconnues');
      setEtape('revue');
      if (!rapprochees.length) setErreur("Nous n’avons pas pu lire les lignes de produits sur ces photos.");
    } catch (e) {
      setErreur(messageErreur(e, 'lecture de facture'));
      setEtape('capture');
    }
  };

  const pileDe = (l) => {
    if (l.statut === 'ignoree') return 'ignorees';
    if (l.statut === 'alias' || l.statut === 'auto') return 'reconnues';
    if (l.statut === 'ambigu') return 'confirmer';
    return 'nouveaux';
  };

  const majLigne = (id, patch) => setLignes(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)));

  // Choisir un produit ne change PAS le statut de la ligne : elle resterait
  // sinon dans la pile où on la traite, et disparaîtrait sous le curseur au
  // moment même du clic. Le statut sert aussi à savoir s'il faut apprendre un
  // alias, ce qui n'est vrai que pour une ligne non reconnue au départ.
  const choisirProduit = (id, produit) => {
    setLignes(prev => prev.map(l => {
      if (l.id !== id) return l;
      const suivant = { ...l, produit };
      return { ...suivant, applique: produit ? estApplicable(suivant) : false };
    }));
  };

  const creerProduit = async (ligne) => {
    if (!legacySB) return;
    // Le document donne déjà sa quantité en unité de base : le produit hérite
    // directement de cette unité de référence, sans conversion à refaire.
    const uniteRef = ['g', 'ml', 'pcs'].includes(ligne.uniteTotale) ? ligne.uniteTotale : 'pcs';
    const prix = prixUnitaireDepuisLigne(ligne);
    try {
      const row = await legacySB.db.upsertProduit({
        etablissementId: etabId,
        nom: ligne.libelle,
        categorie: 'Autres',
        uniteRef,
        prixUnitaire: prix ?? null,
        referenceFourn: ligne.referenceFourn || null,
        conditionnement: ligne.conditionnement || null,
        fournisseurId: fournisseurId || null,
        actif: true,
      });
      const produit = {
        id: row?.id, nom: ligne.libelle, uniteRef, categorie: 'Autres',
        prixUnitaire: prix ?? 0, prixUnitaireManuel: prix ?? 0,
        fournisseurs: [], allergenes: [], strategiePrix: 'max', prixVerrouille: false,
      };
      setExtra(prev => [...prev, produit]);
      choisirProduit(ligne.id, produit);
      notifyLegacy(`« ${ligne.libelle} » créé au catalogue.`, 'success');
    } catch (e) {
      notifyLegacy(`Nous n’avons pas pu terminer la création. ${messageErreur(e, 'lecture de facture')}`, 'error');
    }
  };

  // ── Validation : c'est ici, et seulement ici, qu'on écrit ──
  const valider = async () => {
    if (!legacySB) return;
    if (!fournisseurId) {
      notifyLegacy('Choisissez le fournisseur de cette facture.', 'warning');
      jouer(choixFournisseur.current, 'secousse');
      choixFournisseur.current?.focus();
      return;
    }
    const aAppliquer = lignes.filter(l => l.applique && estApplicable(l));
    if (!aAppliquer.length) { notifyLegacy('Vous n’avez aucune ligne à appliquer.', 'info'); return; }

    abortRef.current = false;
    const scanId = 'scan-' + Date.now();
    const plan = planScanWrites(lignes, {
      scanId,
      fournisseurId,
      dateFacture: entete?.dateFacture,
      userId: user?.id,
    });

    const total = plan.refs.length;
    setProgress({ done: 0, total, echecs: 0 });

    // Session enregistrée d'abord : si l'écriture des prix casse en cours de
    // route, il reste une trace de ce qui a été tenté.
    try {
      await legacySB.db.upsertScanFacture({
        id: scanId, etablissementId: etabId, fournisseurId,
        statut: 'brouillon',
        dateFacture: entete?.dateFacture || null,
        numeroFacture: entete?.numeroFacture || null,
        totalFacture: entete?.totalHT ?? null,
        lignes: lignes.map(l => ({
          libelle: l.libelle, referenceFourn: l.referenceFourn, statut: l.statut,
          produitId: l.produit?.id || null, prixAchat: l.prixAchat,
          quantiteCond: l.quantiteCond, uniteCond: l.uniteCond,
          applique: !!l.applique, issues: l.issues,
        })),
        nbLignes: lignes.length,
        nbAppliquees: total,
        createdBy: user?.id || null,
      });
    } catch (e) {
      setProgress(null);
      notifyLegacy(`Nous n’avons pas pu enregistrer votre session. ${messageErreur(e, 'lecture de facture')}`, 'error');
      return;
    }

    let done = 0, echecs = 0;
    for (let i = 0; i < plan.refs.length; i++) {
      if (abortRef.current) break;
      try {
        await legacySB.db.upsertProduitFournisseurParCouple(plan.refs[i]);
        await legacySB.db.ajouterPrixHistorique(plan.historique[i]);
        await legacySB.db.upsertProduit({
          id: plan.refs[i].produitId,
          ...produitIndex.get(plan.refs[i].produitId),
          prixMajLe: new Date().toISOString(),
        });
      } catch (e) {
        echecs += 1;
        console.error('[ScanFacture] ligne', plan.refs[i]?.produitId, e);
      }
      done += 1;
      setProgress({ done, total, echecs });
    }

    // Les alias en dernier : ils ne valent que si les prix sont passés, et un
    // alias raté n'invalide pas une mise à jour de prix réussie.
    for (const a of plan.aliasACreer) {
      if (abortRef.current) break;
      try { await legacySB.db.upsertProduitAlias(a); } catch (e) { /* non bloquant */ }
    }

    const interrompu = abortRef.current;
    if (!interrompu && !echecs) {
      try {
        await legacySB.db.upsertScanFacture({
          id: scanId, etablissementId: etabId, fournisseurId, statut: 'valide',
          dateFacture: entete?.dateFacture || null,
          numeroFacture: entete?.numeroFacture || null,
          totalFacture: entete?.totalHT ?? null,
          lignes: [], nbLignes: lignes.length, nbAppliquees: done,
          createdBy: user?.id || null,
        });
      } catch (e) { /* la session reste en brouillon, les prix sont passés */ }
    }

    setProgress(null);
    if (echecs) notifyLegacy(`${done - echecs} prix mis à jour, ${echecs} en échec.`, 'warning');
    else if (interrompu) notifyLegacy(`Arrêté : ${done} prix mis à jour sur ${total}.`, 'info');
    else notifyLegacy(`${done} prix mis à jour.`, 'success');

    if (onDone) await onDone();
    if (!interrompu && !echecs && ouvert.current) onClose();
  };

  const parPile = React.useMemo(() => {
    const m = { reconnues: [], confirmer: [], nouveaux: [], ignorees: [] };
    lignes.forEach(l => m[pileDe(l)].push(l));
    return m;
  }, [lignes]);

  const nbApplique = lignes.filter(l => l.applique && estApplicable(l)).length;

  // Deux lignes cochées qui visent le MÊME produit chez le MÊME fournisseur ne
  // peuvent pas coexister : produit_fournisseurs porte un index unique sur le
  // couple, la seconde écriture écraserait la première sans rien dire. On refuse
  // d'appliquer tant que le conflit n'est pas tranché, plutôt que de choisir à
  // la place de Jérémy quel prix garder.
  const doublons = React.useMemo(() => {
    const compte = new Map();
    lignes.forEach(l => {
      if (!l.applique || !estApplicable(l)) return;
      compte.set(l.produit.id, (compte.get(l.produit.id) || 0) + 1);
    });
    const ids = new Set([...compte.entries()].filter(([, n]) => n > 1).map(([id]) => id));
    return {
      ids,
      noms: [...ids].map(id => produitIndex.get(id)?.nom || id),
    };
  }, [lignes, produitIndex]);

  // ─────────── Rendu ───────────
  const ajouter = (e) => { ajouterPhotos([...e.target.files]); e.target.value = ''; };
  const choisirFichier = () => fileRef.current?.click();
  const choisirFournisseur = (vide) => (
    <select ref={choixFournisseur} style={st.champ} value={fournisseurId} onChange={e => setFournisseurId(e.target.value)} aria-label="Fournisseur">
      <option value="">{vide}</option>
      {(fournisseurs || []).map(x => <option data-no-translate="" key={x.id} value={x.id}>{x.nom}</option>)}
    </select>
  );
  const enTete = etape === 'revue' && entete
    ? [entete.fournisseur, entete.numeroFacture, entete.dateFacture && entete.dateFacture.split('-').reverse().join('.'), entete.totalHT != null && `${francs(entete.totalHT)} HT`].filter(Boolean).join(', ')
    : '';

  const pied = {
    capture: (
      <>
        <Btn style={{ marginRight: 'auto' }} onClick={() => cameraRef.current?.click()}>Photographier</Btn>
        {fichiers.length > 0 && fichiers.length < 5 && <Btn onClick={choisirFichier}>Ajouter un fichier</Btn>}
        {fichiers.length === 0
          ? <Btn variant="primary" onClick={choisirFichier}>Choisir un fichier</Btn>
          : <Btn variant="primary" onClick={analyser}>Lire la facture</Btn>}
      </>
    ),
    analyse: null,
    revue: progress ? (
      <>
        <span className="imp-avance" role="status" style={{ marginRight: 'auto', paddingBlock: 0 }}>
          <Anneau part={progress.total ? progress.done / progress.total : 0} taille={36} />
          <span><N>{progress.done}</N> <span>sur</span> <N>{progress.total}</N> <span>prix mis à jour</span></span>
        </span>
        <Btn onClick={() => { abortRef.current = true; }}>Arrêter</Btn>
      </>
    ) : (
      <>
        {doublons.noms.length > 0 && (
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>
            <span>Plusieurs lignes cochées visent le même produit :</span> <N>{doublons.noms.join(', ')}</N>. <span>Gardez-en une seule.</span>
          </p>
        )}
        <Btn onClick={onClose}>Annuler</Btn>
        <Btn variant="primary" disabled={!nbApplique || doublons.noms.length > 0} onClick={valider}>
          {nbApplique ? <span>Mettre à jour <N>{nbApplique}</N> prix</span> : 'Mettre à jour les prix'}
        </Btn>
      </>
    ),
  }[etape];

  return (
    <Fenetre
      id="catalogue-scan"
      titre={{ capture: 'Scanner une facture', analyse: 'Lecture de la facture', revue: 'Facture lue' }[etape]}
      sousTitre={enTete ? <N>{enTete}</N> : null}
      onClose={onClose}
      largeur={etape === 'revue' ? 960 : 520}
      pied={pied}
    >
      {erreur && <p className="phrase" data-ton="danger" role="alert">{erreur}</p>}

      {etape === 'capture' && (
        <>
          <p className="phrase">Un PDF, ou jusqu’à cinq photos de la même facture, page par page.</p>
          <label style={st.section}>
            <span style={st.label}>Fournisseur</span>
            {choisirFournisseur('Le lire sur la facture')}
          </label>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={ajouter} />
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={ajouter} />
          {apercus.length > 0 && (
            <div className="scan-pieces">
              {apercus.map((a, i) => (
                <div key={a.nom + i} className="scan-piece">
                  {a.pdf ? <span className="scan-pdf" data-no-translate="">{a.nom}</span> : <img src={a.url} alt={a.nom} />}
                  <Btn small onClick={() => retirerPhoto(i)}>Retirer</Btn>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {etape === 'analyse' && (
        <p className="phrase" role="status">La facture est en cours de lecture. Rien n’est encore écrit au catalogue.</p>
      )}

      {etape === 'revue' && (
        <>
          {/* Le recoupement le moins cher, et le seul qui voit une ligne entière
              oubliée par la lecture. */}
          {entete?.ecartTotal != null && Math.abs(entete.ecartTotal) > 0.05 && (
            <div className="fenetre-bandes">
              <div className="bandeau-alerte">
                <span>
                  <span>Les lignes lues font</span> <N>{francs(entete.sommeLignes)}</N>, <span>la facture annonce</span> <N>{francs(entete.totalHT)}</N>. <span>Une ligne est sans doute mal lue ou oubliée.</span>
                </span>
              </div>
            </div>
          )}
          <div className="scan-choix">
            <SegmentedTabs
              titre="Lignes de la facture" active={pile} onChange={setPile}
              tabs={PILES.filter(p => parPile[p.id].length > 0 || p.id === pile).map(p => ({ id: p.id, label: <>{p.label} <N>{parPile[p.id].length}</N></> }))}
            />
            <label style={{ flex: '0 1 240px', marginLeft: 'auto' }}>{choisirFournisseur('Fournisseur à choisir')}</label>
          </div>
          <p className="phrase">{PILES.find(p => p.id === pile)?.hint}</p>
          <datalist id="scan-facture-produits">
            {nomsCatalogue.map(n => <option key={n} value={n} />)}
          </datalist>
          <div className="fenetre-bandes">
            <div className="bandes">
              {parPile[pile].length === 0 && <p>Vous n’avez aucune ligne ici.</p>}
              {parPile[pile].map(l => {
                const impact = calculerImpact(l, l.produit);
                const applicable = estApplicable(l);
                const suggestions = l.suggestions || [];
                const horsListe = l.produit && !suggestions.some(s => s.product?.id === l.produit.id);
                const chercher = aChanger === l.id || (!l.produit && suggestions.length === 0);
                return (
                  <div key={l.id} className="scan-ligne">
                    {l.statut !== 'ignoree' && (
                      <input
                        type="checkbox" className="cat-case" checked={!!l.applique} disabled={!applicable} aria-label={l.libelle}
                        onChange={e => majLigne(l.id, { applique: e.target.checked })}
                      />
                    )}
                    <div className="scan-corps">
                      {/* Libellé brut de la facture : une donnée, pas l'interface. */}
                      <strong className="rangee-titre" data-no-translate="">{l.libelle}</strong>
                      <span className="rangee-detail">
                        {l.referenceFourn && <><span>réf.</span> <N>{l.referenceFourn}</N>, </>}
                        <N>{[l.quantite != null && `${l.quantite} × ${l.conditionnement || ''}`.trim().replace(/ ×$/, ''), l.quantiteTotale != null && `${l.quantiteTotale} ${l.uniteTotale}`].filter(Boolean).join(', ')}</N>
                        {l.montantLigne != null ? <>{(l.quantite != null || l.quantiteTotale != null) && ', '}<N>{francs(l.montantLigne)}</N></> : <>, <span>montant non lu</span></>}
                      </span>
                      {impact?.alerte && <Etat ton="warning">Le prix change beaucoup. Vérifiez-le sur la facture.</Etat>}
                      {impact?.verrouille && <Etat>Prix verrouillé : il ne changera pas.</Etat>}
                      {impact?.uniteDivergente && (
                        <Etat ton="warning">
                          <span>La facture compte en</span> <N>{impact.uniteDivergente.document}</N>, <span>le produit en</span> <N>{impact.uniteDivergente.produit}</N>. <span>Corrigez l’unité du produit, ou choisissez-en un autre.</span>
                        </Etat>
                      )}
                      {l.applique && l.produit && doublons.ids.has(l.produit.id) && <Etat ton="danger">Une autre ligne cochée vise ce produit.</Etat>}
                      {(l.issues || []).filter(x => x !== 'ligne non produit').map(x => <Etat key={x} ton="warning">{x}</Etat>)}
                      {l.statut !== 'ignoree' && (
                        <div className="scan-choix">
                          {horsListe && (
                            <span>
                              <span>Produit :</span> <strong data-no-translate="">{l.produit.nom}</strong>
                              {l.statut === 'alias' && <span className="rangee-detail">{', '}<span>déjà reconnu</span></span>}
                            </span>
                          )}
                          {suggestions.length > 0 && <span className="rangee-detail">{suggestions.length > 1 ? 'Produits proches' : 'Produit proche'}</span>}
                          {suggestions.length > 0 && (
                            <span className="mots">
                              {suggestions.map(s => (
                                <button key={s.product?.id} type="button" aria-pressed={l.produit?.id === s.product?.id} onClick={() => choisirProduit(l.id, s.product)} data-no-translate="">{s.product?.nom}</button>
                              ))}
                            </span>
                          )}
                          {chercher
                            ? <input
                                list="scan-facture-produits" defaultValue="" style={st.champ} placeholder="Chercher un produit" aria-label="Chercher un produit"
                                onChange={e => { const p = produitParNom.get(e.target.value); if (p) { choisirProduit(l.id, p); setAChanger(null); } }}
                              />
                            : <span className="scan-geste"><Btn onClick={() => setAChanger(l.id)}>{l.produit ? 'Changer de produit' : 'Chercher un autre'}</Btn></span>}
                          {l.statut === 'aucun' && !l.produit && <Btn variant="success" onClick={() => creerProduit(l)}>Créer au catalogue</Btn>}
                        </div>
                      )}
                    </div>
                    {impact && (
                      <div className="scan-prix">
                        <strong data-no-translate="">{prixAffiche(impact.nouveau, l.produit.uniteRef)}</strong>
                        {impact.actuel > 0 && (
                          <span className="rangee-detail">
                            <span>avant :</span> <N>{prixAffiche(impact.actuel, l.produit.uniteRef)}</N>
                            {impact.ecartPct != null && <N>{` (${impact.ecartPct > 0 ? '+' : ''}${impact.ecartPct.toFixed(1)} %)`}</N>}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </Fenetre>
  );
}
