import { useEffect, useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Ligne } from '../compte/sections/reglagesUi.jsx';
import { notify } from '../../components/toast/index.js';
import { activerPush, desactiverPush, etatPush, testerPush } from '../../services/pushNotifications.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Notifications » : prévenir CET appareil (téléphone, tablette du pass) à
// chaque nouvelle réservation en ligne de l'établissement affiché, et, pour
// qui ouvre la Caisse, quand la cuisine a préparé les plats envoyés. Chaque
// appareil s'active une fois ; l'envoi part du serveur (Edge Function
// « notifications »), même app fermée. Un seul abonnement pour tout : ce que
// l'appareil reçoit dépend des droits de la personne, relus à chaque envoi.
//
// L'état de l'appareil et les trois actions vivent dans un hook : la tuile
// « Prévenir cet appareil » de l'accueil du module en tire sa ligne d'état et
// ouvre la section des réglages.
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGES = {
  'ios-a-installer': "Dans Safari, touchez Partager puis « Sur l’écran d’accueil ». Ouvrez Jouanet via l’icône et revenez ici.",
  'non-supporte': 'Votre navigateur ne gère pas ces notifications. Utilisez Chrome, Edge, Firefox ou Safari.',
  refuse: "Notifications bloquées sur cet appareil. Autorisez-les dans les réglages du navigateur.",
  'tablette-partagee': "Cet appareil sert à toute l’équipe. Activez les notifications sur votre téléphone.",
};
// Le mode d'emploi de l'iPhone, repris tel quel par l'invitation de la Caisse.
export const MESSAGE_IOS = MESSAGES['ios-a-installer'];

// Ce que l'appareil reçoit, phrase entière par cas (la traduction du DOM
// travaille sur des chaînes fixes) : réservations seules, plats prêts seuls,
// les deux.
const TEXTES = {
  reservations: {
    titre: 'Nouvelles réservations en ligne',
    inactif: 'Une notification à chaque réservation en ligne, même app fermée.',
    actif: 'Activées sur cet appareil.',
  },
  platsPrets: {
    titre: 'Plats prêts en cuisine',
    inactif: 'Une notification quand vos plats sont prêts, même app fermée.',
    actif: 'Activées sur cet appareil.',
  },
  lesDeux: {
    titre: 'Réservations en ligne et plats prêts',
    inactif: 'Recevez les alertes de réservation en ligne et de plats prêts, même quand Jouanet est fermé.',
    actif: 'Activées sur cet appareil.',
  },
};

// options.pageEssai : où mène le tap de la notification d'essai ('caisse' pour
// qui n'a pas Réservations ; sans valeur, Réservations).
export function useNotificationsAppareil(etablissementId, user, options = {}) {
  const pageEssai = options.pageEssai;
  const [etat, setEtat] = useState(null); // null = lecture en cours
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    let vivant = true;
    setEtat(null);
    etatPush(etablissementId).then((e) => { if (vivant) setEtat(e); }).catch(() => { if (vivant) setEtat('non-supporte'); });
    return () => { vivant = false; };
  }, [etablissementId]);
  // Activé ou désactivé dans la page des réglages (section 'notifications') :
  // la tuile de Réservations restée montée relit l'état de l'appareil.
  useReglageModifie('notifications', () => {
    etatPush(etablissementId).then(setEtat).catch(() => {});
  });

  async function activer() {
    setEnCours(true);
    try {
      const { error } = await activerPush(etablissementId, user?.id);
      if (error) { notify(error, 'error'); setEtat(await etatPush(etablissementId)); return; }
      setEtat('actif');
      const t = await testerPush(pageEssai);
      notify(t.error ? 'Notifications activées sur cet appareil.' : 'Notifications activées : une notification d’essai arrive.', 'success');
    } finally {
      setEnCours(false);
    }
  }

  async function tester() {
    setEnCours(true);
    try {
      const { data, error } = await testerPush(pageEssai);
      if (error) notify(error, 'error');
      else notify(data?.envoyes ? 'La notification d’essai a été envoyée.' : 'Nous n’avons réussi à joindre aucun appareil.', data?.envoyes ? 'success' : 'warning');
    } finally {
      setEnCours(false);
    }
  }

  async function desactiver() {
    setEnCours(true);
    try {
      await desactiverPush(etablissementId);
      setEtat('inactif');
      notify('Notifications désactivées sur cet appareil.', 'info');
    } finally {
      setEnCours(false);
    }
  }

  return { etat, actif: etat === 'actif', enCours, activer, tester, desactiver };
}
// La section des réglages. notifs : ce que rend useNotificationsAppareil.
// recoit : { reservations, platsPrets } (caisse/avisPret.js, ceQueRecoit) ;
// sans lui, elle parle des réservations, comme avant.
export function PanneauNotifications({ notifs, recoit }) {
  const { etat, actif, enCours, activer, tester, desactiver } = notifs;
  const platsPrets = recoit?.platsPrets === true;
  const reservations = recoit ? recoit.reservations === true : true;
  const t = platsPrets && reservations ? TEXTES.lesDeux : platsPrets ? TEXTES.platsPrets : TEXTES.reservations;

  return (
    <div role="region" aria-label="Notifications sur cet appareil">
      <Ligne colonne titre={t.titre} aide={etat === null ? 'Vérification…' : MESSAGES[etat] || (actif ? t.actif : t.inactif)}>
        {etat === 'inactif' && <Btn variant="primary" onClick={activer} disabled={enCours}>{enCours ? 'Activation…' : 'Activer sur cet appareil'}</Btn>}
        {actif && (
          <div style={{ display: 'flex', gap: '4px 18px', flexWrap: 'wrap' }}>
            <Btn onClick={tester} disabled={enCours}>Envoyer un essai</Btn>
            <Btn onClick={desactiver} disabled={enCours}>Désactiver</Btn>
          </div>
        )}
        {/* Le son et la vibration appartiennent au téléphone : l'app envoie un
            motif de vibration avec l'avis, elle ne coupe jamais le son. */}
        {platsPrets && (etat === 'inactif' || actif) && (
          <p className="phrase" data-aide-vibreur="">
            <span>Pour vibrer sans sonner, mettez ce téléphone en mode vibreur.</span>{' '}
            <span>Le son suit les réglages du téléphone.</span>
          </p>
        )}
      </Ligne>
    </div>
  );
}
