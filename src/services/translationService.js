// ════════════════════════════════════════════════════════════════
// translationService - traduction FR → EN / ES / DE / IT / PT d'un lot de chaînes.
//
// Utilisé par le moteur de traduction à la volée (src/i18n/domTranslator.js)
// pour tout ce que le glossaire statique ne couvre pas : contenu saisi par les
// équipes (recettes, étapes, notes, libellés personnalisés…).
//
// Le tableau renvoyé a la même longueur et le même ordre que l'entrée. Une
// entrée que l'IA n'a pas su traduire vaut `null` : l'appelant la laisse en
// français et pourra réessayer, plutôt que de mettre en cache un faux positif.
//
// Si l'IA renvoie un nombre d'éléments différent de l'entrée, TOUT le lot est
// rejeté : un décalage d'un cran collerait des libellés sur les mauvais
// écrans, ce qui est pire qu'une absence de traduction.
// ════════════════════════════════════════════════════════════════
import { callAiProxy } from './aiProxy.js';
import { supabase } from './supabase.js';
import { toutesLesPages } from '../utils/lirePages.js';

// Plafond de lignes rapatriées en une fois (aligné sur le cache local).
const SHARED_LIMIT = 5000;

/**
 * Lit le cache partagé de l'établissement (table `traductions`) pour une langue.
 *
 * `since` = date ISO du dernier import connu de cet appareil : on ne redemande
 * alors QUE les nouveautés ajoutées entre-temps par les collègues, au lieu de
 * retélécharger tout le cache à chaque session.
 *
 * @param {string} etablissementId
 * @param {string|null} since
 * @param {'en'|'es'|'de'|'it'|'pt'} [langue='en']
 * @returns {Promise<{pairs: [string,string][], latest: string|null}>}
 */
export async function fetchSharedTranslations(etablissementId, since, langue = 'en') {
  if (!etablissementId) return { pairs: [], latest: since || null };

  // Par pages : le serveur ne rend jamais plus de 1000 lignes par réponse.
  // `gte` et non `gt` : les lignes d'un même envoi partagent leur heure, une
  // coupure entre elles ne doit en perdre aucune. Une ligne déjà connue est
  // sans effet, le cache garde sa première traduction.
  const { data, error } = await toutesLesPages((de, a) => {
    let query = supabase
      .from('traductions')
      .select('source, cible, created_at')
      .eq('etablissement_id', etablissementId)
      .eq('langue', langue);
    if (since) query = query.gte('created_at', since);
    return query.order('created_at', { ascending: true }).order('id', { ascending: true }).range(de, a);
  }, { max: SHARED_LIMIT });
  if (error) throw new Error(error.message || 'Nous n’avons pas pu lire les traductions en mémoire.');

  const rows = data || [];
  return {
    pairs: rows.map(r => [r.source, r.cible]),
    // On repart de la date de la dernière ligne reçue, pas de l'heure locale :
    // l'horloge d'une tablette de cuisine n'est pas une référence.
    latest: rows.length ? rows[rows.length - 1].created_at : (since || null),
  };
}

/**
 * Publie de nouvelles traductions pour toute la brigade.
 * Deux appareils qui traduisent la même phrase en même temps produisent un
 * doublon : il est ignoré, la première écriture fait foi.
 */
export async function pushSharedTranslations(etablissementId, entries, langue = 'en') {
  if (!etablissementId || !entries || !entries.length) return;

  const rows = entries.map(([source, cible]) => ({
    etablissement_id: etablissementId, langue, source, cible,
  }));
  const { error } = await supabase
    .from('traductions')
    .upsert(rows, { onConflict: 'etablissement_id,langue,source_hash', ignoreDuplicates: true });
  if (error) throw new Error(error.message || 'Nous n’avons pas pu mettre les traductions en mémoire.');
}

/**
 * @param {string[]} texts chaînes françaises
 * @param {'en'|'es'|'de'|'it'|'pt'} [target='en'] langue cible
 * @param {{ contexte?: 'carte' }} [options] contexte 'carte' (20.12.2026) : textes
 *   d'une carte lus par les clients, qu'ai-proxy traduit entièrement (consigne
 *   de carte, pas celle de l'interface)
 */
export async function translateTexts(texts, target = 'en', { contexte } = {}) {
  const list = (texts || []).map((s) => String(s || '')).filter(Boolean);
  if (!list.length) return [];

  const data = await callAiProxy('translate', { texts: list, target, ...(contexte ? { contexte } : {}) });
  // La fonction confirme la langue traitée. Une version antérieure d'ai-proxy
  // ignorait `target` et répondait en anglais : sans ce contrôle, de l'anglais
  // serait rangé dans le cache espagnol, allemand, italien ou portugais, local ET partagé avec la brigade.
  // (Seul 'en' est admis sans confirmation : c'était le comportement d'origine.)
  if (target !== 'en' && (!data || data.target !== target)) {
    throw new Error(`Service de traduction pas encore disponible pour « ${target} ».`);
  }
  const raw = (data && data.result && data.result.t) || [];

  if (!Array.isArray(raw) || raw.length !== list.length) {
    throw new Error(`Traduction désalignée : ${raw.length} réponses pour ${list.length} entrées.`);
  }

  return list.map((source, i) => {
    const out = raw[i];
    if (typeof out !== 'string' || !out.trim()) return null;
    return out.trim();
  });
}

export default translateTexts;
