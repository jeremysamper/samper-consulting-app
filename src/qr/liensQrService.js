// ─────────────────────────────────────────────────────────────────────────────
// QR permanents (lot 1b) : lectures et écritures des tables du lot 1a
// (espaces_publics, qr_liens, qr_liens_historique, qr_passages). La RLS fait
// la garde ; l'écran ne propose que ce qu'elle accepte.
//
// Lecture vide et lecture en échec ne se confondent pas : une lecture en
// échec rend { erreur }. Une modification refusée par la RLS ne lève rien et
// ne touche aucune ligne : elle se lit au nombre de lignes rendues.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from '../services/supabase.js';

// identite : l'apparence de la carte digitale (lot 3, D-5).
const COLONNES_ESPACE = 'etablissement_id, espace, site_officiel, identite';
const COLONNES_LIEN = 'id, etablissement_id, code, nom, type_cible, cible_url, actif, maintenance, created_at, created_by, updated_at, updated_by';

export async function lireQrMaison(etabId) {
  if (!etabId) return { espace: null, liens: [] };
  try {
    const [e, l] = await Promise.all([
      supabase.from('espaces_publics').select(COLONNES_ESPACE).eq('etablissement_id', etabId).maybeSingle(),
      supabase.from('qr_liens').select(COLONNES_LIEN).eq('etablissement_id', etabId).order('created_at', { ascending: true }),
    ]);
    if (e.error) return { erreur: e.error };
    if (l.error) return { erreur: l.error };
    return { espace: e.data || null, liens: l.data || [] };
  } catch (erreur) {
    return { erreur };
  }
}

// Les cartes interactives de la maison, pour en choisir une comme destination.
export async function lireCartesInteractives(etabId) {
  if (!etabId) return { cartes: [] };
  try {
    const { data, error } = await supabase.from('cartes_graphiques')
      .select('id, nom, adresse, statut, langue, groupe').eq('etablissement_id', etabId);
    if (error) return { erreur: error };
    return { cartes: data || [] };
  } catch (erreur) {
    return { erreur };
  }
}

// La pilule « QR codes » des Statistiques : une maison qui a au moins un lien.
export async function maisonALiensQr(etabId) {
  if (!etabId) return false;
  try {
    const { data, error } = await supabase.from('qr_liens').select('id').eq('etablissement_id', etabId).limit(1);
    return !error && (data || []).length > 0;
  } catch {
    return false;
  }
}

export async function lireHistoriqueQr(etabId, lienId) {
  try {
    const { data, error } = await supabase.from('qr_liens_historique')
      .select('id, lien_id, action, avant, apres, par, created_at')
      .eq('etablissement_id', etabId)
      .eq('lien_id', lienId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) return { erreur: error };
    return { lignes: data || [] };
  } catch (erreur) {
    return { erreur };
  }
}

// Noms des auteurs (profils). Un nom illisible laisse « Un membre de
// l'équipe », jamais l'écran en échec.
export async function lireNomsAuteurs(ids) {
  const noms = new Map();
  const liste = [...new Set((ids || []).filter(Boolean))];
  if (!liste.length) return noms;
  try {
    const { data } = await supabase.from('profiles').select('*').in('id', liste);
    (data || []).forEach((p) => {
      const nom = [p.prenom, p.nom].filter(Boolean).join(' ').trim() || p.nom_complet || '';
      if (nom) noms.set(p.id, nom);
    });
  } catch { /* noms manquants : la ligne reste lisible */ }
  return noms;
}

// Modifie un lien (nom, type_cible et cible_url, actif, maintenance). Rend
// { lien } ou { erreur } ; { erreur: { code: '42501' } } quand aucune ligne
// n'a été touchée.
export async function modifierLienQr(lienId, etabId, champs) {
  const permis = {};
  ['nom', 'type_cible', 'cible_url', 'actif', 'maintenance'].forEach((c) => { if (c in champs) permis[c] = champs[c]; });
  try {
    const { data, error } = await supabase.from('qr_liens').update(permis)
      .eq('id', lienId).eq('etablissement_id', etabId)
      .select(COLONNES_LIEN);
    if (error) return { erreur: error };
    if (!data || !data.length) return { erreur: { code: '42501' } };
    return { lien: data[0] };
  } catch (erreur) {
    return { erreur };
  }
}

export async function creerEspaceQr(etabId, espace, siteOfficiel) {
  try {
    const { data, error } = await supabase.from('espaces_publics')
      .insert({ etablissement_id: etabId, espace, site_officiel: siteOfficiel || null })
      .select(COLONNES_ESPACE);
    if (error) return { erreur: error };
    return { espace: data?.[0] || null };
  } catch (erreur) {
    return { erreur };
  }
}

export async function modifierSiteOfficiel(etabId, siteOfficiel) {
  try {
    const { data, error } = await supabase.from('espaces_publics')
      .update({ site_officiel: siteOfficiel || null })
      .eq('etablissement_id', etabId)
      .select(COLONNES_ESPACE);
    if (error) return { erreur: error };
    if (!data || !data.length) return { erreur: { code: '42501' } };
    return { espace: data[0] };
  } catch (erreur) {
    return { erreur };
  }
}

// Apparence de la carte digitale : une identité complète, ou null pour
// revenir à l'apparence par défaut. Même garde que le site officiel.
export async function modifierIdentite(etabId, identite) {
  try {
    const { data, error } = await supabase.from('espaces_publics')
      .update({ identite: identite || null })
      .eq('etablissement_id', etabId)
      .select(COLONNES_ESPACE);
    if (error) return { erreur: error };
    if (!data || !data.length) return { erreur: { code: '42501' } };
    return { espace: data[0] };
  } catch (erreur) {
    return { erreur };
  }
}

export async function creerLienQr(etabId, { code, nom, cible_url }) {
  try {
    const { data, error } = await supabase.from('qr_liens')
      .insert({ etablissement_id: etabId, code, nom, type_cible: 'url', cible_url })
      .select(COLONNES_LIEN);
    if (error) return { erreur: error };
    return { lien: data?.[0] || null };
  } catch (erreur) {
    return { erreur };
  }
}

export async function lirePassagesQr(etabId, debut, fin) {
  const lignes = [];
  try {
    for (let depart = 0; depart < 50000; depart += 1000) {
      const { data, error } = await supabase.from('qr_passages')
        .select('lien_id, jour, source, nombre')
        .eq('etablissement_id', etabId)
        .gte('jour', debut)
        .lte('jour', fin)
        .order('jour', { ascending: true })
        .range(depart, depart + 999);
      if (error) return { erreur: error };
      lignes.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
  } catch (erreur) {
    return { erreur };
  }
  return { lignes };
}

// L'apparence de la carte pour l'aperçu de l'éditeur (lot 3, D-8) : le nom de
// la maison et son identité. Une lecture en échec rend { erreur } : l'aperçu
// prend alors l'apparence par défaut.
export async function lireApparenceMaison(etabId) {
  if (!etabId) return { nom: '', identite: null };
  try {
    const [e, m] = await Promise.all([
      supabase.from('espaces_publics').select('identite').eq('etablissement_id', etabId).maybeSingle(),
      supabase.from('etablissements').select('nom').eq('id', etabId).maybeSingle(),
    ]);
    if (e.error || m.error) return { erreur: e.error || m.error };
    return { nom: m.data?.nom || '', identite: e.data?.identite || null };
  } catch (erreur) {
    return { erreur };
  }
}
