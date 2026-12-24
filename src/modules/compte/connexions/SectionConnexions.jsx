import React from 'react';
import { Btn, Input } from '../../../components/ui/index.jsx';
import { notify } from '../../../components/toast/index.js';
import { supabase } from '../../../services/supabase.js';
import { ouvrirCompte } from '../../../services/navigationService.js';
import {
  delierBrevo, essayerBrevo, lireConnexions, lireExpediteursBrevo, reglerBrevo, relierBrevo,
} from '../../../services/connexionsService.js';
import { isPageActiveForEtab } from '../../moduleConfig.js';
import { peutHabillerCaisse } from '../../caisse/gardesCaisse.js';
import { demanderSectionCaisse } from '../../caisse/demandeSectionCaisse.js';
import LightspeedConnectWizard from '../../pos/components/LightspeedConnectWizard.jsx';
import { callPosEdge, POS_BACKFILL_FN, POS_OAUTH_FN } from '../../pos/lib/posApi.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';
import { Ligne, ui } from '../sections/reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > La maison > Connexions (01.12.2026) : les comptes que la maison
// relie elle-même. Consultant et patron (garde du registre, refaite par la
// fonction connexions_acces de la base).
//
//   Brevo : e-mails et SMS automatiques (confirmations de réservation, Spa).
//     La clé part une fois vers l'Edge Function connexions, qui l'essaie sur
//     le compte puis la range au coffre de la base. Elle ne revient jamais :
//     l'écran n'en montre que la fin. Le champ est vidé dès la réponse.
//   Lightspeed : la caisse reliée (ventes, KDS), par l'assistant existant.
//   Terminal de paiement : état et renvoi vers les réglages de la caisse,
//     où un terminal se relie (prestataire, clé, code de jumelage).
//
// Adresses, noms de compte et fins de clé sont des données : data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

const TERMINAUX_A_VENIR = ['Adyen', 'myPOS', 'SumUp'];
const NOMS_TERMINAUX = { simule: "Terminal d’essai (tickets de test)" };

const dateCourte = (iso) => (iso ? zurichDateHeure(iso).date : null);

export default function SectionConnexions({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const [lecture, setLecture] = React.useState({ statut: 'lecture', data: null, erreur: null });

  const lire = React.useCallback(async () => {
    if (!etabId) return;
    setLecture((l) => ({ ...l, statut: 'lecture' }));
    const { data, error } = await lireConnexions(etabId);
    setLecture(error ? { statut: 'echec', data: null, erreur: error } : { statut: 'lue', data, erreur: null });
  }, [etabId]);
  React.useEffect(() => { lire(); }, [lire]);

  if (!etabId) return null;
  const majBrevo = (brevo) => setLecture((l) => ({ ...l, data: { ...(l.data || {}), brevo } }));

  return (
    <div style={ui.liste} data-connexions>
      <p style={s.intro}>
        Vos comptes connectés figurent ici. Leurs clés sont chiffrées. Seuls les derniers caractères sont visibles.
      </p>
      {lecture.statut === 'echec' && (
        <div style={s.alerte} role="alert">
          <span>{lecture.erreur}</span>
          <Btn variant="ghost" onClick={lire} style={ui.btn44}>Réessayer</Btn>
        </div>
      )}
      <BlocBrevo etabId={etabId} lecture={lecture} onBrevo={majBrevo} />
      <BlocLightspeed etablissement={etablissement} />
      <BlocTerminal etablissement={etablissement} role={user?.role} lecture={lecture} />
    </div>
  );
}

// ── Pièces communes ─────────────────────────────────────────────────────────

function Entete({ titre, etat, ton }) {
  const couleur = ton === 'ok' ? 'var(--success-text)' : ton === 'alerte' ? 'var(--warning-text)' : 'var(--text3)';
  return (
    <div style={s.entete}>
      <h3 style={s.titre}>{titre}</h3>
      {etat && (
        <span style={{ ...s.etat, color: couleur }}>
          <span aria-hidden="true" style={{ ...s.point, background: couleur }} />
          <span>{etat}</span>
        </span>
      )}
    </div>
  );
}

function Bloc({ children, nom }) {
  return <section style={s.bloc} data-connexion={nom}>{children}</section>;
}

// ── Brevo ───────────────────────────────────────────────────────────────────

function BlocBrevo({ etabId, lecture, onBrevo }) {
  const brevo = lecture.data?.brevo || null;
  const [cle, setCle] = React.useState('');
  const [remplacer, setRemplacer] = React.useState(false);
  const [enCours, setEnCours] = React.useState(null);
  const [expediteurs, setExpediteurs] = React.useState(null);
  const [credits, setCredits] = React.useState(null);
  const [form, setForm] = React.useState({ expediteurEmail: '', expediteurNom: '', smsExpediteur: '' });
  const [telephone, setTelephone] = React.useState('');

  const relie = Boolean(brevo);
  React.useEffect(() => {
    setForm({
      expediteurEmail: brevo?.expediteurEmail || '',
      expediteurNom: brevo?.expediteurNom || '',
      smsExpediteur: brevo?.smsExpediteur || '',
    });
  }, [brevo?.expediteurEmail, brevo?.expediteurNom, brevo?.smsExpediteur]);

  // Expéditeurs validés du compte, relus chez Brevo à l'ouverture.
  React.useEffect(() => {
    if (!relie || expediteurs) return undefined;
    let actif = true;
    lireExpediteursBrevo(etabId).then(({ data }) => {
      if (!actif || !data) return;
      setExpediteurs(data.expediteurs || []);
      setCredits(data.creditsSms ?? null);
    });
    return () => { actif = false; };
  }, [relie, expediteurs, etabId]);

  if (lecture.statut === 'lecture' && !lecture.data) {
    return (
      <Bloc nom="brevo">
        <Entete titre="E-mails et SMS par Brevo" />
        <p style={ui.aide}>Lecture…</p>
      </Bloc>
    );
  }
  if (lecture.statut === 'echec') return null;

  const envoyerCle = async () => {
    if (enCours) return;
    setEnCours('relier');
    const { data, error } = await relierBrevo(etabId, cle);
    setCle('');
    setEnCours(null);
    if (error) { notify(error, 'error'); return; }
    setRemplacer(false);
    setExpediteurs(data.expediteurs || []);
    setCredits(data.creditsSms ?? null);
    onBrevo(data.brevo);
    notify(data.expediteurs?.length
      ? 'Votre compte Brevo est connecté. Vos e-mails et vos SMS automatiques partiront désormais de ce compte.'
      : "Brevo est connecté. Ajoutez une adresse dans Brevo › Expéditeurs, puis choisissez-la ici.", data.expediteurs?.length ? 'success' : 'warning');
  };

  const enregistrer = async () => {
    if (enCours) return;
    setEnCours('regler');
    const { data, error } = await reglerBrevo(etabId, form);
    setEnCours(null);
    if (error) { notify(error, 'error'); return; }
    onBrevo(data.brevo);
    notify('Vos réglages Brevo ont été enregistrés.', 'success');
  };

  const essayer = async () => {
    if (enCours) return;
    setEnCours('essai');
    const { data, error } = await essayerBrevo(etabId, telephone.trim());
    setEnCours(null);
    if (error) { notify(error, 'error'); return; }
    onBrevo(data.brevo);
    const partis = [data.email?.envoye && 'e-mail', data.sms?.envoye && 'SMS'].filter(Boolean);
    const refus = data.email?.erreur || data.sms?.erreur;
    if (refus) notify(partis.length ? `Essai : ${partis.join(' et ')} parti. ${refus}` : refus, 'error');
    else notify(`Essai parti : ${partis.join(' et ')}. Vérifiez votre boîte${data.sms ? ' et votre téléphone' : ''}.`, 'success');
  };

  const delier = async () => {
    if (enCours) return;
    if (!window.confirm('Déconnecter Brevo ?\nLes envois automatiques d’e-mails et de SMS depuis ce compte cesseront. La clé sera retirée du coffre.')) return;
    setEnCours('delier');
    const { error } = await delierBrevo(etabId);
    setEnCours(null);
    if (error) { notify(error, 'error'); return; }
    setExpediteurs(null);
    setCredits(null);
    onBrevo(null);
    notify('Brevo est délié.', 'success');
  };

  const champCle = (
    <form
      style={s.rangee}
      onSubmit={(e) => { e.preventDefault(); envoyerCle(); }}
      autoComplete="off"
    >
      <Input
        type="password"
        value={cle}
        onChange={(e) => setCle(e.target.value)}
        placeholder="Clé API Brevo (xkeysib-...)"
        aria-label="Clé API Brevo"
        autoComplete="off"
        spellCheck={false}
        style={s.champLarge}
      />
      <Btn variant="primary" type="submit" disabled={!cle.trim() || Boolean(enCours)} style={ui.btn44}>
        {enCours === 'relier' ? 'Vérification…' : relie ? 'Remplacer la clé' : 'Relier Brevo'}
      </Btn>
      {relie && <Btn variant="ghost" onClick={() => { setRemplacer(false); setCle(''); }} style={ui.btn44}>Annuler</Btn>}
    </form>
  );

  if (!relie) {
    return (
      <Bloc nom="brevo">
        <Entete titre="E-mails et SMS par Brevo" etat="Pas relié" />
        <p style={ui.aide}>
          Brevo envoie les confirmations de réservation, les e-mails du spa et les SMS. Créez une clé dans Brevo › SMTP et API. Collez-la ici.
        </p>
        {champCle}
      </Bloc>
    );
  }

  const enErreur = brevo.statut === 'erreur';
  const modifie = form.expediteurEmail !== (brevo.expediteurEmail || '')
    || form.expediteurNom !== (brevo.expediteurNom || '')
    || form.smsExpediteur !== (brevo.smsExpediteur || '');
  const quand = dateCourte(brevo.relieAt);

  return (
    <Bloc nom="brevo">
      <Entete titre="E-mails et SMS par Brevo" etat={enErreur ? 'À revoir' : 'Relié'} ton={enErreur ? 'alerte' : 'ok'} />
      {enErreur && brevo.derniereErreur && (
        <p style={s.erreur} role="status"><span>Votre dernier envoi a été refusé. </span><span data-no-translate>{brevo.derniereErreur}</span></p>
      )}
      <Ligne titre="Compte" aide={quand ? `Relié le ${quand}${brevo.reliePar ? ` par ${brevo.reliePar}` : ''}` : null}>
        <div style={s.valeur}>
          <span data-no-translate>{brevo.compteEmail || brevo.compteNom || 'Compte Brevo'}</span>
          {brevo.cleFin && <span style={s.discret}><span>clé terminée par </span><span data-no-translate>{brevo.cleFin}</span></span>}
        </div>
      </Ligne>
      {remplacer ? (
        <Ligne titre="Nouvelle clé" colonne>{champCle}</Ligne>
      ) : null}

      <Ligne titre="Adresse d’envoi" aide="Choisissez une adresse validée dans Brevo › Expéditeurs. Les réponses iront à l’adresse de réponse définie dans vos réglages.">
        {expediteurs === null ? (
          <span style={s.discret}>Lecture…</span>
        ) : expediteurs.length ? (
          <select
            value={form.expediteurEmail}
            onChange={(e) => setForm((f) => ({ ...f, expediteurEmail: e.target.value }))}
            aria-label="Adresse d’envoi"
            style={s.select}
            data-no-translate
          >
            {!form.expediteurEmail && <option value="">Choisir</option>}
            {expediteurs.map((x) => <option key={x.email} value={x.email}>{x.email}</option>)}
          </select>
        ) : (
          <span style={s.discret}>Vous n’avez pas encore d’adresse validée dans Brevo. Vous pouvez en ajouter une dans le menu « Expéditeurs ».</span>
        )}
      </Ligne>
      <Ligne titre="Nom affiché" aide="Vos clients verront ce nom comme expéditeur.">
        <Input
          value={form.expediteurNom}
          onChange={(e) => setForm((f) => ({ ...f, expediteurNom: e.target.value }))}
          placeholder="Nom de votre établissement"
          aria-label="Nom affiché"
          maxLength={70}
          style={s.champ}
        />
      </Ligne>
      <Ligne
        titre="Nom des SMS"
        aide={`Nom limité à 11 lettres ou chiffres, sans espace ni accent. Sans nom, aucun SMS ne part. Suisse et Liechtenstein · 3 SMS par numéro et 300 au total par jour.${credits != null ? ` Crédits SMS · ${credits}` : ''}`}
      >
        <Input
          value={form.smsExpediteur}
          onChange={(e) => setForm((f) => ({ ...f, smsExpediteur: e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 11) }))}
          placeholder="Ex. LaMaison"
          aria-label="Nom des SMS"
          maxLength={11}
          style={s.champ}
        />
      </Ligne>
      <div style={ui.pied}>
        <Btn variant="primary" onClick={enregistrer} disabled={!modifie || Boolean(enCours)} style={ui.btn44}>
          {enCours === 'regler' ? 'Enregistrement…' : 'Enregistrer'}
        </Btn>
      </div>

      <Ligne titre="Essai" aide="Vous recevrez un e-mail d’essai à votre adresse. Pour tester aussi les SMS, ajoutez un numéro de portable.">
        <div style={s.rangee}>
          <Input
            type="tel"
            value={telephone}
            onChange={(e) => setTelephone(e.target.value)}
            placeholder="Portable (facultatif)"
            aria-label="Portable pour l’essai"
            style={s.champ}
          />
          <Btn variant="ghost" onClick={essayer} disabled={Boolean(enCours) || modifie} style={ui.btn44}>
            {enCours === 'essai' ? 'Envoi…' : 'Envoyer un essai'}
          </Btn>
        </div>
      </Ligne>
      <div style={ui.pied}>
        {!remplacer && <Btn variant="ghost" onClick={() => setRemplacer(true)} disabled={Boolean(enCours)} style={ui.btn44}>Remplacer la clé</Btn>}
        <Btn variant="danger" onClick={delier} disabled={Boolean(enCours)} style={ui.btn44}>
          {enCours === 'delier' ? 'Effacement…' : 'Délier Brevo'}
        </Btn>
      </div>
    </Bloc>
  );
}

// ── Lightspeed ──────────────────────────────────────────────────────────────

function BlocLightspeed({ etablissement }) {
  const etabId = etablissement?.id;
  const [provider, setProvider] = React.useState(undefined);
  const [statut, setStatut] = React.useState(null);
  const [lecture, setLecture] = React.useState('lecture');
  const [assistant, setAssistant] = React.useState(null);
  const [action, setAction] = React.useState(null);

  React.useEffect(() => {
    let actif = true;
    supabase.from('pos_providers').select('id, slug, label').order('label').then(({ data, error }) => {
      if (!actif) return;
      if (error) { setProvider(null); setLecture('echec'); return; }
      const liste = data || [];
      setProvider(liste.find((p) => p.slug === 'lightspeed') || liste[0] || null);
    });
    return () => { actif = false; };
  }, []);

  const lireStatut = React.useCallback(async () => {
    if (!etabId || !provider) { if (provider === null) setLecture('lue'); return; }
    setLecture('lecture');
    try {
      setStatut(await callPosEdge(POS_OAUTH_FN, 'status', { etablissementId: etabId, providerId: provider.id }));
      setLecture('lue');
    } catch (err) {
      console.error('[connexions] statut Lightspeed', err?.status || err?.name);
      setStatut(null);
      setLecture('echec');
    }
  }, [etabId, provider]);
  React.useEffect(() => { lireStatut(); }, [lireStatut]);

  const st = statut?.status;
  const relie = st === 'connected';
  const choixRestaurant = st === 'needs_location';
  const enErreur = st === 'error';

  const synchroniser = async () => {
    if (action || !statut?.id) return;
    setAction('synchro');
    try {
      const res = await callPosEdge(POS_BACKFILL_FN, null, { connectionId: statut.id, days: statut.last_sync_at ? 7 : 14 });
      if ((res.daysProcessed ?? 0) === 0 && (res.daysErrored ?? 0) > 0) notify(`Nous n’avons pas pu synchroniser vos ventes. ${res.errors?.[0]?.error || 'Une erreur est survenue. Nous n’avons pas pu en identifier la cause.'}`, 'error');
      else notify(`La synchronisation est terminée. Nous avons récupéré ${res.salesTotal ?? 0} ventes sur ${res.daysProcessed} jours.`, 'success');
    } catch (err) {
      notify(`Nous n’avons pas pu synchroniser vos données. ${messageErreur(err, 'caisse')}`, 'error');
    } finally {
      setAction(null);
      lireStatut();
    }
  };

  const delier = async () => {
    if (action || !provider) return;
    if (!window.confirm(`Voulez-vous déconnecter ${provider.label} ?\nVous conserverez les ventes déjà synchronisées.`)) return;
    setAction('delier');
    try {
      await callPosEdge(POS_OAUTH_FN, 'disconnect', { etablissementId: etabId, providerId: provider.id });
      notify(`${provider.label} est délié.`, 'success');
    } catch (err) {
      notify(`Nous n’avons pas pu dissocier ce compte. ${messageErreur(err, 'caisse')}`, 'error');
    } finally {
      setAction(null);
      lireStatut();
    }
  };

  const nom = provider?.label || 'Lightspeed';
  const etat = lecture === 'lecture' && !statut ? null
    : relie ? 'Relié' : choixRestaurant ? 'Restaurant à choisir' : enErreur ? 'À revoir' : lecture === 'echec' ? 'Illisible' : 'Pas relié';
  const ton = relie ? 'ok' : (choixRestaurant || enErreur || lecture === 'echec') ? 'alerte' : null;
  const derniere = statut?.last_sync_at ? zurichDateHeure(statut.last_sync_at) : null;

  return (
    <Bloc nom="lightspeed">
      <Entete titre={<span data-no-translate>{nom}</span>} etat={etat} ton={ton} />
      <p style={ui.aide}>Reliez la caisse pour voir les ventes du jour et recevoir les bons sur le KDS. Préparez aussi la mise en place du lendemain.</p>
      {provider === null && lecture !== 'echec' && <p style={ui.aide}>Aucune caisse n’est disponible pour le moment.</p>}
      {relie && (
        <p style={ui.aide}>
          {derniere ? `Dernière synchronisation le ${derniere.date} à ${derniere.heure}.` : "Aucune vente n’a été importée pour l’instant."}
        </p>
      )}
      {enErreur && statut?.last_error && (
        <p style={s.erreur} role="status"><span data-no-translate>{statut.last_error}</span></p>
      )}
      {provider && (
        <div style={ui.pied}>
          {lecture === 'echec' && <Btn variant="ghost" onClick={lireStatut} style={ui.btn44}>Réessayer</Btn>}
          {lecture !== 'echec' && !relie && !choixRestaurant && (
            <Btn variant="ghost" onClick={() => setAssistant(enErreur ? 'reconnect' : 'connect')} disabled={lecture === 'lecture'} style={ui.btn44}>
              {enErreur ? 'Reconnecter' : `Relier ${nom}`}
            </Btn>
          )}
          {choixRestaurant && <Btn variant="ghost" onClick={() => setAssistant('location')} style={ui.btn44}>Choisir le restaurant</Btn>}
          {relie && (
            <Btn variant="ghost" onClick={synchroniser} disabled={Boolean(action)} style={ui.btn44}>
              {action === 'synchro' ? 'Synchronisation…' : 'Synchroniser'}
            </Btn>
          )}
          {(relie || choixRestaurant || enErreur) && (
            <Btn variant="danger" onClick={delier} disabled={Boolean(action)} style={ui.btn44}>
              {action === 'delier' ? 'Déconnexion…' : 'Délier'}
            </Btn>
          )}
        </div>
      )}
      {assistant && provider && (
        <LightspeedConnectWizard
          etablissement={etablissement}
          provider={provider}
          mode={assistant}
          onClose={() => { setAssistant(null); lireStatut(); }}
        />
      )}
    </Bloc>
  );
}

// ── Terminal de paiement ────────────────────────────────────────────────────

function BlocTerminal({ etablissement, role, lecture }) {
  const caisseActive = isPageActiveForEtab(etablissement, 'caisse');
  const peutRelier = caisseActive && peutHabillerCaisse(role);
  const terminaux = lecture.data?.terminaux || [];
  const nombre = terminaux.reduce((n, t) => n + (t.nombre || 0), 0);
  const etat = lecture.statut !== 'lue' ? null : nombre ? 'Relié' : 'Pas relié';

  const relier = () => {
    demanderSectionCaisse('terminal');
    ouvrirCompte('caisse');
  };

  return (
    <Bloc nom="terminal">
      <Entete titre="Terminal de paiement" etat={etat} ton={nombre ? 'ok' : null} />
      {terminaux.length > 0 && (
        <ul style={s.liste}>
          {terminaux.map((t) => (
            <li key={t.prestataire} style={s.ligneListe}>
              <span data-no-translate>{NOMS_TERMINAUX[t.prestataire] || t.prestataire}</span>
              <span style={s.discret}>{t.nombre > 1 ? `${t.nombre} terminaux` : '1 terminal'}</span>
            </li>
          ))}
        </ul>
      )}
      <p style={ui.aide}>
        Reliez votre terminal dans les réglages de la caisse. L’argent arrive sur votre compte chez le prestataire.
      </p>
      <ul style={s.liste} aria-label="Prestataires à venir">
        {TERMINAUX_A_VENIR.map((nom) => (
          <li key={nom} style={s.ligneListe}>
            <span data-no-translate>{nom}</span>
            <span style={s.discret}>Pas encore branché</span>
          </li>
        ))}
      </ul>
      <p style={ui.aide}>
        Aujourd’hui, vous pouvez uniquement utiliser le terminal d’essai.
      </p>
      {!caisseActive && <p style={ui.aide}>Vous n’avez pas encore activé la caisse dans cet établissement.</p>}
      {peutRelier && (
        <div style={ui.pied}>
          <Btn variant="ghost" onClick={relier} style={ui.btn44}>{nombre ? 'Gérer les terminaux' : 'Relier un terminal'}</Btn>
        </div>
      )}
    </Bloc>
  );
}

const s = {
  intro: { margin: '0 0 8px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  bloc: { padding: '20px 0', borderBottom: '1px solid var(--rule-soft)', minWidth: 0 },
  entete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 6 },
  titre: { margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  etat: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', fontWeight: 'var(--g2)' },
  point: { width: 8, height: 8, borderRadius: 'var(--r-full)', flexShrink: 0 },
  rangee: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', minWidth: 0, marginTop: 10 },
  champ: { width: 220, maxWidth: '100%' },
  champLarge: { flex: '1 1 260px', minWidth: 0, maxWidth: 420 },
  select: {
    minHeight: 'var(--controle)', maxWidth: '100%', padding: '0 12px', borderRadius: 'var(--r)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
    background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--t2)', fontFamily: 'var(--font)',
  },
  valeur: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, fontSize: 'var(--t2)', color: 'var(--text)', minWidth: 0, overflowWrap: 'anywhere' },
  discret: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  erreur: { margin: '8px 0', fontSize: 'var(--t2)', color: 'var(--warning-text)', lineHeight: 1.45 },
  alerte: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
    padding: '12px 16px', borderRadius: 'var(--r)', background: 'var(--warning-bg)', color: 'var(--warning-text)', fontSize: 'var(--t2)',
  },
  liste: { listStyle: 'none', margin: '8px 0', padding: 0 },
  ligneListe: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    minHeight: 'var(--ligne)', borderBottom: '1px solid var(--rule-soft)', fontSize: 'var(--t2)', color: 'var(--text)',
  },
};
