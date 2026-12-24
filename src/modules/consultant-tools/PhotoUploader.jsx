import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { Camera } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import {
  ACCEPTED_MIME, HEIC_EXTENSIONS, MAX_FILE_SIZE_MB, COMPRESSION_THRESHOLD_MB,
  getExtension, convertHeicToJpeg, maybeCompress,
} from './photoProcessing.js';

// picto : sans photo, le geste se dit par l'appareil photo seul (une ligne qui
// se répète, comme les étapes d'une SOP).
export default function PhotoUploader({ photoUrl, onUpload, onRemove, size = 100, picto = false }) {
  const fileRef = React.useRef(null);
  const [busy, setBusy] = React.useState(false);
  const [busyLabel, setBusyLabel] = React.useState('');

  const handleChange = async (e) => {
    const original = e.target.files?.[0];
    if (!original) return;

    // ─── Validation MIME / extension ───
    const ext = getExtension(original.name);
    const isHeic = HEIC_EXTENSIONS.has(ext) || /^image\/(heic|heif)$/i.test(original.type);
    const mime = original.type || (isHeic ? 'image/heic' : '');

    if (!isHeic && !ACCEPTED_MIME.has(mime)) {
      // Rejet explicite avec message clair par cas
      if (mime === 'application/pdf' || ext === 'pdf') {
        notifyLegacy('Les PDF ne sont pas acceptés pour une photo de plat. Choisissez une image JPG, PNG, WebP ou HEIC.', 'error');
      } else if (mime === 'image/gif' || ext === 'gif') {
        notifyLegacy('Les GIF ne sont pas acceptés (poids excessif). Préférez une JPG ou PNG.', 'error');
      } else if (mime === 'image/svg+xml' || ext === 'svg') {
        notifyLegacy('Les fichiers SVG ne sont pas acceptés. Utilisez une JPG ou PNG.', 'error');
      } else if (mime === 'image/tiff' || ext === 'tiff' || ext === 'tif') {
        notifyLegacy('Les TIFF ne sont pas acceptés (poids excessif). Convertissez en JPG.', 'error');
      } else {
        notifyLegacy(`Format non supporté (${mime || ext || 'inconnu'}). Formats acceptés : JPG, PNG, WebP, HEIC.`, 'error');
      }
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    // ─── Validation taille ───
    if (original.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      notifyLegacy(`Votre image fait ${(original.size / 1024 / 1024).toFixed(1)} Mo. Choisissez une image de ${MAX_FILE_SIZE_MB} Mo maximum.`, 'error');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    setBusy(true);
    try {
      let file = original;

      // ─── Conversion HEIC → JPEG si nécessaire ───
      // Les HEIC ne s'affichent pas dans la plupart des navigateurs (sauf Safari).
      // On convertit côté client pour stocker un format universel.
      if (isHeic) {
        setBusyLabel('Conversion HEIC…');
        try {
          file = await convertHeicToJpeg(file);
        } catch (err) {
          console.error('[PhotoUploader] HEIC conversion failed', err);
          notifyLegacy('Nous n’avons pas pu convertir cette photo HEIC. Essayez avec une image JPG ou PNG.', 'error');
          return;
        }
      }

      // ─── Compression si > seuil ───
      if (file.size > COMPRESSION_THRESHOLD_MB * 1024 * 1024) {
        setBusyLabel('Compression…');
        try {
          const compressed = await maybeCompress(file);
          // Garde-fou : si la compression a augmenté la taille (rare), on garde l'original
          file = compressed.size < file.size ? compressed : file;
        } catch (err) {
          console.warn('[PhotoUploader] compression failed, upload original', err);
          // Non-bloquant : on upload l'original
        }
      }

      // ─── Upload final ───
      setBusyLabel('Envoi…');
      await onUpload(file);
    } catch (err) {
      console.error('[PhotoUploader] upload error', err);
      notifyLegacy(`Nous n’avons pas pu traiter votre photo. ${messageErreur(err, 'photo')}`, 'error');
    } finally {
      setBusy(false);
      setBusyLabel('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const champFichier = (
    <input
      ref={fileRef}
      type="file"
      accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
      style={{ display: 'none' }}
      onChange={handleChange}
    />
  );
  // Sans photo, un seul geste ; avec elle, la photo nue et ses deux gestes à
  // côté : rien ne se pose sur l'image.
  const attente = busyLabel || 'Envoi…';
  if (!photoUrl && picto) {
    return (
      <>
        <button type="button" className="picto" onClick={() => fileRef.current?.click()} disabled={busy} title={busy ? attente : 'Ajouter une photo'} aria-label={busy ? attente : 'Ajouter une photo'}>
          <Camera size={19} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {champFichier}
      </>
    );
  }
  if (!photoUrl) {
    return (
      <span style={{ display: 'inline-flex', flexShrink: 0 }}>
        <Btn onClick={() => fileRef.current?.click()} disabled={busy}>
          <Camera size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{busy ? attente : 'Ajouter une photo'}</span>
        </Btn>
        {champFichier}
      </span>
    );
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 16, flexShrink: 0 }}>
      <img src={photoUrl} alt="" style={{ display: 'block', width: size, height: size, objectFit: 'cover', borderRadius: 'var(--r)' }} />
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <Btn onClick={() => fileRef.current?.click()} disabled={busy} ariaLabel="Changer la photo" style={{ marginInline: 0 }}>{busy ? attente : 'Changer'}</Btn>
        {!busy && <Btn onClick={onRemove} ariaLabel="Retirer la photo" style={{ marginInline: 0 }}>Retirer</Btn>}
      </span>
      {champFichier}
    </span>
  );
}
