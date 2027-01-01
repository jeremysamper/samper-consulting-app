import React from 'react';
import { BellRing, ChevronRight, X } from 'lucide-react';
import { appelerTable, compterConsultations, lireCartePublique } from './api.js';
import {
  adresseDepuisChemin, articlesDuPlat, cadreVueZoomee, cartesAffichees, ficheClient, gestesPermis, jetonDepuisRecherche,
  langueAppareil, langueDepuisRecherche, libelleTableLangue, lienCommande, modeDepuisRecherche, platsEnOrdre,
  produitsParPlat, reponseAppel, versionVoulue, versionsDuGroupe,
} from './regles.js';
import { NOMS_LANGUES, textes } from './langues.js';
import { creerCompteur } from './comptage.js';
import { envoyerCommande, idAppareil, lireCarte } from '../commande/api.js';
import {
  LIMITES, ajouter, articlesDe, chargeLignes, lignesPanier, nbArticles, nettoyerPanier, peutAjouter, quantiteDe, retirer,
  totalPanier, verifierEnvoi,
} from '../commande/regles.js';
import { ICONES_ALLERGENES } from '../components/fiches/visuelFiche.js';
import { Champ, Coche, EnTete, Pas, montrerMot, refuse } from '../publique/pieces.jsx';
import './carte.css';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique (/carte/<adresse>).
//
// La vraie carte de la maison, page par page, en images. Des zones invisibles
// posées sur les plats ouvrent la fiche du plat (feuille qui monte du bas) :
// prix, description, allergènes calculés depuis les recettes, accords. Pas de
// photo du plat (décision de Jérémy du 20.12.2026) : la carte est l'image.
// Les zones sont en pourcentage de leur page : le zoom du téléphone les garde
// sur les plats. Seule la carte envoyée par la maison s'affiche, avec son
// vrai design : pas de version texte. Chaque zone porte le nom de son plat,
// que les lecteurs d'écran annoncent. Apparence : la feuille commune des pages
// publiques (src/publique/), en gris neutres (carte.css).
//
// Lot 2 : le QR d'une table porte son jeton (?t=). La carte nomme alors la
// table dans l'en-tête, et « Commander » (commande par QR allumée et ouverte)
// mène à la commande avec la table déjà connue. Sans jeton de table, la base
// ne donne pas l'adresse de la commande : pas de bouton. Le jeton reste dans
// l'adresse : il n'est jamais gardé sur l'appareil. Sur le site de la maison
// (widget-carte.js, ?mode=modal ou integre), on ne commande pas : la fenêtre
// porte son bouton de fermeture.
//
// Lot 3 :
// - Commander depuis la carte. Avec l'adresse de la commande, la page lit les
//   produits ouverts au QR (commande_qr_carte) ; la fiche d'un plat qui en
//   fait partie porte « Ajouter » (un choix par format). Le panier est celui
//   de la page de commande (même clé de l'onglet, mêmes règles) : la barre
//   « Ma commande » ouvre une feuille, avec les lignes, le prénom et l'envoi.
//   L'envoi ne porte que des identifiants et des quantités ; la base prend
//   ses prix. La commande attend « à valider » au bar.
// - Le service à table : « Appeler le serveur » et « Demander l'addition »,
//   quand la maison les a allumés, chacun avec une confirmation et un
//   message après l'envoi (carte_appeler).
// - La carte selon l'heure : à la première lecture, la page suit « servir »
//   (la carte dont une plage couvre l'heure). Les autres cartes publiées de
//   la maison sont des mots sous l'en-tête ; le jeton de la table suit.
//
// Lot 4 :
// - Les langues. Chaque langue d'une carte est sa propre version publiée, du
//   même groupe. Quand le groupe en a plusieurs, elles s'écrivent en tête, à
//   côté du nom de la maison (FR, EN au téléphone, en toutes lettres sur un
//   grand écran) : un client étranger voit la sienne sans faire défiler. Au
//   premier chargement, la langue vient
//   de l'adresse (?l=en), sinon du téléphone si le groupe l'a, sinon le
//   français. Rien n'est gardé sur l'appareil ; le jeton de la table suit.
//   Les phrases fixes viennent de langues.js, le nom et la description des
//   plats arrivent traduits de la base.
// - Les consultations anonymes (comptage.js) : une ouverture par chargement,
//   chaque fiche une fois par plat. Elles partent par lots, sans rien
//   attendre ; un échec reste muet.
// ─────────────────────────────────────────────────────────────────────────────

const SOURCE_WIDGET = 'carte-interactive';
const chf = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
// « 16.00 CHF », puis « 2 × 16.00 = 32.00 CHF » dès le deuxième.
const compte = (n, prix) => (n > 1 ? `${n} × ${chf(prix)} = ${chf(prix * n)} CHF` : `${chf(prix)} CHF`);
// Délai avant l'envoi des fiches vues : plusieurs fiches partent ensemble.
const ATTENTE_ENVOI = 4000;

function lireVueVisible() {
  try { return window.visualViewport || null; } catch { return null; }
}

// Une feuille qui monte du bas : fiche d'un plat, commande, service.
// Échap et le voile la ferment ; le défilement de la page est tenu.
// Ouverte sur une carte zoomée, elle se pose sur la zone visible à
// l'échelle 1 (cadreVueZoomee), comme sur l'écran de base.
//   sous  : sous le titre (le prix du plat, la table)
//   coche : l'envoi a réussi, la coche se trace devant le titre
//   barre : le geste de la feuille, toujours en vue pendant qu'elle défile
function Feuille({ titreId, titre, sous, coche = false, onFermer, libelleFermer, barre, children }) {
  const bouton = React.useRef(null);
  const [cadre] = React.useState(() => cadreVueZoomee(lireVueVisible()));
  React.useEffect(() => {
    bouton.current?.focus();
    const touche = (e) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    // C'est html qui défile : tenir body ne tiendrait rien.
    const page = document.documentElement;
    const avant = page.style.overflow;
    page.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); page.style.overflow = avant; };
  }, [onFermer]);

  return (
    <div className="carte-voile" style={cadre || undefined} onClick={onFermer}>
      <div className="carte-feuille" role="dialog" aria-modal="true" aria-labelledby={titreId} onClick={(e) => e.stopPropagation()}>
        <header className="carte-feuille-tete">
          {coche && <Coche />}
          <div aria-live="polite">
            <h2 id={titreId}>{titre}</h2>
            {sous && <p>{sous}</p>}
          </div>
          <button ref={bouton} type="button" className="pub-picto" onClick={onFermer} aria-label={libelleFermer}>
            <X size={24} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </header>
        {children}
        {barre}
      </div>
    </div>
  );
}

// Un article et sa quantité : son nom, son prix, moins et plus.
function LigneArticle({ t, nom, nomLu = nom, detail, id, panier, onPlus, onMoins }) {
  return (
    <li className="pub-ligne">
      <div className="pub-ligne-corps">
        <span className="pub-ligne-titre">{nom}</span>
        <span className="pub-ligne-detail">{detail}</span>
      </div>
      <Pas
        n={quantiteDe(panier, id)}
        plein={!peutAjouter(panier, id)}
        onMoins={() => onMoins(id)}
        onPlus={() => onPlus(id)}
        moins={t.retirer(nomLu)}
        plus={t.ajouter(nomLu)}
      />
    </li>
  );
}

function FicheClient({ t, fiche, articles, panier, onPlus, onMoins, onFermer }) {
  const commandable = !fiche.rupture && articles.length > 0;
  // Un seul article, sans format : la barre du bas le commande. Sinon, une
  // ligne par format sous la description.
  const seul = commandable && articles.length === 1 && !articles[0].formatId ? articles[0] : null;
  const dans = seul ? quantiteDe(panier, seul.id) : 0;
  return (
    <Feuille
      titreId="fiche-nom"
      titre={fiche.nom}
      sous={fiche.prix}
      onFermer={onFermer}
      libelleFermer={t.fermerFiche}
      barre={seul && (
        <div className="pub-barre" role="group" aria-label={t.commanderCePlat}>
          {dans === 0 ? (
            <button type="button" className="pub-plein carte-large" onClick={() => onPlus(seul.id)} disabled={!peutAjouter(panier, seul.id)}>
              {t.ajouterCommande}
            </button>
          ) : (
            <>
              <p className="pub-barre-texte"><strong>{t.dansVotreCommande}</strong>{compte(dans, seul.prix)}</p>
              <Pas
                n={dans}
                plein={!peutAjouter(panier, seul.id)}
                onMoins={() => onMoins(seul.id)}
                onPlus={() => onPlus(seul.id)}
                moins={t.retirer(fiche.nom)}
                plus={t.ajouter(fiche.nom)}
              />
            </>
          )}
        </div>
      )}
    >
      {(fiche.rupture || fiche.description) && (
        <div className="carte-bloc">
          {fiche.rupture && <p className="pub-etat" data-ton="danger">{t.epuisePourAujourdhui}</p>}
          {fiche.description && <p>{fiche.description}</p>}
        </div>
      )}
      {commandable && !seul && (
        <div role="group" aria-label={t.commanderCePlat}>
          <h3 className="carte-bloc carte-bloc--titre">{t.choisirFormat}</h3>
          <ul className="pub-liste pub-liste--suite">
            {articles.map((a) => (
              <LigneArticle
                key={a.id}
                t={t}
                id={a.id}
                nom={a.format || fiche.nom}
                nomLu={a.format ? `${fiche.nom}, ${a.format}` : fiche.nom}
                detail={`${chf(a.prix)} CHF`}
                panier={panier}
                onPlus={onPlus}
                onMoins={onMoins}
              />
            ))}
          </ul>
        </div>
      )}
      <div className="carte-bloc">
        <h3>{t.allergenes}</h3>
        {fiche.cases.length > 0 ? (
          <ul className="carte-damier">
            {fiche.cases.map(({ id, libelle }) => {
              const Icone = ICONES_ALLERGENES[id];
              return <li key={id || libelle}>{Icone && <Icone size={20} strokeWidth={1.5} aria-hidden="true" />}<span>{libelle}</span></li>;
            })}
          </ul>
        ) : <p>{fiche.allergenes}</p>}
        <p className="pub-note">{t.allergiesCarte}</p>
      </div>
      {fiche.accords.length > 0 && (
        <>
          <h3 className="carte-bloc carte-bloc--titre">{t.accords}</h3>
          <dl className="pub-liste pub-liste--suite">
            {fiche.accords.map((a, i) => (
              <div key={i} className="pub-ligne">
                <dt>{a.type}</dt>
                <dd>{a.nom}{a.region ? `, ${a.region}` : ''}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Feuille>
  );
}

function FeuilleCommande({ t, table, panier, produits, nomLigne, setPanier, envoi, erreur, resultat, prenom, setPrenom, onEnvoyer, onFermer }) {
  const lignes = lignesPanier(panier, produits);
  const total = totalPanier(panier, produits);
  // Le prénom refusé le dit sous le champ, qui prend la main ; le reste se lit
  // au-dessus du bouton.
  const refusPrenom = erreur === 'prenom' ? t.commande.prenom : null;
  React.useEffect(() => { if (refusPrenom) document.getElementById('carte-prenom')?.focus(); }, [refusPrenom]);
  if (resultat) {
    return (
      <Feuille titreId="commande-titre" coche titre={t.commandeEnvoyee} onFermer={onFermer} libelleFermer={t.fermer}>
        <div className="carte-bloc">
          <p>{t.merci(resultat.prenom, table)}</p>
          <p className="pub-phrase">{t.aPayer(t.articles(resultat.articles), chf(resultat.total))}</p>
          <div className="pub-gestes"><button type="button" className="pub-plein" onClick={onFermer}>{t.revenirCarte}</button></div>
        </div>
      </Feuille>
    );
  }
  return (
    <Feuille titreId="commande-titre" titre={t.maCommande} sous={table} onFermer={onFermer} libelleFermer={t.fermerCommande}>
      {lignes.length === 0 ? <p className="carte-bloc pub-phrase">{t.commande.vide}</p> : (
        <>
          <ul className="pub-liste pub-liste--suite">
            {lignes.map((l) => (
              <LigneArticle
                key={l.id}
                t={t}
                id={l.id}
                nom={nomLigne(l)}
                detail={compte(l.quantite, l.prix)}
                panier={panier}
                onPlus={(id) => setPanier((x) => ajouter(x, id))}
                onMoins={(id) => setPanier((x) => retirer(x, id))}
              />
            ))}
          </ul>
          <p className="carte-bloc carte-total"><span>{t.total}</span><strong>{chf(total)} CHF</strong></p>
        </>
      )}
      <form className="carte-bloc carte-bloc--doux" noValidate onSubmit={(e) => { e.preventDefault(); if (lignes.length) onEnvoyer(); }}>
        <Champ id="carte-prenom" libelle={t.prenom} erreur={refusPrenom}>
          <input
            id="carte-prenom"
            className="pub-champ"
            value={prenom}
            onChange={(e) => setPrenom(e.target.value)}
            maxLength={LIMITES.prenom}
            autoComplete="given-name"
            enterKeyHint="send"
            placeholder={t.prenomAide}
            {...refuse('carte-prenom', refusPrenom)}
          />
        </Champ>
        <p className="pub-note">{t.avis}</p>
        {erreur && !refusPrenom && <p className="pub-refus" role="alert">{erreur === 'tableQr' ? t.tableQr : t.commande[erreur] || t.commande.reseau}</p>}
        <div className="pub-gestes">
          <button type="submit" className="pub-plein" disabled={envoi || lignes.length === 0}>
            {envoi && <span className="pub-roue" aria-hidden="true" />}
            {envoi ? t.envoiEnCours : t.envoyerCommande}
          </button>
        </div>
      </form>
    </Feuille>
  );
}

function FeuilleService({ t, gestes, table, onAppeler, onFermer }) {
  const libelles = t.gestes;
  const [etape, setEtape] = React.useState(gestes.length === 1 ? { type: gestes[0] } : null);
  const [envoi, setEnvoi] = React.useState(false);
  const [reponse, setReponse] = React.useState(null);
  const fait = Boolean(reponse?.ok);

  async function confirmer() {
    if (envoi) return;
    setEnvoi(true);
    const r = await onAppeler(etape.type);
    setEnvoi(false);
    setReponse(r);
  }

  return (
    <Feuille
      titreId="service-titre"
      coche={fait}
      titre={fait ? reponse.texte : etape ? libelles[etape.type].question(table) : t.serviceTable}
      sous={etape ? null : table}
      onFermer={onFermer}
      libelleFermer={t.fermer}
    >
      {!etape && (
        <ul className="pub-liste pub-liste--suite">
          {gestes.map((type) => (
            <li key={type} className="pub-ouvre">
              <button type="button" className="pub-ligne" onClick={() => setEtape({ type })}>
                <span className="pub-ligne-corps pub-ligne-titre">{libelles[type].libelle}</span>
                <ChevronRight size={22} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {etape && (
        <div className="carte-bloc">
          {reponse && !fait && <p className="pub-refus" role="alert">{reponse.texte}</p>}
          <div className="pub-gestes">
            {fait ? <button type="button" className="pub-plein" onClick={onFermer}>{t.revenirCarte}</button> : (
              <>
                <button type="button" className="pub-plein" onClick={confirmer} disabled={envoi}>
                  {envoi && <span className="pub-roue" aria-hidden="true" />}
                  {envoi ? t.envoiEnCours : libelles[etape.type].oui}
                </button>
                <button type="button" className="pub-texte" onClick={gestes.length === 1 ? onFermer : () => { setEtape(null); setReponse(null); }}>
                  {t.annuler}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Feuille>
  );
}

function lirePanierGarde(slug) {
  try {
    const brut = JSON.parse(window.sessionStorage.getItem(`sc_commande_panier:${slug}`) || '{}');
    return brut && typeof brut === 'object' ? brut : {};
  } catch {
    return {};
  }
}

function garderPanier(slug, panier) {
  try { window.sessionStorage.setItem(`sc_commande_panier:${slug}`, JSON.stringify(panier)); } catch { /* stockage plein ou refusé */ }
}

// La langue choisie reste dans l'adresse (?l=), pas sur l'appareil : un
// rechargement la retrouve, une nouvelle visite repart de l'adresse du QR.
function poserLangueDansAdresse(langue) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('l', langue);
    window.history.replaceState(window.history.state, '', url);
  } catch { /* l'adresse reste telle quelle */ }
}

function langueDuTelephone() {
  try { return langueAppareil(navigator.languages?.length ? navigator.languages : [navigator.language]); } catch { return ''; }
}

export default function CartePublique() {
  const adresse = React.useMemo(() => adresseDepuisChemin(window.location.pathname), []);
  const mode = React.useMemo(() => modeDepuisRecherche(window.location.search), []);
  const [jeton, setJeton] = React.useState(() => jetonDepuisRecherche(window.location.search));
  const [etat, setEtat] = React.useState({ statut: 'lecture' });
  const [bascule, setBascule] = React.useState(false);
  const [ouverte, setOuverte] = React.useState(null);
  const [feuille, setFeuille] = React.useState(null); // null | 'commande' | 'service'
  const [commande, setCommande] = React.useState(null); // { slug, produits }
  const [panier, setPanier] = React.useState({});
  const [prenom, setPrenom] = React.useState('');
  const [envoi, setEnvoi] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const [resultat, setResultat] = React.useState(null);
  const retourFocus = React.useRef(null);
  const appareil = React.useMemo(idAppareil, []);
  const langueAdresse = React.useMemo(() => langueDepuisRecherche(window.location.search), []);
  const langueTelephone = React.useMemo(langueDuTelephone, []);
  const compteur = React.useRef(null);
  if (!compteur.current) compteur.current = creerCompteur();
  const minuteur = React.useRef(null);

  // Première lecture : la version dans la langue voulue, puis « servir », la
  // carte de cette heure (dans cette langue quand elle existe). Une carte ou une
  // langue touchée (suivre = false) s'ouvre telle quelle.
  const charger = React.useCallback(async (adr = adresse, { suivre = true, jetonLu = jeton } = {}) => {
    if (!adr) { setEtat({ statut: 'introuvable' }); return; }
    const lisible = (x) => x && !x.erreur && Array.isArray(x.pages);
    let r = await lireCartePublique(adr, jetonLu);
    if (r?.erreur === 'introuvable') { setEtat({ statut: 'introuvable' }); return; }
    if (!lisible(r)) { setEtat({ statut: 'reseau' }); return; }
    if (suivre) {
      const version = versionVoulue({ donnees: r, langueAdresse, langueTelephone });
      if (version) {
        const v = await lireCartePublique(version, jetonLu);
        if (lisible(v)) r = v;
      }
      if (r.servir && r.servir !== (r.adresse || adr)) {
        const servie = await lireCartePublique(r.servir, jetonLu);
        if (lisible(servie)) r = servie;
      }
    }
    document.title = [r.etablissement, r.nom].filter(Boolean).join(' : ') || 'Carte';
    document.documentElement.lang = r.langue || 'fr';
    setEtat({ statut: 'pret', donnees: r });
  }, [adresse, jeton, langueAdresse, langueTelephone]);

  // Les consultations attendues partent ensemble, sans rien retarder.
  const envoyerComptes = React.useCallback((keepalive = false) => {
    clearTimeout(minuteur.current);
    minuteur.current = null;
    compteur.current.prendre().forEach((lot) => {
      compterConsultations({ adresse: lot.adresse, jeton, evenements: lot.evenements, keepalive });
    });
  }, [jeton]);
  React.useEffect(() => {
    if (etat.statut !== 'pret' || !etat.donnees?.adresse) return;
    if (compteur.current.ouverture(etat.donnees.adresse)) envoyerComptes();
  }, [etat, envoyerComptes]);
  React.useEffect(() => {
    const partir = () => { if (compteur.current.enAttente) envoyerComptes(true); };
    const cachee = () => { if (document.visibilityState === 'hidden') partir(); };
    document.addEventListener('visibilitychange', cachee);
    window.addEventListener('pagehide', partir);
    return () => {
      document.removeEventListener('visibilitychange', cachee);
      window.removeEventListener('pagehide', partir);
    };
  }, [envoyerComptes]);
  React.useEffect(() => () => clearTimeout(minuteur.current), []);

  // Premier chargement seulement : toucher une carte ou une langue relit déjà.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { charger(); }, []);
  // Carte posée dans la page du site : le fond du site reste visible autour.
  React.useEffect(() => {
    if (mode !== 'integre') return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, [mode]);

  const donnees = etat.donnees;
  // Avant la carte, les messages suivent la langue voulue ; ensuite celle de la carte.
  const langue = donnees ? donnees.langue || 'fr' : langueAdresse || langueTelephone || 'fr';
  const t = textes(langue);
  const platsParId = React.useMemo(() => new Map((donnees?.plats || []).map((p) => [p.id, p])), [donnees]);
  const ordre = React.useMemo(() => platsEnOrdre(donnees), [donnees]);
  const enPage = mode === 'page';
  const slug = enPage && donnees?.table ? donnees.commande || '' : '';

  // Les produits ouverts au QR : une lecture par adresse de commande.
  const lireProduits = React.useCallback(async (adr) => {
    const c = await lireCarte(adr, jeton);
    if (!c || c.erreur || !c.ouvert) { setCommande(null); return null; }
    setCommande({ slug: adr, produits: c.produits || [] });
    setPanier((p) => nettoyerPanier({ ...lirePanierGarde(adr), ...p }, c.produits || []));
    return c;
  }, [jeton]);
  React.useEffect(() => {
    if (!slug) { setCommande(null); return; }
    if (commande?.slug === slug) return;
    lireProduits(slug);
  }, [slug, commande?.slug, lireProduits]);
  React.useEffect(() => { if (commande?.slug) garderPanier(commande.slug, panier); }, [commande?.slug, panier]);

  const produits = React.useMemo(() => commande?.produits || [], [commande]);
  const parPlat = React.useMemo(() => produitsParPlat(produits), [produits]);
  // Une ligne de la commande porte le nom du plat dans la langue de la carte ;
  // le libellé d'un format reste celui de la maison.
  const articlesParCle = React.useMemo(() => new Map(articlesDe(produits).map((a) => [a.id, a])), [produits]);
  const nomLigne = React.useCallback((l) => {
    if (langue === 'fr') return l.nom;
    const a = articlesParCle.get(l.id);
    const pl = a ? platsParId.get(a.platId) : null;
    if (!pl?.nom) return l.nom;
    return a.format ? `${pl.nom}, ${a.format}` : pl.nom;
  }, [langue, articlesParCle, platsParId]);
  const nb = commande ? nbArticles(panier) : 0;
  const gestes = enPage ? gestesPermis(donnees) : [];

  const quantitePlat = (platId) => articlesDuPlat(parPlat.get(platId)).reduce((n, a) => n + quantiteDe(panier, a.id), 0);

  const ouvrir = (platId, ficheId, declencheur) => {
    const plat = platsParId.get(platId);
    if (!plat) return;
    retourFocus.current = declencheur || null;
    setOuverte(ficheClient(plat, donnees.recettes, donnees.accords, ficheId, langue, donnees.fiches));
    if (compteur.current.fiche(donnees.adresse, platId) && !minuteur.current) {
      minuteur.current = setTimeout(() => envoyerComptes(), ATTENTE_ENVOI);
    }
  };
  const rendreFocus = () => {
    const el = retourFocus.current;
    if (el && typeof el.focus === 'function') setTimeout(() => el.focus(), 0);
  };
  const fermer = React.useCallback(() => { setOuverte(null); rendreFocus(); }, []);
  const ouvrirFeuille = (nom, declencheur) => {
    retourFocus.current = declencheur || null;
    setErreur(null);
    setFeuille(nom);
  };
  const fermerFeuille = React.useCallback(() => {
    setFeuille(null);
    setResultat(null);
    rendreFocus();
  }, []);

  async function choisirCarte(adr) {
    if (bascule || adr === donnees?.adresse) return;
    setBascule(true);
    await charger(adr, { suivre: false });
    setBascule(false);
    window.scrollTo({ top: 0 });
  }

  function choisirLangue(version) {
    if (bascule || !version || version.adresse === donnees?.adresse) return;
    poserLangueDansAdresse(version.langue || 'fr');
    choisirCarte(version.adresse);
  }

  async function envoyer() {
    if (envoi || !commande) return;
    const manque = verifierEnvoi({ panier, produits, prenom, auBar: false, table: '', tableConnue: true });
    if (manque) { setErreur(manque); return; }
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await envoyerCommande({
        slug: commande.slug, table: null, auBar: false, prenom, lignes: chargeLignes(panier), appareil, jeton,
      });
      if (r?.ok) {
        setResultat({ total: r.total, articles: r.articles, prenom: prenom.trim() });
        setPanier({});
        return;
      }
      const code = r?.erreur || 'reseau';
      if (code === 'table') {
        // Le QR a changé : la carte se relit sans table, sans commande.
        setErreur('tableQr');
        setJeton('');
        charger(donnees.adresse, { suivre: false, jetonLu: '' });
        return;
      }
      if (code === 'rupture' || code === 'produit' || code === 'format' || code === 'ferme') {
        const c = await lireProduits(commande.slug);
        if (!c) { setErreur('ferme'); return; }
      }
      setErreur(code);
    } finally {
      setEnvoi(false);
    }
  }

  async function appeler(type) {
    const r = await appelerTable({ adresse: donnees.adresse || adresse, jeton, type, appareil });
    return reponseAppel(type, r, langue);
  }

  // Fenêtre du widget : la page demande au site de la fermer.
  const fermerFenetre = () => {
    try { window.parent.postMessage({ source: SOURCE_WIDGET, type: 'fermer' }, '*'); } catch { /* rien */ }
  };
  // Échap ferme la fenêtre du widget quand aucune fiche n'est ouverte : le
  // focus est dans la carte, le site ne reçoit pas la touche.
  React.useEffect(() => {
    if (mode !== 'modal' || ouverte) return undefined;
    const touche = (e) => {
      if (e.key !== 'Escape') return;
      try { window.parent.postMessage({ source: SOURCE_WIDGET, type: 'fermer' }, '*'); } catch { /* rien */ }
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [mode, ouverte]);
  const fermeture = mode === 'modal' ? fermerFenetre : null;
  if (etat.statut !== 'pret') {
    const lecture = etat.statut === 'lecture';
    const reseau = etat.statut === 'reseau';
    return (
      <div className="pub carte" data-mode={mode} lang={langue}>
        <main>
          <EnTete titre={lecture ? null : reseau ? t.reseau : t.indisponible} onFermer={fermeture} libelleFermer={t.fermerCarte} />
          <div className={lecture ? 'pub-rang' : 'pub-bande'} aria-live="polite">
            <p className="pub-phrase">{lecture ? t.chargement : reseau ? t.reseauDetail : t.indisponibleDetail}</p>
            {reseau && (
              <div className="pub-gestes">
                <button type="button" className="pub-plein" onClick={() => { setEtat({ statut: 'lecture' }); charger(); }}>{t.reessayer}</button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  // La table, discrète, à la suite du nom de la carte : « Carte d'automne, table 7 ».
  const tableLue = donnees.table ? libelleTableLangue(donnees.table, langue) : '';
  const sousTitre = [donnees.nom, t.enPhrase(tableLue)].filter(Boolean).join(', ');
  // Lot 2 : sans article dans la commande, « Commander » mène à la page de
  // commande (les boissons). Avec des articles, « Ma commande » les montre.
  const lien = enPage ? lienCommande(donnees.commande, donnees.table ? jeton : '') : '';
  // Lot 4 : les langues de la carte ouverte, à côté du nom de la maison ; les
  // autres cartes (dans la langue ouverte), sur leur ligne, qui reste en haut.
  const cartes = cartesAffichees(donnees.cartes, langue);
  const versions = versionsDuGroupe(donnees.cartes, donnees.groupe);
  const barre = nb > 0 || lien || gestes.length > 0;

  return (
    <div className="pub carte" data-mode={mode}>
      <header className="pub-rang carte-tete">
        <div className="carte-noms">
          {/* Nom propre : la traduction automatique du téléphone n'y touche pas. */}
          <h1 translate="no">{donnees.etablissement}</h1>
          {sousTitre && <p>{sousTitre}</p>}
        </div>
        {versions.length > 1 && (
          <nav className="pub-mots pub-mots--glisse carte-langues" aria-label={t.langue} ref={montrerMot}>
            {versions.map((v) => {
              const l = v.langue || 'fr';
              const code = l.toUpperCase();
              return (
                <button key={v.adresse} type="button" lang={l} className="pub-mot" aria-label={`${code}, ${NOMS_LANGUES[l]}`} aria-pressed={v.adresse === donnees.adresse} disabled={bascule} onClick={() => choisirLangue(v)}>
                  <span className="carte-code">{code}</span>
                  <span className="carte-langue">{NOMS_LANGUES[l]}</span>
                </button>
              );
            })}
          </nav>
        )}
        {fermeture && (
          <button type="button" className="pub-picto carte-fermer" onClick={fermeture} aria-label={t.fermerCarte}>
            <X size={24} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </header>
      {cartes.length > 1 && (
        <nav className="carte-cartes" aria-label={t.nosCartes}>
          <div className="pub-mots pub-mots--glisse" ref={montrerMot}>
            {cartes.map((c) => (
              <button key={c.adresse} type="button" className="pub-mot" aria-pressed={c.adresse === donnees.adresse} disabled={bascule} onClick={() => choisirCarte(c.adresse)}>
                {c.nom}
              </button>
            ))}
          </div>
        </nav>
      )}

      <main aria-busy={bascule}>
        {ordre.length > 0 && <p className="pub-rang carte-indice">{t.indice}</p>}
        {donnees.pages.map((page, i) => (
          <div key={page.id} className="carte-page">
            <img
              src={page.image}
              alt={t.pageCarte(i + 1)}
              width={page.largeur}
              height={page.hauteur}
              loading={i === 0 ? 'eager' : 'lazy'}
              decoding="async"
            />
            {(page.zones || []).map((z) => {
              const plat = z.plat ? platsParId.get(z.plat) : null;
              if (!plat) return null;
              const n = plat.rupture ? 0 : quantitePlat(plat.id);
              return (
                <button
                  key={z.id}
                  type="button"
                  className="carte-zone"
                  data-epuise={plat.rupture ? '1' : undefined}
                  aria-label={t.zone(plat.nom, plat.rupture, n)}
                  style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.largeur * 100}%`, height: `${z.hauteur * 100}%` }}
                  onClick={(e) => ouvrir(z.plat, z.fiche, e.currentTarget)}
                >
                  {plat.rupture && <span className="pub-etat carte-epuise" data-ton="danger">{t.epuiseAujourdhui}</span>}
                  {n > 0 && <span className="carte-nombre">{n}</span>}
                </button>
              );
            })}
          </div>
        ))}
        <p className="pub-rang pub-note carte-mentions">{t.prixChf} {t.allergiesCarte}</p>
      </main>

      {barre && (
        <div className="pub-barre pub-barre--monte">
          {gestes.length > 0 && (
            <button type="button" className={`${nb > 0 || lien ? 'pub-texte' : 'pub-plein'} carte-commander`} onClick={(e) => ouvrirFeuille('service', e.currentTarget)}>
              <BellRing size={18} strokeWidth={1.8} aria-hidden="true" />{t.service}
            </button>
          )}
          {nb > 0 && (
            <button key={nb} type="button" className="pub-plein carte-commander carte-battement" onClick={(e) => ouvrirFeuille('commande', e.currentTarget)}>
              {t.maCommandeArticles(t.articles(nb))}
            </button>
          )}
          {nb === 0 && lien && <a className="pub-plein carte-commander" href={lien}>{t.commander}</a>}
        </div>
      )}
      {ouverte && (
        <FicheClient
          t={t}
          fiche={ouverte}
          articles={articlesDuPlat(parPlat.get(ouverte.id))}
          panier={panier}
          onPlus={(cle) => setPanier((x) => ajouter(x, cle))}
          onMoins={(cle) => setPanier((x) => retirer(x, cle))}
          onFermer={fermer}
        />
      )}
      {feuille === 'commande' && (commande || resultat) && (
        <FeuilleCommande
          t={t}
          table={tableLue}
          panier={panier}
          produits={produits}
          nomLigne={nomLigne}
          setPanier={setPanier}
          envoi={envoi}
          erreur={erreur}
          resultat={resultat}
          prenom={prenom}
          setPrenom={(v) => { setPrenom(v); if (erreur === 'prenom') setErreur(null); }}
          onEnvoyer={envoyer}
          onFermer={fermerFeuille}
        />
      )}
      {feuille === 'service' && gestes.length > 0 && (
        <FeuilleService t={t} gestes={gestes} table={tableLue} onAppeler={appeler} onFermer={fermerFeuille} />
      )}
    </div>
  );
}
