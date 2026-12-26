import React from 'react';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { surChangementMessages } from '../../hooks/useUnreadPrivateMessages.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { useBrouillons, poserBrouillon, viderBrouillon } from './brouillons.js';
import { MAX_LENGTH, estDIci, groupConversations, premierNonLu, rangerDiscussions } from './conversations.js';

// Le repère « Nouveaux messages » se pose à l'ouverture du fil et n'en bouge
// plus : le fil ouvert est lu aussitôt. `cle` change à chaque ouverture, null
// tant que rien n'est affiché.
export function useRepere(cle, calculer) {
  const ref = React.useRef({ cle: null, id: null });
  if (ref.current.cle !== cle) ref.current = { cle, id: cle ? calculer() : null };
  return ref.current.id;
}

// La phrase d'un envoi refusé. La base refuse (42501) quand la personne vient
// d'être masquée ou n'a plus d'établissement en commun avec l'expéditeur.
export const raisonRefus = (err) => (String(err?.code) === '42501'
  ? 'Vous ne pouvez plus écrire à cette personne.'
  : messageErreur(err, 'messages'));

// ─────────────────────────────────────────────────────────────────────────────
// Conversations à deux, communes à la page Messages et au panneau de la barre du
// haut : les personnes que la base laisse voir, les messages, la conversation
// ouverte, son brouillon et son envoi.
//
//   actif   la page (ou le panneau) est à l'écran : la liste se lit à ce
//           moment, puis à chaque message et au retour sur l'application. Une
//           personne masquée entre-temps disparaît donc sans recharger.
//   filId   la personne dont le fil est affiché, ou null
//
// Aucun canal temps réel de plus : on relit sur les changements signalés par
// celui du badge (surChangementMessages).
// ─────────────────────────────────────────────────────────────────────────────
export function useConversations({ userId, etabId, actif, filId = null, search = '' }) {
  const db = dbService.getBridge()?.db;
  const [contacts, setContacts] = React.useState([]);
  const [messages, setMessages] = React.useState([]);
  const [etat, setEtat] = React.useState('chargement'); // 'pret', 'erreur'
  const [envoi, setEnvoi] = React.useState(false);
  const brouillons = useBrouillons(userId);

  // Une réponse arrivée après une plus récente est ignorée. Une lecture en
  // échec garde ce qui était affiché.
  const tour = React.useRef(0);
  const relire = React.useCallback(async () => {
    if (!db) return;
    tour.current += 1;
    const n = tour.current;
    try {
      const [c, m] = await Promise.all([db.listContactsMessagerie(), db.listAllPrivateMessages()]);
      if (n !== tour.current) return;
      setContacts(c);
      setMessages(m);
      setEtat('pret');
    } catch (err) {
      console.error('[messages]', err);
      if (n === tour.current) setEtat((e) => (e === 'pret' ? e : 'erreur'));
    }
  }, [db]);

  React.useEffect(() => {
    if (!actif) return undefined;
    relire();
    const off = surChangementMessages(relire);
    const auRetour = () => { if (document.visibilityState === 'visible') relire(); };
    document.addEventListener('visibilitychange', auRetour);
    return () => { tour.current += 1; off(); document.removeEventListener('visibilitychange', auRetour); };
  }, [actif, relire, userId]);

  const conversations = React.useMemo(() => groupConversations(messages, userId), [messages, userId]);
  const discussions = React.useMemo(
    () => rangerDiscussions({ contacts, conversations, userId, etabId, search }),
    [contacts, conversations, userId, etabId, search],
  );
  const contactDe = React.useCallback(
    (id) => contacts.find((c) => c.id === id && estDIci(c, etabId)) || null,
    [contacts, etabId],
  );

  const selected = filId ? contactDe(filId) : null;
  const affiche = actif && Boolean(selected);
  const thread = React.useMemo(
    () => (filId ? [...(conversations.get(filId) || [])].reverse() : []),
    [conversations, filId],
  );
  const repere = useRepere(affiche ? filId : null, () => premierNonLu(thread, userId));

  // Lu : seulement la conversation affichée, et seulement quand elle l'est
  // vraiment (la page peut rester montée derrière une autre).
  React.useEffect(() => {
    if (!affiche || !premierNonLu(thread, userId)) return;
    Promise.resolve(db.markPrivateMessagesRead(userId, filId))
      .then(() => window.dispatchEvent(new Event('sc:messages-read')));
    const now = new Date().toISOString();
    setMessages((prev) => prev.map((m) => (
      m.senderId === filId && m.recipientId === userId && !m.readAt ? { ...m, readAt: now } : m
    )));
  }, [affiche, thread, userId, filId, db]);

  const ajouter = React.useCallback((m) => setMessages((prev) => [m, ...prev.filter((x) => x.id !== m.id)]), []);

  // Rend vrai quand le message est parti. Le champ se vide seulement alors.
  const envoyer = async () => {
    const brut = brouillons[filId] || '';
    const texte = brut.trim();
    if (!texte || !selected?.ouvert || envoi) return false;
    if (texte.length > MAX_LENGTH) {
      notifyLegacy(`Message trop long (${MAX_LENGTH} caractères au maximum)`, 'warning');
      return false;
    }
    setEnvoi(true);
    try {
      ajouter(await db.sendPrivateMessage(filId, texte, userId));
      viderBrouillon(userId, filId, brut);
      return true;
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu envoyer le message. ${raisonRefus(err)}`, 'error');
      relire();
      return false;
    } finally { setEnvoi(false); }
  };

  const supprimer = async (m) => {
    try {
      // Vocal : le message d'abord, puis son fichier (legacySupabase).
      await db.deletePrivateMessage(m.id, m.audioPath);
      setMessages((prev) => prev.filter((x) => x.id !== m.id));
    } catch (err) { notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'messages')}`, 'error'); }
  };

  return {
    etat, relire, contacts, discussions, contactDe, selected, thread, repere,
    brouillons, brouillon: (filId && brouillons[filId]) || '',
    ecrire: (texte) => poserBrouillon(userId, filId, texte),
    envoi, envoyer, ajouter, supprimer,
  };
}
