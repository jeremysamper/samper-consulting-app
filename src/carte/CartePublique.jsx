import React from 'react';
import { BellRing, Minus, Plus, ShoppingBag } from 'lucide-react';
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

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive publique (/carte/<adresse>).
//
// La vraie carte de la maison, page par page, en images. Des zones invisibles
// posées sur les plats ouvrent la fiche du plat (feuille qui monte du bas) :
// photo, prix, description, allergènes calculés depuis les recettes, accords.
// Les zones sont en pourcentage de leur page : le zoom du téléphone les garde
// sur les plats. Une version texte liste les mêmes plats, pour les lecteurs
// d'écran et pour qui préfère une liste.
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
//   la maison sont des pastilles sous l'en-tête ; le jeton de la table suit.
//
// Lot 4 :
// - Les langues. Chaque langue d'une carte est sa propre version publiée, du
//   même groupe. Quand le groupe en a plusieurs, des pilules de langue
//   ouvrent la rangée, avant les cartes : au téléphone, un client étranger
//   les voit sans faire défiler. Au premier chargement, la langue vient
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
const BAS = 'max(20px, env(safe-area-inset-bottom))';
// Délai avant l'envoi des fiches vues : plusieurs fiches partent ensemble.
const ATTENTE_ENVOI = 4000;

const s = {
  entete: {
    position: 'sticky', top: 0, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 10,
    padding: '10px 16px', paddingTop: 'max(10px, env(safe-area-inset-top))', background: 'var(--surface)', boxShadow: 'var(--ombre)',
  },
  enteteRang: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  noms: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  maison: { fontSize: 17, fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' },
  nomCarte: { fontSize: 14, color: 'var(--texte2)', lineHeight: 1.3, overflowWrap: 'anywhere' },
  actions: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
  pastilles: { display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -16px', padding: '0 16px 2px', scrollbarWidth: 'none' },
  pastille: {
    minHeight: 36, padding: '0 14px', borderRadius: 999, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--filet)',
    background: 'var(--surface)', color: 'var(--texte)', fontSize: 14, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
  },
  pastilleChoisie: { background: 'var(--fonce)', color: 'var(--sur-fonce)', borderColor: 'var(--fonce)' },
  groupePastilles: { display: 'flex', gap: 8, flexShrink: 0 },
  separateur: { width: 1, alignSelf: 'stretch', margin: '6px 4px', background: 'var(--filet)', flexShrink: 0 },
  fermerCarte: {
    width: 44, height: 44, borderRadius: 999, border: 'none', background: 'var(--fond)', color: 'var(--texte)',
    fontSize: 24, lineHeight: 1, cursor: 'pointer', flexShrink: 0,
  },
  barre: {
    position: 'fixed', left: 0, right: 0, bottom: BAS, zIndex: 7, display: 'flex', justifyContent: 'center', gap: 10,
    padding: '0 16px', pointerEvents: 'none',
  },
  commander: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, padding: '0 28px', borderRadius: 999,
    border: 'none', background: 'var(--fonce)', color: 'var(--sur-fonce)', fontSize: 16, fontWeight: 500, textDecoration: 'none',
    boxShadow: 'var(--ombre)', whiteSpace: 'nowrap', cursor: 'pointer', pointerEvents: 'auto', minWidth: 0,
  },
  service: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, padding: '0 20px', borderRadius: 999,
    border: 'none', background: 'var(--surface)', color: 'var(--texte)', fontSize: 16, fontWeight: 500,
    boxShadow: 'var(--ombre)', whiteSpace: 'nowrap', cursor: 'pointer', pointerEvents: 'auto', flexShrink: 0,
  },
  bascule: {
    minHeight: 44, padding: '0 16px', borderRadius: 999, border: 'none', background: 'var(--fond)', color: 'var(--texte)',
    fontSize: 15, fontWeight: 500, cursor: 'pointer', flexShrink: 0,
  },
  corps: { width: '100%', maxWidth: 920, margin: '0 auto', padding: '16px 12px 32px', display: 'flex', flexDirection: 'column', gap: 16 },
  page: { position: 'relative', width: '100%', borderRadius: 12, overflow: 'hidden', background: 'var(--surface)', boxShadow: 'var(--ombre)' },
  image: { display: 'block', width: '100%', height: 'auto' },
  zone: {
    position: 'absolute', padding: 0, margin: 0, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 6,
    WebkitTapHighlightColor: 'rgba(0,0,0,0.08)',
  },
  // Plat en rupture : un voile clair sur la zone (le nom reste lisible) et la
  // mention posée à cheval sur son bord bas, à droite : le coin le plus souvent
  // vide d'une ligne de carte, sous le prix et après la description.
  voileEpuise: { position: 'absolute', inset: 0, borderRadius: 6, background: 'rgba(255,255,255,0.5)', pointerEvents: 'none' },
  epuise: {
    position: 'absolute', right: 4, bottom: 3, padding: '1px 8px', borderRadius: 999,
    background: 'var(--alerte-fond)', color: 'var(--alerte)', fontSize: 12, fontWeight: 600, lineHeight: 1.4,
    whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: 'var(--ombre)',
  },
  // Plat dans la commande : sa quantité, dans la marge à gauche de la ligne,
  // où elle ne couvre ni le nom ni le prix imprimés.
  dansCommande: {
    position: 'absolute', left: -1, top: '50%', transform: 'translate(-100%, -50%)',
    minWidth: 20, height: 20, padding: '0 5px', boxSizing: 'border-box', borderRadius: 999,
    background: 'var(--fonce)', color: 'var(--sur-fonce)', fontSize: 12, fontWeight: 600, lineHeight: '20px', textAlign: 'center',
    pointerEvents: 'none', boxShadow: 'var(--ombre)',
  },
  indice: {
    position: 'fixed', left: '50%', bottom: BAS, transform: 'translateX(-50%)', zIndex: 6,
    padding: '10px 18px', borderRadius: 999, background: 'var(--fonce)', color: 'var(--sur-fonce)', fontSize: 15,
    boxShadow: 'var(--ombre)', pointerEvents: 'none', whiteSpace: 'nowrap',
  },
  liste: { display: 'flex', flexDirection: 'column', background: 'var(--surface)', borderRadius: 'var(--r)', boxShadow: 'var(--ombre)', overflow: 'hidden' },
  ligne: {
    display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, width: '100%', minHeight: 56, padding: '14px 16px',
    borderWidth: '0 0 1px 0', borderStyle: 'solid', borderColor: 'var(--filet)', background: 'transparent', color: 'var(--texte)', textAlign: 'left', cursor: 'pointer',
  },
  ligneNom: { fontSize: 16, fontWeight: 500, lineHeight: 1.35, minWidth: 0, overflowWrap: 'anywhere' },
  lignePrix: { fontSize: 15, color: 'var(--texte2)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
  pied: { fontSize: 13, color: 'var(--texte2)', lineHeight: 1.5, textAlign: 'center', margin: '4px 8px 0' },
  message: { maxWidth: 480, margin: '18vh auto 0', padding: '0 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' },
  messageTitre: { fontSize: 20, fontWeight: 600, lineHeight: 1.3 },
  messageTexte: { fontSize: 16, color: 'var(--texte2)', lineHeight: 1.5, margin: 0 },
  bouton: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 48, padding: '0 22px', borderRadius: 999, border: 'none', background: 'var(--fonce)', color: 'var(--sur-fonce)',
    fontSize: 16, fontWeight: 500, cursor: 'pointer',
  },
  boutonPlein: { width: '100%', minHeight: 52 },
  boutonDoux: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, padding: '0 22px', borderRadius: 999,
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--filet)', background: 'var(--surface)', color: 'var(--texte)',
    fontSize: 16, fontWeight: 500, cursor: 'pointer',
  },
  // Bords écrits un à un, pas en raccourci inset : le cadre d'un écran zoomé
  // (cadreVueZoomee) les remplace sans mêler raccourci et propriétés longues.
  voile: {
    position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, background: 'rgba(15, 18, 23, 0.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
  },
  feuille: {
    position: 'relative', width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', background: 'var(--surface)',
    borderRadius: '24px 24px 0 0', paddingBottom: BAS, boxShadow: '0 -8px 32px rgba(15,18,23,0.18)',
  },
  photo: { display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', background: 'var(--fond)' },
  ficheCorps: { padding: '18px 20px 4px', display: 'flex', flexDirection: 'column', gap: 14 },
  ficheTete: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingRight: 44 },
  ficheNom: { fontSize: 22, fontWeight: 600, lineHeight: 1.25, margin: 0, overflowWrap: 'anywhere' },
  fichePrix: { fontSize: 19, fontWeight: 500, fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
  ficheRupture: { padding: '10px 14px', borderRadius: 12, background: 'var(--alerte-fond)', color: 'var(--alerte)', fontSize: 15, fontWeight: 500 },
  ficheTexte: { fontSize: 16, lineHeight: 1.55, margin: 0, color: 'var(--texte)' },
  ficheSection: { display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 12, borderTop: '1px solid var(--filet)' },
  ficheTitre: { fontSize: 14, fontWeight: 600, color: 'var(--texte2)' },
  ficheNote: { fontSize: 14, lineHeight: 1.5, color: 'var(--texte2)', margin: 0 },
  accord: { fontSize: 16, lineHeight: 1.5, margin: 0 },
  fermer: {
    position: 'absolute', top: 10, right: 10, zIndex: 1, width: 44, height: 44, borderRadius: 999, border: 'none',
    background: 'rgba(255,255,255,0.92)', color: 'var(--texte)', fontSize: 26, lineHeight: 1, cursor: 'pointer', boxShadow: 'var(--ombre)',
  },
  // Commande : lignes d'articles, pas de quantité.
  article: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 56 },
  articleTexte: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  articleNom: { fontSize: 16, fontWeight: 500, lineHeight: 1.35, overflowWrap: 'anywhere' },
  articlePrix: { fontSize: 15, color: 'var(--texte2)', fontVariantNumeric: 'tabular-nums' },
  pas: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 },
  rond: {
    width: 44, height: 44, borderRadius: 999, border: 'none', background: 'var(--fonce)', color: 'var(--sur-fonce)',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0,
  },
  rondDoux: { background: 'var(--fond)', color: 'var(--texte)' },
  quantite: { minWidth: 24, textAlign: 'center', fontSize: 17, fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  feuilleCorps: { padding: '22px 20px 8px', display: 'flex', flexDirection: 'column', gap: 16 },
  feuilleTitre: { fontSize: 22, fontWeight: 600, lineHeight: 1.25, margin: 0, paddingRight: 44 },
  sousLigne: { fontSize: 15, color: 'var(--texte2)', margin: 0 },
  lignes: { display: 'flex', flexDirection: 'column' },
  ligneArticle: { borderBottom: '1px solid var(--filet)' },
  total: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 17, fontWeight: 600 },
  chiffre: { fontVariantNumeric: 'tabular-nums' },
  label: { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, fontWeight: 500 },
  champ: {
    minHeight: 48, padding: '0 14px', borderRadius: 14, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ)',
    background: 'var(--surface)', color: 'var(--texte)', fontSize: 17, fontFamily: 'inherit', width: '100%',
  },
  avis: { fontSize: 14, lineHeight: 1.5, color: 'var(--texte2)', margin: 0 },
  erreur: { padding: '10px 14px', borderRadius: 12, background: 'var(--alerte-fond)', color: 'var(--alerte)', fontSize: 15, margin: 0 },
  envoye: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center', padding: '8px 0' },
  choix: { display: 'flex', flexDirection: 'column', gap: 10 },
  choixBouton: {
    display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 56, padding: '0 18px', borderRadius: 16,
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--filet)', background: 'var(--surface)', color: 'var(--texte)',
    fontSize: 17, fontWeight: 500, textAlign: 'left', cursor: 'pointer',
  },
  rang: { display: 'flex', gap: 10, flexWrap: 'wrap' },
};

function lireVueVisible() {
  try { return window.visualViewport || null; } catch { return null; }
}

// Une feuille qui monte du bas : fiche d'un plat, commande, service.
// Échap et le voile la ferment ; le défilement de la page est tenu.
// Ouverte sur une carte zoomée, elle se pose sur la zone visible à
// l'échelle 1 (cadreVueZoomee), comme sur l'écran de base.
function Feuille({ titreId, onFermer, libelleFermer, children }) {
  const bouton = React.useRef(null);
  const [cadre] = React.useState(() => cadreVueZoomee(lireVueVisible()));
  React.useEffect(() => {
    bouton.current?.focus();
    const touche = (e) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); document.body.style.overflow = avant; };
  }, [onFermer]);

  return (
    <div className="carte-voile" style={cadre ? { ...s.voile, ...cadre } : s.voile} onClick={onFermer}>
      <div
        className="carte-feuille"
        style={s.feuille}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titreId}
        onClick={(e) => e.stopPropagation()}
      >
        <button ref={bouton} type="button" style={s.fermer} onClick={onFermer} aria-label={libelleFermer}>×</button>
        {children}
      </div>
    </div>
  );
}

// Les boutons moins et plus d'un article ; « Ajouter » tant qu'il n'est pas
// dans la commande et qu'il n'a pas de format.
function Pas({ t, nom, quantite, peutPlus, onPlus, onMoins }) {
  return (
    <div style={s.pas}>
      {quantite > 0 && (
        <>
          <button type="button" style={{ ...s.rond, ...s.rondDoux }} onClick={onMoins} aria-label={t.retirer(nom)}>
            <Minus size={18} aria-hidden="true" />
          </button>
          <span style={s.quantite} aria-live="polite">{quantite}</span>
        </>
      )}
      <button type="button" style={s.rond} onClick={onPlus} disabled={!peutPlus} aria-label={t.ajouter(nom)}>
        <Plus size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

function FicheClient({ t, fiche, articles, panier, onPlus, onMoins, onFermer }) {
  const commandable = !fiche.rupture && articles.length > 0;
  const dans = articles.reduce((n, a) => n + quantiteDe(panier, a.id), 0);
  return (
    <Feuille titreId="fiche-nom" onFermer={onFermer} libelleFermer={t.fermerFiche}>
      {fiche.photo && <img src={fiche.photo} alt="" style={s.photo} />}
      <div style={s.ficheCorps}>
        <div style={s.ficheTete}>
          <h2 id="fiche-nom" style={s.ficheNom}>{fiche.nom}</h2>
          {fiche.prix && <span style={s.fichePrix}>{fiche.prix}</span>}
        </div>
        {fiche.rupture && <div style={s.ficheRupture}>{t.epuisePourAujourdhui}</div>}
        {commandable && (
          <div style={s.ficheSection} aria-label={t.commanderCePlat} role="group">
            {articles.length === 1 && !articles[0].formatId && dans === 0 ? (
              // Le prix est déjà dans l'en-tête : le bouton tient sur une ligne.
              <button type="button" style={{ ...s.bouton, ...s.boutonPlein }} onClick={() => onPlus(articles[0].id)} disabled={!peutAjouter(panier, articles[0].id)}>
                <Plus size={18} aria-hidden="true" />
                <span>{t.ajouterCommande}</span>
              </button>
            ) : articles.length === 1 && !articles[0].formatId ? (
              <div style={s.article}>
                <span style={s.articleTexte}>
                  <span style={s.articleNom}>{t.dansVotreCommande}</span>
                  <span style={s.articlePrix}>{chf(articles[0].prix)} CHF</span>
                </span>
                <Pas
                  t={t}
                  nom={fiche.nom}
                  quantite={dans}
                  peutPlus={peutAjouter(panier, articles[0].id)}
                  onPlus={() => onPlus(articles[0].id)}
                  onMoins={() => onMoins(articles[0].id)}
                />
              </div>
            ) : (
              <>
                <div style={s.ficheTitre}>{t.choisirFormat}</div>
                {articles.map((a) => (
                  <div key={a.id} style={s.article}>
                    <span style={s.articleTexte}>
                      <span style={s.articleNom}>{a.format || fiche.nom}</span>
                      <span style={s.articlePrix}>{chf(a.prix)} CHF</span>
                    </span>
                    <Pas
                      t={t}
                      nom={a.format ? `${fiche.nom}, ${a.format}` : fiche.nom}
                      quantite={quantiteDe(panier, a.id)}
                      peutPlus={peutAjouter(panier, a.id)}
                      onPlus={() => onPlus(a.id)}
                      onMoins={() => onMoins(a.id)}
                    />
                  </div>
                ))}
              </>
            )}
          </div>
        )}
        {fiche.description && <p style={s.ficheTexte}>{fiche.description}</p>}
        <div style={s.ficheSection}>
          <div style={s.ficheTitre}>{t.allergenes}</div>
          <p style={s.ficheTexte}>{fiche.allergenes}</p>
          <p style={s.ficheNote}>{t.allergiesCarte}</p>
        </div>
        {fiche.accords.length > 0 && (
          <div style={s.ficheSection}>
            <div style={s.ficheTitre}>{t.accords}</div>
            {fiche.accords.map((a, i) => (
              <p key={i} style={s.accord}>
                {a.type} : {a.nom}{a.region ? `, ${a.region}` : ''}
              </p>
            ))}
          </div>
        )}
      </div>
    </Feuille>
  );
}

function Coche() {
  return (
    <svg className="carte-coche" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r="28" fill="var(--ok-fond)" />
      <path d="M17 29l7 7 15-16" fill="none" stroke="var(--ok)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
    </svg>
  );
}

function FeuilleCommande({ t, table, panier, produits, nomLigne, setPanier, envoi, erreur, resultat, prenom, setPrenom, onEnvoyer, onFermer }) {
  const lignes = lignesPanier(panier, produits);
  const total = totalPanier(panier, produits);
  if (resultat) {
    return (
      <Feuille titreId="commande-titre" onFermer={onFermer} libelleFermer={t.fermer}>
        <div style={s.feuilleCorps}>
          <div style={s.envoye} aria-live="polite">
            <Coche />
            <h2 id="commande-titre" style={{ ...s.feuilleTitre, paddingRight: 0 }}>{t.commandeEnvoyee}</h2>
            <p style={s.ficheTexte}>{t.merci(resultat.prenom, table)}</p>
            <p style={s.sousLigne}>{t.aPayer(t.articles(resultat.articles), chf(resultat.total))}</p>
            <button type="button" style={s.bouton} onClick={onFermer}>{t.revenirCarte}</button>
          </div>
        </div>
      </Feuille>
    );
  }
  return (
    <Feuille titreId="commande-titre" onFermer={onFermer} libelleFermer={t.fermerCommande}>
      <div style={s.feuilleCorps}>
        <div>
          <h2 id="commande-titre" style={s.feuilleTitre}>{t.maCommande}</h2>
          {table && <p style={s.sousLigne}>{table}</p>}
        </div>
        {lignes.length === 0 ? <p style={s.ficheTexte}>{t.commande.vide}</p> : (
          <div style={s.lignes}>
            {lignes.map((l) => (
              <div key={l.id} style={{ ...s.article, ...s.ligneArticle }}>
                <span style={s.articleTexte}>
                  <span style={s.articleNom}>{nomLigne(l)}</span>
                  <span style={s.articlePrix}>
                    {l.quantite > 1 ? `${l.quantite} × ${chf(l.prix)} = ${chf(l.prix * l.quantite)} CHF` : `${chf(l.prix)} CHF`}
                  </span>
                </span>
                <Pas
                  t={t}
                  nom={nomLigne(l)}
                  quantite={l.quantite}
                  peutPlus={peutAjouter(panier, l.id)}
                  onPlus={() => setPanier((x) => ajouter(x, l.id))}
                  onMoins={() => setPanier((x) => retirer(x, l.id))}
                />
              </div>
            ))}
          </div>
        )}
        {lignes.length > 0 && (
          <div style={s.total}>
            <span>{t.total}</span>
            <span style={s.chiffre}>{chf(total)} CHF</span>
          </div>
        )}
        <label style={s.label}>
          <span>{t.prenom}</span>
          <input
            style={s.champ}
            value={prenom}
            onChange={(e) => setPrenom(e.target.value)}
            maxLength={LIMITES.prenom}
            autoComplete="given-name"
            enterKeyHint="send"
            placeholder={t.prenomAide}
          />
        </label>
        <p style={s.avis}>{t.avis}</p>
        {erreur && <p style={s.erreur} role="alert">{erreur === 'tableQr' ? t.tableQr : t.commande[erreur] || t.commande.reseau}</p>}
        <button
          type="button"
          style={{ ...s.bouton, ...s.boutonPlein }}
          onClick={onEnvoyer}
          disabled={envoi || lignes.length === 0}
        >
          {envoi ? t.envoiEnCours : t.envoyerCommande}
        </button>
      </div>
    </Feuille>
  );
}

function FeuilleService({ t, gestes, table, onAppeler, onFermer }) {
  const libelles = t.gestes;
  const [etape, setEtape] = React.useState(gestes.length === 1 ? { type: gestes[0] } : null);
  const [envoi, setEnvoi] = React.useState(false);
  const [reponse, setReponse] = React.useState(null);

  async function confirmer() {
    if (envoi) return;
    setEnvoi(true);
    const r = await onAppeler(etape.type);
    setEnvoi(false);
    setReponse(r);
  }

  return (
    <Feuille titreId="service-titre" onFermer={onFermer} libelleFermer={t.fermer}>
      <div style={s.feuilleCorps}>
        {!etape && (
          <>
            <div>
              <h2 id="service-titre" style={s.feuilleTitre}>{t.serviceTable}</h2>
              {table && <p style={s.sousLigne}>{table}</p>}
            </div>
            <div style={s.choix}>
              {gestes.map((type) => (
                <button key={type} type="button" style={s.choixBouton} onClick={() => setEtape({ type })}>
                  {libelles[type].libelle}
                </button>
              ))}
            </div>
          </>
        )}
        {etape && !reponse?.ok && (
          <>
            <h2 id="service-titre" style={s.feuilleTitre}>{libelles[etape.type].question(table)}</h2>
            {reponse && <p style={s.erreur} role="alert">{reponse.texte}</p>}
            <div style={s.rang}>
              <button type="button" style={s.bouton} onClick={confirmer} disabled={envoi}>
                {envoi ? t.envoiEnCours : libelles[etape.type].oui}
              </button>
              <button type="button" style={s.boutonDoux} onClick={gestes.length === 1 ? onFermer : () => { setEtape(null); setReponse(null); }}>
                {t.annuler}
              </button>
            </div>
          </>
        )}
        {etape && reponse?.ok && (
          <div style={s.envoye} aria-live="polite">
            <Coche />
            <h2 id="service-titre" style={{ ...s.feuilleTitre, paddingRight: 0 }}>{reponse.texte}</h2>
            <button type="button" style={s.bouton} onClick={onFermer}>{t.revenirCarte}</button>
          </div>
        )}
      </div>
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
  const [texte, setTexte] = React.useState(false);
  const [indice, setIndice] = React.useState(true);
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
  // carte de cette heure (dans cette langue quand elle existe). Une pastille
  // choisie (suivre = false) montre la carte demandée.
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

  // Premier chargement seulement : les pastilles relisent elles-mêmes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { charger(); }, []);
  // Carte posée dans la page du site : le fond du site reste visible autour.
  React.useEffect(() => {
    if (mode !== 'integre') return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, [mode]);
  React.useEffect(() => {
    if (etat.statut !== 'pret') return undefined;
    const t = setTimeout(() => setIndice(false), 7000);
    return () => clearTimeout(t);
  }, [etat.statut]);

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
    setIndice(false);
    setOuverte(ficheClient(plat, donnees.recettes, donnees.accords, ficheId, langue));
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
    setIndice(false);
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
    setTexte(false);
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

  if (etat.statut === 'lecture') {
    return <div style={s.message} aria-live="polite" lang={langue}><p style={s.messageTexte}>{t.chargement}</p></div>;
  }
  if (etat.statut === 'introuvable') {
    return (
      <div style={s.message} lang={langue}>
        <div style={s.messageTitre}>{t.indisponible}</div>
        <p style={s.messageTexte}>{t.indisponibleDetail}</p>
      </div>
    );
  }
  if (etat.statut === 'reseau') {
    return (
      <div style={s.message} lang={langue}>
        <div style={s.messageTitre}>{t.reseau}</div>
        <p style={s.messageTexte}>{t.reseauDetail}</p>
        <button type="button" style={s.bouton} onClick={() => { setEtat({ statut: 'lecture' }); charger(); }}>{t.reessayer}</button>
      </div>
    );
  }

  // La table, discrète, à la suite du nom de la carte : « Carte d'automne, table 7 ».
  const tableLue = donnees.table ? libelleTableLangue(donnees.table, langue) : '';
  const sousTitre = [donnees.nom, t.enPhrase(tableLue)].filter(Boolean).join(', ');
  // Lot 2 : sans article dans la commande, « Commander » mène à la page de
  // commande (les boissons). Avec des articles, « Ma commande » les montre.
  const lien = enPage ? lienCommande(donnees.commande, donnees.table ? jeton : '') : '';
  // Lot 4 : une pastille par carte (dans la langue ouverte), puis les langues
  // de la carte ouverte, sur la même rangée.
  const cartes = cartesAffichees(donnees.cartes, langue);
  const versions = versionsDuGroupe(donnees.cartes, donnees.groupe);
  const barre = nb > 0 || lien || gestes.length > 0;

  return (
    <>
      <header style={s.entete}>
        <div style={s.enteteRang}>
          <div style={s.noms}>
            <span style={s.maison}>{donnees.etablissement}</span>
            {sousTitre && <span style={s.nomCarte}>{sousTitre}</span>}
          </div>
          <div style={s.actions}>
            {ordre.length > 0 && (
              <button type="button" style={s.bascule} onClick={() => setTexte((v) => !v)} aria-pressed={texte}>
                {texte ? t.voirCarte : t.versionTexte}
              </button>
            )}
            {mode === 'modal' && (
              <button type="button" style={s.fermerCarte} onClick={fermerFenetre} aria-label={t.fermerCarte}>×</button>
            )}
          </div>
        </div>
        {(cartes.length > 1 || versions.length > 1) && (
          <div style={s.pastilles}>
            {versions.length > 1 && (
              <nav style={s.groupePastilles} aria-label={t.langue}>
                {versions.map((v) => {
                  const l = v.langue || 'fr';
                  const choisie = v.adresse === donnees.adresse;
                  return (
                    <button
                      key={v.adresse}
                      type="button"
                      lang={l}
                      style={choisie ? { ...s.pastille, ...s.pastilleChoisie } : s.pastille}
                      aria-pressed={choisie}
                      disabled={bascule}
                      onClick={() => choisirLangue(v)}
                    >
                      {NOMS_LANGUES[l]}
                    </button>
                  );
                })}
              </nav>
            )}
            {cartes.length > 1 && versions.length > 1 && <span style={s.separateur} aria-hidden="true" />}
            {cartes.length > 1 && (
              <nav style={s.groupePastilles} aria-label={t.nosCartes}>
                {cartes.map((c) => {
                  const choisie = c.adresse === donnees.adresse;
                  return (
                    <button
                      key={c.adresse}
                      type="button"
                      style={choisie ? { ...s.pastille, ...s.pastilleChoisie } : s.pastille}
                      aria-pressed={choisie}
                      disabled={bascule}
                      onClick={() => choisirCarte(c.adresse)}
                    >
                      {c.nom}
                    </button>
                  );
                })}
              </nav>
            )}
          </div>
        )}
      </header>

      <main style={barre ? { ...s.corps, paddingBottom: 104 } : s.corps} aria-busy={bascule}>
        {!texte && donnees.pages.map((page, i) => (
          <div key={page.id} style={s.page}>
            <img
              src={page.image}
              alt={t.pageCarte(i + 1)}
              width={page.largeur}
              height={page.hauteur}
              style={s.image}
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
                  aria-label={t.zone(plat.nom, plat.rupture, n)}
                  style={{ ...s.zone, left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.largeur * 100}%`, height: `${z.hauteur * 100}%` }}
                  onClick={(e) => ouvrir(z.plat, z.fiche, e.currentTarget)}
                >
                  {plat.rupture && <><span style={s.voileEpuise} /><span style={s.epuise}>{t.epuiseAujourdhui}</span></>}
                  {n > 0 && <span style={s.dansCommande}>{n}</span>}
                </button>
              );
            })}
          </div>
        ))}

        {texte && (
          <div style={s.liste}>
            {ordre.map(({ plat, fiche }) => {
              const f = ficheClient(plat, donnees.recettes, donnees.accords, fiche, langue);
              const n = f.rupture ? 0 : quantitePlat(plat.id);
              return (
                <button key={plat.id} type="button" style={s.ligne} onClick={(e) => ouvrir(plat.id, fiche, e.currentTarget)}>
                  <span style={s.ligneNom}>{f.nom}{f.rupture ? ` ${t.epuiseCourt}` : ''}{n ? ` ${t.dansCommandeN(n)}` : ''}</span>
                  {f.prix && <span style={s.lignePrix}>{f.prix}</span>}
                </button>
              );
            })}
          </div>
        )}

        <p style={s.pied}>{t.prixChf} {t.allergiesCarte}</p>
      </main>

      {indice && !texte && ordre.length > 0 && (
        <div
          className="carte-indice"
          style={barre ? { ...s.indice, bottom: `calc(${BAS} + 64px)` } : s.indice}
          role="status"
        >
          {t.indice}
        </div>
      )}
      {barre && (
        <div style={s.barre}>
          {gestes.length > 0 && (
            <button type="button" className="carte-commander" style={s.service} onClick={(e) => ouvrirFeuille('service', e.currentTarget)}>
              <BellRing size={18} aria-hidden="true" />
              <span>{t.service}</span>
            </button>
          )}
          {nb > 0 && (
            <button
              key={nb}
              type="button"
              className="carte-commander carte-battement"
              style={s.commander}
              onClick={(e) => ouvrirFeuille('commande', e.currentTarget)}
            >
              <ShoppingBag size={18} aria-hidden="true" />
              <span>{t.maCommandeArticles(t.articles(nb))}</span>
            </button>
          )}
          {nb === 0 && lien && <a className="carte-commander" href={lien} style={s.commander}>{t.commander}</a>}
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
          setPrenom={setPrenom}
          onEnvoyer={envoyer}
          onFermer={fermerFeuille}
        />
      )}
      {feuille === 'service' && gestes.length > 0 && (
        <FeuilleService t={t} gestes={gestes} table={tableLue} onAppeler={appeler} onFermer={fermerFeuille} />
      )}
    </>
  );
}
