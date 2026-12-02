import React from 'react';
import { lireCartePublique } from './api.js';
import {
  adresseDepuisChemin, ficheClient, jetonDepuisRecherche, libelleTable, lienCommande, modeDepuisRecherche,
  platsEnOrdre, PHRASE_ALLERGIES_CARTE,
} from './regles.js';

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
// ne donne pas l'adresse de la commande : pas de bouton. Le jeton reste dans l'adresse :
// il n'est jamais gardé sur l'appareil. Sur le site de la maison
// (widget-carte.js, ?mode=modal ou integre), pas de « Commander » : on ne
// commande pas depuis chez soi ; la fenêtre porte son bouton de fermeture.
// ─────────────────────────────────────────────────────────────────────────────

const SOURCE_WIDGET = 'carte-interactive';

const s = {
  entete: {
    position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    padding: '10px 16px', paddingTop: 'max(10px, env(safe-area-inset-top))', background: 'var(--surface)', boxShadow: 'var(--ombre)',
  },
  noms: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  maison: { fontSize: 17, fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' },
  nomCarte: { fontSize: 14, color: 'var(--texte2)', lineHeight: 1.3, overflowWrap: 'anywhere' },
  actions: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 },
  fermerCarte: {
    width: 44, height: 44, borderRadius: 999, border: 'none', background: 'var(--fond)', color: 'var(--texte)',
    fontSize: 24, lineHeight: 1, cursor: 'pointer', flexShrink: 0,
  },
  commander: {
    position: 'fixed', left: '50%', bottom: 'max(20px, env(safe-area-inset-bottom))', transform: 'translateX(-50%)', zIndex: 7,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 52, padding: '0 32px', borderRadius: 999,
    background: 'var(--fonce)', color: 'var(--sur-fonce)', fontSize: 16, fontWeight: 500, textDecoration: 'none',
    boxShadow: 'var(--ombre)', whiteSpace: 'nowrap',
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
    position: 'absolute', right: 6, bottom: 0, transform: 'translateY(50%)', padding: '1px 8px', borderRadius: 999,
    background: 'var(--alerte-fond)', color: 'var(--alerte)', fontSize: 11, fontWeight: 600, lineHeight: 1.4,
    whiteSpace: 'nowrap', pointerEvents: 'none', boxShadow: 'var(--ombre)',
  },
  indice: {
    position: 'fixed', left: '50%', bottom: 'max(20px, env(safe-area-inset-bottom))', transform: 'translateX(-50%)', zIndex: 6,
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
    minHeight: 48, padding: '0 22px', borderRadius: 999, border: 'none', background: 'var(--fonce)', color: 'var(--sur-fonce)',
    fontSize: 16, fontWeight: 500, cursor: 'pointer',
  },
  voile: {
    position: 'fixed', inset: 0, zIndex: 20, background: 'rgba(15, 18, 23, 0.5)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
  },
  feuille: {
    position: 'relative', width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', background: 'var(--surface)',
    borderRadius: '24px 24px 0 0', paddingBottom: 'max(20px, env(safe-area-inset-bottom))', boxShadow: '0 -8px 32px rgba(15,18,23,0.18)',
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
};

function FicheClient({ fiche, onFermer }) {
  const bouton = React.useRef(null);
  React.useEffect(() => {
    bouton.current?.focus();
    const touche = (e) => { if (e.key === 'Escape') onFermer(); };
    window.addEventListener('keydown', touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', touche); document.body.style.overflow = avant; };
  }, [onFermer]);

  return (
    <div className="carte-voile" style={s.voile} onClick={onFermer}>
      <div
        className="carte-feuille"
        style={s.feuille}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fiche-nom"
        onClick={(e) => e.stopPropagation()}
      >
        <button ref={bouton} type="button" style={s.fermer} onClick={onFermer} aria-label="Fermer la fiche">×</button>
        {fiche.photo && <img src={fiche.photo} alt="" style={s.photo} />}
        <div style={s.ficheCorps}>
          <div style={s.ficheTete}>
            <h2 id="fiche-nom" style={s.ficheNom}>{fiche.nom}</h2>
            {fiche.prix && <span style={s.fichePrix}>{fiche.prix}</span>}
          </div>
          {fiche.rupture && <div style={s.ficheRupture}>Épuisé pour aujourd'hui.</div>}
          {fiche.description && <p style={s.ficheTexte}>{fiche.description}</p>}
          <div style={s.ficheSection}>
            <div style={s.ficheTitre}>Allergènes</div>
            <p style={s.ficheTexte}>{fiche.allergenes}</p>
            <p style={s.ficheNote}>{PHRASE_ALLERGIES_CARTE}</p>
          </div>
          {fiche.accords.length > 0 && (
            <div style={s.ficheSection}>
              <div style={s.ficheTitre}>Accords proposés</div>
              {fiche.accords.map((a, i) => (
                <p key={i} style={s.accord}>
                  {a.type} : {a.nom}{a.region ? `, ${a.region}` : ''}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CartePublique() {
  const adresse = React.useMemo(() => adresseDepuisChemin(window.location.pathname), []);
  const jeton = React.useMemo(() => jetonDepuisRecherche(window.location.search), []);
  const mode = React.useMemo(() => modeDepuisRecherche(window.location.search), []);
  const [etat, setEtat] = React.useState({ statut: 'lecture' });
  const [ouverte, setOuverte] = React.useState(null);
  const [texte, setTexte] = React.useState(false);
  const [indice, setIndice] = React.useState(true);
  const retourFocus = React.useRef(null);

  const charger = React.useCallback(async () => {
    if (!adresse) { setEtat({ statut: 'introuvable' }); return; }
    setEtat({ statut: 'lecture' });
    const r = await lireCartePublique(adresse, jeton);
    if (r?.erreur === 'introuvable') { setEtat({ statut: 'introuvable' }); return; }
    if (!r || r.erreur || !Array.isArray(r.pages)) { setEtat({ statut: 'reseau' }); return; }
    document.title = [r.etablissement, r.nom].filter(Boolean).join(' : ') || 'Carte';
    setEtat({ statut: 'pret', donnees: r });
  }, [adresse, jeton]);

  React.useEffect(() => { charger(); }, [charger]);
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
  const platsParId = React.useMemo(() => new Map((donnees?.plats || []).map((p) => [p.id, p])), [donnees]);
  const ordre = React.useMemo(() => platsEnOrdre(donnees), [donnees]);

  const ouvrir = (platId, ficheId, declencheur) => {
    const plat = platsParId.get(platId);
    if (!plat) return;
    retourFocus.current = declencheur || null;
    setIndice(false);
    setOuverte(ficheClient(plat, donnees.recettes, donnees.accords, ficheId));
  };
  const fermer = React.useCallback(() => {
    setOuverte(null);
    const el = retourFocus.current;
    if (el && typeof el.focus === 'function') setTimeout(() => el.focus(), 0);
  }, []);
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
    return <div style={s.message} aria-live="polite"><p style={s.messageTexte}>Chargement de la carte…</p></div>;
  }
  if (etat.statut === 'introuvable') {
    return (
      <div style={s.message}>
        <div style={s.messageTitre}>Carte indisponible</div>
        <p style={s.messageTexte}>Cette carte n'est pas en ligne pour le moment. Demandez la carte à l'équipe.</p>
      </div>
    );
  }
  if (etat.statut === 'reseau') {
    return (
      <div style={s.message}>
        <div style={s.messageTitre}>La carte n'a pas pu être chargée</div>
        <p style={s.messageTexte}>Vérifiez la connexion, puis réessayez.</p>
        <button type="button" style={s.bouton} onClick={charger}>Réessayer</button>
      </div>
    );
  }

  // La table, discrète, à la suite du nom de la carte : « Carte d'automne, table 7 ».
  const table = donnees.table ? libelleTable(donnees.table).replace(/^Table\b/, 'table') : '';
  const sousTitre = [donnees.nom, table].filter(Boolean).join(', ');
  const commande = mode === 'page' ? lienCommande(donnees.commande, donnees.table ? jeton : '') : '';

  return (
    <>
      <header style={s.entete}>
        <div style={s.noms}>
          <span style={s.maison}>{donnees.etablissement}</span>
          {sousTitre && <span style={s.nomCarte}>{sousTitre}</span>}
        </div>
        <div style={s.actions}>
          {ordre.length > 0 && (
            <button type="button" style={s.bascule} onClick={() => setTexte((v) => !v)} aria-pressed={texte}>
              {texte ? 'Voir la carte' : 'Version texte'}
            </button>
          )}
          {mode === 'modal' && (
            <button type="button" style={s.fermerCarte} onClick={fermerFenetre} aria-label="Fermer la carte">×</button>
          )}
        </div>
      </header>

      <main style={commande ? { ...s.corps, paddingBottom: 104 } : s.corps}>
        {!texte && donnees.pages.map((page, i) => (
          <div key={page.id} style={s.page}>
            <img
              src={page.image}
              alt={`Carte, page ${i + 1}`}
              width={page.largeur}
              height={page.hauteur}
              style={s.image}
              loading={i === 0 ? 'eager' : 'lazy'}
              decoding="async"
            />
            {(page.zones || []).map((z) => {
              const plat = z.plat ? platsParId.get(z.plat) : null;
              if (!plat) return null;
              return (
                <button
                  key={z.id}
                  type="button"
                  className="carte-zone"
                  aria-label={`${plat.nom}${plat.rupture ? ', épuisé pour aujourd\'hui' : ''} : voir la fiche`}
                  style={{ ...s.zone, left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.largeur * 100}%`, height: `${z.hauteur * 100}%` }}
                  onClick={(e) => ouvrir(z.plat, z.fiche, e.currentTarget)}
                >
                  {plat.rupture && <><span style={s.voileEpuise} /><span style={s.epuise}>Épuisé aujourd'hui</span></>}
                </button>
              );
            })}
          </div>
        ))}

        {texte && (
          <div style={s.liste}>
            {ordre.map(({ plat, fiche }) => {
              const f = ficheClient(plat, donnees.recettes, donnees.accords, fiche);
              return (
                <button key={plat.id} type="button" style={s.ligne} onClick={(e) => ouvrir(plat.id, fiche, e.currentTarget)}>
                  <span style={s.ligneNom}>{f.nom}{f.rupture ? ' (épuisé)' : ''}</span>
                  {f.prix && <span style={s.lignePrix}>{f.prix}</span>}
                </button>
              );
            })}
          </div>
        )}

        <p style={s.pied}>Prix en CHF. {PHRASE_ALLERGIES_CARTE}</p>
      </main>

      {indice && !texte && ordre.length > 0 && (
        <div
          className="carte-indice"
          style={commande ? { ...s.indice, bottom: 'calc(max(20px, env(safe-area-inset-bottom)) + 64px)' } : s.indice}
          role="status"
        >
          Touchez un plat pour voir sa fiche.
        </div>
      )}
      {commande && <a className="carte-commander" href={commande} style={s.commander}>Commander</a>}
      {ouverte && <FicheClient fiche={ouverte} onFermer={fermer} />}
    </>
  );
}
