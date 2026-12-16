import React from 'react';
import { Fenetre, st as fst } from '../components/ui/Fenetres.jsx';
import SegmentedTabs from '../components/ui/SegmentedTabs.jsx';
import { notify } from '../components/toast/index.js';
import {
  LARGEUR_PNG, MARGE_MAX, MARGE_MIN, SOMBRE_PAR_DEFAUT, TAILLES_CONSEILLEES, TEXTE_INTITULE, VARIANTES,
  adressePermanente, couleursQr, imageQr, intituleParDefaut, matriceQr, mesuresPng, nomFichierQr, pdfQr, pngQr, svgQr,
} from './dessinQr.js';

// ─────────────────────────────────────────────────────────────────────────────
// Atelier d'impression d'un QR permanent (lot 1b, décision Q-18) : ouvert par
// « Télécharger » sur l'écran des QR. Le texte codé est l'adresse permanente,
// jamais la destination : un QR imprimé ne change plus.
// ─────────────────────────────────────────────────────────────────────────────

const POLICE = "'IBM Plex Sans', Arial, sans-serif";

function telecharger(contenu, type, nom) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Opacité du texte de l'intitulé, dessiné par le navigateur dans la bande
// sous le code du PNG.
async function masqueIntitule(texte, largeur, bande) {
  const taille = Math.round(largeur * TEXTE_INTITULE);
  try { await document.fonts?.load?.(`500 ${taille}px ${POLICE}`); } catch { /* police de repli */ }
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = bande;
  const ctx = toile.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.font = `500 ${taille}px ${POLICE}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, largeur / 2, Math.round(bande * 0.45), largeur * 0.92);
  const donnees = ctx.getImageData(0, 0, largeur, bande).data;
  const masque = new Uint8Array(largeur * bande);
  for (let i = 0; i < masque.length; i += 1) masque[i] = donnees[i * 4 + 3];
  return masque;
}

const sa = {
  apercu: { display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 12, borderRadius: 'var(--r)', background: 'var(--piste)', minHeight: 180 },
  image: { width: 'min(220px, 70vw)', height: 'auto', display: 'block' },
  ligne: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minHeight: 44 },
  couleur: { width: 44, height: 44, padding: 2, borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r-sm)', background: 'var(--surface)', cursor: 'pointer' },
  avis: (refus) => ({ fontSize: 'var(--t1)', lineHeight: 1.5, padding: '10px 12px', borderRadius: 'var(--r)', background: refus ? 'var(--danger-bg-soft)' : 'var(--warning-bg-soft)', color: refus ? 'var(--danger-text)' : 'var(--warning-text)' }),
  formats: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 },
  tailles: { margin: 0, paddingLeft: 18, fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.6 },
  nomFichier: { fontSize: 'var(--t1)', color: 'var(--text3)', overflowWrap: 'anywhere' },
  curseur: { width: '100%', minWidth: 0, accentColor: 'var(--accent)', height: 44, margin: 0 },
  case: { width: 20, height: 20, accentColor: 'var(--accent)', margin: 0 },
};

export default function AtelierQr({ espace, lien, onClose }) {
  const adresse = adressePermanente(espace, lien.code);
  const matrice = React.useMemo(() => matriceQr(adresse), [adresse]);
  const [variante, setVariante] = React.useState('noir');
  const [encre, setEncre] = React.useState(SOMBRE_PAR_DEFAUT);
  const [fondClair, setFondClair] = React.useState('#FFFFFF');
  const [fondSombre, setFondSombre] = React.useState(SOMBRE_PAR_DEFAUT);
  const [marge, setMarge] = React.useState(MARGE_MIN);
  const [avecIntitule, setAvecIntitule] = React.useState(false);
  const [intitule, setIntitule] = React.useState(intituleParDefaut(lien.code));
  const [enCours, setEnCours] = React.useState('');

  const couleurs = couleursQr({
    variante,
    encre: variante === 'couleur' ? encre : undefined,
    fond: variante === 'inverse' ? fondSombre : variante === 'couleur' ? fondClair : undefined,
  });
  const refuse = couleurs.statut === 'refuse';
  const texte = avecIntitule ? intitule.trim() : '';
  const options = { marge, encre: couleurs.encre || '#000000', fond: couleurs.fond, intitule: texte };
  const svg = React.useMemo(() => (refuse ? '' : svgQr(matrice, { ...options, police: POLICE })), [matrice, refuse, options.marge, options.encre, options.fond, options.intitule]); // eslint-disable-line react-hooks/exhaustive-deps
  const nom = (extension, transparent = false) => nomFichierQr({ espace, code: lien.code, variante, transparent, extension });

  async function exporter(format) {
    if (refuse || enCours) return;
    setEnCours(format);
    try {
      if (format === 'svg') {
        telecharger(svg, 'image/svg+xml', nom('svg'));
      } else if (format === 'pdf') {
        const { jsPDF } = await import('jspdf');
        const doc = pdfQr(jsPDF, matrice, options);
        telecharger(doc.output('arraybuffer'), 'application/pdf', nom('pdf'));
      } else {
        const transparent = format === 'png-transparent';
        const me = mesuresPng(matrice, { marge, intitule: texte, largeur: LARGEUR_PNG });
        const masque = texte ? await masqueIntitule(texte, me.largeur, me.bande) : null;
        const image = imageQr(matrice, { ...options, fond: transparent ? null : options.fond, masqueIntitule: masque });
        telecharger(await pngQr(image), 'image/png', nom('png', transparent));
      }
    } catch (e) {
      console.error('[qr] export', e);
      notify("Le fichier n'a pas pu être préparé. Réessayez.", 'error');
    } finally {
      setEnCours('');
    }
  }

  const formats = [
    { id: 'svg', titre: 'SVG', detail: 'Pour l’imprimeur, vectoriel' },
    { id: 'pdf', titre: 'PDF', detail: 'Vectoriel, à imprimer tel quel' },
    { id: 'png', titre: 'PNG', detail: '3 000 px de large' },
    variante !== 'inverse' ? { id: 'png-transparent', titre: 'PNG transparent', detail: 'Sans fond, à poser sur un visuel' } : null,
  ].filter(Boolean);

  return (
    <Fenetre id="atelier-qr" titre="Télécharger le QR" sousTitre={lien.nom} onClose={onClose} largeur={560}
      pied={<button type="button" style={fst.secondaire} onClick={onClose}>Fermer</button>}>
      <div style={sa.apercu} data-atelier-apercu="">
        {svg
          ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={`QR code de ${adresse}`} style={sa.image} />
          : <span style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>Aucun aperçu : couleurs refusées.</span>}
      </div>
      <div style={fst.remarque}>Le QR mène à <span data-no-translate="">{adresse}</span>. Il ne change jamais, même quand la destination change.</div>

      <div style={fst.section}>
        <div style={fst.label}>Variante</div>
        <SegmentedTabs tabs={VARIANTES.map((v) => ({ id: v.id, label: v.libelle }))} active={variante} onChange={setVariante} retourLigne />
      </div>

      {variante === 'inverse' && (
        <label style={sa.ligne}>
          <input type="color" value={fondSombre} onChange={(e) => setFondSombre(e.target.value.toUpperCase())} style={sa.couleur} aria-label="Couleur du fond" />
          <span style={fst.label}>Couleur du fond</span>
        </label>
      )}
      {variante === 'couleur' && (
        <div style={sa.ligne}>
          <label style={sa.ligne}>
            <input type="color" value={encre} onChange={(e) => setEncre(e.target.value.toUpperCase())} style={sa.couleur} aria-label="Couleur des modules" />
            <span style={fst.label}>Modules</span>
          </label>
          <label style={sa.ligne}>
            <input type="color" value={fondClair} onChange={(e) => setFondClair(e.target.value.toUpperCase())} style={sa.couleur} aria-label="Couleur du fond" />
            <span style={fst.label}>Fond</span>
          </label>
        </div>
      )}
      {couleurs.message && <div style={sa.avis(refuse)} role={refuse ? 'alert' : undefined}>{couleurs.message}</div>}

      <div style={fst.section}>
        <label style={fst.label} htmlFor="atelier-marge">Zone de silence : <span data-no-translate="">{marge}</span> modules</label>
        <input id="atelier-marge" type="range" min={MARGE_MIN} max={MARGE_MAX} step={1} value={marge} onChange={(e) => setMarge(Number(e.target.value))} style={sa.curseur} />
      </div>

      <div style={fst.section}>
        <label style={sa.ligne}>
          <input type="checkbox" checked={avecIntitule} onChange={(e) => setAvecIntitule(e.target.checked)} style={sa.case} />
          <span style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>Ajouter un intitulé sous le code</span>
        </label>
        {avecIntitule && (
          <input type="text" value={intitule} maxLength={40} onChange={(e) => setIntitule(e.target.value)} style={fst.champ} aria-label="Intitulé" />
        )}
      </div>

      <div style={fst.section}>
        <div style={fst.label}>Tailles conseillées</div>
        <ul style={sa.tailles}>
          {TAILLES_CONSEILLEES.map((t) => <li key={t.taille}><span data-no-translate="">{t.taille}</span> {t.usage}</li>)}
        </ul>
        <div style={fst.remarque}>Faites une épreuve imprimée et lisez-la avec trois téléphones avant le tirage.</div>
      </div>

      <div style={fst.section}>
        <div style={fst.label}>Format</div>
        <div style={sa.formats}>
          {formats.map((f) => (
            <button key={f.id} type="button" disabled={refuse || Boolean(enCours)} onClick={() => exporter(f.id)}
              style={{ ...fst.secondaire, borderRadius: 'var(--r)', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, textAlign: 'left', opacity: refuse ? 0.65 : 1 }}>
              <span style={{ fontWeight: 'var(--g3)' }}>{enCours === f.id ? 'Préparation…' : f.titre}</span>
              <span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>{f.detail}</span>
            </button>
          ))}
        </div>
        <div style={sa.nomFichier} data-no-translate="">{nom('svg').replace(/\.svg$/, '')}</div>
      </div>
    </Fenetre>
  );
}
