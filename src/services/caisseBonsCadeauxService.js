import { supabase } from './supabase.js';
import { toutesLesPages } from '../utils/lirePages.js';
import { MESSAGES_BONS_CADEAUX, normaliserCode } from '../modules/caisse/bonsCadeaux/codeBon.js';
import { zurichAjouterJours, zurichDateHeure, zurichMinuitIso } from '../utils/zurichTime.js';

// ─────────────────────────────────────────────────────────────────────────────
// Bons cadeaux de la caisse (migration 20261119_caisse_bons_cadeaux).
//
// Lectures directes (RLS : membres de l'établissement), écritures par les RPC
// seulement : le client n'a aucun droit d'écriture sur ces tables. Comme le
// reste de la caisse, une lecture en échec rend { error } et jamais une liste
// vide : « aucun bon » et « bons illisibles » ne se ressemblent pas à l'écran.
// Le paiement par bon passe par caisse_encaisser (caisseService.encaisserTicket,
// clé bonCadeau d'un paiement).
// ─────────────────────────────────────────────────────────────────────────────

function mapError(error, fallback) {
  if (!error) return null;
  console.error('[caisseBonsCadeaux]', error);
  const brut = String(error.message || '');
  if (MESSAGES_BONS_CADEAUX[brut]) return MESSAGES_BONS_CADEAUX[brut];
  if (String(error.code || '') === '42501' || brut === 'caisse: acces refuse') return "Vous n’avez pas les droits pour cette action.";
  if (brut === 'caisse: motif invalide (3 a 300 caracteres)') return 'Motif trop court ou trop long.';
  if (brut === 'caisse: moyen de paiement inconnu') return 'Nous n’avons pas reconnu ce moyen de paiement.';
  return fallback || 'Nous avons rencontré un problème technique. Réessayez dans un instant.';
}

// Tous les bons, par pages : le serveur ne rend jamais plus de 1000 lignes,
// et un bon ancien peut rester valable.
export async function listBonsCadeaux(etablissementId) {
  const { data, error } = await toutesLesPages((de, a) => supabase
    .from('caisse_bons_cadeaux')
    .select('*')
    .eq('etablissement_id', etablissementId)
    .order('emis_at', { ascending: false })
    .order('id', { ascending: true })
    .range(de, a));
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu récupérer vos bons cadeaux. Réessayez dans un instant.') };
  return { data: data || [], error: null };
}

// Les mouvements d'argent depuis une date (repères du mois), par pages.
export async function listMouvementsDepuis(etablissementId, depuisIso) {
  const { data, error } = await toutesLesPages((de, a) => supabase
    .from('caisse_bons_cadeaux_mouvements')
    .select('id, bon_id, genre, montant, moyen, libelle, jour_exploitation, created_at, externe, ref_externe, origine_id')
    .eq('etablissement_id', etablissementId)
    .gte('created_at', depuisIso)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(de, a));
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher le registre des bons.') };
  return { data: data || [], error: null };
}

// Le registre d'argent des bons jusqu'à un jour compris, pour les rapports de
// la caisse et le registre du module Bons cadeaux : ventes, rendus, dépenses
// et recrédits ; « en circulation » se rejoue depuis le premier mouvement.
// Une ligne hors caisse n'a pas de jour d'exploitation : elle compte au jour
// de Zurich de sa date, posé ici dans jour_exploitation pour que les calculs
// la lisent comme les autres. Toutes les pages, ou une erreur : jamais un
// registre tronqué.
export async function listMouvementsRapport(etablissementId, fin) {
  const avant = zurichMinuitIso(zurichAjouterJours(fin, 1));
  const { data, error } = await toutesLesPages((de, a) => supabase
    .from('caisse_bons_cadeaux_mouvements')
    .select('id, bon_id, genre, montant, moyen, libelle, jour_exploitation, created_at, externe, ref_externe, origine_id')
    .eq('etablissement_id', etablissementId)
    .in('genre', ['emission', 'annulation', 'utilisation', 'recredit'])
    .or(`jour_exploitation.lte.${fin},and(jour_exploitation.is.null,created_at.lt.${avant})`)
    .order('id', { ascending: true })
    .range(de, a));
  if (error) return { data: null, error: mapError(error, 'Nous n’avons pas pu afficher le registre des bons.') };
  return { data: (data || []).map(avecJour), error: null };
}

const avecJour = (m) => (m.jour_exploitation || !m.created_at ? m : { ...m, jour_exploitation: zurichDateHeure(m.created_at).jour });

export async function listMouvementsBon(bonId) {
  const { data, error } = await supabase
    .from('caisse_bons_cadeaux_mouvements')
    .select('id, genre, montant, moyen, libelle, jour_exploitation, detail, created_at, externe, ref_externe, origine_id, ticket:caisse_tickets(annee, numero)')
    .eq('bon_id', bonId)
    .order('created_at', { ascending: true });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu afficher l’historique de ce bon.") };
  return { data: data || [], error: null };
}

// Un bon par son code, dans l'établissement. data null = aucun bon de ce code.
export async function trouverBonCadeau(etablissementId, texte) {
  const code = normaliserCode(texte);
  if (!code) return { data: null, error: 'Vérifiez les huit caractères de votre code. Il s’écrit par exemple ABCD-EFGH.' };
  const { data, error } = await supabase
    .from('caisse_bons_cadeaux')
    .select('*')
    .eq('etablissement_id', etablissementId)
    .eq('code', code)
    .maybeSingle();
  if (error) return { data: null, error: mapError(error, 'Le bon ne se lit pas. Réessayez dans un instant.') };
  return { data: data || null, error: null };
}

export async function emettreBonCadeau({ etablissementId, montant, nom, telephone, moyen, libelle = null, valableJusquAu = null, message = null }) {
  const { data, error } = await supabase.rpc('caisse_bon_cadeau_emettre', {
    p_etablissement_id: etablissementId,
    p_montant: montant,
    p_nom: nom,
    p_telephone: telephone,
    p_moyen: moyen,
    p_libelle: libelle,
    p_valable_jusqu_au: valableJusquAu,
    p_message: message,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu créer le bon. Réessayez dans un instant.") };
  return { data, error: null };
}

export async function annulerBonCadeau({ bonId, motif, moyen = null, libelle = null }) {
  const { data, error } = await supabase.rpc('caisse_bon_cadeau_annuler', {
    p_bon_id: bonId, p_motif: motif, p_moyen: moyen, p_libelle: libelle,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu annuler le bon. Réessayez dans un instant.") };
  return { data, error: null };
}

export async function prolongerBonCadeau(bonId, valableJusquAu) {
  const { data, error } = await supabase.rpc('caisse_bon_cadeau_prolonger', {
    p_bon_id: bonId, p_valable_jusqu_au: valableJusquAu,
  });
  if (error) return { data: null, error: mapError(error, "La validité n’a pas pu changer. Réessayez dans un instant.") };
  return { data, error: null };
}

// ── Hors caisse (migration 20261206_bons_cadeaux_hors_caisse) ──
// Une maison qui encaisse sur sa propre caisse vend et débite ses bons par
// trois RPC. Ces lignes du registre portent externe, la référence du ticket
// de la maison et aucun jour d'exploitation : elles n'entrent dans aucune
// clôture de la Caisse Jouanet.

// Vendre un bon : l'argent est déjà encaissé sur la caisse de la maison. La
// référence de son ticket est facultative.
export async function vendreBonHorsCaisse({ etablissementId, montant, nom, telephone, refExterne = null, valableJusquAu = null, message = null }) {
  const { data, error } = await supabase.rpc('bon_cadeau_vendre_hors_caisse', {
    p_etablissement_id: etablissementId,
    p_montant: montant,
    p_nom: nom,
    p_telephone: telephone,
    p_ref_externe: refExterne,
    p_valable_jusqu_au: valableJusquAu,
    p_message: message,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu créer le bon. Réessayez dans un instant.") };
  return { data, error: null };
}

// Débiter un bon d'un montant réglé sur la caisse de la maison : la référence
// du ticket est obligatoire (le seul lien entre le débit et la vente).
export async function utiliserBonHorsCaisse({ bonId, montant, refExterne }) {
  const { data, error } = await supabase.rpc('bon_cadeau_utiliser_hors_caisse', {
    p_bon_id: bonId, p_montant: montant, p_ref_externe: refExterne,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu débiter le bon. Réessayez dans un instant.") };
  return { data, error: null };
}

// Annuler un débit hors caisse (consultant et patron) : le montant revient au bon.
export async function annulerUtilisationBon({ mouvementId, motif }) {
  const { data, error } = await supabase.rpc('bon_cadeau_annuler_utilisation', {
    p_mouvement_id: mouvementId, p_motif: motif,
  });
  if (error) return { data: null, error: mapError(error, "Nous n’avons pas pu annuler le débit. Réessayez dans un instant.") };
  return { data, error: null };
}
