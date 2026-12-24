import React from 'react';
import { settingsService, supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { toutesLesPages } from '../../utils/lirePages.js';
import { ACCEPTED_MIME, HEIC_EXTENSIONS, MAX_FILE_SIZE_MB, convertHeicToJpeg, getExtension, maybeCompress } from '../consultant-tools/photoProcessing.js';
import { retoursNonVus } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Bugs et idées : lecture, écritures, photos et compteur du menu (migration
// 20261224_signalements). La RLS décide de ce qui est rendu : ses propres
// signalements, ou ceux de tous ses établissements pour le consultant.
//
// Une lecture en échec ne vide jamais la liste affichée : elle est retentée,
// et l'écran le dit au-dessus de la liste gardée.
// Photos : compartiment privé signalements, chemin <etablissement>/<uuid>.<ext>,
// lien signé d'une heure.
// ─────────────────────────────────────────────────────────────────────────────

const TABLE = 'signalements';
const BUCKET = 'signalements';
const RELATION_ABSENTE = new Set(['42P01', 'PGRST205']);
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;
// Écriture ou lecture faite sur cet appareil : la pastille du menu suit tout de
// suite, sans attendre le temps réel.
const EVENEMENT = 'sc:signalements';
const CLE_VUS = 'signalements_vus_le';

function mapSignalement(r) {
  return {
    id: r.id,
    etablissementId: r.etablissement_id,
    genre: r.genre,
    message: r.message || '',
    page: r.page || '',
    bloquant: r.bloquant === true,
    photoPath: r.photo_path || null,
    contexte: r.contexte || {},
    statut: r.statut,
    reponse: r.reponse || '',
    creePar: r.cree_par || null,
    creeLe: r.cree_le || null,
    traitePar: r.traite_par || null,
    traiteLe: r.traite_le || null,
  };
}

export function messageSignalement(error) {
  if (!error) return null;
  console.error('[signalements]', error);
  const code = String(error.code || '');
  if (RELATION_ABSENTE.has(code)) return 'Vous ne pouvez pas ouvrir « Bugs et idées » pour le moment.';
  if (code === '42501' || error.refus) return "Votre rôle ne permet pas cette action.";
  if (error.photo) return error.photo;
  return "L’envoi n’a pas abouti. Vérifiez le réseau, puis réessayez.";
}

const annoncer = () => window.dispatchEvent(new Event(EVENEMENT));

// Liste des signalements, relue en temps réel et au réveil.
export function useSignalements(userId) {
  const [etat, setEtat] = React.useState({ statut: 'chargement', liste: [], echec: false });
  const relireRef = React.useRef(null);

  React.useEffect(() => {
    if (!userId) return undefined;
    let vivant = true;
    let minuteur = null;
    let delai = RETRY_MIN_MS;
    let luUneFois = false;

    const relire = async () => {
      if (minuteur) { clearTimeout(minuteur); minuteur = null; }
      const { data, error } = await toutesLesPages((de, a) => supabase
        .from(TABLE)
        .select('*')
        .order('cree_le', { ascending: false })
        .order('id', { ascending: true })
        .range(de, a));
      if (!vivant) return;
      if (error) {
        if (RELATION_ABSENTE.has(String(error.code || ''))) {
          setEtat({ statut: 'absent', liste: [], echec: false });
          return;
        }
        console.error('[signalements] lecture', error);
        setEtat((e) => ({ ...e, statut: luUneFois ? 'pret' : 'erreur', echec: true }));
        minuteur = setTimeout(relire, delai);
        delai = Math.min(delai * 2, RETRY_MAX_MS);
        return;
      }
      luUneFois = true;
      delai = RETRY_MIN_MS;
      setEtat({ statut: 'pret', liste: (data || []).map(mapSignalement), echec: false });
    };

    relireRef.current = relire;
    setEtat({ statut: 'chargement', liste: [], echec: false });
    relire();
    const desabonner = dbService.getRealtime()?.subscribeReload?.([TABLE], () => { if (vivant) relire(); });

    return () => {
      vivant = false;
      relireRef.current = null;
      if (minuteur) clearTimeout(minuteur);
      if (desabonner) desabonner();
    };
  }, [userId]);

  const relire = React.useCallback(() => relireRef.current?.(), []);
  return { ...etat, relire };
}

// ── Pastille du menu ────────────────────────────────────────────────────────
// Le consultant : ce qui attend d'être lu. Les autres : les retours reçus depuis
// leur dernière visite de la page.

async function compter(userId, consultant) {
  if (consultant) {
    const { count, error } = await supabase.from(TABLE).select('id', { count: 'exact', head: true }).eq('statut', 'nouveau');
    if (error) throw error;
    return count || 0;
  }
  const { data, error } = await supabase.from(TABLE).select('traite_le')
    .eq('cree_par', userId).not('traite_le', 'is', null).order('traite_le', { ascending: false }).limit(50);
  if (error) throw error;
  if (!data?.length) return 0;
  return retoursNonVus(data.map((r) => r.traite_le), await settingsService.getUserSetting(CLE_VUS));
}

export function useSignalementsAlerte(user) {
  const userId = user?.id || null;
  const consultant = user?.role === 'consultant';
  const [nombre, setNombre] = React.useState(0);

  React.useEffect(() => {
    setNombre(0);
    if (!userId) return undefined;
    let vivant = true;
    // Un échec garde le dernier nombre ; le prochain changement recompte.
    const recompter = () => compter(userId, consultant).then((n) => { if (vivant) setNombre(n); }, () => {});
    recompter();
    window.addEventListener(EVENEMENT, recompter);
    const desabonner = dbService.getRealtime()?.subscribeReload?.([TABLE], recompter);
    return () => {
      vivant = false;
      window.removeEventListener(EVENEMENT, recompter);
      if (desabonner) desabonner();
    };
  }, [userId, consultant]);

  return nombre;
}

// Les retours sont à l'écran : la pastille s'éteint, sur tous les appareils.
// Un échec la laisse allumée, la prochaine visite recommence.
export async function marquerVus(dernier) {
  if (!dernier) return;
  try {
    const vuLe = await settingsService.getUserSetting(CLE_VUS);
    if (!retoursNonVus([dernier], vuLe)) return;
    await settingsService.setUserSetting(CLE_VUS, dernier);
    annoncer();
  } catch (e) {
    console.error('[signalements] retours vus', e);
  }
}

// ── Photos ──────────────────────────────────────────────────────────────────

export function verifierPhoto(fichier) {
  if (!ACCEPTED_MIME.has(fichier.type) && !HEIC_EXTENSIONS.has(getExtension(fichier.name))) return 'Choisissez une photo en JPEG, PNG ou WebP.';
  if (fichier.size > MAX_FILE_SIZE_MB * 1024 * 1024) return `Choisissez un fichier de ${MAX_FILE_SIZE_MB} Mo maximum.`;
  return null;
}

async function envoyerPhoto(etabId, fichier) {
  let f = fichier;
  try {
    if (HEIC_EXTENSIONS.has(getExtension(f.name)) || /hei[cf]/i.test(f.type || '')) f = await convertHeicToJpeg(f);
    f = await maybeCompress(f);
  } catch (e) {
    console.error('[signalements] préparation de la photo', e);
    return { chemin: null, error: { photo: 'Nous n’avons pas pu lire la photo. Vous pouvez en prendre une nouvelle ou en choisir une autre.' } };
  }
  const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
  const nom = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const chemin = `${etabId}/${nom}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(chemin, f, { contentType: f.type || 'image/jpeg', upsert: false });
  if (error) {
    console.error('[signalements] envoi de la photo', error);
    return { chemin: null, error: { photo: 'Nous n’avons pas pu envoyer la photo. Vérifiez le réseau, puis réessayez.' } };
  }
  return { chemin, error: null };
}

async function retirerPhoto(chemin) {
  if (!chemin) return;
  const { error } = await supabase.storage.from(BUCKET).remove([chemin]);
  if (error) console.error('[signalements] retrait de la photo', error);
}

export async function lienPhoto(chemin) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(chemin, 3600);
  return error ? null : data?.signedUrl || null;
}

// ── Écritures ───────────────────────────────────────────────────────────────
// Une écriture que la RLS refuse ne lève pas d'erreur : aucune ligne n'est
// rendue. Chaque geste relit donc sa ligne (select) et le dit.

export async function creerSignalement({ etabId, genre, message, page, bloquant, contexte, fichier }) {
  let photoPath = null;
  if (fichier) {
    const envoi = await envoyerPhoto(etabId, fichier);
    if (envoi.error) return { error: envoi.error };
    photoPath = envoi.chemin;
  }
  const { data, error } = await supabase
    .from(TABLE)
    .insert({ etablissement_id: etabId, genre, message, page: page || null, bloquant, contexte, photo_path: photoPath })
    .select('id');
  if (error || !data?.length) {
    await retirerPhoto(photoPath);
    return { error: error || { refus: true } };
  }
  annoncer();
  return { error: null };
}

export async function repondreSignalement(id, { statut, reponse }) {
  const { data, error } = await supabase.from(TABLE).update({ statut, reponse: reponse || null }).eq('id', id).select('id');
  if (error || !data?.length) return { error: error || { refus: true } };
  annoncer();
  return { error: null };
}

export async function supprimerSignalement(signalement) {
  const { data, error } = await supabase.from(TABLE).delete().eq('id', signalement.id).select('id');
  if (error || !data?.length) return { error: error || { refus: true } };
  await retirerPhoto(signalement.photoPath);
  annoncer();
  return { error: null };
}
