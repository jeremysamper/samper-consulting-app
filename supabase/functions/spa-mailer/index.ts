// ================================================================
// Edge Function « spa-mailer »
//
// Tous les e-mails du module Spa partent d'ici, et c'est ici seulement que
// naissent les bons cadeaux (spa_bons n'a aucune politique INSERT pour le
// front).
//
// D'OÙ PARTENT LES E-MAILS (fonction expedier) :
//   0. du compte Brevo relié par la maison (Réglages, Connexions), quand il a
//      une adresse d'envoi : clé lue au coffre de la base par
//      connexion_brevo_pour_envoi, jamais renvoyée ni journalisée. Les SMS
//      des réservations partent aussi de ce compte quand le nom des SMS est
//      choisi (fonction smsReservation). En cas de refus, repli sur les
//      canaux suivants s'il y en a ;
//   1. de la boîte mail du spa quand il l'a connectée (Gmail ou Outlook,
//      connexion OAuth, jetons chiffrés dans spa_boites_mail ; ou Infomaniak
//      et tout hébergeur SMTP, par adresse et mot de passe chiffré, port 465,
//      _shared/smtp.ts) : l'e-mail part de son adresse et les réponses y
//      arrivent ;
//   2. sinon par Resend (adresse d'envoi Samper Consulting), s'il est
//      configuré ; aussi en repli quand la boîte connectée échoue ;
//   3. sinon rien ne part, et l'app le dit.
//
// Actions (POST JSON { action, ... }) :
//   etat              membre      → canaux d'envoi disponibles, boîte connectée
//   boite_debut       direction   → { fournisseur } : adresse de connexion Google
//                                   ou Microsoft (state + PKCE)
//   boite_fin         public      → { etat, code } : fin de connexion (appelée par
//                                   la route Vercel /api/spa-oauth)
//   boite_smtp        direction   → { adresse, motDePasse, hote? } : relie une
//                                   boîte par mot de passe (Infomaniak par
//                                   défaut) après un e-mail d'essai réussi
//   boite_deconnexion direction   → retire la boîte (révocation Google)
//   sms_connexion     direction   → { identifiant, motDePasse } : relie le
//                                   téléphone Android du restaurant (SMS)
//   sms_deconnexion   direction   → retire le téléphone
//   sms_test          direction   → { numero } : SMS d'essai
//   test              direction   → e-mail d'essai à l'adresse du compte connecté
//   campagne          direction   → actualité à tous les clients consentants
//   bon               équipe      → bon cadeau à un client, tout de suite
//   anniversaires     cron        → tous les établissements dont l'envoi est actif
//                     direction   → le seul établissement demandé (rattrapage)
//   desinscription    public      → { token } : retire le consentement (clients
//                                   du spa ou du fichier clients des restaurants)
//   rdv_statut        équipe      → e-mail « confirmé » ou « refusé » après
//                                   traitement d'une demande venue du site
//
// Réservation en ligne (widget sur le site du client, migration 20260928) :
//   public_infos     public   → { slug } : carte des soins en ligne, horaires
//   public_creneaux  public   → { slug, soinId, date } : heures libres
//   public_reserver  public   → pose une DEMANDE (statut 'demande') via
//                               spa_reserver_en_ligne (verrou, pas de doublon)
// Ces actions ne renvoient jamais le nom d'un autre client. Anti-abus : champ
// piège, durée de saisie minimale, puis plafonds par adresse IP (hachée, lue
// dans cf-connecting-ip), par e-mail et par maison, comptés en base sous
// verrou (demande_en_ligne_inscrire, migrations 20261210 et 20261210b). Une
// demande qui échoue sur une erreur du serveur est notée « echec » au journal
// et ne compte pas. L'accusé de réception ne reprend aucun texte saisi par le
// visiteur. Une fiche client qui existait avant l'appel n'est ni désarchivée ni
// réinscrite aux actualités.
//
// Réservation d'une table en ligne (module Réservations, migration 20260929),
// même principe, page /table/<adresse> :
//   public_table_infos     public  → { slug } : jours ouverts, taille max
//   public_table_creneaux  public  → { slug, date, couverts } : heures d'arrivée
//                                    encore ouvertes, par service
//   public_table_reserver  public  → pose la réservation ('demande' ou
//                                    'confirme' selon le mode du restaurant) via
//                                    resa_reserver_en_ligne (verrou, capacité),
//                                    puis complète la fiche client quand l'appel
//                                    vient de la créer (resa_clients : prénom,
//                                    nom, accord pour les actualités si
//                                    l'adresse est nouvelle pour la maison)
//                                    Table choisie sur le plan (lot L9,
//                                    migration 20261122) : { table } passé à
//                                    resa_reserver_en_ligne (p_table), qui la
//                                    revérifie sous verrou ; prise entre-temps :
//                                    409 code 'table_prise'. Le plan lui-même
//                                    vient de la RPC anonyme table_en_ligne_plan.
//   resa_statut            équipe  → e-mail « confirmée » ou « refusée » après
//                                    traitement d'une demande venue du site
//   resa_confirmation      équipe  → { reservationId, evenement: 'creation' |
//                                    'modification' } : e-mail de confirmation
//                                    avec récapitulatif, pour une réservation
//                                    saisie par l'équipe (téléphone, sur place)
// Tous les e-mails de table portent un encadré « Récapitulatif » et partent au
// nom de l'établissement DE LA RÉSERVATION (lu sur la ligne reservations),
// jamais de celui affiché à l'écran.
// SMS : quand le restaurant a relié son téléphone Android (sms_passerelles,
// _shared/sms.ts), resa_statut, resa_confirmation et une réservation en ligne
// confirmée d'office envoient aussi un SMS court au portable du client. La
// réponse porte alors { sms: { envoye, raison } } à côté de celle de l'e-mail.
// Mêmes protections anti-abus (journal spa_demandes_en_ligne partagé). Les
// e-mails partent par le même canal que ceux du spa (boîte connectée de
// l'établissement, sinon Resend), signés du nom de l'établissement.
//
// Sécurité : verify_jwt=false (lien de désinscription, cron, retour OAuth et
// réservation publique n'ont pas de session). Chaque action authentifie
// elle-même : CRON_SECRET pour le cron, JWT + profil (rôle, établissements)
// pour l'équipe, jeton uuid pour la désinscription, state à usage unique pour
// le retour OAuth.
//
// Secrets : RESEND_API_KEY + SPA_MAIL_FROM (repli Resend), CRON_SECRET,
// GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET (connexion Gmail),
// MS_CLIENT_ID + MS_CLIENT_SECRET (connexion Outlook / Microsoft 365),
// APP_PUBLIC_URL (facultatif, défaut https://jouanet.com ; l'adresse
// de retour OAuth est <APP_PUBLIC_URL>/api/spa-oauth).
// Les jetons des boîtes sont chiffrés (AES-GCM) avec une clé dérivée de
// SUPABASE_SERVICE_ROLE_KEY : si cette clé change, les spas reconnectent leur
// boîte.
// ================================================================
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { ErreurSmtp, HOTE_INFOMANIAK, HOTE_OK, messageSmtp, smtp } from '../_shared/smtp.ts';
import {
  ErreurSms, SERVEUR_SMS_DEFAUT, envoyerSms, listerAppareils, messageSms, normaliserMobile, texteSms,
} from '../_shared/sms.ts';
import { appliquerCors } from '../_shared/cors.ts';
import { etablissementsOuverts } from '../_shared/etablissementsOuverts.ts';
import { ErreurBrevo, envoyerEmail as envoyerEmailBrevo, envoyerSmsGarde } from '../_shared/brevo.ts';
import { nomPropre } from '../_shared/brevoLogique.js';
import { SERVICES_TABLE, datesFermees, datesOuvertes, joursOuvertsSemaine, plafondLe, servicesOuvertsLe } from './joursEnLigne.js';

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const TZ = 'Europe/Zurich';
const ROLES_EQUIPE = [
  'consultant', 'patron', 'resp_cuisine', 'cuisinier', 'serveur', 'hote', 'praticien_spa',
  // Branche Hôtel (lot H1).
  'receptionniste', 'gouvernante', 'femme_de_chambre', 'technicien',
];
const ROLES_DIRECTION = ['consultant', 'patron'];
const RESEND_URL = 'https://api.resend.com';
const LOT_MAX = 100; // limite de l'API batch de Resend
// Une boîte Gmail ou Outlook limite les envois (quelques centaines par jour) :
// au-delà, une actualité doit passer par Resend.
const PLAFOND_BOITE = 400;

type Admin = SupabaseClient;

function admin(): Admin {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
}

function config() {
  const cle = Deno.env.get('RESEND_API_KEY') || '';
  const from = Deno.env.get('SPA_MAIL_FROM') || '';
  const appUrl = (Deno.env.get('APP_PUBLIC_URL') || 'https://jouanet.com').replace(/\/+$/, '');
  return {
    cle,
    from,
    appUrl,
    resend: Boolean(cle && from),
    google: { id: Deno.env.get('GOOGLE_CLIENT_ID') || '', secret: Deno.env.get('GOOGLE_CLIENT_SECRET') || '' },
    microsoft: { id: Deno.env.get('MS_CLIENT_ID') || '', secret: Deno.env.get('MS_CLIENT_SECRET') || '' },
    redirection: `${appUrl}/api/spa-oauth`,
  };
}
type Cfg = ReturnType<typeof config>;
type Fournisseur = 'google' | 'microsoft';
const connexionDispo = (cfg: Cfg, f: Fournisseur) => Boolean(cfg[f].id && cfg[f].secret);

// ── Dates à Zurich ────────────────────────────────────────────────
function zurichToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date());
}

function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

function estBissextile(annee: number) {
  return (annee % 4 === 0 && annee % 100 !== 0) || annee % 400 === 0;
}

// Anniversaire « aujourd'hui » : un client né un 29 février est fêté le 28
// les années non bissextiles, plutôt que jamais.
function fetéAujourdhui(naissance: string, aujourdhui: string): boolean {
  const [annee, mois, jour] = aujourdhui.split('-').map(Number);
  const [, mN, jN] = naissance.split('-').map(Number);
  if (mN === 2 && jN === 29 && !estBissextile(annee)) return mois === 2 && jour === 28;
  return mois === mN && jour === jN;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];
function dateLongue(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MOIS[m - 1]} ${y}`;
}

// ── Base64 et chiffrement ─────────────────────────────────────────
const utf8 = (t: string) => new TextEncoder().encode(t);

function versB64(octets: Uint8Array) {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}
function depuisB64(b: string) {
  const s = atob(b);
  const o = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
  return o;
}
const versB64Url = (o: Uint8Array) => versB64(o).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const aleatoire = (n: number) => versB64Url(crypto.getRandomValues(new Uint8Array(n)));

let cleChiffrement: CryptoKey | null = null;
async function cle() {
  if (cleChiffrement) return cleChiffrement;
  const base = await crypto.subtle.importKey('raw', utf8(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''), 'HKDF', false, ['deriveKey']);
  cleChiffrement = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8('spa-boites-mail'), info: utf8('v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  return cleChiffrement;
}
async function chiffrer(texte: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const code = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cle(), utf8(texte)));
  return `${versB64(iv)}.${versB64(code)}`;
}
async function dechiffrer(valeur: string) {
  const [iv, code] = valeur.split('.');
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisB64(iv) }, await cle(), depuisB64(code));
  return new TextDecoder().decode(clair);
}

// ── Codes de bon : sans caractères ambigus (0/O, 1/I/L) ───────────
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function codeBon(nomEtab: string) {
  const prefixe = (nomEtab || 'SPA').normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'SPA';
  const octets = crypto.getRandomValues(new Uint8Array(8));
  const c = Array.from(octets, (o) => ALPHABET[o % ALPHABET.length]).join('');
  return `${prefixe}-${c.slice(0, 4)}-${c.slice(4)}`;
}

// ── Gabarit HTML ─────────────────────────────────────────────────
function esc(s: unknown) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function personnaliser(texte: string, client: { prenom?: string | null; nom?: string | null }) {
  const prenom = (client.prenom || '').trim() || (client.nom || '').trim();
  return String(texte || '')
    .replace(/\{prenom\}/gi, prenom)
    .replace(/\{nom\}/gi, (client.nom || '').trim());
}

function paragraphes(texte: string) {
  return String(texte || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#2b2b2b;">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

type Etab = { id: string; nom: string; adresse?: string | null; tel?: string | null; email?: string | null };
type Params = {
  anniversaire_actif: boolean; bon_valeur: string; bon_validite_jours: number;
  anniversaire_sujet: string | null; anniversaire_message: string | null;
  nom_expediteur: string | null; email_reponse: string | null; signature: string | null;
};
type Client = {
  id: string; prenom: string | null; nom: string | null; email: string | null;
  date_naissance: string | null; consentement_marketing: boolean; desinscription_token: string; archive: boolean;
};
type Bon = { code: string; valeur: string; valable_jusqu: string | null; message?: string | null };

const PARAMS_DEFAUT: Params = {
  anniversaire_actif: false,
  bon_valeur: '20 % sur le soin de votre choix',
  bon_validite_jours: 60,
  anniversaire_sujet: null,
  anniversaire_message: null,
  nom_expediteur: null,
  email_reponse: null,
  signature: null,
};

const SUJET_ANNIV = 'Joyeux anniversaire {prenom} : un cadeau vous attend';
const MESSAGE_ANNIV = 'Joyeux anniversaire, {prenom} !\n\nToute l’équipe vous offre ce bon cadeau. Présentez-le ou donnez-nous son code à la réservation.\n\nÀ très bientôt !';

function lienDesinscription(appUrl: string, token: string) {
  return `${appUrl}/api/spa-desinscription?t=${encodeURIComponent(token)}`;
}

type Recap = [string, string][];

// Encadré « Récapitulatif » (réservations) : libellé à gauche, valeur à droite.
function carteRecap(recap?: Recap | null) {
  if (!recap?.length) return '';
  const lignes = recap.map(([l, v]) => `
        <tr>
          <td style="padding:6px 12px 6px 0;font-size:13px;color:#8a8a8a;vertical-align:top;white-space:nowrap;">${esc(l)}</td>
          <td style="padding:6px 0;font-size:14px;color:#2b2b2b;vertical-align:top;">${esc(v).replace(/\n/g, '<br>')}</td>
        </tr>`).join('');
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;border-collapse:separate;">
      <tr><td style="border:1px solid #e6dccd;border-radius:14px;background:#fbf7f1;padding:18px 22px;">
        <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9a8466;margin-bottom:8px;">Récapitulatif</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lignes}
        </table>
      </td></tr>
    </table>`;
}

const texteRecap = (recap?: Recap | null) => (recap?.length
  ? `\n\nRécapitulatif\n${recap.map(([l, v]) => `${l} : ${v}`).join('\n')}`
  : '');

function gabarit(opts: {
  etab: Etab; params: Params; titre: string; corps: string; bon?: Bon | null; lienDesinscr?: string | null;
  recap?: Recap | null;
}) {
  const { etab, params, titre, corps, bon, lienDesinscr, recap } = opts;
  const signature = (params.signature || '').trim() || `L’équipe ${etab.nom}`;
  const coordonnees = [etab.adresse, etab.tel, params.email_reponse || etab.email].filter(Boolean).map(esc).join('<br>');
  const carteBon = bon ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;border-collapse:separate;">
      <tr><td style="border:1px solid #d9cbb6;border-radius:14px;background:#fbf7f1;padding:26px 22px;text-align:center;">
        <div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9a8466;margin-bottom:10px;">Bon cadeau</div>
        <div style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.35;color:#2b2b2b;margin-bottom:16px;">${esc(bon.valeur)}</div>
        ${bon.message ? `<div style="font-size:14px;line-height:1.55;color:#5a5a5a;margin-bottom:16px;">${esc(bon.message)}</div>` : ''}
        <div style="display:inline-block;padding:10px 18px;border:1px dashed #9a8466;border-radius:8px;font-family:'Courier New',monospace;font-size:18px;letter-spacing:2px;color:#2b2b2b;">${esc(bon.code)}</div>
        ${bon.valable_jusqu ? `<div style="font-size:12px;color:#8a8a8a;margin-top:12px;">Valable jusqu'au ${esc(dateLongue(bon.valable_jusqu))}</div>` : ''}
      </td></tr>
    </table>` : '';
  const pied = lienDesinscr
    ? `Vous recevez cet e-mail car vous avez accepté de recevoir nos nouvelles. <a href="${esc(lienDesinscr)}" style="color:#8a8a8a;">Se désinscrire</a>`
    : '';
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title></head>
<body style="margin:0;padding:0;background:#f3efe9;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3efe9;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
        <tr><td style="padding:30px 32px 8px;text-align:center;">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:1px;color:#2b2b2b;">${esc(etab.nom)}</div>
          <div style="width:40px;height:1px;background:#d9cbb6;margin:16px auto 0;"></div>
        </td></tr>
        <tr><td style="padding:24px 32px 8px;font-family:Helvetica,Arial,sans-serif;">
          ${paragraphes(corps)}
          ${carteRecap(recap)}
          ${carteBon}
          <p style="margin:0 0 4px;font-size:15px;line-height:1.6;color:#2b2b2b;">${esc(signature).replace(/\n/g, '<br>')}</p>
        </td></tr>
        <tr><td style="padding:22px 32px 28px;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#8a8a8a;text-align:center;border-top:1px solid #f0ebe3;">
          ${coordonnees ? `<div>${coordonnees}</div>` : ''}
          ${pied ? `<div style="margin-top:8px;">${pied}</div>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function texteBrut(corps: string, bon?: Bon | null, lien?: string | null) {
  const lignes = [corps.trim()];
  if (bon) {
    lignes.push('', `BON CADEAU : ${bon.valeur}`, `Code : ${bon.code}`);
    if (bon.valable_jusqu) lignes.push(`Valable jusqu’au ${dateLongue(bon.valable_jusqu)}`);
  }
  if (lien) lignes.push('', `Se désinscrire : ${lien}`);
  return lignes.join('\n');
}

function enTetesDesinscription(lien: string | null) {
  if (!lien) return undefined;
  return { 'List-Unsubscribe': `<${lien}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

// ── Canal 2 : Resend ──────────────────────────────────────────────
type Mail = {
  to: string; subject: string; html: string; text: string;
  from: string; reply_to?: string; headers?: Record<string, string>;
};

function expediteur(etab: Etab, params: Params, from: string) {
  const nom = ((params.nom_expediteur || '').trim() || etab.nom).replace(/["<>]/g, '');
  return `${nom} <${from}>`;
}

async function envoyerUn(cle: string, mail: Mail): Promise<{ id?: string; erreur?: string }> {
  try {
    const r = await fetch(`${RESEND_URL}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(mail),
    });
    const corps = await r.json().catch(() => ({}));
    if (!r.ok) return { erreur: String(corps?.message || corps?.error || `HTTP ${r.status}`).slice(0, 300) };
    return { id: corps?.id };
  } catch (e) {
    return { erreur: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}

// Lot de 100 au plus. Resend renvoie les ids dans l'ordre ; en cas d'échec du
// lot entier, chaque e-mail du lot est marqué en échec.
async function envoyerLot(cle: string, mails: Mail[]): Promise<{ id?: string; erreur?: string }[]> {
  try {
    const r = await fetch(`${RESEND_URL}/emails/batch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cle}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(mails),
    });
    const corps = await r.json().catch(() => ({}));
    if (!r.ok) {
      const erreur = String(corps?.message || corps?.error || `HTTP ${r.status}`).slice(0, 300);
      return mails.map(() => ({ erreur }));
    }
    const ids: { id?: string }[] = Array.isArray(corps?.data) ? corps.data : [];
    return mails.map((_, i) => ({ id: ids[i]?.id }));
  } catch (e) {
    const erreur = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    return mails.map(() => ({ erreur }));
  }
}

// ── Canal 1 : la boîte mail du spa (Gmail, Outlook ou SMTP) ───────
// Boîte SMTP (Infomaniak...) : jeton_chiffre porte le mot de passe chiffré,
// smtp_hote le serveur d'envoi, et l'adresse sert d'identifiant.
type Boite = {
  etablissement_id: string; fournisseur: Fournisseur | 'smtp'; adresse: string; nom: string | null;
  jeton_chiffre: string; acces_chiffre: string | null; acces_expire_at: string | null;
  statut: 'actif' | 'erreur'; derniere_erreur: string | null; connecte_at: string;
  smtp_hote: string | null;
};

const SCOPES_GOOGLE = 'openid email https://www.googleapis.com/auth/gmail.send';
const SCOPES_MICROSOFT = 'offline_access openid email User.Read Mail.Send';
const JETON_URL: Record<Fournisseur, string> = {
  google: 'https://oauth2.googleapis.com/token',
  microsoft: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
};

async function lireBoite(sb: Admin, etabId: string): Promise<Boite | null> {
  const { data } = await sb.from('spa_boites_mail').select('*').eq('etablissement_id', etabId).maybeSingle();
  return (data as Boite) || null;
}

// ── Canal 0 : Brevo relié par la maison (Réglages, Connexions) ─────
// La clé vient du coffre de la base et ne quitte pas la fonction.
type Brevo = {
  secret: string; expediteurEmail: string | null; expediteurNom: string | null;
  smsExpediteur: string | null; statut: string;
};

async function lireBrevo(sb: Admin, etabId: string): Promise<Brevo | null> {
  const { data, error } = await sb.rpc('connexion_brevo_pour_envoi', { p_etablissement_id: etabId });
  if (error || !data?.secret) return null;
  const c = data.connexion || {};
  return {
    secret: data.secret, expediteurEmail: c.expediteur_email || null, expediteurNom: c.expediteur_nom || null,
    smsExpediteur: c.sms_expediteur || null, statut: c.statut || 'actif',
  };
}

const brevoEmailPret = (b: Brevo | null | undefined): b is Brevo => Boolean(b?.expediteurEmail);

// Un envoi réussi n'écrit rien, sauf pour effacer une erreur notée avant.
async function noterBrevo(sb: Admin, etabId: string, brevo: Brevo, ok: boolean, erreur?: string) {
  if (ok && brevo.statut === 'actif') return;
  brevo.statut = ok ? 'actif' : 'erreur';
  await sb.rpc('connexion_brevo_noter', { p_etablissement_id: etabId, p_ok: ok, p_erreur: erreur ?? null });
}

function refusBrevo(etabId: string, quoi: string, e: unknown) {
  if (e instanceof ErreurBrevo) {
    console.warn('[spa-mailer] brevo_refus', JSON.stringify({ etabId, quoi, statut: e.statut, code: e.code, motif: e.motif }));
    return e.message;
  }
  console.warn('[spa-mailer] brevo_erreur', JSON.stringify({ etabId, quoi, erreur: (e as Error)?.name || 'Error' }));
  return 'Brevo injoignable.';
}

async function peutEnvoyer(sb: Admin, cfg: Cfg, etabId: string) {
  if (cfg.resend) return true;
  if (brevoEmailPret(await lireBrevo(sb, etabId))) return true;
  const b = await lireBoite(sb, etabId);
  return Boolean(b && b.statut === 'actif');
}

async function marquerBoite(sb: Admin, etabId: string, maj: Record<string, unknown>) {
  await sb.from('spa_boites_mail').update({ ...maj, updated_at: new Date().toISOString() }).eq('etablissement_id', etabId);
}

// Jeton d'accès valable (renouvelé si besoin). Le jeton d'accès est gardé
// chiffré avec son heure d'expiration : une actualité envoyée à 300 clients
// ne renouvelle qu'une fois. Microsoft renvoie un nouveau jeton de
// renouvellement à chaque fois : il remplace l'ancien.
async function jetonAcces(sb: Admin, cfg: Cfg, boite: Boite, forcer = false): Promise<string> {
  if (!forcer && boite.acces_chiffre && boite.acces_expire_at
    && new Date(boite.acces_expire_at).getTime() - 120000 > Date.now()) {
    return dechiffrer(boite.acces_chiffre);
  }
  const f = boite.fournisseur as Fournisseur; // jamais 'smtp' : pas de jeton OAuth
  const form = new URLSearchParams({
    client_id: cfg[f].id, client_secret: cfg[f].secret,
    grant_type: 'refresh_token', refresh_token: await dechiffrer(boite.jeton_chiffre),
  });
  if (f === 'microsoft') form.set('scope', SCOPES_MICROSOFT);
  const r = await fetch(JETON_URL[f], { method: 'POST', body: form });
  const c = await r.json().catch(() => ({}));
  if (!r.ok || !c.access_token) {
    const message = c.error === 'invalid_grant'
      ? 'L’accès à votre boîte mail a expiré ou a été retiré. Pour continuer, reconnectez-la.'
      : `Nous n’avons pas pu renouveler la connexion à votre boîte mail (${c.error || r.status}).`;
    await marquerBoite(sb, boite.etablissement_id, { statut: 'erreur', derniere_erreur: message });
    boite.statut = 'erreur';
    throw new Error(message);
  }
  const maj: Record<string, unknown> = {
    acces_chiffre: await chiffrer(c.access_token),
    acces_expire_at: new Date(Date.now() + Number(c.expires_in || 3600) * 1000).toISOString(),
    statut: 'actif', derniere_erreur: null,
  };
  if (c.refresh_token) maj.jeton_chiffre = await chiffrer(c.refresh_token);
  await marquerBoite(sb, boite.etablissement_id, maj);
  Object.assign(boite, maj);
  return c.access_token;
}

// En-tête MIME (RFC 2047) : nom d'expéditeur et objet accentués.
const motEncode = (t: string) => `=?UTF-8?B?${versB64(utf8(t))}?=`;
const b64Lignes = (t: string) => versB64(utf8(t)).replace(/.{76}/g, '$&\r\n');

type Mime = { de: string; a: string; repondreA?: string; objet: string; html: string; texte: string; entetes?: Record<string, string> };

// Message brut. Date et Message-ID sont posés ici : Gmail et Outlook les
// ajoutent eux-mêmes, un serveur SMTP pas toujours.
function mimeBrut(m: Mime) {
  const frontiere = `spa-${crypto.randomUUID()}`;
  const domaine = (m.de.match(/@([^>\s]+)>?\s*$/)?.[1] || 'samperconsulting-app.com').toLowerCase();
  const lignes = [
    `Date: ${new Date().toUTCString().replace(/GMT$/, '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domaine}>`,
    `From: ${m.de}`,
    `To: ${m.a}`,
    ...(m.repondreA ? [`Reply-To: ${m.repondreA}`] : []),
    `Subject: ${motEncode(m.objet)}`,
    'MIME-Version: 1.0',
    ...Object.entries(m.entetes || {}).map(([k, v]) => `${k}: ${v}`),
    `Content-Type: multipart/alternative; boundary="${frontiere}"`,
    '',
    `--${frontiere}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64Lignes(m.texte),
    `--${frontiere}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64Lignes(m.html),
    `--${frontiere}--`,
    '',
  ];
  return lignes.join('\r\n');
}

const messageMime = (m: Mime) => versB64Url(utf8(mimeBrut(m)));

const compteSmtp = async (boite: Boite) => ({
  hote: boite.smtp_hote || HOTE_INFOMANIAK, utilisateur: boite.adresse, motDePasse: await dechiffrer(boite.jeton_chiffre),
});

async function envoyerViaSmtp(sb: Admin, boite: Boite, e: Envoi, nomExpediteur: string, repondreA?: string) {
  try {
    const message = mimeBrut({
      de: `${motEncode(nomExpediteur)} <${boite.adresse}>`, a: e.to, repondreA,
      objet: e.subject, html: e.html, texte: e.text, entetes: e.headers,
    });
    await smtp(await compteSmtp(boite), { de: boite.adresse, a: e.to, message });
    return { id: undefined, erreur: undefined };
  } catch (err) {
    const message = messageSmtp(err);
    console.warn('[spa-mailer] envoi SMTP', err instanceof Error ? err.message : err);
    // Mot de passe changé depuis : la boîte passe en erreur, l'écran demande
    // de le saisir à nouveau.
    if (err instanceof ErreurSmtp && err.authentification) {
      await marquerBoite(sb, boite.etablissement_id, { statut: 'erreur', derniere_erreur: message });
      boite.statut = 'erreur';
    }
    return { erreur: message.slice(0, 300) };
  }
}

type Envoi = { to: string; subject: string; html: string; text: string; headers?: Record<string, string> };

async function envoyerViaBoite(sb: Admin, cfg: Cfg, boite: Boite, e: Envoi, nomExpediteur: string, repondreA?: string) {
  if (boite.fournisseur === 'smtp') return envoyerViaSmtp(sb, boite, e, nomExpediteur, repondreA);
  const tenter = async (jeton: string) => {
    if (boite.fournisseur === 'google') {
      const raw = messageMime({
        de: `${motEncode(nomExpediteur)} <${boite.adresse}>`, a: e.to, repondreA,
        objet: e.subject, html: e.html, texte: e.text, entetes: e.headers,
      });
      const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
      });
      const c = await r.json().catch(() => ({}));
      return { statut: r.status, id: c?.id as string | undefined, erreur: r.ok ? undefined : `Gmail : ${c?.error?.message || r.status}` };
    }
    // Microsoft Graph n'accepte que des en-têtes personnalisés « X- » : le lien
    // de désinscription reste dans le pied de l'e-mail.
    const r = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject: e.subject,
          body: { contentType: 'HTML', content: e.html },
          toRecipients: [{ emailAddress: { address: e.to } }],
          replyTo: repondreA ? [{ emailAddress: { address: repondreA } }] : [],
        },
        saveToSentItems: true,
      }),
    });
    if (r.status === 202 || r.ok) return { statut: r.status, id: undefined, erreur: undefined };
    const c = await r.json().catch(() => ({}));
    return { statut: r.status, id: undefined, erreur: `Outlook : ${c?.error?.message || r.status}` };
  };
  try {
    let res = await tenter(await jetonAcces(sb, cfg, boite));
    // Jeton d'accès retiré entre-temps : on renouvelle une fois et on réessaie.
    if (res.statut === 401) res = await tenter(await jetonAcces(sb, cfg, boite, true));
    return { id: res.id, erreur: res.erreur ? res.erreur.slice(0, 300) : undefined };
  } catch (err) {
    return { erreur: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
  }
}

// ── Point d'envoi unique ──────────────────────────────────────────
// boiteConnue : évite de relire la boîte pour chaque e-mail d'une actualité
// (undefined = à lire, null = aucune).
async function expedier(
  sb: Admin, cfg: Cfg, etab: Etab, params: Params, e: Envoi, boiteConnue?: Boite | null, brevoConnu?: Brevo | null,
): Promise<{ id?: string; erreur?: string; canal: 'brevo' | 'google' | 'microsoft' | 'smtp' | 'resend' | null }> {
  const boite = boiteConnue === undefined ? await lireBoite(sb, etab.id) : boiteConnue;
  const nomExpediteur = ((params.nom_expediteur || '').trim() || etab.nom).replace(/["<>]/g, '');
  const brevo = brevoConnu === undefined ? await lireBrevo(sb, etab.id) : brevoConnu;
  if (brevoEmailPret(brevo)) {
    try {
      const r = await envoyerEmailBrevo(brevo.secret, {
        expediteur: {
          email: brevo.expediteurEmail as string,
          name: nomPropre(params.nom_expediteur) ?? nomPropre(brevo.expediteurNom) ?? nomExpediteur,
        },
        a: [{ email: e.to }],
        repondreA: params.email_reponse || etab.email || null,
        objet: e.subject,
        html: e.html,
        texte: e.text,
        enTetes: e.headers,
        etiquettes: ['spa-mailer'],
      });
      await noterBrevo(sb, etab.id, brevo, true);
      return { id: r.messageId ?? undefined, canal: 'brevo' };
    } catch (err) {
      const message = refusBrevo(etab.id, 'email', err);
      await noterBrevo(sb, etab.id, brevo, false, message);
      if (!(boite && boite.statut === 'actif') && !cfg.resend) return { erreur: message, canal: 'brevo' };
    }
  }
  if (boite && boite.statut === 'actif') {
    const r = await envoyerViaBoite(sb, cfg, boite, e, nomExpediteur, params.email_reponse || undefined);
    if (!r.erreur || !cfg.resend) return { ...r, canal: boite.fournisseur };
    console.warn('[spa-mailer] boîte en échec, repli Resend :', r.erreur);
  }
  if (cfg.resend) {
    const r = await envoyerUn(cfg.cle, {
      from: expediteur(etab, params, cfg.from),
      to: e.to,
      reply_to: params.email_reponse || etab.email || undefined,
      subject: e.subject,
      html: e.html,
      text: e.text,
      headers: e.headers,
    });
    return { ...r, canal: 'resend' };
  }
  return { erreur: 'Pour envoyer vos messages, connectez une boîte mail ou configurez un service d’envoi.', canal: null };
}

// ── Lecture établissement + paramètres ────────────────────────────
async function lireEtab(sb: Admin, etabId: string): Promise<{ etab: Etab; params: Params } | null> {
  const [{ data: etab }, { data: params }] = await Promise.all([
    sb.from('etablissements').select('id, nom, adresse, tel, email').eq('id', etabId).maybeSingle(),
    sb.from('spa_parametres').select('*').eq('etablissement_id', etabId).maybeSingle(),
  ]);
  if (!etab) return null;
  return { etab: etab as Etab, params: { ...PARAMS_DEFAUT, ...(params || {}) } as Params };
}

// ── Authentification de l'équipe ──────────────────────────────────
type Appelant = { uid: string; email: string | null; role: string; etabIds: string[] };

async function appelant(req: Request, sb: Admin): Promise<Appelant | null> {
  const auth = req.headers.get('authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error } = await sb.auth.getUser(jwt);
  if (error || !data?.user) return null;
  const { data: profil } = await sb.from('profiles')
    .select('role, etablissement_ids, actif, email').eq('id', data.user.id).maybeSingle();
  if (!profil || profil.actif === false) return null;
  const ouverts = await etablissementsOuverts(sb, profil);
  if (ouverts.error) return null;
  return {
    uid: data.user.id,
    email: profil.email || data.user.email || null,
    role: profil.role || '',
    etabIds: ouverts.ids,
  };
}

function autorise(a: Appelant | null, etabId: string, roles: string[]) {
  return Boolean(a && etabId && a.etabIds.includes(etabId) && roles.includes(a.role));
}

// ── Connexion de la boîte (OAuth, code + PKCE) ────────────────────
async function debutConnexion(sb: Admin, cfg: Cfg, etabId: string, f: Fournisseur, userId: string) {
  const etat = aleatoire(32);
  const verificateur = aleatoire(48);
  const defi = versB64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(verificateur))));
  await sb.from('spa_oauth_etats').delete().lt('expire_at', new Date().toISOString());
  const { error } = await sb.from('spa_oauth_etats').insert({
    etat, etablissement_id: etabId, fournisseur: f, verificateur, user_id: userId,
  });
  if (error) throw error;
  const commun = {
    client_id: cfg[f].id, redirect_uri: cfg.redirection, response_type: 'code',
    state: etat, code_challenge: defi, code_challenge_method: 'S256',
  };
  if (f === 'google') {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      ...commun, scope: SCOPES_GOOGLE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true',
    })}`;
  }
  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${new URLSearchParams({
    ...commun, scope: SCOPES_MICROSOFT, response_mode: 'query', prompt: 'select_account',
  })}`;
}

async function finConnexion(sb: Admin, cfg: Cfg, etat: string, code: string, erreurFournisseur: string) {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(etat)) return { erreur: 'Ce lien de connexion n’est plus valable. Vous pouvez recommencer depuis l’application.' };
  // Usage unique : la ligne est supprimée en même temps qu'elle est lue.
  const { data: e } = await sb.from('spa_oauth_etats').delete().eq('etat', etat).select().maybeSingle();
  if (!e || new Date(e.expire_at).getTime() < Date.now()) return { erreur: 'Votre lien de connexion a expiré. Vous pouvez en demander un nouveau depuis l’application.' };
  if (erreurFournisseur || !code) return { erreur: 'La connexion a été annulée. Aucune boîte mail n’a été reliée à votre compte.' };
  const f = e.fournisseur as Fournisseur;
  if (!connexionDispo(cfg, f)) return { erreur: 'La connexion n’est pas encore activée.' };

  const form = new URLSearchParams({
    code, client_id: cfg[f].id, client_secret: cfg[f].secret, redirect_uri: cfg.redirection,
    grant_type: 'authorization_code', code_verifier: e.verificateur,
  });
  if (f === 'microsoft') form.set('scope', SCOPES_MICROSOFT);
  const r = await fetch(JETON_URL[f], { method: 'POST', body: form });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) {
    console.error('[spa-mailer] échange du code', f, t?.error, t?.error_description);
    return { erreur: 'La connexion a été refusée. Vérifiez que vous avez accepté les autorisations, puis réessayez.' };
  }
  if (!t.refresh_token) return { erreur: 'Votre messagerie n’a pas autorisé l’accès permanent. Essayez de connecter à nouveau votre boîte mail.' };
  if (f === 'google' && !String(t.scope || '').includes('gmail.send')) {
    return { erreur: 'Recommencez la connexion et cochez « Envoyer des e-mails en votre nom ».' };
  }

  let adresse = '';
  let nom: string | null = null;
  if (f === 'google') {
    const u = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${t.access_token}` } });
    const c = await u.json().catch(() => ({}));
    adresse = c.email || '';
    nom = c.name || null;
  } else {
    const u = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName', { headers: { Authorization: `Bearer ${t.access_token}` } });
    const c = await u.json().catch(() => ({}));
    adresse = c.mail || c.userPrincipalName || '';
    nom = c.displayName || null;
  }
  if (!adresse) return { erreur: 'Nous n’avons pas pu lire votre adresse e-mail. Vous pouvez réessayer.' };

  // Une boîte Google remplacée par une AUTRE adresse : on révoque l'ancien
  // accès. Pas pour la même adresse : chez Google, révoquer l'ancien jeton
  // retirerait aussi celui qu'on vient d'obtenir (même autorisation).
  const ancienne = await lireBoite(sb, e.etablissement_id);
  if (ancienne && ancienne.fournisseur === 'google' && ancienne.adresse !== adresse.toLowerCase()) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: await dechiffrer(ancienne.jeton_chiffre) }) });
    } catch { /* révocation au mieux */ }
  }

  const maintenant = new Date().toISOString();
  const { error } = await sb.from('spa_boites_mail').upsert({
    etablissement_id: e.etablissement_id,
    fournisseur: f,
    adresse: adresse.toLowerCase(),
    nom,
    jeton_chiffre: await chiffrer(t.refresh_token),
    acces_chiffre: await chiffrer(t.access_token),
    acces_expire_at: new Date(Date.now() + Number(t.expires_in || 3600) * 1000).toISOString(),
    statut: 'actif',
    derniere_erreur: null,
    connecte_par: e.user_id,
    connecte_at: maintenant,
    updated_at: maintenant,
  }, { onConflict: 'etablissement_id' });
  if (error) {
    console.error('[spa-mailer] enregistrement de la boîte', error);
    return { erreur: 'Nous n’avons pas pu enregistrer la connexion. Réessayez dans un instant.' };
  }
  return { ok: true, adresse: adresse.toLowerCase(), fournisseur: f };
}

// ── Émission d'un bon ─────────────────────────────────────────────
async function creerBon(sb: Admin, etab: Etab, clientId: string, champs: {
  motif: 'anniversaire' | 'cadeau'; valeur: string; message?: string | null; validiteJours: number; createdBy?: string | null;
}) {
  for (let essai = 0; essai < 4; essai++) {
    const { data, error } = await sb.from('spa_bons').insert({
      etablissement_id: etab.id,
      client_id: clientId,
      code: codeBon(etab.nom),
      motif: champs.motif,
      valeur: champs.valeur,
      message: champs.message || null,
      valable_jusqu: addDaysIso(zurichToday(), champs.validiteJours),
      created_by: champs.createdBy || null,
    }).select().single();
    if (!error) return data;
    if (error.code !== '23505') throw error; // collision de code : on retire
  }
  throw new Error('Nous n’avons pas pu créer de code unique pour ce bon. Réessayez dans un instant.');
}

// ── Anniversaires d'un établissement ──────────────────────────────
async function anniversairesEtab(sb: Admin, cfg: Cfg, etabId: string, forcer = false) {
  const lu = await lireEtab(sb, etabId);
  if (!lu) return { etabId, erreur: 'Nous n’avons pas retrouvé cet établissement.' };
  const { etab, params } = lu;
  if (!params.anniversaire_actif && !forcer) return { etabId, ignore: 'envoi désactivé' };
  if (!(await peutEnvoyer(sb, cfg, etabId))) return { etabId, ignore: 'Vous n’avez pas encore choisi de canal d’envoi.' };

  const aujourdhui = zurichToday();
  const annee = Number(aujourdhui.slice(0, 4));
  const { data: clients, error } = await sb.from('spa_clients')
    .select('id, prenom, nom, email, date_naissance, consentement_marketing, desinscription_token, archive')
    .eq('etablissement_id', etabId)
    .eq('consentement_marketing', true)
    .eq('archive', false)
    .not('email', 'is', null)
    .not('date_naissance', 'is', null);
  if (error) return { etabId, erreur: error.message };

  const fetes = (clients as Client[]).filter((c) => c.date_naissance && fetéAujourdhui(c.date_naissance, aujourdhui));
  let envoyes = 0; let echecs = 0; let dejaFaits = 0;

  for (const c of fetes) {
    // Réservation de la place : l'index unique partiel empêche un second
    // e-mail la même année, même si deux passages du cron se chevauchent.
    const { data: envoi, error: errClaim } = await sb.from('spa_envois').insert({
      etablissement_id: etabId, client_id: c.id, type: 'anniversaire', email: c.email, annee, statut: 'en_cours',
    }).select('id').single();
    if (errClaim) { dejaFaits++; continue; }

    try {
      const bon = await creerBon(sb, etab, c.id, {
        motif: 'anniversaire', valeur: params.bon_valeur, validiteJours: params.bon_validite_jours,
      });
      const lien = lienDesinscription(cfg.appUrl, c.desinscription_token);
      const sujet = personnaliser(params.anniversaire_sujet || SUJET_ANNIV, c);
      const corps = personnaliser(params.anniversaire_message || MESSAGE_ANNIV, c);
      const res = await expedier(sb, cfg, etab, params, {
        to: c.email!,
        subject: sujet,
        html: gabarit({ etab, params, titre: sujet, corps, bon, lienDesinscr: lien }),
        text: texteBrut(corps, bon, lien),
        headers: enTetesDesinscription(lien),
      });
      if (res.erreur) {
        // Le bon n'a pas été reçu : on le retire pour que le rattrapage en
        // émette un propre, et la place se libère (statut 'echec').
        await sb.from('spa_bons').delete().eq('id', bon.id);
        await sb.from('spa_envois').update({ statut: 'echec', erreur: res.erreur }).eq('id', envoi.id);
        echecs++;
      } else {
        await sb.from('spa_bons').update({ envoye_at: new Date().toISOString() }).eq('id', bon.id);
        await sb.from('spa_envois').update({ statut: 'envoye', provider_id: res.id || null, bon_id: bon.id }).eq('id', envoi.id);
        envoyes++;
      }
    } catch (e) {
      await sb.from('spa_envois').update({ statut: 'echec', erreur: (e instanceof Error ? e.message : String(e)).slice(0, 300) }).eq('id', envoi.id);
      echecs++;
    }
  }
  return { etabId, fetes: fetes.length, envoyes, echecs, dejaFaits };
}

// ── Réservation en ligne ──────────────────────────────────────────
const SLUG_OK = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const DATE_OK = /^\d{4}-\d{2}-\d{2}$/;
const HEURE_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

type ParamsEnLigne = {
  etablissement_id: string; slug: string; horaires: Record<string, { de: string; a: string }[]>;
  praticiens_en_ligne: string[]; delai_min_heures: number; horizon_jours: number; pas_minutes: number;
  message_en_ligne: string | null;
};

const enMinutes = (hhmm: string) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const enHeure = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const normaliser = (t: unknown) => String(t ?? '').trim().toLowerCase();

function isoJour(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7; // 1 = lundi … 7 = dimanche
}
function ecartJours(de: string, a: string) {
  const [y1, m1, d1] = de.split('-').map(Number);
  const [y2, m2, d2] = a.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
function zurichMinutes() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  return Number(p.find((x) => x.type === 'hour')?.value || 0) * 60 + Number(p.find((x) => x.type === 'minute')?.value || 0);
}
function jourLong(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const j = JOURS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${j} ${d === 1 ? '1er' : d} ${MOIS[m - 1]}`;
}

async function lireEnLigne(sb: Admin, slug: string) {
  if (!SLUG_OK.test(slug)) return null;
  const { data: p } = await sb.from('spa_parametres')
    .select('etablissement_id, slug, horaires, praticiens_en_ligne, delai_min_heures, horizon_jours, pas_minutes, message_en_ligne, en_ligne_actif, email_reponse, nom_expediteur, signature')
    .eq('slug', slug).eq('en_ligne_actif', true).maybeSingle();
  if (!p || !(p.praticiens_en_ligne || []).length) return null;
  const lu = await lireEtab(sb, p.etablissement_id);
  if (!lu) return null;
  return { enLigne: p as unknown as ParamsEnLigne, etab: lu.etab, params: lu.params };
}

// Heures de début libres pour un soin un jour donné : dans une plage
// d'ouverture, au-delà du délai minimal, avec au moins un praticien en ligne
// libre sur toute la durée. Une réservation sans praticien occupe une place.
async function creneauxLibres(sb: Admin, p: ParamsEnLigne, dureeMin: number, date: string): Promise<string[]> {
  const aujourdhui = zurichToday();
  const ecart = ecartJours(aujourdhui, date);
  if (ecart < 0 || ecart > p.horizon_jours) return [];
  const plages = (p.horaires || {})[String(isoJour(date))] || [];
  if (!plages.length) return [];

  const { data: rdv } = await sb.from('spa_reservations')
    .select('heure_debut, duree_min, praticien, statut')
    .eq('etablissement_id', p.etablissement_id)
    .eq('date_rdv', date)
    .not('statut', 'in', '("annulee","absent")');
  const occupes = (rdv || []).map((r) => ({
    debut: enMinutes(String(r.heure_debut).slice(0, 5)), fin: enMinutes(String(r.heure_debut).slice(0, 5)) + Number(r.duree_min || 0),
    praticien: normaliser(r.praticien),
  }));
  const equipe = (p.praticiens_en_ligne || []).map(normaliser).filter(Boolean);
  const plancher = zurichMinutes() + (p.delai_min_heures || 0) * 60 - ecart * 1440;
  const pas = p.pas_minutes || 30;
  const libres: string[] = [];

  for (const plage of plages) {
    const de = enMinutes(plage.de);
    const a = enMinutes(plage.a);
    for (let t = de; t + dureeMin <= a; t += pas) {
      if (t < plancher) continue;
      const chevauche = occupes.filter((o) => o.debut < t + dureeMin && o.fin > t);
      const pris = equipe.filter((x) => chevauche.some((o) => o.praticien === x)).length;
      const sansPraticien = chevauche.filter((o) => !o.praticien).length;
      if (equipe.length - pris - sansPraticien > 0) libres.push(enHeure(t));
    }
  }
  return [...new Set(libres)].sort();
}

async function hacher(texte: string) {
  const empreinte = await crypto.subtle.digest('SHA-256', utf8(texte));
  return Array.from(new Uint8Array(empreinte), (o) => o.toString(16).padStart(2, '0')).join('');
}

// ── Garde des demandes reçues du site (spa et tables) ─────────────
// Les plafonds sont comptés et la demande inscrite au journal
// spa_demandes_en_ligne d'un seul geste, en base, sous verrou par maison
// (demande_en_ligne_inscrire) : deux demandes simultanées ne passent pas
// toutes deux sous un plafond. L'issue est ensuite posée sur la ligne
// (demande_en_ligne_conclure) : reservee, refusee (refus métier) ou echec
// (erreur du serveur). Une demande en échec ne compte pas dans les plafonds :
// une panne ne bloque pas le visiteur qui réessaie. Deux bornes larges
// comptent tout, échecs compris (ipHeureTotal, maisonJourTotal) : pendant une
// panne, le journal ne se remplit pas sans fin. Une demande restée sans issue
// compte, et la veille du matin la signale (alerts-evaluator, règle
// demandes_en_ligne).
const PLAFONDS_DEMANDES = { ipHeure: 5, emailJour: 3, maisonHeure: 30, maisonJour: 100, ipHeureTotal: 20, maisonJourTotal: 300 };

// Adresse du visiteur : celle que la passerelle pose dans cf-connecting-ip,
// comme pour la commande QR et l'appel serveur (x-forwarded-for n'est pas
// lu). Sans elle, pas de plafond par adresse : ceux par e-mail et par maison
// restent.
function ipVisiteur(req: Request): string | null {
  const ip = (req.headers.get('cf-connecting-ip') || '').trim();
  return ip && ip.length <= 64 ? ip : null;
}

type InscriptionDemande = { etat: 'ok'; id: number } | { etat: 'plafond' } | { etat: 'erreur' };
type IssueDemande = 'reservee' | 'refusee' | 'echec';

// 'ok' : demande admise et inscrite au journal, avec le numéro de sa ligne.
// 'plafond' : un plafond est atteint. 'erreur' : base muette ou en erreur, la
// demande est refusée.
async function inscrireDemande(sb: Admin, req: Request, etabId: string, nature: 'spa' | 'table', email: string): Promise<InscriptionDemande> {
  const ip = ipVisiteur(req);
  const ipHash = ip ? await hacher(`${ip}:${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.slice(-16) || 'spa'}`) : null;
  const { data, error } = await sb.rpc('demande_en_ligne_inscrire', {
    p_etablissement_id: etabId,
    p_nature: nature,
    p_ip_hash: ipHash,
    p_email: email,
    p_plafond_ip_heure: PLAFONDS_DEMANDES.ipHeure,
    p_plafond_email_jour: PLAFONDS_DEMANDES.emailJour,
    p_plafond_maison_heure: PLAFONDS_DEMANDES.maisonHeure,
    p_plafond_maison_jour: PLAFONDS_DEMANDES.maisonJour,
    p_plafond_ip_heure_total: PLAFONDS_DEMANDES.ipHeureTotal,
    p_plafond_maison_jour_total: PLAFONDS_DEMANDES.maisonJourTotal,
  });
  if (error) {
    console.error('[spa-mailer] demande_en_ligne_inscrire', error);
    return { etat: 'erreur' };
  }
  const reponse = data?.reponse;
  const id = Number(data?.id);
  if (reponse === 'ok' && Number.isSafeInteger(id) && id > 0) return { etat: 'ok', id };
  if (reponse === 'ip' || reponse === 'email' || reponse === 'maison') {
    console.warn('[spa-mailer] demande_retenue', JSON.stringify({ etabId, raison: reponse }));
    return { etat: 'plafond' };
  }
  console.error('[spa-mailer] demande_en_ligne_inscrire, réponse inattendue', data);
  return { etat: 'erreur' };
}

// Pose l'issue sur la ligne du journal. Ne lève jamais : une issue qui n'a pas
// pu être posée laisse la ligne sans issue, comptée par les plafonds et
// signalée par la veille.
async function conclureDemande(sb: Admin, id: number, issue: IssueDemande): Promise<void> {
  try {
    const { error } = await sb.rpc('demande_en_ligne_conclure', { p_id: id, p_issue: issue });
    if (error) console.error('[spa-mailer] demande_en_ligne_conclure', error);
  } catch (e) {
    console.error('[spa-mailer] demande_en_ligne_conclure', e);
  }
}

// Appelle la réservation et pose l'issue de la demande, une seule fois :
// refusee sur un refus métier ({ erreur }), reservee sur une réservation
// posée ({ reservation_id }), echec sur une erreur du serveur, une réponse
// inattendue ou une exception levée pendant l'appel (le finally). Rend null
// sur une erreur du serveur ; une exception est relancée après l'issue.
async function reserverAvecIssue<T extends { erreur?: string; reservation_id?: string }>(
  sb: Admin, demandeId: number, nom: string, appel: () => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<T | null> {
  let posee = false;
  const conclure = async (issue: IssueDemande) => {
    if (posee) return;
    posee = true;
    await conclureDemande(sb, demandeId, issue);
  };
  try {
    const { data, error } = await appel();
    if (error || !(data?.erreur || data?.reservation_id)) {
      console.error(`[spa-mailer] ${nom}`, error || data);
      return null;
    }
    await conclure(data.erreur ? 'refusee' : 'reservee');
    return data;
  } finally {
    await conclure('echec');
  }
}

// E-mail transactionnel (pas de lien de désinscription : ce n'est pas de la
// publicité, c'est la réponse à sa demande).
async function mailRdv(sb: Admin, cfg: Cfg, etab: Etab, params: Params, dest: {
  email: string; clientId?: string | null; sujet: string; corps: string;
}) {
  if (!dest.email) return { envoye: false };
  const res = await expedier(sb, cfg, etab, params, {
    to: dest.email,
    subject: dest.sujet,
    html: gabarit({ etab, params, titre: dest.sujet, corps: dest.corps }),
    text: texteBrut(dest.corps),
  });
  if (!res.canal) return { envoye: false, nonConfigure: true };
  await sb.from('spa_envois').insert({
    etablissement_id: etab.id, client_id: dest.clientId || null, type: 'rdv', email: dest.email,
    statut: res.erreur ? 'echec' : 'envoye', erreur: res.erreur || null, provider_id: res.id || null,
  });
  return { envoye: !res.erreur };
}

async function actionPublique(req: Request, sb: Admin, cfg: Cfg, action: string, body: Record<string, unknown>) {
  const lu = await lireEnLigne(sb, String(body.slug || ''));
  if (!lu) return json({ error: 'Ce spa ne prend pas encore de réservations en ligne. Vous pouvez le contacter directement.' }, 404);
  const { enLigne, etab, params } = lu;

  if (action === 'public_infos') {
    const { data: soins } = await sb.from('spa_soins')
      .select('id, nom, categorie, duree_min, prix, description')
      .eq('etablissement_id', etab.id).eq('actif', true).eq('en_ligne', true)
      .order('categorie', { ascending: true, nullsFirst: false }).order('nom', { ascending: true });
    const jours = Object.entries(enLigne.horaires || {}).filter(([, v]) => Array.isArray(v) && v.length).map(([k]) => Number(k));
    return json({
      etablissement: { nom: etab.nom, adresse: etab.adresse || null, tel: etab.tel || null },
      message: enLigne.message_en_ligne || null,
      horizonJours: enLigne.horizon_jours,
      joursOuverts: jours,
      aujourdhui: zurichToday(),
      soins: (soins || []).map((s) => ({
        id: s.id, nom: s.nom, categorie: s.categorie || null, dureeMin: s.duree_min,
        prix: s.prix === null ? null : Number(s.prix), description: s.description || null,
      })),
    });
  }

  if (action === 'public_creneaux') {
    const date = String(body.date || '');
    if (!DATE_OK.test(date)) return json({ error: 'Vérifiez la date.' }, 400);
    const { data: soin } = await sb.from('spa_soins').select('duree_min')
      .eq('id', String(body.soinId || '')).eq('etablissement_id', etab.id).eq('actif', true).eq('en_ligne', true).maybeSingle();
    if (!soin) return json({ error: 'Nous n’avons pas retrouvé ce soin.' }, 404);
    return json({ date, creneaux: await creneauxLibres(sb, enLigne, Number(soin.duree_min), date) });
  }

  // ── public_reserver ──
  const prenom = String(body.prenom || '').trim().slice(0, 80);
  const nom = String(body.nom || '').trim().slice(0, 80);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const telephone = String(body.telephone || '').trim().slice(0, 40);
  const message = String(body.message || '').trim().slice(0, 1000);
  const date = String(body.date || '');
  const heure = String(body.heure || '');
  const naissance = String(body.dateNaissance || '');
  const consentement = body.consentement === true;

  // Robots : champ piège rempli ou formulaire envoyé en moins de 3 secondes.
  // La durée est mesurée par la page elle-même (performance.now), pas par
  // comparaison d'horloges : un téléphone mal réglé ne perd pas sa demande.
  // On répond « reçu » sans rien enregistrer, pour ne pas renseigner le robot.
  const dureeSaisie = Number(body.dureeSaisie || 0);
  if (String(body.siteWeb || '') || !(dureeSaisie >= 3000)) {
    return json({ ok: true });
  }
  if (!prenom || !nom) return json({ error: 'Indiquez votre prénom et votre nom.' }, 400);
  if (!EMAIL_OK.test(email)) return json({ error: 'Vérifiez votre adresse e-mail. Elle semble incorrecte.' }, 400);
  if (telephone.replace(/\D/g, '').length < 6) return json({ error: 'À quel numéro pouvons-nous vous joindre ?' }, 400);
  if (!DATE_OK.test(date) || !HEURE_OK.test(heure)) return json({ error: 'Choisissez un jour et une heure.' }, 400);
  if (naissance && !DATE_OK.test(naissance)) return json({ error: 'Vérifiez la date de naissance.' }, 400);

  // Le créneau doit encore être proposé (délai minimal, horaires, horizon).
  const { data: soin } = await sb.from('spa_soins').select('id, nom, duree_min')
    .eq('id', String(body.soinId || '')).eq('etablissement_id', etab.id).eq('actif', true).eq('en_ligne', true).maybeSingle();
  if (!soin) return json({ error: 'Vous ne pouvez plus réserver ce soin en ligne. Contactez le spa directement.' }, 404);
  const libres = await creneauxLibres(sb, enLigne, Number(soin.duree_min), date);
  if (!libres.includes(heure)) return json({ error: 'Quelqu’un vient de réserver ce créneau. Choisissez un autre horaire.', code: 'creneau_pris' }, 409);

  // Plafonds par adresse IP, par e-mail et par maison.
  const inscription = await inscrireDemande(sb, req, etab.id, 'spa', email);
  if (inscription.etat === 'erreur') {
    return json({ error: 'Nous n’avons pas pu enregistrer la demande. Réessayez ou appelez le spa.' }, 500);
  }
  if (inscription.etat !== 'ok') {
    return json({ error: 'Nous avons reçu plusieurs demandes en peu de temps. Pour réserver, appelez directement le spa.' }, 429);
  }

  const r = await reserverAvecIssue(sb, inscription.id, 'spa_reserver_en_ligne', () => sb.rpc('spa_reserver_en_ligne', {
    p_etab: etab.id, p_soin: soin.id, p_date: date, p_heure: heure,
    p_prenom: prenom, p_nom: nom, p_email: email, p_telephone: telephone,
    p_date_naissance: naissance || null, p_consentement: consentement, p_message: message || null,
  }));
  if (!r) {
    return json({ error: 'Nous n’avons pas pu enregistrer la demande. Réessayez ou appelez le spa.' }, 500);
  }
  if (r.erreur) {
    const messages: Record<string, string> = {
      creneau_pris: 'Quelqu’un vient de réserver ce créneau. Choisissez un autre horaire.',
      horaire: 'Choisissez un créneau pendant les heures d’ouverture.',
      soin: 'Vous ne pouvez plus réserver ce soin en ligne. Contactez le spa directement.',
      ferme: 'Ce spa ne prend pas encore de réservations en ligne. Vous pouvez le contacter directement.',
    };
    return json({ error: messages[r.erreur] || 'Ce créneau n’est pas disponible pour le moment. Vous pouvez essayer un autre horaire.', code: r.erreur }, 409);
  }

  const quand = `${jourLong(date)} à ${heure}`;
  // Accusé de réception neutre : l'adresse n'est pas vérifiée et l'e-mail part
  // au nom du spa, il ne reprend donc aucun texte saisi par le visiteur.
  // L'alerte au spa, plus bas, garde tout.
  await mailRdv(sb, cfg, etab, params, {
    email, clientId: r.client_id,
    sujet: `Votre demande de rendez-vous du ${jourLong(date)}`,
    corps: `Bonjour, nous avons reçu votre demande pour « ${soin.nom} » le ${quand}.\n\nVous recevrez notre confirmation par e-mail. Une question ? Répondez à ce message.\n\nÀ bientôt !`,
  });
  // L'alerte au spa part de sa propre boîte vers sa propre adresse (ou de
  // Resend vers l'adresse de réponse) : elle arrive dans la boîte de réception.
  const boite = await lireBoite(sb, etab.id);
  const alerte = params.email_reponse || etab.email || boite?.adresse;
  if (alerte) {
    await mailRdv(sb, cfg, etab, { ...params, signature: 'Réservation en ligne' }, {
      email: alerte,
      sujet: `Nouvelle demande en ligne : ${soin.nom}, ${jourLong(date)} à ${heure}`,
      corps: `${prenom} ${nom} demande « ${soin.nom} » le ${quand}.\n\nTél. ${telephone} · E-mail ${email}${message ? ` · Message ${message}` : ''}.\n\nÀ confirmer dans l’agenda du spa.`,
    });
  }
  return json({ ok: true, soin: soin.nom, date, heure });
}

// ── Réservation d'une table en ligne ──────────────────────────────
type ParamsTable = {
  etablissement_id: string; slug: string; mode: 'demande' | 'auto';
  horaires: Record<string, Record<string, { de?: string; a?: string }>>;
  capacite_service: number; capacite_creneau: number | null; max_couverts: number;
  delai_min_heures: number; horizon_jours: number; pas_minutes: number;
  jours_fermes: string[] | null; message_en_ligne: string | null;
  capacite_demi_heure: number | null; rythme: Record<string, Record<string, number>> | null;
  capacite_jours: Record<string, Record<string, number>> | null;
  services_fermes: Record<string, string[]> | null;
  // Ouvertures exceptionnelles (migration 20261224) : absentes d'une base plus ancienne.
  ouvertures_exceptionnelles?: Record<string, Record<string, { de?: string; a?: string; couverts?: number | null }>> | null;
  // Lot L9 (migration 20261122) : absents d'une base plus ancienne.
  choix_table?: boolean; salles_choix_table?: string[] | null;
};

// Plafond de la demi-heure d'arrivée : réglage propre au service, sinon défaut
// (null = pas de plafond). Même règle que resa_reserver_en_ligne.
const debutDemiHeure = (min: number) => Math.floor(min / 30) * 30;
function plafondDemiHeure(p: ParamsTable, service: string, min: number): number | null {
  const propre = (p.rythme || {})[service]?.[enHeure(debutDemiHeure(min))];
  if (typeof propre === 'number') return propre;
  return p.capacite_demi_heure ?? null;
}

// Les e-mails du restaurant ne reprennent pas les réglages du spa (signature,
// adresse de réponse) : un hôtel peut avoir les deux modules.
const PARAMS_TABLE: Params = { ...PARAMS_DEFAUT };

async function lireTableEnLigne(sb: Admin, slug: string) {
  if (!SLUG_OK.test(slug)) return null;
  const { data: p } = await sb.from('reservation_en_ligne_parametres')
    .select('*').eq('slug', slug).eq('en_ligne_actif', true).maybeSingle();
  if (!p) return null;
  const { data: etab } = await sb.from('etablissements')
    .select('id, nom, adresse, tel, email').eq('id', p.etablissement_id).maybeSingle();
  if (!etab) return null;
  return { p: p as ParamsTable, etab: etab as Etab };
}

// Services ouverts ce jour-là, en minutes : semaine, fermetures et ouvertures
// exceptionnelles (joursEnLigne.js). Même règle que resa_reserver_en_ligne.
const servicesDuJour = (p: ParamsTable, date: string) => servicesOuvertsLe(p, date)
  .map(({ service, de, a }: { service: string; de: string; a: string }) => ({ service, de: enMinutes(de), a: enMinutes(a) }));

// Heures d'arrivée encore ouvertes pour `couverts` personnes, par service :
// fenêtre d'arrivée du jour, au-delà du délai minimal, sous la capacité du
// service ce jour-là (réservations de l'équipe comprises) et, si elle est réglée, sous
// celle de l'heure d'arrivée.
async function creneauxTable(sb: Admin, p: ParamsTable, date: string, couverts: number) {
  const ecart = ecartJours(zurichToday(), date);
  if (ecart < 0 || ecart > p.horizon_jours) return [];
  const services = servicesDuJour(p, date);
  if (!services.length) return [];

  const { data: resas } = await sb.from('reservations')
    .select('service, heure_arrivee, nb_couverts')
    .eq('etablissement_id', p.etablissement_id)
    .eq('date_service', date)
    .not('statut', 'in', '("annule","no_show")');
  const plancher = zurichMinutes() + (p.delai_min_heures || 0) * 60 - ecart * 1440;
  const pas = p.pas_minutes || 15;

  return services.map(({ service, de, a }) => {
    const du = (resas || []).filter((r) => r.service === service);
    const pris = du.reduce((n, r) => n + Number(r.nb_couverts || 0), 0);
    const complet = pris + couverts > plafondLe(p, date, service);
    const creneaux: string[] = [];
    if (!complet) {
      for (let t = de; t <= a; t += pas) {
        if (t < plancher) continue;
        const h = enHeure(t);
        if (p.capacite_creneau) {
          const deja = du.filter((r) => String(r.heure_arrivee).slice(0, 5) === h)
            .reduce((n, r) => n + Number(r.nb_couverts || 0), 0);
          if (deja + couverts > p.capacite_creneau) continue;
        }
        const plafond = plafondDemiHeure(p, service, t);
        if (plafond !== null) {
          const bloc = debutDemiHeure(t);
          const dansLaDemiHeure = du.filter((r) => debutDemiHeure(enMinutes(String(r.heure_arrivee).slice(0, 5))) === bloc)
            .reduce((n, r) => n + Number(r.nb_couverts || 0), 0);
          if (dansLaDemiHeure + couverts > plafond) continue;
        }
        creneaux.push(h);
      }
    }
    return { service, creneaux, complet };
  });
}

// E-mail transactionnel du restaurant (réponse à une réservation, pas de
// publicité : pas de lien de désinscription). Pas de journal spa_envois : il
// appartient au module Spa.
async function mailTable(sb: Admin, cfg: Cfg, etab: Etab, dest: { email: string; sujet: string; corps: string; signature?: string; recap?: Recap }) {
  if (!dest.email) return { envoye: false };
  const params = dest.signature ? { ...PARAMS_TABLE, signature: dest.signature } : PARAMS_TABLE;
  const res = await expedier(sb, cfg, etab, params, {
    to: dest.email,
    subject: dest.sujet,
    html: gabarit({ etab, params, titre: dest.sujet, corps: dest.corps, recap: dest.recap }),
    text: texteBrut(dest.corps + texteRecap(dest.recap)),
  });
  if (!res.canal) return { envoye: false, nonConfigure: true };
  if (res.erreur) console.warn('[spa-mailer] e-mail table', res.erreur);
  return { envoye: !res.erreur };
}

const personnes = (n: number) => `${n} personne${n > 1 ? 's' : ''}`;

const SERVICE_LIBELLE: Record<string, string> = { midi: 'Midi', soir: 'Soir', brunch: 'Brunch' };

// Récapitulatif d'une réservation de table. Les notes saisies par l'équipe
// sont internes : seul le message laissé par le client en ligne est repris.
function recapTable(etab: Etab, r: {
  nom?: string | null; date_service: string; service?: string | null; heure_arrivee: string;
  nb_couverts: number; telephone?: string | null; notes_libres?: string | null; origine?: string | null;
  table?: string | null;
}): Recap {
  const recap: Recap = [
    ['Établissement', etab.nom],
    ['Date', `${jourLong(r.date_service)} ${String(r.date_service).slice(0, 4)}`],
    ['Heure d’arrivée', String(r.heure_arrivee).slice(0, 5)],
  ];
  if (r.service && SERVICE_LIBELLE[r.service]) recap.push(['Service', SERVICE_LIBELLE[r.service]]);
  recap.push(['Nombre de personnes', String(Number(r.nb_couverts || 0))]);
  if (r.table) recap.push(['Table souhaitée', r.table]);
  if (r.nom) recap.push(['Au nom de', r.nom]);
  if (r.telephone) recap.push(['Téléphone', r.telephone]);
  if (r.origine === 'en_ligne' && r.notes_libres) recap.push(['Votre message', r.notes_libres]);
  if (etab.adresse) recap.push(['Adresse', etab.adresse]);
  return recap;
}

// ── SMS de réservation (téléphone Android du restaurant) ──────────
type Passerelle = {
  etablissement_id: string; serveur: string; identifiant: string; secret_chiffre: string;
  appareil: string | null; statut: 'actif' | 'erreur'; derniere_erreur: string | null;
  dernier_envoi_at: string | null; connecte_at: string;
};
type ResultatSms = { envoye: boolean; raison: 'non_configure' | 'sans_mobile' | 'passerelle_en_erreur' | 'echec' | null };

async function lirePasserelle(sb: Admin, etabId: string): Promise<Passerelle | null> {
  const { data } = await sb.from('sms_passerelles').select('*').eq('etablissement_id', etabId).maybeSingle();
  return (data as Passerelle) || null;
}

const compteSms = async (p: Passerelle) => ({
  serveur: p.serveur || SERVEUR_SMS_DEFAUT, identifiant: p.identifiant, motDePasse: await dechiffrer(p.secret_chiffre),
});

async function marquerPasserelle(sb: Admin, etabId: string, maj: Record<string, unknown>) {
  await sb.from('sms_passerelles').update({ ...maj, updated_at: new Date().toISOString() }).eq('etablissement_id', etabId);
}

// SMS au portable du client. Ne fait jamais échouer l'action qui l'appelle :
// le résultat dit si le SMS est parti, et sinon pourquoi.
async function smsReservation(sb: Admin, etabId: string, telephone: string | null | undefined, texte: string): Promise<ResultatSms> {
  // Brevo d'abord, quand la maison a choisi le nom affiché sur les SMS.
  const brevo = await lireBrevo(sb, etabId);
  if (brevo?.smsExpediteur) {
    const numero = normaliserMobile(telephone);
    if (!numero) return { envoye: false, raison: 'sans_mobile' };
    try {
      // Hors de Suisse et du Liechtenstein, ou plafond du jour atteint : le SMS
      // ne part pas (la réservation en ligne est publique, un SMS coûte des
      // crédits à la maison). L'écran le dit comme un SMS pas parti.
      const r = await envoyerSmsGarde(sb, etabId, brevo.secret, {
        expediteur: brevo.smsExpediteur, numero, texte: texteSms(texte), etiquette: 'reservations',
      });
      if (!r.envoye) {
        console.warn('[spa-mailer] brevo_sms_retenu', JSON.stringify({ etabId, raison: r.raison }));
        return { envoye: false, raison: 'echec' };
      }
      await noterBrevo(sb, etabId, brevo, true);
      return { envoye: true, raison: null };
    } catch (e) {
      await noterBrevo(sb, etabId, brevo, false, refusBrevo(etabId, 'sms', e));
      return { envoye: false, raison: 'echec' };
    }
  }
  const p = await lirePasserelle(sb, etabId);
  if (!p) return { envoye: false, raison: 'non_configure' };
  const numero = normaliserMobile(telephone);
  if (!numero) return { envoye: false, raison: 'sans_mobile' };
  if (p.statut !== 'actif') return { envoye: false, raison: 'passerelle_en_erreur' };
  try {
    await envoyerSms(await compteSms(p), numero, texteSms(texte));
    await marquerPasserelle(sb, etabId, { dernier_envoi_at: new Date().toISOString(), derniere_erreur: null });
    return { envoye: true, raison: null };
  } catch (e) {
    const message = messageSms(e);
    console.warn('[spa-mailer] SMS', e instanceof Error ? e.message : e);
    // Identifiants refusés : le téléphone est à relier de nouveau. Une panne
    // passagère ne change pas le statut.
    await marquerPasserelle(sb, etabId, {
      derniere_erreur: message,
      ...(e instanceof ErreurSms && e.identifiantsRefuses ? { statut: 'erreur' } : {}),
    });
    return { envoye: false, raison: 'echec' };
  }
}

// Texte court (un SMS de 160 caractères le plus souvent), au nom de
// l'établissement de la réservation.
function smsTable(etab: Etab, type: 'confirmation' | 'refus' | 'creation' | 'modification', r: {
  date_service: string; heure_arrivee: string; nb_couverts: number;
}) {
  const nom = etab.nom.trim().slice(0, 40);
  const quand = `le ${jourLong(r.date_service)} à ${String(r.heure_arrivee).slice(0, 5)}`;
  const table = `une table pour ${personnes(Number(r.nb_couverts || 0))}`;
  const imprevu = etab.tel ? ` En cas d’imprévu : ${etab.tel}.` : '';
  if (type === 'refus') {
    return etab.tel
      ? `${nom}. Nous sommes désolés de ne pas pouvoir vous accueillir ${quand}. Appelez-nous au ${etab.tel} pour choisir un autre créneau.`
      : `${nom}. Nous sommes désolés, nous ne pouvons pas vous accueillir ${quand}.`;
  }
  if (type === 'modification') return `${nom} : votre réservation est modifiée, ${table} ${quand}.${imprevu}`;
  if (type === 'creation') return `${nom} : votre réservation est notée, ${table} ${quand}.${imprevu}`;
  return `${nom} : c’est confirmé, ${table} vous attend ${quand}.${imprevu}`;
}

async function actionTablePublique(req: Request, sb: Admin, cfg: Cfg, action: string, body: Record<string, unknown>) {
  const lu = await lireTableEnLigne(sb, String(body.slug || ''));
  if (!lu) return json({ error: 'Ce restaurant ne prend pas encore de réservations en ligne. Vous pouvez le contacter directement.' }, 404);
  const { p, etab } = lu;
  const aujourdhui = zurichToday();

  if (action === 'public_table_infos') {
    return json({
      etablissement: { nom: etab.nom, adresse: etab.adresse || null, tel: etab.tel || null },
      message: p.message_en_ligne || null,
      mode: p.mode,
      // Choix de la table sur le plan (lot L9) : la page affiche le plan des
      // salles ouvertes après l'heure (RPC table_en_ligne_plan).
      choixTable: p.choix_table === true && (p.salles_choix_table || []).length > 0,
      maxCouverts: p.max_couverts,
      horizonJours: p.horizon_jours,
      joursOuverts: joursOuvertsSemaine(p),
      // Une date dont tous les services du jour sont fermés un par un se
      // présente comme un jour fermé.
      joursFermes: datesFermees(p, aujourdhui),
      // Dates ouvertes par exception : elles se proposent même un jour que la
      // semaine ferme.
      datesOuvertes: datesOuvertes(p, aujourdhui),
      aujourdhui,
    });
  }

  const couverts = Math.round(Number(body.couverts) || 0);
  if (couverts < 1 || couverts > p.max_couverts) {
    return json({ error: `Vous pouvez réserver en ligne jusqu’à ${personnes(p.max_couverts)}. Pour une réservation de groupe, appelez-nous.`, code: 'couverts' }, 400);
  }

  if (action === 'public_table_creneaux') {
    const date = String(body.date || '');
    if (!DATE_OK.test(date)) return json({ error: 'Vérifiez la date.' }, 400);
    return json({ date, services: await creneauxTable(sb, p, date, couverts) });
  }

  // ── public_table_reserver ──
  const prenom = String(body.prenom || '').trim().slice(0, 80);
  const nom = String(body.nom || '').trim().slice(0, 80);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const telephone = String(body.telephone || '').trim().slice(0, 40);
  const message = String(body.message || '').trim().slice(0, 1000);
  const date = String(body.date || '');
  const heure = String(body.heure || '');
  const service = String(body.service || '');
  // Case « actualités et bons cadeaux » : décochée par défaut côté page, seul
  // un true explicite vaut accord.
  const consentement = body.consentement === true;
  // Table choisie sur le plan (facultative) : un id de salle_tables, revérifié
  // par resa_reserver_en_ligne. Rien de plus n'est cru du client.
  const table = typeof body.table === 'string' && /^[0-9a-z-]{1,64}$/i.test(body.table) ? body.table : '';

  // Robots : même règle que pour le spa (champ piège, moins de 3 secondes).
  const dureeSaisie = Number(body.dureeSaisie || 0);
  if (String(body.siteWeb || '') || !(dureeSaisie >= 3000)) return json({ ok: true });
  if (!prenom || !nom) return json({ error: 'Indiquez votre prénom et votre nom.' }, 400);
  if (!EMAIL_OK.test(email)) return json({ error: 'Vérifiez votre adresse e-mail. Elle semble incorrecte.' }, 400);
  if (telephone.replace(/\D/g, '').length < 6) return json({ error: 'À quel numéro pouvons-nous vous joindre ?' }, 400);
  if (!DATE_OK.test(date) || !HEURE_OK.test(heure) || !SERVICES_TABLE.includes(service)) {
    return json({ error: 'Choisissez un jour et une heure.' }, 400);
  }

  // L'heure doit encore être proposée (délai minimal, horizon, capacité).
  const ouverts = await creneauxTable(sb, p, date, couverts);
  if (!ouverts.find((x) => x.service === service)?.creneaux.includes(heure)) {
    return json({ error: 'Quelqu’un vient de réserver à cette heure. Choisissez un autre horaire.', code: 'creneau_pris' }, 409);
  }

  // Plafonds par adresse IP, par e-mail et par maison (journal partagé avec le spa).
  const inscription = await inscrireDemande(sb, req, etab.id, 'table', email);
  if (inscription.etat === 'erreur') {
    return json({ error: 'Nous n’avons pas pu enregistrer la réservation. Réessayez ou appelez le restaurant.' }, 500);
  }
  if (inscription.etat !== 'ok') {
    return json({ error: 'Nous avons reçu plusieurs demandes en peu de temps. Pour réserver, appelez directement le restaurant.' }, 429);
  }

  const r = await reserverAvecIssue(sb, inscription.id, 'resa_reserver_en_ligne', () => sb.rpc('resa_reserver_en_ligne', {
    p_etab: etab.id, p_date: date, p_service: service, p_heure: heure, p_couverts: couverts,
    p_nom: `${prenom} ${nom}`, p_telephone: telephone, p_email: email, p_message: message || null,
    // Seulement quand une table est choisie : sans elle, l'appel reste celui
    // d'avant le lot L9 (fonctionne aussi sur une base sans la migration).
    ...(table ? { p_table: table } : {}),
  }));
  if (!r) {
    return json({ error: 'Nous n’avons pas pu enregistrer la réservation. Réessayez ou appelez le restaurant.' }, 500);
  }
  if (r.erreur) {
    const messages: Record<string, string> = {
      creneau_pris: 'Quelqu’un vient de réserver à cette heure. Choisissez un autre horaire.',
      complet: 'Ce service est complet. Nous vous invitons à choisir un autre horaire.',
      demi_heure: 'Quelqu’un vient de réserver à cette heure. Choisissez un autre horaire.',
      horaire: 'Choisissez une heure comprise dans les horaires de réservation.',
      jour_ferme: 'Nous sommes fermés ce jour-là.',
      service_ferme: 'Nous n’assurons pas ce service ce jour-là. Choisissez un autre horaire.',
      couverts: `Vous pouvez réserver en ligne jusqu’à ${personnes(p.max_couverts)}. Pour une réservation de groupe, appelez-nous.`,
      ferme: 'Ce restaurant ne prend pas encore de réservations en ligne. Vous pouvez le contacter directement.',
      table_prise: 'Cette table vient d’être réservée. Vous pouvez en choisir une autre ou nous laisser vous placer.',
    };
    return json({ error: messages[r.erreur] || 'Cet horaire n’est pas disponible pour le moment. Vous pouvez en choisir un autre.', code: r.erreur }, 409);
  }

  await completerFicheClient(sb, String(r.reservation_id || ''), prenom, nom, email, consentement);

  const confirmee = r.statut === 'confirme';
  const quand = `${jourLong(date)} à ${heure}`;
  const tableNom = typeof r.table_nom === 'string' && r.table_nom.trim() ? r.table_nom.trim().slice(0, 40) : null;
  // Accusé de réception neutre : l'adresse n'est pas vérifiée et l'e-mail part
  // au nom du restaurant, il ne reprend donc ni le nom, ni le téléphone, ni le
  // message saisis. L'alerte au restaurant, plus bas, garde tout.
  const recap = recapTable(etab, {
    date_service: date, service, heure_arrivee: heure, nb_couverts: couverts, table: tableNom,
  });
  await mailTable(sb, cfg, etab, confirmee
    ? {
      email, recap,
      sujet: `Votre table du ${jourLong(date)} est réservée`,
      corps: `Bonjour, votre table pour ${personnes(couverts)} le ${quand} est réservée.\n\nUn retard ou un empêchement ? ${etab.tel ? `Répondez à ce message ou appelez le ${etab.tel}.` : 'Prévenez-nous en répondant ici.'}\n\nÀ bientôt !`,
    }
    : {
      email, recap,
      sujet: `Votre demande de réservation du ${jourLong(date)}`,
      corps: `Bonjour, nous avons reçu votre demande pour ${personnes(couverts)} le ${quand}.\n\nNous vous dirons bientôt si une table est disponible. Une question ? Répondez à ce message.`,
    });
  // Confirmée d'office (mode automatique) : le SMS part tout de suite. Une
  // demande, elle, attend l'accord de l'équipe (resa_statut).
  if (confirmee) {
    await smsReservation(sb, etab.id, telephone, smsTable(etab, 'confirmation', {
      date_service: date, heure_arrivee: heure, nb_couverts: couverts,
    }));
  }
  if (etab.email) {
    await mailTable(sb, cfg, etab, {
      email: etab.email,
      signature: 'Réservation en ligne',
      sujet: `${confirmee ? 'Nouvelle réservation' : 'Nouvelle demande'} en ligne : ${personnes(couverts)}, ${quand}`,
      corps: `${prenom} ${nom} ${confirmee ? 'a réservé' : 'souhaite réserver'} pour ${personnes(couverts)} le ${quand}.${tableNom ? `\nTable ${tableNom} déjà placée sur le plan, modifiable.` : ''}\n\nTél. ${telephone} · E-mail ${email}${message ? ` · Message ${message}` : ''}.\n\n${confirmee ? 'Déjà confirmé dans Réservations.' : 'À confirmer dans Réservations.'}`,
    });
  }
  return json({ ok: true, statut: r.statut, date, heure, couverts, table: tableNom });
}

// ── Fiche client d'une réservation en ligne ───────────────────────
// La base a déjà rattaché la réservation à sa fiche (déclencheur
// resa_rattacher_client, par e-mail puis téléphone), ou l'a créée. Un appel
// public ne change jamais une fiche qui existait avant lui : ni prénom, ni nom,
// ni accord pour les actualités, ni désinscription. Sur la fiche qu'il vient de
// créer, il range le prénom et le nom saisis, et l'accord pour les actualités
// s'il a été donné et qu'aucune autre fiche de la maison, archivée comprise, ne
// porte cette adresse : une adresse désinscrite le reste. Jamais de retrait
// ici : une case laissée vide n'est pas une désinscription. Un échec ne coûte
// jamais la réservation.
async function completerFicheClient(sb: Admin, reservationId: string, prenom: string, nom: string, email: string, consentement: boolean) {
  if (!reservationId) return;
  try {
    const { data: resa } = await sb.from('reservations')
      .select('client_id, created_at, etablissement_id').eq('id', reservationId).maybeSingle();
    if (!resa?.client_id) return;
    const { data: fiche } = await sb.from('resa_clients')
      .select('id, created_at, consentement_marketing').eq('id', resa.client_id).maybeSingle();
    if (!fiche) return;
    // Créée par le déclencheur dans la transaction de la réservation : même
    // horodatage (now() de la transaction). Sinon, la fiche existait déjà.
    if (!fiche.created_at || fiche.created_at !== resa.created_at) return;
    const maintenant = new Date().toISOString();
    const patch: Record<string, unknown> = { prenom, nom };
    if (consentement && !fiche.consentement_marketing && email) {
      const { count, error } = await sb.from('resa_clients')
        .select('id', { count: 'exact', head: true })
        .eq('etablissement_id', resa.etablissement_id)
        .eq('email_cle', email)
        .neq('id', fiche.id);
      if (!error && count === 0) {
        Object.assign(patch, { consentement_marketing: true, consentement_at: maintenant, consentement_source: 'en_ligne' });
      }
    }
    await sb.from('resa_clients').update({ ...patch, updated_at: maintenant }).eq('id', fiche.id);
  } catch (e) {
    console.error('[spa-mailer] fiche client de la réservation', reservationId, e);
  }
}

// ── Handler ───────────────────────────────────────────────────────
// Une exception levée dans une action publique rend une erreur 500 que la page
// sait lire (avec les en-têtes CORS), jamais une réponse coupée : le visiteur
// distingue une panne (500) d'un refus pour abus (429).
async function sansException(action: string, qui: string, faire: () => Promise<Response>): Promise<Response> {
  try {
    return await faire();
  } catch (e) {
    console.error('[spa-mailer] action publique', action, e);
    return json({ error: `Le service ne répond pas pour le moment. Réessayez dans un instant ou appelez ${qui}.` }, 500);
  }
}

Deno.serve(async (req: Request) => appliquerCors(req, await traiter(req)));

async function traiter(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Vous ne pouvez pas utiliser cette méthode pour cette demande.' }, 405);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* corps vide */ }
  const action = String(body.action || '');
  const etabId = String(body.etablissementId || '');
  const sb = admin();
  const cfg = config();

  // ── Désinscription : publique, par jeton ──
  if (action === 'desinscription') {
    const token = String(body.token || '');
    if (!/^[0-9a-f-]{36}$/i.test(token)) return json({ error: 'Vérifiez le lien.' }, 400);
    let { data } = await sb.from('spa_clients')
      .update({ consentement_marketing: false })
      .eq('desinscription_token', token)
      .select('etablissement_id')
      .maybeSingle();
    // Même lien pour les clients des restaurants (fichier resa_clients).
    if (!data) {
      ({ data } = await sb.from('resa_clients')
        .update({ consentement_marketing: false, desinscrit_at: new Date().toISOString() })
        .eq('desinscription_token', token)
        .select('etablissement_id')
        .maybeSingle());
    }
    if (!data) return json({ error: 'Ce lien n’est pas valide ou a déjà servi. Demandez un nouveau lien.' }, 404);
    const { data: etab } = await sb.from('etablissements').select('nom').eq('id', data.etablissement_id).maybeSingle();
    return json({ ok: true, etablissement: etab?.nom || null });
  }

  // ── Retour de connexion OAuth : public, par state à usage unique ──
  if (action === 'boite_fin') {
    const r = await finConnexion(sb, cfg, String(body.etat || ''), String(body.code || ''), String(body.erreur || ''));
    return json(r, r.erreur ? 400 : 200);
  }

  // ── Réservation d'une table en ligne : publique, par adresse (slug) ──
  if (action.startsWith('public_table_')) {
    if (!['public_table_infos', 'public_table_creneaux', 'public_table_reserver'].includes(action)) return json({ error: 'Nous n’avons pas reconnu cette action.' }, 400);
    return await sansException(action, 'le restaurant', () => actionTablePublique(req, sb, cfg, action, body));
  }

  // ── Réservation en ligne : publique, par adresse de réservation (slug) ──
  if (action.startsWith('public_')) {
    if (!['public_infos', 'public_creneaux', 'public_reserver'].includes(action)) return json({ error: 'Nous n’avons pas reconnu cette action.' }, 400);
    return await sansException(action, 'le spa', () => actionPublique(req, sb, cfg, action, body));
  }

  // ── Cron : tous les établissements dont l'envoi est actif ──
  if (action === 'anniversaires' && !etabId) {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return json({ error: 'Unauthorized' }, 401);
    }
    const { data: actifs } = await sb.from('spa_parametres').select('etablissement_id').eq('anniversaire_actif', true);
    const resultats = [];
    for (const p of actifs || []) resultats.push(await anniversairesEtab(sb, cfg, p.etablissement_id));
    console.log('[spa-mailer] anniversaires', JSON.stringify(resultats));
    return json({ ok: true, resultats });
  }

  // ── Actions de l'équipe : session obligatoire ──
  const qui = await appelant(req, sb);
  if (!qui) return json({ error: 'Votre session n’est plus valide. Reconnectez-vous pour continuer.' }, 401);

  if (action === 'etat') {
    if (!autorise(qui, etabId, ROLES_EQUIPE)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const [boite, passerelle, brevo] = await Promise.all([lireBoite(sb, etabId), lirePasserelle(sb, etabId), lireBrevo(sb, etabId)]);
    return json({
      configure: cfg.resend || brevoEmailPret(brevo) || Boolean(boite && boite.statut === 'actif'),
      resend: cfg.resend,
      // Brevo relié dans Réglages, Connexions : jamais la clé.
      brevo: brevo ? {
        expediteurEmail: brevo.expediteurEmail, smsExpediteur: brevo.smsExpediteur, statut: brevo.statut,
      } : null,
      boite: boite ? {
        fournisseur: boite.fournisseur, adresse: boite.adresse, statut: boite.statut,
        derniereErreur: boite.derniere_erreur, connecteAt: boite.connecte_at, hote: boite.smtp_hote || null,
      } : null,
      // smtp : toujours possible, rien à créer côté Samper Consulting.
      connexions: { google: connexionDispo(cfg, 'google'), microsoft: connexionDispo(cfg, 'microsoft'), smtp: true },
      sms: passerelle ? {
        appareil: passerelle.appareil, statut: passerelle.statut, derniereErreur: passerelle.derniere_erreur,
        connecteAt: passerelle.connecte_at, dernierEnvoiAt: passerelle.dernier_envoi_at,
      } : null,
    });
  }

  // Boîte reliée par adresse et mot de passe (Infomaniak par défaut). Rien
  // n'est enregistré tant qu'un e-mail d'essai, envoyé à la boîte elle-même,
  // n'est pas parti : un mot de passe faux est refusé tout de suite.
  if (action === 'boite_smtp') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const adresse = String(body.adresse || '').trim().toLowerCase();
    const motDePasse = String(body.motDePasse || '');
    const hote = String(body.hote || '').trim().toLowerCase() || HOTE_INFOMANIAK;
    if (!EMAIL_OK.test(adresse) || adresse.length > 200) return json({ error: 'Vérifiez l’adresse e-mail.' }, 400);
    if (!motDePasse || motDePasse.length > 200) return json({ error: 'Saisissez le mot de passe de l’adresse e-mail.' }, 400);
    if (!HOTE_OK.test(hote)) return json({ error: 'Vérifiez l’adresse de votre serveur d’envoi, par exemple mail.infomaniak.com.' }, 400);
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const nomEtab = lu.etab.nom.replace(/["<>]/g, '');
    const corps = `Bonjour, cette adresse enverra les confirmations et récapitulatifs de ${nomEtab}. Elle recevra aussi les réponses de vos clients.\n\nTout est prêt.`;
    try {
      await smtp({ hote, utilisateur: adresse, motDePasse }, {
        de: adresse, a: adresse,
        message: mimeBrut({
          de: `${motEncode(nomEtab)} <${adresse}>`, a: adresse,
          objet: 'Votre adresse est reliée à l’application Samper Consulting',
          html: gabarit({ etab: lu.etab, params: PARAMS_TABLE, titre: 'Adresse reliée', corps }),
          texte: texteBrut(corps),
        }),
      });
    } catch (e) {
      console.warn('[spa-mailer] essai SMTP', hote, e instanceof Error ? e.message : e);
      return json({ error: messageSmtp(e) }, 400);
    }
    const ancienne = await lireBoite(sb, etabId);
    if (ancienne?.fournisseur === 'google') {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: await dechiffrer(ancienne.jeton_chiffre) }) });
      } catch { /* révocation au mieux */ }
    }
    const maintenant = new Date().toISOString();
    const { error } = await sb.from('spa_boites_mail').upsert({
      etablissement_id: etabId, fournisseur: 'smtp', adresse, nom: null, smtp_hote: hote,
      jeton_chiffre: await chiffrer(motDePasse), acces_chiffre: null, acces_expire_at: null,
      statut: 'actif', derniere_erreur: null, connecte_par: qui.uid, connecte_at: maintenant, updated_at: maintenant,
    }, { onConflict: 'etablissement_id' });
    if (error) {
      console.error('[spa-mailer] enregistrement de la boîte SMTP', error);
      return json({ error: 'Nous n’avons pas pu enregistrer l’adresse. Réessayez dans un instant.' }, 500);
    }
    return json({ ok: true, adresse });
  }

  // Téléphone Android du restaurant (SMS) : les identifiants sont essayés
  // avant d'être enregistrés, et au moins un téléphone doit être relié.
  if (action === 'sms_connexion') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const identifiant = String(body.identifiant || '').trim();
    const motDePasse = String(body.motDePasse || '').trim();
    if (!identifiant || !motDePasse || identifiant.length > 200 || motDePasse.length > 200) {
      return json({ error: 'Recopiez l’identifiant et le mot de passe affichés dans l’appli du téléphone.' }, 400);
    }
    let appareils;
    try {
      appareils = await listerAppareils({ serveur: SERVEUR_SMS_DEFAUT, identifiant, motDePasse });
    } catch (e) {
      console.warn('[spa-mailer] essai passerelle SMS', e instanceof Error ? e.message : e);
      return json({ error: messageSms(e) }, 400);
    }
    if (!appareils.length) {
      return json({ error: 'Identifiants corrects. Pour relier le téléphone, vérifiez que le serveur affiche « Online » dans l’application.' }, 400);
    }
    const maintenant = new Date().toISOString();
    const { error } = await sb.from('sms_passerelles').upsert({
      etablissement_id: etabId, serveur: SERVEUR_SMS_DEFAUT, identifiant, secret_chiffre: await chiffrer(motDePasse),
      appareil: appareils[0].nom.slice(0, 100), statut: 'actif', derniere_erreur: null,
      connecte_par: qui.uid, connecte_at: maintenant, updated_at: maintenant,
    }, { onConflict: 'etablissement_id' });
    if (error) {
      console.error('[spa-mailer] enregistrement de la passerelle SMS', error);
      return json({ error: 'Nous n’avons pas pu enregistrer le téléphone. Réessayez dans un instant.' }, 500);
    }
    return json({ ok: true, appareil: appareils[0].nom });
  }

  if (action === 'sms_deconnexion') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    await sb.from('sms_passerelles').delete().eq('etablissement_id', etabId);
    return json({ ok: true });
  }

  if (action === 'sms_test') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const numero = normaliserMobile(String(body.numero || ''));
    if (!numero) return json({ error: 'Vérifiez le format de votre numéro de portable, par exemple 079 123 45 67.' }, 400);
    const p = await lirePasserelle(sb, etabId);
    if (!p) return json({ error: 'Vous n’avez relié aucun téléphone.' }, 400);
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    try {
      await envoyerSms(await compteSms(p), numero, texteSms(`${lu.etab.nom.trim().slice(0, 40)} SMS d’essai. Vos confirmations de réservation partiront de ce numéro.`));
    } catch (e) {
      const message = messageSms(e);
      await marquerPasserelle(sb, etabId, {
        derniere_erreur: message,
        ...(e instanceof ErreurSms && e.identifiantsRefuses ? { statut: 'erreur' } : {}),
      });
      return json({ error: message }, 502);
    }
    await marquerPasserelle(sb, etabId, { statut: 'actif', derniere_erreur: null, dernier_envoi_at: new Date().toISOString() });
    return json({ ok: true, numero });
  }

  if (action === 'boite_debut') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const f = String(body.fournisseur || '') as Fournisseur;
    if (f !== 'google' && f !== 'microsoft') return json({ error: 'Nous n’avons pas reconnu ce fournisseur.' }, 400);
    if (!connexionDispo(cfg, f)) {
      return json({ error: `Samper Consulting n’a pas encore activé la connexion à ${f === 'google' ? 'Gmail' : 'Outlook'}.` }, 503);
    }
    try {
      return json({ url: await debutConnexion(sb, cfg, etabId, f, qui.uid) });
    } catch (e) {
      console.error('[spa-mailer] début de connexion', e);
      return json({ error: 'La connexion n’a pas pu démarrer. Réessayez dans un instant.' }, 500);
    }
  }

  if (action === 'boite_deconnexion') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const boite = await lireBoite(sb, etabId);
    if (boite?.fournisseur === 'google') {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: await dechiffrer(boite.jeton_chiffre) }) });
      } catch { /* révocation au mieux */ }
    }
    await sb.from('spa_boites_mail').delete().eq('etablissement_id', etabId);
    return json({ ok: true });
  }

  // Demande venue du site, confirmée ou refusée dans l'agenda : on prévient le
  // client. Le changement de statut est déjà fait par le front ; si aucun canal
  // d'envoi n'est branché, on le dit sans échouer.
  if (action === 'rdv_statut') {
    if (!autorise(qui, etabId, ROLES_EQUIPE)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const evenement = String(body.evenement || '');
    const { data: r } = await sb.from('spa_reservations')
      .select('id, client_id, soin_libelle, date_rdv, heure_debut, statut, origine')
      .eq('id', String(body.reservationId || '')).eq('etablissement_id', etabId).maybeSingle();
    if (!r) return json({ error: 'Nous n’avons pas retrouvé ce rendez-vous.' }, 404);
    if (r.origine !== 'en_ligne') return json({ envoye: false, raison: 'hors_ligne' });
    const attendu = evenement === 'confirmation' ? 'confirmee' : evenement === 'refus' ? 'annulee' : null;
    if (!attendu || r.statut !== attendu) return json({ envoye: false, raison: 'statut' });
    if (!(await peutEnvoyer(sb, cfg, etabId))) return json({ envoye: false, raison: 'non_configure' });
    const { data: c } = await sb.from('spa_clients').select('id, prenom, nom, email').eq('id', r.client_id).maybeSingle();
    if (!c?.email) return json({ envoye: false, raison: 'sans_email' });
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const heure = String(r.heure_debut).slice(0, 5);
    const soin = r.soin_libelle || 'votre soin';
    const prenom = (c.prenom || c.nom || '').trim();
    const res = evenement === 'confirmation'
      ? await mailRdv(sb, cfg, lu.etab, lu.params, {
        email: c.email, clientId: c.id,
        sujet: `Votre rendez-vous du ${jourLong(r.date_rdv)} est confirmé`,
        corps: `Bonjour ${prenom}, rendez-vous confirmé le ${jourLong(r.date_rdv)} à ${heure} pour « ${soin} ».\n\nMerci d’arriver quelques minutes en avance. En cas d’empêchement, répondez à ce message.\n\nÀ bientôt !`,
      })
      : await mailRdv(sb, cfg, lu.etab, lu.params, {
        email: c.email, clientId: c.id,
        sujet: `Votre demande du ${jourLong(r.date_rdv)}`,
        corps: `Bonjour ${prenom}, nous sommes désolés, le ${jourLong(r.date_rdv)} à ${heure} est indisponible pour « ${soin} ».\n\nRépondez-nous ou appelez-nous pour choisir un autre créneau.`,
      });
    return json({ envoye: res.envoye, raison: res.envoye ? null : 'echec' });
  }

  // Réservation saisie par l'équipe (téléphone, sur place) : confirmation au
  // client avec récapitulatif, à la création ou après une modification de
  // date, d'heure, de service ou de nombre de personnes. L'établissement est
  // celui de la réservation : un client du Woodland reçoit un e-mail du
  // Woodland, quel que soit l'établissement affiché dans l'app.
  // E-mail si le client en a laissé un, SMS s'il a laissé un portable et que
  // le restaurant a relié son téléphone : les deux sont tentés, l'un ne
  // dépend pas de l'autre. envoye / raison décrivent l'e-mail (forme lue par
  // les fronts déjà en service), sms le SMS.
  if (action === 'resa_confirmation') {
    const { data: r } = await sb.from('reservations')
      .select('id, etablissement_id, nom, email, telephone, date_service, service, heure_arrivee, nb_couverts, notes_libres, statut, origine')
      .eq('id', String(body.reservationId || '')).maybeSingle();
    if (!r) return json({ error: 'Nous n’avons pas retrouvé cette réservation.' }, 404);
    const etabResa = String(r.etablissement_id || '');
    if (!autorise(qui, etabResa, ROLES_EQUIPE)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    if (r.statut !== 'confirme') return json({ envoye: false, raison: 'statut' });
    const { data: etab } = await sb.from('etablissements').select('id, nom, adresse, tel, email').eq('id', etabResa).maybeSingle();
    if (!etab) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const modification = String(body.evenement || '') === 'modification';
    let mail: { envoye: boolean; raison: string | null } = { envoye: false, raison: 'sans_email' };
    if (r.email && !(await peutEnvoyer(sb, cfg, etabResa))) mail = { envoye: false, raison: 'non_configure' };
    else if (r.email) {
      const quand = `${jourLong(r.date_service)} à ${String(r.heure_arrivee).slice(0, 5)}`;
      const table = `Une table pour ${personnes(Number(r.nb_couverts || 0))}`;
      const contact = `répondant à ce message${(etab as Etab).tel ? ` ou au ${(etab as Etab).tel}` : ''}`;
      const res = await mailTable(sb, cfg, etab as Etab, {
        email: r.email,
        recap: recapTable(etab as Etab, r),
        sujet: modification
          ? `Votre réservation du ${jourLong(r.date_service)} a été modifiée`
          : `Votre réservation du ${jourLong(r.date_service)} est confirmée`,
        corps: modification
          ? `Bonjour ${r.nom}, votre réservation a été modifiée. ${table} vous attend le ${quand}.\n\nEn cas de retard ou d’empêchement, prévenez-nous en ${contact}.\n\nÀ bientôt !`
          : `Bonjour ${r.nom}, merci pour votre réservation. ${table} vous attend le ${quand}.\n\nEn cas de retard ou d’empêchement, prévenez-nous en ${contact}.\n\nÀ bientôt !`,
      });
      mail = { envoye: res.envoye, raison: res.envoye ? null : 'echec' };
    }
    const sms = await smsReservation(sb, etabResa, r.telephone, smsTable(etab as Etab, modification ? 'modification' : 'creation', r));
    return json({ ...mail, sms });
  }

  // Réservation de table venue du site, confirmée ou refusée dans le module
  // Réservations : même principe que rdv_statut.
  if (action === 'resa_statut') {
    if (!autorise(qui, etabId, ROLES_EQUIPE)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const evenement = String(body.evenement || '');
    const { data: r } = await sb.from('reservations')
      .select('id, nom, email, telephone, date_service, service, heure_arrivee, nb_couverts, notes_libres, statut, origine')
      .eq('id', String(body.reservationId || '')).eq('etablissement_id', etabId).maybeSingle();
    if (!r) return json({ error: 'Nous n’avons pas retrouvé cette réservation.' }, 404);
    if (r.origine !== 'en_ligne') return json({ envoye: false, raison: 'hors_ligne' });
    const attendu = evenement === 'confirmation' ? 'confirme' : evenement === 'refus' ? 'annule' : null;
    if (!attendu || r.statut !== attendu) return json({ envoye: false, raison: 'statut' });
    const { data: etab } = await sb.from('etablissements').select('id, nom, adresse, tel, email').eq('id', etabId).maybeSingle();
    if (!etab) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    // E-mail et SMS tentés l'un après l'autre, comme pour resa_confirmation.
    let mail: { envoye: boolean; raison: string | null } = { envoye: false, raison: 'sans_email' };
    if (r.email && !(await peutEnvoyer(sb, cfg, etabId))) mail = { envoye: false, raison: 'non_configure' };
    else if (r.email) {
      const heure = String(r.heure_arrivee).slice(0, 5);
      const quand = `${jourLong(r.date_service)} à ${heure}`;
      const table = `une table pour ${personnes(Number(r.nb_couverts || 0))}`;
      const res = evenement === 'confirmation'
        ? await mailTable(sb, cfg, etab as Etab, {
          email: r.email, recap: recapTable(etab as Etab, r),
          sujet: `Votre table du ${jourLong(r.date_service)} est confirmée`,
          corps: `Bonjour ${r.nom}, votre table est réservée. U${table.slice(1)} vous attend le ${quand}.\n\nUn retard ou un empêchement ? Répondez à ce message.\n\nÀ bientôt !`,
        })
        : await mailTable(sb, cfg, etab as Etab, {
          email: r.email,
          sujet: `Votre demande de réservation du ${jourLong(r.date_service)}`,
          corps: `Bonjour ${r.nom}, nous sommes désolés, nous ne pouvons pas vous accueillir le ${quand} (${table}).\n\nRépondez-nous ou appelez-nous pour choisir une autre date.`,
        });
      mail = { envoye: res.envoye, raison: res.envoye ? null : 'echec' };
    }
    const sms = await smsReservation(sb, etabId, r.telephone, smsTable(etab as Etab, evenement === 'confirmation' ? 'confirmation' : 'refus', r));
    return json({ ...mail, sms });
  }

  if (['anniversaires', 'test', 'campagne', 'bon'].includes(action) && !(await peutEnvoyer(sb, cfg, etabId))) {
    return json({ error: 'Vous n’avez pas encore connecté de boîte mail. Vous pouvez relier celle du spa dans l’onglet E-mails.' }, 503);
  }

  if (action === 'anniversaires') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const r = await anniversairesEtab(sb, cfg, etabId);
    return json({ ok: true, ...r });
  }

  if (action === 'test') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    if (!qui.email) return json({ error: "Votre compte n’a pas d’adresse e-mail." }, 400);
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const { etab } = lu;
    const params = { ...lu.params, ...(body.params && typeof body.params === 'object' ? body.params as Partial<Params> : {}) };
    const exemple = { prenom: 'Camille', nom: 'Exemple' };
    const anniv = body.type === 'anniversaire';
    const sujet = '[Essai] ' + personnaliser(anniv ? (params.anniversaire_sujet || SUJET_ANNIV) : String(body.sujet || ''), exemple);
    const corps = personnaliser(anniv ? (params.anniversaire_message || MESSAGE_ANNIV) : String(body.message || ''), exemple);
    if (!corps.trim()) return json({ error: 'Écrivez votre message avant de l’envoyer.' }, 400);
    const bon = anniv
      ? { code: codeBon(etab.nom).replace(/-\w+$/, '-ESSAI'), valeur: params.bon_valeur, valable_jusqu: addDaysIso(zurichToday(), params.bon_validite_jours) }
      : null;
    const lienFactice = `${cfg.appUrl}/api/spa-desinscription`;
    const res = await expedier(sb, cfg, etab, params, {
      to: qui.email,
      subject: sujet,
      html: gabarit({ etab, params, titre: sujet, corps, bon, lienDesinscr: lienFactice }),
      text: texteBrut(corps, bon, lienFactice),
    });
    await sb.from('spa_envois').insert({
      etablissement_id: etabId, type: 'test', email: qui.email,
      statut: res.erreur ? 'echec' : 'envoye', erreur: res.erreur || null, provider_id: res.id || null,
    });
    if (res.erreur) return json({ error: `Votre message n’a pas été accepté. ${res.erreur}` }, 502);
    return json({ ok: true, email: qui.email, canal: res.canal });
  }

  if (action === 'campagne') {
    if (!autorise(qui, etabId, ROLES_DIRECTION)) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const sujetBrut = String(body.sujet || '').trim();
    const messageBrut = String(body.message || '').trim();
    if (!sujetBrut || !messageBrut) return json({ error: 'Ajoutez un sujet et rédigez votre message avant de l’envoyer.' }, 400);
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const { etab, params } = lu;

    const { data: clients, error } = await sb.from('spa_clients')
      .select('id, prenom, nom, email, date_naissance, consentement_marketing, desinscription_token, archive')
      .eq('etablissement_id', etabId)
      .eq('consentement_marketing', true)
      .eq('archive', false)
      .not('email', 'is', null);
    if (error) return json({ error: 'Nous n’avons pas pu récupérer les clients.' }, 500);
    const dest = (clients || []) as Client[];
    if (!dest.length) return json({ error: "Aucun de vos clients n’a accepté de recevoir vos actualités." }, 400);

    const boite = await lireBoite(sb, etabId);
    const brevo = await lireBrevo(sb, etabId);
    const parBrevo = brevoEmailPret(brevo);
    const parBoite = !parBrevo && Boolean(boite && boite.statut === 'actif');
    if (parBoite && dest.length > PLAFOND_BOITE && !cfg.resend) {
      return json({ error: `Avec une boîte mail, vous pouvez envoyer chaque actualité à ${PLAFOND_BOITE} destinataires au maximum.` }, 400);
    }

    const { data: campagne, error: errC } = await sb.from('spa_campagnes').insert({
      etablissement_id: etabId, sujet: sujetBrut, message: messageBrut,
      nb_destinataires: dest.length, envoye_par: qui.uid,
    }).select('id').single();
    if (errC) return json({ error: 'Nous n’avons pas pu enregistrer votre campagne.' }, 500);

    const preparer = (c: Client) => {
      const lien = lienDesinscription(cfg.appUrl, c.desinscription_token);
      const sujet = personnaliser(sujetBrut, c);
      const corps = personnaliser(messageBrut, c);
      return {
        to: c.email!,
        subject: sujet,
        html: gabarit({ etab, params, titre: sujet, corps, lienDesinscr: lien }),
        text: texteBrut(corps, null, lien),
        headers: enTetesDesinscription(lien),
      };
    };

    let envoyes = 0; let echecs = 0;
    const journaliser = async (lignes: Record<string, unknown>[]) => {
      if (lignes.length) await sb.from('spa_envois').insert(lignes);
      envoyes += lignes.filter((l) => l.statut === 'envoye').length;
      echecs += lignes.filter((l) => l.statut === 'echec').length;
    };

    if (parBrevo || (parBoite && dest.length <= PLAFOND_BOITE)) {
      // Par le Brevo de la maison ou depuis la boîte du spa : un e-mail à la
      // fois, trois en parallèle.
      for (let i = 0; i < dest.length; i += 3) {
        const lot = dest.slice(i, i + 3);
        const res = await Promise.all(lot.map((c) => expedier(sb, cfg, etab, params, preparer(c), boite, brevo)));
        await journaliser(lot.map((c, k) => ({
          etablissement_id: etabId, client_id: c.id, type: 'news', campagne_id: campagne.id, email: c.email,
          statut: res[k].erreur ? 'echec' : 'envoye', erreur: res[k].erreur || null, provider_id: res[k].id || null,
        })));
      }
    } else {
      // Par Resend, en lots de 100.
      for (let i = 0; i < dest.length; i += LOT_MAX) {
        const lot = dest.slice(i, i + LOT_MAX);
        const mails = lot.map((c) => {
          const p = preparer(c);
          return {
            from: expediteur(etab, params, cfg.from), to: p.to,
            reply_to: params.email_reponse || etab.email || undefined,
            subject: p.subject, html: p.html, text: p.text, headers: p.headers,
          } as Mail;
        });
        const res = await envoyerLot(cfg.cle, mails);
        await journaliser(lot.map((c, k) => ({
          etablissement_id: etabId, client_id: c.id, type: 'news', campagne_id: campagne.id, email: c.email,
          statut: res[k].erreur ? 'echec' : 'envoye', erreur: res[k].erreur || null, provider_id: res[k].id || null,
        })));
      }
    }
    await sb.from('spa_campagnes').update({ nb_envoyes: envoyes, nb_echecs: echecs }).eq('id', campagne.id);
    return json({ ok: true, destinataires: dest.length, envoyes, echecs });
  }

  if (action === 'bon') {
    if (!autorise(qui, etabId, ['consultant', 'patron', 'hote'])) return json({ error: 'Vous n’avez pas accès à cette page.' }, 403);
    const clientId = String(body.clientId || '');
    const valeur = String(body.valeur || '').trim();
    const validiteJours = Math.max(1, Math.min(730, Math.round(Number(body.validiteJours) || 60)));
    if (!valeur) return json({ error: 'Décrivez ce que la personne pourra recevoir avec ce bon.' }, 400);
    const lu = await lireEtab(sb, etabId);
    if (!lu) return json({ error: 'Nous n’avons pas retrouvé cet établissement.' }, 404);
    const { etab, params } = lu;
    const { data: c } = await sb.from('spa_clients')
      .select('id, prenom, nom, email, date_naissance, consentement_marketing, desinscription_token, archive')
      .eq('id', clientId).eq('etablissement_id', etabId).maybeSingle();
    if (!c) return json({ error: 'Nous n’avons pas retrouvé ce client.' }, 404);
    if (!c.email) return json({ error: "Ce client n’a pas d’adresse e-mail." }, 400);

    const bon = await creerBon(sb, etab, c.id, {
      motif: 'cadeau', valeur, message: String(body.message || '').trim() || null, validiteJours, createdBy: qui.uid,
    });
    const sujet = personnaliser(String(body.sujet || '').trim() || 'Un bon cadeau pour vous, {prenom}', c);
    const corps = personnaliser(String(body.corps || '').trim()
      || 'Bonjour {prenom}, voici votre bon cadeau.\n\nPrésentez-le ou donnez-nous son code à votre prochaine réservation.\n\nÀ bientôt !', c);
    const lien = c.consentement_marketing ? lienDesinscription(cfg.appUrl, c.desinscription_token) : null;
    const res = await expedier(sb, cfg, etab, params, {
      to: c.email,
      subject: sujet,
      html: gabarit({ etab, params, titre: sujet, corps, bon, lienDesinscr: lien }),
      text: texteBrut(corps, bon, lien),
    });
    await sb.from('spa_envois').insert({
      etablissement_id: etabId, client_id: c.id, type: 'bon', bon_id: bon.id, email: c.email,
      statut: res.erreur ? 'echec' : 'envoye', erreur: res.erreur || null, provider_id: res.id || null,
    });
    if (res.erreur) {
      await sb.from('spa_bons').delete().eq('id', bon.id);
      return json({ error: `Votre message n’a pas été accepté. ${res.erreur}` }, 502);
    }
    await sb.from('spa_bons').update({ envoye_at: new Date().toISOString() }).eq('id', bon.id);
    return json({ ok: true, code: bon.code });
  }

  return json({ error: 'Nous n’avons pas reconnu cette action.' }, 400);
}
