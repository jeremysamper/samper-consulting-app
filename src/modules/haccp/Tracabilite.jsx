import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { readText, writeText } from '../../utils/storage.js';
import { hs } from './HACCP.styles.js';
import { fen } from '../../components/ui/fenetreStyles.js';
import { Btn } from '../../components/ui/index.jsx';
import {
  ACCEPTED_MIME, HEIC_EXTENSIONS, MAX_FILE_SIZE_MB, COMPRESSION_THRESHOLD_MB,
  getExtension, convertHeicToJpeg, maybeCompress,
} from '../consultant-tools/photoProcessing.js';
import { Camera, ChevronLeft, Trash2 } from 'lucide-react';
import { userDisplayName } from '../../utils/userDisplay.js';
import { messageErreur } from '../../utils/messageErreur.js';

const MOIS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const todayStr = () => new Date().toISOString().slice(0, 10);

// Une fois l'explication caméra acceptée sur cet appareil, on ne la remontre
// plus : la demande d'autorisation système suffit ensuite.
const CAMERA_ACK_KEY = 'sc_haccp_camera_ack';

// ─── Regroupe les entrées par Année > Mois > Jour ───
function groupByDate(items) {
  const byYear = {};
  for (const it of items) {
    if (!it.date) continue;
    const [y, m, d] = it.date.split('-');
    byYear[y] = byYear[y] || {};
    byYear[y][m] = byYear[y][m] || {};
    byYear[y][m][d] = byYear[y][m][d] || [];
    byYear[y][m][d].push(it);
  }
  return byYear;
}

const gStyles = {
  crumb: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', color: 'var(--text2)', marginBottom: 4 },
  crumbBtn: { background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lien)', fontWeight: 'var(--g2)', fontSize: 'var(--t2)', padding: 0, fontFamily: 'var(--font)' },
  // Photos jointives, jusqu'aux bords de la page.
  photoGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 2, marginInline: 'calc(-1 * var(--debord, 0px))' },
  photoTile: { position: 'relative', overflow: 'hidden', padding: 0, borderWidth: 0, borderRadius: 0, cursor: 'pointer', aspectRatio: '1', background: 'var(--zone)' },
  photoImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  photoLabel: { position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 'var(--t1)', padding: '4px 6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  lightboxImg: { width: '100%', maxHeight: '55vh', objectFit: 'contain', background: 'var(--bg)', borderRadius: 'var(--r)' },
  // Aperçu de VALIDATION : grand format pour juger la netteté de l'étiquette
  // avant d'enregistrer (un 140px ne permettait pas de voir si c'était flou).
  preview: { width: '100%', maxHeight: '42vh', objectFit: 'contain', borderRadius: 'var(--r)', background: 'var(--bg)', display: 'block', margin: '0 auto 10px' },
  previewHint: { fontSize: 'var(--t1)', color: 'var(--text2)', textAlign: 'center', marginBottom: 14 },
};

// Une année, un mois, un jour : son nom, puis le nombre de ses photos.
function TuileDate({ titre, n, onClick }) {
  return (
    <button type="button" className="tuile-date" onClick={onClick}>
      <span className="tuile-date-titre">{titre}</span>
      <span className="tuile-date-n"><span data-no-translate>{n}</span> <span>{n > 1 ? 'photos' : 'photo'}</span></span>
    </button>
  );
}

export default function Tracabilite({ etabId, legacySB, user, demoData, canWrite, canManage, registerCaptureTrigger }) {
  const [items, setItems] = React.useState([]);
  const [loading, setLoading] = React.useState(true);

  const [year, setYear] = React.useState(null);
  const [month, setMonth] = React.useState(null);
  const [day, setDay] = React.useState(null);

  const [pending, setPending] = React.useState(null); // { file, previewUrl }
  const [form, setForm] = React.useState({ produit: '', notes: '', date: todayStr() });
  const [busy, setBusy] = React.useState(false);
  const [busyLabel, setBusyLabel] = React.useState('');
  const [lightbox, setLightbox] = React.useState(null);
  // Pop-up d'explication avant le tout premier accès caméra de l'appareil.
  const [showCameraInfo, setShowCameraInfo] = React.useState(false);

  const fileRef = React.useRef(null);

  // ─── Chargement paresseux : uniquement à l'activation de l'onglet (ce composant n'est monté que là) ───
  React.useEffect(() => {
    if (!legacySB) { setLoading(false); return; }
    let mounted = true;
    const reload = async () => {
      try {
        const rows = await legacySB.db.listHaccpTracabilite(etabId);
        if (mounted) setItems(rows);
      } catch (err) { console.error('[Tracabilite load]', err); }
      finally { if (mounted) setLoading(false); }
    };
    reload();
    const unsub = legacySB.realtime.subscribeReload(['haccp_tracabilite'], reload);
    return () => { mounted = false; unsub && unsub(); };
  }, [etabId, legacySB]);

  // Premier usage sur l'appareil : on explique d'abord pourquoi la caméra est
  // sollicitée (pop-up), et c'est le bouton du pop-up qui ouvre la capture
  // (même geste utilisateur, donc le click programmé reste autorisé).
  const openPicker = React.useCallback(() => {
    if (readText(CAMERA_ACK_KEY) !== '1') { setShowCameraInfo(true); return; }
    fileRef.current?.click();
  }, []);
  const acceptCameraInfo = () => {
    writeText(CAMERA_ACK_KEY, '1');
    setShowCameraInfo(false);
    fileRef.current?.click();
  };
  React.useEffect(() => {
    if (!canWrite) return;
    // openPicker directement : registerCaptureTrigger enveloppe déjà la
    // fonction pour setState. L'ancien « () => openPicker » faisait que le
    // clic du bouton renvoyait la fonction au lieu de l'exécuter.
    registerCaptureTrigger && registerCaptureTrigger(openPicker);
  }, [registerCaptureTrigger, openPicker, canWrite]);

  const handleFile = async (e) => {
    const original = e.target.files?.[0];
    if (!original) return;

    const ext = getExtension(original.name);
    const isHeic = HEIC_EXTENSIONS.has(ext) || /^image\/(heic|heif)$/i.test(original.type);
    const mime = original.type || (isHeic ? 'image/heic' : '');

    if (!isHeic && !ACCEPTED_MIME.has(mime)) {
      notifyLegacy(`Format non supporté (${mime || ext || 'inconnu'}). Formats acceptés : JPG, PNG, WebP, HEIC.`, 'error');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    if (original.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      notifyLegacy(`Votre image fait ${(original.size / 1024 / 1024).toFixed(1)} Mo. Choisissez une image de ${MAX_FILE_SIZE_MB} Mo maximum.`, 'error');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    setBusy(true);
    try {
      let file = original;
      if (isHeic) {
        setBusyLabel('Conversion HEIC…');
        try { file = await convertHeicToJpeg(file); }
        catch (err) {
          console.error('[Tracabilite] HEIC conversion failed', err);
          notifyLegacy('Nous n’avons pas pu convertir cette photo HEIC. Essayez avec une image JPG ou PNG.', 'error');
          return;
        }
      }
      if (file.size > COMPRESSION_THRESHOLD_MB * 1024 * 1024) {
        setBusyLabel('Compression…');
        try {
          const compressed = await maybeCompress(file);
          file = compressed.size < file.size ? compressed : file;
        } catch (err) { console.warn('[Tracabilite] compression failed, upload original', err); }
      }
      setPending({ file, previewUrl: URL.createObjectURL(file) });
      setForm({ produit: '', notes: '', date: todayStr() });
    } finally {
      setBusy(false);
      setBusyLabel('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const cancelPending = () => {
    if (pending?.previewUrl) URL.revokeObjectURL(pending.previewUrl);
    setPending(null);
  };

  // Photo ratée (floue, mal cadrée) : on jette l'actuelle et on rouvre la
  // caméra dans la foulée - même geste utilisateur, donc le click programmé
  // sur l'input file reste autorisé par le navigateur.
  const retakePending = () => {
    cancelPending();
    fileRef.current?.click();
  };

  const savePending = async () => {
    if (!pending) return;
    setBusy(true);
    setBusyLabel('Envoi…');
    try {
      const { path, url } = await legacySB.db.uploadHaccpPhoto({ etabId, file: pending.file });
      const created = await legacySB.db.createHaccpTracabilite({
        etablissementId: etabId,
        date: form.date || todayStr(),
        produit: form.produit.trim(),
        photoUrl: url,
        storagePath: path,
        operateur: user?.id || null,
        notes: form.notes.trim(),
      });
      // Mise à jour optimiste : la photo apparaît tout de suite, sans attendre
      // l'aller-retour realtime (qui reste la source de vérité en cas d'écart).
      if (created) setItems(prev => [created, ...prev.filter(x => x.id !== created.id)]);
      notifyLegacy('Votre photo a été enregistrée.', 'success');
      cancelPending();
    } catch (err) {
      console.error('[Tracabilite] save error', err);
      notifyLegacy(`Vos modifications n’ont pas été enregistrées. ${messageErreur(err, 'traçabilité')}`, 'error');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const deleteEntry = async (entry) => {
    if (!window.confirm('Voulez-vous supprimer cette photo de traçabilité ?')) return;
    try {
      await legacySB.db.deleteHaccpTracabilite(entry.id, entry.storagePath);
      setItems(prev => prev.filter(x => x.id !== entry.id));
      setLightbox(null);
      notifyLegacy('Votre photo a été supprimée.', 'success');
    } catch (err) {
      console.error('[Tracabilite] delete error', err);
      notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'traçabilité')}`, 'error');
    }
  };

  const grouped = React.useMemo(() => groupByDate(items), [items]);
  const years = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  // Si la branche affichée disparaît (suppression de la dernière photo du
  // jour/mois/année, localement ou via realtime), on remonte d'un niveau au
  // lieu de rendre grouped[...] undefined (crash du module).
  React.useEffect(() => {
    if (year && !grouped[year]) { setYear(null); setMonth(null); setDay(null); return; }
    if (year && month && !grouped[year][month]) { setMonth(null); setDay(null); return; }
    if (year && month && day && !grouped[year][month][day]) setDay(null);
  }, [grouped, year, month, day]);

  if (loading) return <div style={hs.empty}>Chargement…</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={handleFile} />

      {/* ── Breadcrumb ── */}
      <div style={gStyles.crumb}>
        {(year || month || day) && (
          <button style={gStyles.crumbBtn} onClick={() => { setYear(null); setMonth(null); setDay(null); }}>
            <ChevronLeft size={14} style={{ verticalAlign: 'middle' }} /> Toutes les années
          </button>
        )}
        {year && !month && <span>{year}</span>}
        {year && month && (
          <>
            <span>›</span>
            <button style={gStyles.crumbBtn} onClick={() => { setMonth(null); setDay(null); }}>{year}</button>
          </>
        )}
        {year && month && !day && <span>{MOIS[Number(month) - 1]}</span>}
        {year && month && day && (
          <>
            <span>›</span>
            <button style={gStyles.crumbBtn} onClick={() => setDay(null)}>{MOIS[Number(month) - 1]}</button>
            <span>›</span>
            <span>{day}</span>
          </>
        )}
      </div>

      {/* ── Niveau Année ── */}
      {!year && (
        years.length === 0 ? <div style={hs.empty}>Vous n’avez aucune photo de traçabilité pour le moment.</div> : (
          <div className="grille grille--serre">
            {years.map(y => {
              const count = Object.values(grouped[y]).reduce((s, days) => s + Object.values(days).reduce((s2, arr) => s2 + arr.length, 0), 0);
              return <TuileDate key={y} titre={y} n={count} onClick={() => setYear(y)} />;
            })}
          </div>
        )
      )}

      {/* ── Niveau Mois ── */}
      {year && !month && (
        <div className="grille grille--serre">
          {Object.keys(grouped[year] || {}).sort((a, b) => b.localeCompare(a)).map(m => {
            const count = Object.values(grouped[year][m]).reduce((s, arr) => s + arr.length, 0);
            return <TuileDate key={m} titre={MOIS[Number(m) - 1]} n={count} onClick={() => setMonth(m)} />;
          })}
        </div>
      )}

      {/* ── Niveau Jour ── */}
      {year && month && !day && (
        <div className="grille grille--serre">
          {Object.keys(grouped[year]?.[month] || {}).sort((a, b) => b.localeCompare(a)).map(d => (
            <TuileDate key={d} titre={<>{d} {MOIS[Number(month) - 1]}</>} n={grouped[year][month][d].length} onClick={() => setDay(d)} />
          ))}
        </div>
      )}

      {/* ── Grille de photos du jour ── */}
      {year && month && day && (
        <div style={gStyles.photoGrid}>
          {(grouped[year]?.[month]?.[day] || []).map(entry => (
            <button key={entry.id} type="button" style={gStyles.photoTile} onClick={() => setLightbox(entry)}>
              <img src={entry.photoUrl} alt={entry.produit || 'Photo traçabilité'} style={gStyles.photoImg} />
              {entry.produit && <span style={gStyles.photoLabel}>{entry.produit}</span>}
            </button>
          ))}
        </div>
      )}

      {/* ── Formulaire après capture ── */}
      {pending && (
        <div style={hs.overlay} onClick={cancelPending}>
          <div style={hs.modal} onClick={e => e.stopPropagation()}>
            <div style={hs.modalHeader}>
              <span style={hs.modalTitle}>Nouvelle photo de traçabilité</span>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={cancelPending} disabled={busy}>×</button>
            </div>
            <div style={hs.modalBody}>
              <img src={pending.previewUrl} alt="Aperçu de la photo à valider" style={gStyles.preview} />
              <div style={gStyles.previewHint}>Vérifiez que l’étiquette est lisible.</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Date</label>
                  <input type="date" style={hs.fInput} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} disabled={busy} />
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Produit / fournisseur (optionnel)</label>
                  <input type="text" style={hs.fInput} placeholder="ex : Filet de bœuf, Boucherie Martin" value={form.produit} onChange={e => setForm(f => ({ ...f, produit: e.target.value }))} disabled={busy} />
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Notes (n° de lot, DLC…)</label>
                  <input type="text" style={hs.fInput} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} disabled={busy} />
                </div>
              </div>
              <div style={hs.pied}>
                <Btn onClick={cancelPending} disabled={busy}>Annuler</Btn>
                <Btn onClick={retakePending} disabled={busy}><Camera size={16} strokeWidth={1.75} aria-hidden="true" /><span>Reprendre la photo</span></Btn>
                <Btn variant="primary" onClick={savePending} disabled={busy}>{busy ? (busyLabel || '…') : 'Valider et enregistrer'}</Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Pop-up explication caméra (premier usage) ── */}
      {showCameraInfo && (
        <div style={hs.overlay} onClick={() => setShowCameraInfo(false)}>
          <div className="modal-sheet" style={hs.modal} onClick={e => e.stopPropagation()}>
            <div style={hs.modalHeader}>
              <span style={hs.modalTitle}>Accès à la caméra</span>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={() => setShowCameraInfo(false)}>×</button>
            </div>
            <div style={hs.modalBody}>
              <div style={fen.texte}>
                L’appareil photo sert à photographier les étiquettes des produits.
              </div>
              <div style={{ ...fen.sousTitre, marginTop: 10 }}>
                Elle ne fonctionne que pendant la prise de photo. Autorisez l’accès si votre appareil le demande.
              </div>
              <div style={hs.pied}>
                <Btn onClick={() => setShowCameraInfo(false)}>Annuler</Btn>
                <Btn variant="primary" onClick={acceptCameraInfo}><Camera size={16} strokeWidth={1.75} aria-hidden="true" /><span>Autoriser et prendre une photo</span></Btn>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Lightbox ── */}
      {lightbox && (
        <div style={hs.overlay} onClick={() => setLightbox(null)}>
          <div style={hs.modal} onClick={e => e.stopPropagation()}>
            <div style={hs.modalHeader}>
              <span style={hs.modalTitle}>{lightbox.produit || 'Photo traçabilité'}</span>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={() => setLightbox(null)}>×</button>
            </div>
            <div style={hs.modalBody}>
              <img src={lightbox.photoUrl} alt="" style={gStyles.lightboxImg} />
              <div style={{ marginTop: 12, fontSize: 'var(--t1)', color: 'var(--text2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span>Date&nbsp;: {lightbox.date}</span>
                {lightbox.operateur && <span>Opérateur&nbsp;: <span data-no-translate="">{userDisplayName(lightbox.operateur)}</span></span>}
                {lightbox.notes && <span>Notes&nbsp;: {lightbox.notes}</span>}
              </div>
              {canManage && (
                <div style={{ ...hs.pied, justifyContent: 'flex-start' }}>
                  <Btn variant="danger" onClick={() => deleteEntry(lightbox)}><Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /><span>Supprimer</span></Btn>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
