import React from 'react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { Btn, SegmentedTabs } from '../../components/ui/index.jsx';
import { readText, writeText } from '../../utils/storage.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useCartes } from '../../hooks/useCartes.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { besoinsDeCarte, besoinsFondsDeCuisine, contexteCommande } from './besoinsParCarte.js';
import { cleSouple, couper, ecrireQuantite, lireLignes, lireMorceau, proposer } from './lireLigne.js';
import {
  corriger, ecrire, parRayon, produitDe, regler, retirer, toucher, uniteDe, vider,
} from './gestes.js';
import { avecLignes, platsParCategorie, produitsConnus, produitsDesAutres, produitsParRayon, trouverDans } from './rangements.js';
import { useCommande } from './useCommande.js';
import { ProduitsDesAutresCartes, ProduitsParPlat, ProduitsParRayon } from './CarteAToucher.jsx';
import FeuilleCommande from './FeuilleCommande.jsx';
import BarreCommande from './BarreCommande.jsx';
import FenetreEnvoi from './FenetreEnvoi.jsx';
import { Message, Quantite, QuantiteDe } from './pieces.jsx';
import './commande.css';

// ─────────────────────────────────────────────────────────────────────────────
// COMMANDE, aussi vite que sur le papier (24.12.2026).
// Deux façons, la même commande : toucher les produits d'une carte
// (CarteAToucher.jsx, un toucher en ajoute un), ou les écrire, « 5 kg oignons »,
// dans le champ. Au téléphone l'écran s'ouvre sur la carte, la feuille est à un
// toucher ; à la tablette et à l'ordinateur les deux sont côte à côte. La
// quantité et l'unité se règlent au pied de l'écran (BarreCommande.jsx).
//
// Les touches viennent en deux parties (demande de Jérémy, 25.12.2026) : la
// carte choisie d'abord, puis les produits de toutes les autres cartes.
//
// Un produit touché vaut partout où il apparaît, quelle que soit la carte. Les
// lignes vivent dans commande_items, partagée par l'établissement ; chaque
// produit garde l'unité de sa dernière commande. Lecture d'une ligne écrite :
// lireLigne.js, sans aucun appel à l'IA. Aucun montant.
//
// Visible de tous les rôles qui ont le module. Seul le consultant choisit une
// carte cachée (useCartes) ; pour les autres, ses produits sont dans la seconde
// partie, sans le nom de la carte ni celui de ses recettes. Un plat sans fiche
// s'y commande à son nom, comme sur les autres cartes.
// ─────────────────────────────────────────────────────────────────────────────

const FONDS = 'fonds';
const cleListe = (etabId) => 'sc_commande_onglet_' + etabId;
const CLE_TRI = 'sc_commande_tri';

const Commande = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const pont = dbService.getBridge();
  const { lignes, statut, changer, lire, relancer } = useCommande(etabId);
  // Cartes : source unique, cartes cachées filtrées selon le rôle.
  const { cartes, idsActives, status: cartesStatus } = useCartes(etabId, { role: user?.role, genre: 'tous' });

  // Fiches : plats, recettes et catalogue, lus pour tous les rôles du module.
  const [fiches, setFiches] = React.useState({ status: 'loading', plats: [], recettes: [], catalogue: [] });
  const [essaiFiches, setEssaiFiches] = React.useState(0);
  React.useEffect(() => {
    if (!pont) { setFiches({ status: 'ready', plats: [], recettes: [], catalogue: [] }); return undefined; }
    let monte = true;
    setFiches(f => ({ ...f, status: 'loading' }));
    Promise.all([
      pont.db.listPlats(etabId, { strict: true }),
      pont.db.listRecettes(etabId, { strict: true }),
      pont.db.listProduits(etabId),
    ]).then(([plats, recettes, catalogue]) => {
      if (monte) setFiches({ status: 'ready', plats: plats || [], recettes: recettes || [], catalogue: catalogue || [] });
    }).catch(() => {
      if (monte) setFiches(f => ({ ...f, status: 'error' }));
    });
    return () => { monte = false; };
  }, [etabId, essaiFiches]);
  const ctx = React.useMemo(() => (fiches.status === 'ready' ? contexteCommande(fiches) : null), [fiches]);

  // ── Ce qui est commandé, le dernier produit en haut ──
  const commande = React.useMemo(
    () => lignes.filter(l => l.coche).sort((a, b) => (b.ordre || 0) - (a.ordre || 0) || (a.nom || '').localeCompare(b.nom || '', 'fr')),
    [lignes],
  );
  const ligneDe = React.useMemo(() => {
    const parCle = new Map(commande.map(l => [l.cle, l]));
    const parNom = new Map(commande.map(l => [cleSouple(l.nom), l]));
    return (p) => parCle.get(p.cle) || parNom.get(cleSouple(p.nom)) || null;
  }, [commande]);

  // ── La liste à toucher : une carte, ou les fonds de cuisine ──
  const [listeChoisie, setListeChoisie] = React.useState(() => readText(cleListe(etabId), ''));
  React.useEffect(() => { setListeChoisie(readText(cleListe(etabId), '')); }, [etabId]);
  const listes = React.useMemo(() => [
    ...cartes.map(c => ({ id: c.id, label: <>{c.nom || 'Carte sans nom'}{c.masquee ? ' (cachée)' : ''}</> })),
    ...(cartes.length ? [{ divider: true }] : []),
    { id: FONDS, label: 'Fonds de cuisine' },
  ], [cartes]);
  const liste = listes.some(o => o.id === listeChoisie) ? listeChoisie : (cartes[0]?.id || FONDS);
  const [tri, setTri] = React.useState(() => (readText(CLE_TRI, '') === 'plat' ? 'plat' : 'rayon'));
  // Toutes les cartes en service, cachées comprises, lues une fois.
  const parCarte = React.useMemo(
    () => new Map(ctx ? idsActives.map(id => [id, besoinsDeCarte({ id }, ctx)]) : []),
    [idsActives, ctx],
  );
  const besoins = React.useMemo(
    () => (liste === FONDS ? besoinsFondsDeCuisine() : parCarte.get(liste) || null),
    [liste, parCarte],
  );
  const autres = React.useMemo(
    () => produitsDesAutres([...parCarte].filter(([id]) => id !== liste).flatMap(([, b]) => b.groupes), besoins?.groupes),
    [parCarte, liste, besoins],
  );
  const rayons = React.useMemo(() => (liste === FONDS
    ? (besoins?.groupes || []).map(g => ({ id: g.id, titre: g.titre, produits: g.sections.flatMap(s => s.lignes) }))
    : produitsParRayon(besoins?.groupes)), [liste, besoins]);
  const categories = React.useMemo(() => platsParCategorie(besoins?.groupes), [besoins]);

  // Plats ouverts, par liste. Une carte de deux plats au plus s'ouvre entière.
  const [ouverts, setOuverts] = React.useState({});
  const ouvertsIci = ouverts[liste] || new Set((besoins?.groupes.length || 0) <= 2 ? besoins?.groupes.map(g => g.id) : []);
  const basculer = (id) => {
    const suite = new Set(ouvertsIci);
    if (!suite.delete(id)) suite.add(id);
    setOuverts(prev => ({ ...prev, [liste]: suite }));
  };

  const connusMaison = React.useMemo(
    () => produitsConnus({ groupes: [...parCarte.values()].flatMap(b => b.groupes), catalogue: fiches.catalogue }),
    [parCarte, fiches.catalogue],
  );
  const connus = React.useMemo(() => avecLignes(connusMaison, lignes), [connusMaison, lignes]);
  const connusRef = React.useRef(connus);
  connusRef.current = connus;
  const trouver = React.useCallback((nom) => trouverDans(connusRef.current)(nom), []);

  // ── Le produit réglé au pied, et ce que l'écran vient de faire ──
  const [actifId, setActifId] = React.useState(null);
  const actif = commande.find(l => l.id === actifId) || null;
  const [message, setMessage] = React.useState(null);
  const minuterie = React.useRef(null);
  React.useEffect(() => () => clearTimeout(minuterie.current), []);
  const dire = React.useCallback((contenu, retour = null, ecrit = false) => {
    clearTimeout(minuterie.current);
    setMessage(contenu ? { contenu, retour, ecrit } : null);
    if (contenu) minuterie.current = setTimeout(() => setMessage(null), retour ? 9000 : 4000);
  }, []);
  // Sous le champ quand on écrit : le clavier du téléphone couvre le pied.
  const direAuChamp = (contenu, retour = null) => dire(contenu, retour, true);
  const direRetrait = React.useCallback((nom, retour) => dire(<><span>Retiré de la commande :</span> <span>{nom}</span></>, retour), [dire]);
  const annuler = () => { if (message?.retour) changer(message.retour); dire(null); };

  const onToucher = React.useCallback((produit) => {
    const changements = toucher(lire(), etabId, produit);
    changer(changements);
    dire(null);
    setActifId(changements[0].id);
  }, [etabId, changer, lire, dire]);
  const onRegler = React.useCallback((ligne) => setActifId(id => (id === ligne.id ? null : ligne.id)), []);
  const onRetirer = React.useCallback((ligne) => {
    direRetrait(ligne.nom, changer(retirer(lire(), produitDe(ligne))));
  }, [changer, lire, direRetrait]);
  const onPas = (ligne, sens) => {
    const changements = toucher(lire(), etabId, produitDe(ligne), sens);
    const retour = changer(changements);
    if (changements.every(c => !c.apres?.coche)) direRetrait(ligne.nom, retour);
    else dire(null);
  };
  // La ligne la plus à jour, pas celle du dernier rendu.
  const surLigne = (ligne, suite) => {
    const courante = lire().find(l => l.id === ligne.id);
    if (courante) changer(regler(courante, suite));
  };

  // ── Écrire ──
  const [texte, setTexte] = React.useState('');
  const champ = React.useRef(null);
  const enCours = React.useMemo(() => {
    const morceaux = couper(texte);
    return morceaux.length ? lireMorceau(morceaux[morceaux.length - 1]).pop() || null : null;
  }, [texte]);
  const propositions = React.useMemo(() => (enCours?.nom ? proposer(enCours.nom, connus) : []), [enCours, connus]);

  const ajouter = (lues) => {
    const { changements, faits } = ecrire(lire(), etabId, lues, trouver);
    const retour = changer(changements);
    setActifId(faits.length === 1 ? faits[0].id : null);
    const remplace = faits.find(f => f.quoi === 'remplace');
    const deja = faits.find(f => f.quoi === 'deja');
    const ligne = lire().find(l => l.id === faits[0].id);
    if (remplace) {
      const { quantite, unite, nom } = lire().find(l => l.id === remplace.id);
      direAuChamp(<><span>{nom}</span><span data-no-translate=""> : </span><Quantite quantite={quantite} unite={unite} /> <span>au lieu de</span> <QuantiteDe ligne={remplace.avant} /></>, retour);
    } else if (deja) direAuChamp(<><span>Déjà dans la commande :</span> <span>{deja.avant.nom}</span></>);
    else if (faits.length > 1) direAuChamp(<><span>Ajouté :</span> <span>{`${faits.length} produits`}</span></>, retour);
    else direAuChamp(<><span>Ajouté :</span> {ligne.quantite != null && <><QuantiteDe ligne={ligne} /> </>}<span>{ligne.nom}</span></>, retour);
    setTexte('');
    champ.current?.focus();
  };
  const envoyerTexte = (e) => {
    e.preventDefault();
    const lues = lireLignes(texte);
    if (lues.length) { ajouter(lues); return; }
    if (texte.trim()) direAuChamp('Indiquez le nom du produit.');
    champ.current?.focus();
  };
  const choisirProposition = (produit) => {
    const avant = couper(texte).slice(0, -1).flatMap(lireMorceau);
    ajouter([...avant, { nom: produit.nom, quantite: enCours?.quantite ?? null, unite: enCours?.unite || '' }]);
  };
  const onRecrire = (ligne, ecrit) => {
    if (!ecrit.trim()) { onRetirer(ligne); return; }
    const changements = corriger(lire(), etabId, ligne, ecrit, trouver);
    if (changements?.length) changer(changements);
    else if (!changements) dire('Indiquez le nom du produit.');
  };

  // ── Au téléphone : la carte ou la feuille ──
  const [surFeuille, setSurFeuille] = React.useState(false);
  const racine = React.useRef(null);
  const hauteurCarte = React.useRef(0);
  const zone = () => racine.current?.closest('main');
  const ouvrirFeuille = (oui) => {
    if (oui) hauteurCarte.current = zone()?.scrollTop || 0;
    setSurFeuille(oui);
  };
  React.useLayoutEffect(() => {
    const el = zone();
    if (el) el.scrollTop = surFeuille ? 0 : hauteurCarte.current;
  }, [surFeuille]);
  const pageActive = usePageActive();
  useBackLayer(surFeuille && pageActive, () => ouvrirFeuille(false), 'commande-feuille');

  // ── Envoyer ──
  const [envoi, setEnvoi] = React.useState(false);
  React.useEffect(() => { if (!commande.length) setEnvoi(false); }, [commande.length]);
  const sortiePdf = () => ({
    totalCount: commande.length,
    sansCompteurCoche: true,
    cartesLabel: ctx
      ? cartes.filter(c => parCarte.get(c.id)?.groupes.some(g => g.sections.some(s => s.lignes.some(l => !l.preparation && ligneDe(l))))).map(c => c.nom).filter(Boolean).join(', ')
      : '',
    groups: parRayon(commande).map(g => ({
      categorie: g.categorie,
      items: g.items.map(l => ({ nom: l.nom, qtyText: ecrireQuantite(l.quantite, uniteDe(l)), coche: false })),
    })),
  });
  const exporterPdf = () => pdfUtils?.exportCommandePdf?.(sortiePdf(), {
    etablissement, filename: `commande-${new Date().toISOString().slice(0, 10)}.pdf`,
  });
  const imprimer = () => pdfUtils?.exportCommandePdf?.(sortiePdf(), { etablissement, autoPrint: true });
  // En français, comme le PDF : la liste part chez le fournisseur.
  const copier = async () => {
    const jour = new Date().toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const tete = `Commande du ${jour}${etablissement?.nom ? ', ' + etablissement.nom : ''}`;
    const blocs = parRayon(commande).map(g => [g.categorie, ...g.items.map(l => `${ecrireQuantite(l.quantite, uniteDe(l))} ${l.nom}`.trim())].join('\n'));
    try { await navigator.clipboard.writeText([tete, ...blocs].join('\n\n')); notifyLegacy('La liste est copiée.', 'success'); }
    catch { notifyLegacy('Nous n’avons pas pu copier la liste.', 'error'); }
  };
  const viderCommande = () => {
    dire('La commande est vide.', changer(vider(lire())));
    setActifId(null);
  };

  if (statut === 'loading' || cartesStatus === 'loading') return <p className="phrase">Chargement…</p>;
  if (statut === 'error') {
    return (
      <div className="bandeau-alerte">
        <span>Nous n’avons pas pu récupérer la commande.</span>
        <Btn onClick={relancer}>Réessayer</Btn>
      </div>
    );
  }

  const suiteTouches = { ligneDe, actifId, onToucher, onRegler };
  const fichesEnEchec = fiches.status === 'error' && (
    <div className="bandeau-alerte">
      <span>Nous n’avons pas pu récupérer les fiches.</span>
      <Btn onClick={() => setEssaiFiches(n => n + 1)}>Réessayer</Btn>
    </div>
  );
  return (
    <div className="commande-page" ref={racine} data-vue={surFeuille ? 'feuille' : 'carte'}>
      {/* Lu par les lecteurs d'écran devant le nom de chaque produit. */}
      <span id="commande-lbl-plus" hidden>Ajouter</span>
      <div className="pile">
        <div className="commande-colonnes">
          <div className="commande-saisie no-print">
            <form onSubmit={envoyerTexte}>
              <input
                ref={champ} className="commande-champ" type="text" enterKeyHint="enter" autoComplete="off" autoCapitalize="none" spellCheck={false}
                placeholder="5 kg oignons" aria-label="Produit et quantité" value={texte} onChange={e => { setTexte(e.target.value); if (message?.ecrit && !message.retour) dire(null); }}
                onPaste={e => {
                  // Une liste collée d'un message : une ligne par produit.
                  const colle = e.clipboardData?.getData('text') || '';
                  if (!/\n/.test(colle)) return;
                  const lues = lireLignes(colle);
                  if (lues.length) { e.preventDefault(); ajouter(lues); }
                }}
              />
              <Btn type="submit" onMouseDown={e => e.preventDefault()}>Ajouter</Btn>
            </form>
            <Message className="commande-message--champ" message={message?.ecrit ? message : null} onAnnuler={annuler} />
            {propositions.length > 0 && (
              <div className="commande-propositions" role="group" aria-label="Produits proposés">
                {propositions.map(p => (
                  <button key={p.cle} type="button" onMouseDown={e => e.preventDefault()} onClick={() => choisirProposition(p)}>
                    {enCours.quantite != null && <span className="commande-propositions-quantite">{enCours.unite ? <Quantite quantite={enCours.quantite} unite={enCours.unite} /> : <span data-no-translate="">{ecrireQuantite(enCours.quantite)}</span>}</span>}
                    <span>{p.nom}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <section className="commande-carte" aria-label="Produits de la carte">
            <div className="commande-choix no-print">
              <SegmentedTabs tabs={listes} active={liste} onChange={(id) => { setListeChoisie(id); writeText(cleListe(etabId), id); }} deroulant titre="Cartes" />
              {liste !== FONDS && (
                <div className="mots" role="group" aria-label="Ordre des produits">
                  {[['rayon', 'Par rayon'], ['plat', 'Par plat']].map(([id, mot]) => (
                    <button key={id} type="button" aria-pressed={tri === id} onClick={() => { setTri(id); writeText(CLE_TRI, id); }}>{mot}</button>
                  ))}
                </div>
              )}
            </div>
            {liste !== FONDS && fichesEnEchec ? fichesEnEchec : !besoins ? (
              <p className="phrase">Nous chargeons les fiches…</p>
            ) : besoins.groupes.length === 0 ? (
              <p className="phrase">Vous n’avez pas encore ajouté de plat à cette carte.</p>
            ) : liste === FONDS || tri === 'rayon' ? (
              <ProduitsParRayon rayons={rayons} {...suiteTouches} />
            ) : (
              <ProduitsParPlat categories={categories} estOuvert={(id) => ouvertsIci.has(id)} onBasculer={basculer} {...suiteTouches} />
            )}
            {liste === FONDS && fichesEnEchec}
            {autres.length > 0 && <ProduitsDesAutresCartes key={liste} rayons={autres} {...suiteTouches} />}
          </section>

          <FeuilleCommande lignes={commande} actifId={actifId} onRegler={onRegler} onRecrire={onRecrire} onRetirer={onRetirer} />
        </div>

        <BarreCommande
          ligne={actif} message={message?.ecrit ? null : message} nombre={commande.length} surFeuille={surFeuille}
          onVue={() => ouvrirFeuille(!surFeuille)} onEnvoyer={() => setEnvoi(true)} onAnnuler={annuler}
          onPas={onPas} onRetirer={onRetirer}
          onNombre={(l, quantite) => surLigne(l, { quantite })}
          onUnite={(l, unite) => surLigne(l, { unite })}
          onRayon={(l, categorie) => surLigne(l, { categorie })}
        />
      </div>

      {envoi && commande.length > 0 && (
        <FenetreEnvoi
          lignes={commande} onClose={() => setEnvoi(false)}
          onPdf={exporterPdf} onImprimer={imprimer} onCopier={copier} onVider={viderCommande}
        />
      )}
    </div>
  );
};

export default Commande;
