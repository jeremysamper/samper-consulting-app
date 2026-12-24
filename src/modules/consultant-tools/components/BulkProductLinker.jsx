import React from 'react';
import { Anneau, Btn, Etat, SegmentedTabs } from '../../../components/ui/index.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import SearchToggle from '../../../components/ui/SearchToggle.jsx';
import { notify } from '../../../components/toast/index.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { resolvePrixProduit } from '../../../services/prixResolution.js';
import { detailHomonyme } from '../../../services/recipeProductMatching.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { prixAffiche } from '../../catalogue/prixAffiche.js';
import '../../catalogue/catalogue.css';
import {
  collectIngredientGroups, matchGroup, planLinkWrites,
  detectPerteDePrix, detectUniteSansPrix, MOT_PRIX_NUL, MOT_SANS_CONVERSION,
  prixSeedPourNouveauProduit, uniteDominante,
} from '../bulkLinkLogic.js';

// Écran de liaison en masse des ingrédients au catalogue produits.
//
// Sans lui, un prix parfaitement tenu au catalogue n'atteint presque aucune
// recette : les ingrédients sont saisis à la main et rien ne les rattache. On
// travaille par NOM DISTINCT, pas par ligne, et chaque décision se propage à
// toutes les recettes qui emploient ce nom.
//
// Props : recettes, catalogue, legacySB, etabId, onClose, onDone,
// catalogueEtat ('pret', 'chargement' ou 'erreur') : sans catalogue lu, tout nom
// passerait pour absent et « Créer au catalogue » ferait des doublons.

const CHUNK = 40; // groupes rapprochés par tick, pour ne pas geler l'interface

const PILES = [
  { id: 'auto',   label: 'Trouvés',          hint: 'Produits trouvés au catalogue. Décochez les erreurs.' },
  { id: 'ambigu', label: 'À choisir',        hint: 'Produits au nom proche. Choisissez le bon.' },
  { id: 'aucun',  label: 'Introuvables',     hint: 'Aucun produit similaire dans le catalogue. Recherchez le produit ou créez-le.' },
  { id: 'exclu',  label: 'Sel, poivre, eau', hint: 'Produit inutile, sauf pour suivre leur prix.' },
];

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function BulkProductLinker({ recettes, catalogue, catalogueEtat = 'pret', legacySB, etabId, onClose, onDone }) {
  const [scan, setScan] = React.useState({ phase: 'calcul', done: 0, total: 0, dejaLies: 0, totalIng: 0 });
  const [groups, setGroups] = React.useState([]);
  const [pile, setPile] = React.useState('auto');
  const [search, setSearch] = React.useState('');
  // clé de groupe -> produit retenu. Absent = non sélectionné.
  const [decisions, setDecisions] = React.useState(() => new Map());
  const [progress, setProgress] = React.useState(null);
  const abortRef = React.useRef(false);
  const [aChanger, setAChanger] = React.useState(null); // nom dont on change le produit
  // Fermée pendant l'écriture, la fenêtre laisse les recettes finir : la fin se
  // dit par un message, sans refermer une fenêtre ouverte entre-temps.
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);
  // Gestes faits à la main (clé du groupe -> id du produit, ou null si décoché) :
  // une relecture des fiches ou du catalogue refait les groupes, pas ces choix.
  const gestesRef = React.useRef(new Map());
  // Produits créés pendant la session, ajoutés au catalogue local sans rechargement.
  const [extraProduits, setExtraProduits] = React.useState([]);

  const catalogueComplet = React.useMemo(
    () => {
      const lus = new Set((catalogue || []).map(p => p.id));
      return [...(catalogue || []), ...extraProduits.filter(p => !lus.has(p.id))];
    },
    [catalogue, extraProduits],
  );
  // Choix manuel : datalist native plutôt qu'un menu maison. Sur 800 produits
  // elle filtre à la frappe, marche au clavier et se comporte correctement sur iPad.
  const produitParNom = React.useMemo(() => {
    const m = new Map();
    // Deux produits du même nom : le second se choisit par son fournisseur et son unité.
    catalogueComplet.forEach(p => {
      if (!p?.nom) return;
      const libelle = [p.nom, m.has(p.nom) && detailHomonyme(p, [p, p])].filter(Boolean).join(', ');
      if (!m.has(libelle)) m.set(libelle, p);
    });
    return m;
  }, [catalogueComplet]);
  const nomsCatalogue = React.useMemo(
    () => [...produitParNom.keys()].sort((a, b) => a.localeCompare(b)),
    [produitParNom],
  );

  // ── Rapprochement, découpé en tranches ──
  // matchIngredient fait du Levenshtein sur tout le catalogue : quelques
  // centaines de noms x 800 produits gèlerait l'onglet en une seule passe.
  React.useEffect(() => {
    let annule = false;
    const { groups: bruts, dejaLies, total } = collectIngredientGroups(recettes, catalogueComplet);
    setScan({ phase: 'calcul', done: 0, total: bruts.length, dejaLies, totalIng: total });
    if (!bruts.length) {
      setGroups([]);
      setScan(s => ({ ...s, phase: 'pret' }));
      return () => { annule = true; };
    }

    const acc = [];
    let i = 0;
    const tick = () => {
      if (annule) return;
      const fin = Math.min(i + CHUNK, bruts.length);
      for (; i < fin; i++) acc.push(matchGroup(bruts[i], catalogueComplet));
      setScan(s => ({ ...s, done: i }));
      if (i < bruts.length) {
        setTimeout(tick, 0);
      } else {
        setGroups(acc);
        // Les correspondances sûres sont pré-cochées : c'est le gros du volume
        // et les décocher une à une serait absurde. Exception : celles qui
        // feraient tomber un coût à zéro restent décochées, sinon l'avertissement
        // affiché sur la ligne contredirait ce que le bouton s'apprête à faire.
        const d = new Map();
        acc.forEach(g => {
          if (g.statut !== 'auto' || !g.product) return;
          if (detectPerteDePrix(g, g.product)) return;
          d.set(g.key, g.product);
        });
        const parId = new Map(catalogueComplet.map(p => [p.id, p]));
        acc.forEach(g => {
          if (!gestesRef.current.has(g.key)) return;
          const choisi = parId.get(gestesRef.current.get(g.key));
          if (choisi) d.set(g.key, choisi); else d.delete(g.key);
        });
        setDecisions(d);
        setScan(s => ({ ...s, phase: 'pret' }));
      }
    };
    setTimeout(tick, 0);
    return () => { annule = true; };
    // Un produit créé en séance ne relance pas le rapprochement : il est rattaché
    // à la main, et repris ici à la relecture suivante.
  }, [recettes, catalogue]);

  const parPile = React.useMemo(() => {
    const m = { auto: [], ambigu: [], aucun: [], exclu: [] };
    groups.forEach(g => { if (m[g.statut]) m[g.statut].push(g); });
    return m;
  }, [groups]);

  const visibles = React.useMemo(() => {
    const list = parPile[pile] || [];
    const q = normalizeSearch(search);
    return q ? list.filter(g => normalizeSearch(g.nom).includes(q)) : list;
  }, [parPile, pile, search]);

  const nbSelection = decisions.size;
  const setDecision = (key, product) => {
    gestesRef.current.set(key, product?.id || null);
    setDecisions(prev => {
      const next = new Map(prev);
      if (product) next.set(key, product); else next.delete(key);
      return next;
    });
  };

  // « Tout cocher » ne prend que les produits du même nom, et jamais ce qui ferait
  // tomber un coût à zéro. Le reste se coche ligne par ligne, en le sachant.
  const cochable = (g) => (g.product && !detectPerteDePrix(g, g.product) ? g.product : null);
  const toutCocher = (valeur) => {
    setDecisions(prev => {
      const next = new Map(prev);
      visibles.forEach(g => {
        if (!valeur) { gestesRef.current.set(g.key, null); next.delete(g.key); return; }
        const cible = cochable(g);
        if (cible && !next.has(g.key)) { gestesRef.current.set(g.key, cible.id); next.set(g.key, cible); }
      });
      return next;
    });
  };

  // ── Création d'un produit depuis un ingrédient sans correspondance ──
  const creerProduit = async (g) => {
    if (!legacySB) return;
    const uniteRef = uniteDominante(g, 'g');
    // Le prix déjà saisi dans les recettes remonte au catalogue : sans ça, lier
    // sur une fiche à zéro ferait tomber le coût des recettes concernées.
    const prixUnitaire = prixSeedPourNouveauProduit(g, uniteRef);
    try {
      const row = await legacySB.db.upsertProduit({
        etablissementId: etabId,
        nom: g.nom,
        categorie: 'Autres',
        uniteRef,
        prixUnitaire: prixUnitaire || null,
        actif: true,
      });
      const produit = {
        id: row?.id, nom: g.nom, uniteRef,
        prixUnitaire: prixUnitaire || 0, prixUnitaireManuel: prixUnitaire || 0,
        categorie: 'Autres', fournisseurs: [], allergenes: [],
      };
      setExtraProduits(prev => [...prev, produit]);
      setGroups(prev => prev.map(x => (x.key === g.key
        ? { ...x, statut: 'auto', product: produit, confidence: 100 }
        : x)));
      setDecision(g.key, produit);
      notify(`« ${g.nom} » créé au catalogue.`, 'success');
    } catch (err) {
      notify(`Nous n’avons pas pu terminer la création. ${messageErreur(err, 'liaison des produits')}`, 'error');
    }
  };

  // ── Application : une écriture par recette, séquentielle, annulable ──
  // Chaque fiche est relue à son tour : une correction faite ailleurs pendant la
  // liaison est gardée, et une ligne liée ou renommée entre-temps est laissée.
  const appliquer = async () => {
    if (!legacySB || !decisions.size) return;
    const writes = planLinkWrites(recettes, groups, decisions, catalogueComplet);
    if (!writes.length) { notify('Vous n’avez aucun changement à appliquer.', 'info'); return; }

    abortRef.current = false;
    setProgress({ done: 0, total: writes.length, lignes: 0, echecs: 0 });

    let done = 0, lignes = 0, echecs = 0;
    for (const w of writes) {
      if (abortRef.current) break;
      try {
        const ecrit = await legacySB.db.majRecetteLignes(w.recette.id, (r) => planLinkWrites([r], groups, decisions, catalogueComplet)[0]);
        lignes += ecrit?.nbLignes || 0;
      } catch (err) {
        echecs += 1;
        console.error('[BulkProductLinker]', w.recette?.id, err);
      }
      done += 1;
      setProgress({ done, total: writes.length, lignes, echecs });
    }

    const interrompu = abortRef.current;
    setProgress(null);
    if (echecs) {
      notify(`Recettes reliées : ${done - echecs}. En échec : ${echecs}.`, 'warning');
    } else if (interrompu) {
      notify(`Arrêté. Recettes reliées : ${done} sur ${writes.length}.`, 'info');
    } else {
      notify(`Recettes reliées au catalogue : ${done}.`, 'success');
    }
    if (onDone) await onDone();
    if (!interrompu && !echecs && ouvert.current) onClose();
  };

  const enCalcul = scan.phase === 'calcul';
  const cochables = visibles.filter(cochable);
  const toutEstCoche = cochables.length > 0 && cochables.every(g => decisions.has(g.key));

  const pied = progress ? (
    <>
      <span className="imp-avance" role="status" style={{ marginRight: 'auto', paddingBlock: 0 }}>
        <Anneau part={progress.total ? progress.done / progress.total : 0} taille={36} />
        <span><N>{progress.done}</N> <span>sur</span> <N>{progress.total}</N> <span>recettes reliées</span></span>
      </span>
      <Btn onClick={() => { abortRef.current = true; }}>Arrêter</Btn>
    </>
  ) : catalogueEtat === 'pret' && !enCalcul && (
    <>
      <Btn onClick={onClose}>Annuler</Btn>
      <Btn variant="primary" onClick={appliquer} disabled={!nbSelection}>
        {nbSelection ? <span>Relier <N>{nbSelection}</N> <span>{nbSelection > 1 ? 'ingrédients' : 'ingrédient'}</span></span> : 'Relier'}
      </Btn>
    </>
  );

  return (
    <Fenetre id="lier-ingredients" titre="Relier les ingrédients au catalogue" sousTitre="Leur prix suivra ensuite celui du catalogue." onClose={onClose} largeur={820} pied={pied}>
      {catalogueEtat !== 'pret' ? (
        <p className="phrase" role="status">{catalogueEtat === 'erreur' ? "Nous n’avons pas pu récupérer le catalogue." : 'Chargement…'}</p>
      ) : enCalcul ? (
        <div className="imp-avance" role="status">
          <Anneau part={scan.total ? scan.done / scan.total : 0} taille={56} />
          <span>
            <span>Recherche des produits qui correspondent</span>
            <span className="rangee-detail"><N>{scan.done}</N> <span>sur</span> <N>{scan.total}</N></span>
          </span>
        </div>
      ) : (
        <>
          <div className="scan-choix">
            <SegmentedTabs
              titre="Ingrédients à relier" active={pile} onChange={(id) => { setPile(id); setAChanger(null); }}
              tabs={PILES.filter(p => parPile[p.id].length > 0 || p.id === pile).map(p => ({ id: p.id, label: <>{p.label} <N>{parPile[p.id].length}</N></> }))}
            />
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              {cochables.length > 1 && <Btn style={{ marginInline: 0 }} onClick={() => toutCocher(!toutEstCoche)}>{toutEstCoche ? 'Tout décocher' : 'Tout cocher'}</Btn>}
              <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher un ingrédient" />
            </span>
          </div>
          <p className="phrase">{PILES.find(p => p.id === pile)?.hint}</p>
          <datalist id="bulk-linker-produits">
            {nomsCatalogue.map(n => <option key={n} value={n} />)}
          </datalist>

          <div className="fenetre-bandes">
            <div className="bandes">
              {visibles.length === 0 && <p>{search ? 'Nous n’avons trouvé aucun ingrédient correspondant à votre recherche.' : 'Vous n’avez pas encore ajouté d’ingrédient ici.'}</p>}
              {visibles.map(g => {
                const choisi = decisions.get(g.key) || null;
                const suggestions = (g.suggestions || []).filter(s => s.product);
                const montrees = g.statut === 'ambigu' ? suggestions : [];
                // Le produit trouvé se lit même décoché ; celui d'une proposition
                // se lit déjà, souligné, dans la rangée des propositions.
                const produit = choisi || (g.statut === 'auto' ? g.product : null);
                const horsListe = produit && !montrees.some(s => s.product.id === produit.id);
                const chercher = aChanger === g.key || (!produit && montrees.length === 0);
                const unite = uniteDominante(g, 'g');
                const prixRepris = g.statut === 'aucun' ? prixSeedPourNouveauProduit(g, unite) : 0;
                return (
                  <div key={g.key} className="scan-ligne">
                    <input
                      type="checkbox" className="cat-case" checked={!!choisi} disabled={!choisi && !g.product && !suggestions.length} aria-label={g.nom} data-no-translate=""
                      onChange={e => setDecision(g.key, e.target.checked ? (g.product || suggestions[0]?.product || null) : null)}
                    />
                    <div className="scan-corps">
                      <strong className="rangee-titre"><N>{g.nom}</N></strong>
                      <span className="rangee-detail"><span>dans</span> <N>{g.nbRecettes}</N> <span>{g.nbRecettes > 1 ? 'recettes' : 'recette'}</span></span>
                      {g.statut === 'aucun' && !produit && (
                        <span className="rangee-detail">
                          {prixRepris > 0 ? <><span>Vos recettes le comptent à</span> <N>{prixAffiche(prixRepris, unite)}</N>.</> : <span>Vous n’avez pas encore renseigné les prix dans vos recettes.</span>}
                        </span>
                      )}
                      <div className="scan-choix">
                        {horsListe && (
                          <span>
                            <span>Produit :</span> <strong data-no-translate="">{produit.nom}</strong>
                            {g.statut === 'auto' && g.confidence < 100 && <span className="rangee-detail">{', '}<span>ressemblant à</span> <N>{g.confidence} %</N></span>}
                          </span>
                        )}
                        {montrees.length > 0 && <span className="rangee-detail">{montrees.length > 1 ? 'Produits proches' : 'Produit proche'}</span>}
                        {montrees.length > 0 && (
                          <span className="mots">
                            {montrees.map(s => {
                              const actif = choisi?.id === s.product.id;
                              const detail = detailHomonyme(s.product, montrees.map(x => x.product));
                              return (
                                <button key={s.product.id} type="button" aria-pressed={actif} onClick={() => setDecision(g.key, actif ? null : s.product)} data-no-translate="">
                                  {s.product.nom}{detail && <span style={{ color: 'var(--text2)', fontWeight: 'var(--g1)' }}>{detail}</span>}
                                </button>
                              );
                            })}
                          </span>
                        )}
                        {/* Le rapprochement n'est pas infaillible (« Crème » face à
                            « Crème entière 35 % » lui échappe) : on peut toujours
                            désigner le produit soi-même. */}
                        {chercher
                          ? <input
                              list="bulk-linker-produits" defaultValue="" style={st.champ} placeholder="Chercher un produit" aria-label="Chercher un produit"
                              onChange={e => { const p = produitParNom.get(e.target.value); if (p) { setDecision(g.key, p); setAChanger(null); } }}
                            />
                          : <span className="scan-geste"><Btn onClick={() => setAChanger(g.key)}>{produit ? 'Changer de produit' : 'Chercher un autre'}</Btn></span>}
                        {g.statut === 'aucun' && !produit && <Btn variant="success" onClick={() => creerProduit(g)}>Créer au catalogue</Btn>}
                      </div>
                      {detectPerteDePrix(g, choisi)
                        ? <Etat ton="warning">{MOT_PRIX_NUL}</Etat>
                        : detectUniteSansPrix(g, choisi) && <span className="rangee-detail">{MOT_SANS_CONVERSION}</span>}
                    </div>
                    {produit && (
                      <div className="scan-prix"><strong data-no-translate="">{prixAffiche(resolvePrixProduit(produit), produit.uniteRef)}</strong></div>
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
