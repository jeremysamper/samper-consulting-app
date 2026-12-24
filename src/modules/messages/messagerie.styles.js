// Messagerie : styles partagés par la page Messages et le panneau de la barre
// du haut (ligne d'une personne, fil, bulles, zone de saisie). La mise en
// place (deux volets de toute la hauteur) et les états au survol sont dans
// messages.css. Ni pastille d'initiales ni cadre : le nom suffit à la ligne,
// les messages reçus sont blancs sur le gris de la page, les siens d'un ton
// plus soutenu.

// Hauteur d'une cible d'action : 44 px au doigt (coque téléphone ou
// tablette), --controle (40 px) à l'ordinateur.
export const cibleDe = (tactile) => (tactile ? 44 : 'var(--controle)');

export const sm = {
  corps: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 },
  haut: { display: 'flex', alignItems: 'baseline', gap: 12, minWidth: 0 },
  nom: { flex: 1, minWidth: 0, fontSize: 'calc(var(--t2) + 1px)', fontWeight: 'var(--g3)', color: 'var(--text)', whiteSpace: 'nowrap' },
  date: { fontSize: 'var(--t1)', color: 'var(--text2)', flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
  bas: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  apercu: { flex: 1, minWidth: 0, fontSize: 'var(--t2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // Compteur de non-lus : --on-accent obligatoire. En --surface, la règle
  // « pastilles en texte » d'app.css retirait le fond (compteur invisible).
  nonLus: { minWidth: 18, height: 18, padding: '0 5px', borderRadius: 'var(--r-full)', background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  // Liste qui défile dans sa zone.
  liste: { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', background: 'var(--zone)' },
  vide: { padding: '14px max(14px, var(--debord, 14px))', color: 'var(--text2)', fontSize: 'var(--t2)', lineHeight: 1.45 },

  // Fil : en-tête, messages qui défilent, zone de saisie.
  filTete: { display: 'flex', alignItems: 'center', gap: 12, minHeight: 60, padding: '6px var(--msg-bord, 14px)', boxSizing: 'border-box', flexShrink: 0, minWidth: 0 },
  filTetePanneau: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 14px', flexShrink: 0, minWidth: 0 },
  retour: { minHeight: 44, flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6 },
  filNom: { display: 'block', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  filRole: { display: 'block', fontSize: 'var(--t2)', color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  messages: { flex: 1, minHeight: 160, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 8, padding: '4px var(--msg-bord, 14px) 16px' },
  messagesPanneau: { flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 8, padding: 12, background: 'var(--bg)' },
  jour: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)', padding: '8px 0 2px', flexShrink: 0 },
  bulleRang: { display: 'flex', alignItems: 'flex-end', gap: 4, flexShrink: 0, minWidth: 0 },
  // Largeur de lecture : 560 px au plus, quelle que soit la largeur du fil.
  bulle: { padding: '9px 14px', minWidth: 0, borderRadius: 'var(--r)' },
  bulleMoi: { background: 'var(--msg-moi, var(--selection))' },
  bulleAutre: { background: 'var(--zone)' },
  bulleTexte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'break-word' },
  bulleMeta: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 4 },
  supprimer: { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, background: 'none', borderWidth: 0, borderRadius: 'var(--r)', color: 'var(--text3)', cursor: 'pointer', fontSize: 'var(--t3)', lineHeight: 1, flexShrink: 0 },
  saisie: { display: 'flex', flexDirection: 'column', gap: 6, padding: '12px var(--msg-bord, 14px)', background: 'var(--zone)', flexShrink: 0 },
  saisieLigne: { display: 'flex', alignItems: 'flex-end', gap: 8, minWidth: 0 },
  champ: { flex: 1, minWidth: 0, padding: '10px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', color: 'var(--text)', background: 'var(--surface)', fontFamily: 'var(--font)', boxSizing: 'border-box', resize: 'none', lineHeight: 1.5 },
  // Bouton micro de la ligne de saisie : carré, à la hauteur d'une cible.
  micro: { flexShrink: 0, padding: 0 },

  // Zone vocale (lot C3) : le texte d'état prend la place libre, les boutons
  // se rangent à droite et passent à la ligne quand la largeur manque.
  vocalLigne: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, minWidth: 0 },
  vocalCorps: { flex: '1 1 180px', minWidth: 0 },
  vocalActions: { display: 'flex', gap: 8, flexShrink: 0, marginLeft: 'auto' },
  vocalEtat: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' },
  vocalColonne: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  vocalPoint: { width: 10, height: 10, borderRadius: '50%', background: 'var(--danger-text)', flexShrink: 0 },
  vocalTexte: { fontSize: 'var(--t2)', color: 'var(--text)', minWidth: 0, overflowWrap: 'break-word' },
  vocalTemps: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t2)', color: 'var(--text2)', whiteSpace: 'nowrap' },
  vocalAide: { fontSize: 'var(--t1)', color: 'var(--text2)', minWidth: 0, overflowWrap: 'break-word' },
};
