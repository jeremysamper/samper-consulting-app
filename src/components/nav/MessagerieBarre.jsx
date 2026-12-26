import React from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare } from 'lucide-react';
import { Btn } from '../ui/index.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import ListeDiscussions from '../../modules/messages/ListeDiscussions.jsx';
import FilConversation from '../../modules/messages/FilConversation.jsx';
import { useConversations } from '../../modules/messages/useConversations.js';
import { useEnregistreur } from '../../modules/messages/useEnregistreur.js';
import { cibleDe } from '../../modules/messages/messagerie.styles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Messagerie de la barre du haut : l'icône (badge des non-lus, le même chiffre
// que la barre latérale et la tuile) et le panneau qu'elle ouvre. Menu
// déroulant sur ordinateur et tablette, feuille plein écran sur téléphone.
//
// Tout vient de la page Messages (src/modules/messages) : les conversations
// (useConversations, lues à l'ouverture puis à chaque message, sans canal temps
// réel de plus), la liste, le fil, et les messages commencés, communs aux deux.
//
// Une seule entrée d'historique à la fois (liste ou conversation) : « retour »
// dans une conversation ramène à la liste, puis referme ; « Fermer » depuis une
// conversation ne laisse aucune entrée orpheline.
// ─────────────────────────────────────────────────────────────────────────────

export default function MessagerieBarre({ user, etabId, open, onOpenChange, unread = 0, shellMode, onToutVoir, btnStyle, dotStyle, iconSize = 18 }) {
  const telephone = shellMode === 'telephone';
  const cible = cibleDe(shellMode !== 'ordinateur');
  const [filId, setFilId] = React.useState(null);
  const composerRef = React.useRef(null);
  const conv = useConversations({ userId: user.id, etabId, actif: open, filId });
  const { contactDe } = conv;

  const filIdRef = React.useRef(filId);
  filIdRef.current = filId;
  const surRetour = React.useCallback(() => {
    if (filIdRef.current) setFilId(null);
    else onOpenChange(false);
  }, [onOpenChange]);
  useBackLayer(open, surRetour, filId ? 'messagerie-fil' : 'messagerie');

  React.useEffect(() => { if (!open) setFilId(null); }, [open]);
  // La personne vient d'être masquée, ou n'est plus d'ici : son fil se referme.
  React.useEffect(() => {
    if (filId && conv.etat === 'pret' && !contactDe(filId)) setFilId(null);
  }, [filId, conv.etat, contactDe]);

  // Vocal : abandonné, sans rien laisser, quand son fil n'est plus affiché
  // (autre conversation, retour à la liste, panneau refermé).
  const enregistreur = useEnregistreur({
    filAffiche: open ? filId : null,
    expediteur: user.id,
    onEnvoye: conv.ajouter,
  });

  const ouvrirFil = (id) => {
    setFilId(id);
    if (shellMode === 'ordinateur') requestAnimationFrame(() => composerRef.current?.focus());
  };

  const envoyer = async () => { if (await conv.envoyer()) composerRef.current?.focus(); };

  const contenu = conv.selected ? (
    <FilConversation
      conv={conv} userId={user.id} composerRef={composerRef} onEnvoyer={envoyer}
      onRetour={() => setFilId(null)} court cible={cible}
      enregistreur={enregistreur} onVocal={() => enregistreur.demarrer(filId)}
    />
  ) : <div className="msg-liste"><ListeDiscussions conv={conv} userId={user.id} onOuvrir={ouvrirFil} /></div>;

  // Les clics restent dans le panneau : la coque referme sur un clic dehors.
  // Téléphone : role="region" et non role="dialog", que la règle mobile
  // d'app.css décolle des bords (margin 8px) ; la feuille couvre l'écran.
  const panneau = open && (
    <div
      style={telephone ? st.feuille : { ...st.deroulant, top: shellMode === 'ordinateur' ? 46 : 44 }}
      role={telephone ? 'region' : 'dialog'}
      aria-label="Messages"
      onClick={(e) => e.stopPropagation()}
    >
      <div style={st.tete}>
        <span style={st.titre}>Messages</span>
        <button type="button" style={st.lien} onClick={onToutVoir}>Tout voir</button>
        {telephone && (
          <Btn variant="ghost" onClick={() => onOpenChange(false)} ariaLabel="Fermer la messagerie" style={st.fermer}>Fermer</Btn>
        )}
      </div>
      <div className="msg-panneau">{contenu}</div>
    </div>
  );

  // Un message commencé, ici ou dans la page, retient la mise à jour de l'app.
  const messageCommence = Object.values(conv.brouillons).some((x) => String(x || '').trim());

  return (
    <div style={{ position: 'relative' }} data-brouillon={messageCommence ? '' : undefined}>
      <button
        type="button"
        className="app-bar-btn"
        style={btnStyle}
        onClick={(e) => { e.stopPropagation(); onOpenChange(!open); }}
        aria-label={unread > 0 ? `Messages (${unread} non lu${unread > 1 ? 's' : ''})` : 'Messages'}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Messages"
      >
        <MessageSquare size={iconSize} strokeWidth={2} aria-hidden="true" />
        {unread > 0 && <div style={dotStyle}>{unread}</div>}
      </button>
      {/* Téléphone : rendue dans <body>, le flou de la barre du haut
          (backdrop-filter) ferait de la barre le cadre d'un élément fixe. */}
      {telephone ? (panneau && createPortal(panneau, document.body)) : panneau}
    </div>
  );
}

const st = {
  deroulant: {
    position: 'absolute', right: 0, width: 380, maxWidth: 'calc(100vw - 24px)',
    height: 'min(560px, calc(100vh - 90px))', display: 'flex', flexDirection: 'column',
    background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)',
    boxShadow: 'var(--sh-lg)', zIndex: 200, overflow: 'hidden', fontFamily: 'var(--font)',
  },
  // Au-dessus de la barre du haut (50), au niveau des fenêtres des modules.
  feuille: {
    position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column',
    background: 'var(--surface)', fontFamily: 'var(--font)',
    paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)',
  },
  tete: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px 8px 14px', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)', flexShrink: 0, minHeight: 52, boxSizing: 'border-box' },
  titre: { flex: 1, minWidth: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  lien: { background: 'none', borderWidth: 0, color: 'var(--lien)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', cursor: 'pointer', fontFamily: 'var(--font)', padding: '8px 6px', minHeight: 44, flexShrink: 0 },
  fermer: { minHeight: 44, flexShrink: 0 },
};
