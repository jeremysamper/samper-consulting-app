import React from 'react';
import { Fenetre, st as fst } from '../components/ui/Fenetres.jsx';
import { Btn, Precisions } from '../components/ui/index.jsx';
import { notify } from '../components/toast/index.js';
import { ChoixPilules } from '../modules/compte/sections/reglagesUi.jsx';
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
  const [format, setFormat] = React.useState('pdf');
  const [enCours, setEnCours] = React.useState(false);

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

  const formats = [
    { id: 'pdf', label: 'PDF', detail: 'Vectoriel, à imprimer tel quel.', extension: 'pdf' },
    { id: 'svg', label: 'SVG', detail: "Vectoriel, pour l’imprimeur.", extension: 'svg' },
    { id: 'png', label: 'PNG', detail: '3 000 pixels de large, pour un document ou un écran.', extension: 'png' },
    variante !== 'inverse' ? { id: 'png-transparent', label: 'PNG transparent', detail: 'Sans fond, à poser sur un visuel.', extension: 'png' } : null,
  ].filter(Boolean);
  const choix = formats.find((x) => x.id === format) || formats[0];

  async function exporter() {
    if (refuse || enCours) return;
    setEnCours(true);
    try {
      if (choix.id === 'svg') {
        telecharger(svg, 'image/svg+xml', nom('svg'));
      } else if (choix.id === 'pdf') {
        const { jsPDF } = await import('jspdf');
        const doc = pdfQr(jsPDF, matrice, options);
        telecharger(doc.output('arraybuffer'), 'application/pdf', nom('pdf'));
      } else {
        const transparent = choix.id === 'png-transparent';
        const me = mesuresPng(matrice, { marge, intitule: texte, largeur: LARGEUR_PNG });
        const masque = texte ? await masqueIntitule(texte, me.largeur, me.bande) : null;
        const image = imageQr(matrice, { ...options, fond: transparent ? null : options.fond, masqueIntitule: masque });
        telecharger(await pngQr(image), 'image/png', nom('png', transparent));
      }
    } catch (e) {
      console.error('[qr] export', e);
      notify("Nous n’avons pas pu préparer le fichier. Réessayez dans un instant.", 'error');
    } finally {
      setEnCours(false);
    }
  }

  return (
    <Fenetre
      id="atelier-qr" titre="Télécharger le QR" sousTitre={lien.nom} onClose={onClose} largeur={520}
      pied={(
        <>
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn variant="primary" disabled={refuse || enCours} onClick={exporter}>{enCours ? 'Préparation…' : 'Télécharger'}</Btn>
        </>
      )}
    >
      <div style={sa.apercu} data-atelier-apercu="">
        {svg
          ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={`QR code de ${adresse}`} style={sa.image} />
          : <span style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>Nous ne pouvons pas afficher l’aperçu avec ces couleurs. Choisissez-en d’autres.</span>}
      </div>
      <div style={fst.section}>
        <div style={fst.label}>Format</div>
        <ChoixPilules label="Format" valeur={choix.id} options={formats} onChange={setFormat} />
        <div style={fst.remarque}>{choix.detail} <span data-no-translate="">{nom(choix.extension, choix.id === 'png-transparent')}</span></div>
      </div>

      <div style={fst.section}>
        <div style={fst.label}>Couleurs</div>
        <ChoixPilules label="Couleurs" valeur={variante} options={VARIANTES.map((v) => ({ id: v.id, label: v.libelle }))} onChange={setVariante} />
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
            <input type="color" value={encre} onChange={(e) => setEncre(e.target.value.toUpperCase())} style={sa.couleur} aria-label="Couleur du code" />
            <span style={fst.label}>Code</span>
          </label>
          <label style={sa.ligne}>
            <input type="color" value={fondClair} onChange={(e) => setFondClair(e.target.value.toUpperCase())} style={sa.couleur} aria-label="Couleur du fond" />
            <span style={fst.label}>Fond</span>
          </label>
        </div>
      )}
      {couleurs.message && <p className="phrase" data-ton={refuse ? 'danger' : 'warning'} role={refuse ? 'alert' : undefined}>{couleurs.message}</p>}

      <div style={fst.section}>
        <label style={fst.label} htmlFor="atelier-marge">Marge autour du code : <span data-no-translate="">{marge}</span> carrés</label>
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

      <Precisions titre="Adresse, tailles et épreuve">
        <p>Le QR mène à <span data-no-translate="">{adresse}</span>. Il ne change jamais, même quand la destination change.</p>
        {TAILLES_CONSEILLEES.map((t) => <p key={t.taille}><span data-no-translate="">{t.taille}</span> {t.usage}</p>)}
        <p>Faites une épreuve imprimée et lisez-la avec trois téléphones avant le tirage.</p>
      </Precisions>
    </Fenetre>
  );
}
