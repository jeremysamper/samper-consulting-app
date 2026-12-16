import React from 'react';
import { Fenetre, Options, st as fst } from '../components/ui/Fenetres.jsx';
import { notify } from '../components/toast/index.js';
import {
  CHEMIN_POLICES, PAIRES, contraste, familleCarte, pileCarte, contrasteTexte, couleurNormalisee, identiteDeDepart, refusIdentite,
} from '../carteDigitale/identite.js';
import { messageRefus } from './liensQr.js';
import { modifierIdentite } from './liensQrService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > QR codes et liens : l'apparence de la carte digitale (lot 3,
// D-5). Une paire de polices du catalogue et trois couleurs (papier, encre,
// accent), écrites dans espaces_publics.identite. Consultant et patron de la
// maison, comme le site de l'établissement. Le contraste se contrôle ici :
// refus sous 4,5 pour 1. « Revenir à l'apparence par défaut » efface tout.
// ─────────────────────────────────────────────────────────────────────────────

const si = {
  couleurs: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 },
  couleur: { display: 'flex', alignItems: 'center', gap: 8 },
  pipette: { width: 44, height: 44, padding: 0, flexShrink: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', cursor: 'pointer' },
  apercu: { borderRadius: 'var(--r)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 6, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)' },
  apercuNom: { fontSize: 'var(--t4)' },
  apercuLigne: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--t2)' },
  mesure: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 },
  erreur: { fontSize: 'var(--t2)', color: 'var(--danger-text)', lineHeight: 1.5 },
  lien: { background: 'none', borderWidth: 0, padding: 0, minHeight: 44, color: 'var(--lien)', fontSize: 'var(--t2)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font)' },
};

function ChampCouleur({ libelle, valeur, onChange }) {
  const [saisie, setSaisie] = React.useState(valeur);
  const id = React.useId();
  React.useEffect(() => { setSaisie(valeur); }, [valeur]);
  // Les deux champs (pipette et code) portent le même nom, par le libellé. La
  // saisie ne vaut qu'à six chiffres ; « #abc » s'étend en quittant le champ,
  // une saisie illisible y reprend la couleur en cours.
  return (
    <div style={fst.section}>
      <span style={fst.label} id={id}>{libelle}</span>
      <span style={si.couleur}>
        <input type="color" value={valeur} onChange={(e) => onChange(e.target.value.toLowerCase())} style={si.pipette} aria-labelledby={id} />
        <input value={saisie} onChange={(e) => { setSaisie(e.target.value); const c = /^#?[0-9a-f]{6}$/i.test(e.target.value.trim()) && couleurNormalisee(e.target.value); if (c) onChange(c); }}
          onBlur={() => { const c = couleurNormalisee(saisie); if (c) onChange(c); else setSaisie(valeur); }}
          style={fst.champ} autoComplete="off" spellCheck={false} maxLength={7} aria-labelledby={id} />
      </span>
    </div>
  );
}

// Charge les fichiers d'une paire dans la page de l'app pour l'aperçu. Un
// échec laisse la pile de repli : l'aperçu reste lisible.
const chargees = new Set();
function chargerPaire(police) {
  const paire = PAIRES[police];
  if (!paire || chargees.has(police) || typeof window.FontFace === 'undefined' || !document.fonts) return;
  chargees.add(police);
  paire.fichiers.forEach(({ fichier, graisse, style }) => {
    try {
      const face = new window.FontFace(familleCarte(police), `url(${CHEMIN_POLICES}${fichier}) format('woff2')`, { weight: String(graisse), style, display: 'swap' });
      document.fonts.add(face);
      face.load().catch(() => {});
    } catch { /* la pile de repli suffit */ }
  });
}

export default function FenetreIdentite({ etabId, espace, nomMaison, couleurMaison, onFait, onClose }) {
  const [valeur, setValeur] = React.useState(() => identiteDeDepart(espace?.identite, couleurMaison));
  const [enCours, setEnCours] = React.useState(false);
  const [erreur, setErreur] = React.useState('');
  const ouvert = React.useRef(true);
  React.useEffect(() => { ouvert.current = true; return () => { ouvert.current = false; }; }, []);
  const fermer = React.useCallback(() => { ouvert.current = false; onClose(); }, [onClose]);
  React.useEffect(() => { chargerPaire(valeur.police); }, [valeur.police]);
  const refus = refusIdentite(valeur);
  const poser = (cle) => (v) => { setValeur((p) => ({ ...p, [cle]: v })); setErreur(''); };

  async function ecrire(identite, message) {
    setEnCours(true);
    setErreur('');
    const r = await modifierIdentite(etabId, identite);
    setEnCours(false);
    if (r.erreur) {
      if (ouvert.current) setErreur(messageRefus(r.erreur)); else notify(messageRefus(r.erreur), 'error');
      return;
    }
    notify(message, 'success');
    onFait(r.espace);
    if (ouvert.current) fermer();
  }

  function enregistrer(e) {
    e?.preventDefault();
    if (refus.length) { setErreur(refus[0]); return; }
    ecrire({ police: valeur.police, papier: valeur.papier, encre: valeur.encre, accent: valeur.accent }, "L'apparence de la carte est enregistrée.");
  }

  return (
    <Fenetre id="qr-identite" titre="Apparence de la carte digitale" largeur={520} onClose={fermer}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={fermer}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="qr-identite-form" style={{ ...fst.primaire, opacity: enCours || refus.length ? 0.65 : 1 }} disabled={enCours || refus.length > 0}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </>
      )}>
      <form id="qr-identite-form" onSubmit={enregistrer} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {Object.keys(PAIRES).length > 1 ? (
          <Options nom="Police" valeur={valeur.police} onChange={poser('police')}
            options={Object.entries(PAIRES).map(([v, p]) => ({ v, label: <span data-no-translate="">{p.nom}</span> }))} />
        ) : (
          <div style={si.mesure}>Police : <span data-no-translate="">{PAIRES[valeur.police]?.nom}</span>.</div>
        )}
        <div style={si.couleurs}>
          <ChampCouleur libelle="Papier" valeur={valeur.papier} onChange={poser('papier')} />
          <ChampCouleur libelle="Encre" valeur={valeur.encre} onChange={poser('encre')} />
          <ChampCouleur libelle="Accent" valeur={valeur.accent} onChange={poser('accent')} />
        </div>
        <div style={{ ...si.apercu, background: valeur.papier, color: valeur.encre, fontFamily: pileCarte(valeur.police) }} aria-hidden="true" data-no-translate="">
          <span style={si.apercuNom}>{nomMaison || 'Votre restaurant'}</span>
          <span style={{ color: valeur.accent, fontSize: 'var(--t2)' }}>Suggestions du moment</span>
          <span style={si.apercuLigne}><span>Fondue de fromage traditionnelle</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>29.00</span></span>
        </div>
        <div style={si.mesure}>
          Encre sur papier : <span data-no-translate="">{contrasteTexte(contraste(valeur.encre, valeur.papier))}</span>.
          {' '}Accent sur papier : <span data-no-translate="">{contrasteTexte(contraste(valeur.accent, valeur.papier))}</span>.
          {' '}Il faut 4,5 pour 1 au moins.
        </div>
        {refus.map((r) => <div key={r} style={si.erreur}>{r}</div>)}
        {erreur && !refus.includes(erreur) && <div style={si.erreur} role="alert">{erreur}</div>}
        {espace?.identite && (
          <button type="button" style={si.lien} disabled={enCours}
            onClick={() => ecrire(null, "La carte reprend l'apparence par défaut.")}>
            Revenir à l'apparence par défaut
          </button>
        )}
        <span style={fst.remarque}>
          La page de la carte change dans la minute.
        </span>
      </form>
    </Fenetre>
  );
}
