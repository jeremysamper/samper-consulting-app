import { BRAND, WEB_TYPE } from '../../design/brandTokens.js';
import { fen } from '../../components/ui/fenetreStyles.js';

// ─── Relevé CCNT : styles du document imprimable ────────────────────────────
// Document remis au collaborateur et opposable en cas de contrôle : il suit la
// même DA que les autres exports (tokens de marque, trois niveaux, aucun gras),
// et rien n'y est écrit en dur.
// ccntCell vit hors de `pls` parce qu'il s'applique à une table HTML native.
const ccntCell = {
  border: `0.5pt solid ${BRAND.color.ruleLight}`,
  padding: '3px 5px',
  fontSize: 9,
  verticalAlign: 'middle',
  ...WEB_TYPE.data,
};

const ccnt = {
  page: { position: 'absolute', left: -99999, top: 0, width: '180mm', background: BRAND.color.white, color: BRAND.color.ink, fontSize: 10, ...WEB_TYPE.data },
  bloc: { border: `0.5pt solid ${BRAND.color.rule}`, borderLeft: `2.2pt solid ${BRAND.color.accent}`, padding: 10, marginBottom: 10 },
  titreDoc: { fontSize: 16, marginBottom: 6, textAlign: 'center', color: BRAND.color.primary, ...WEB_TYPE.voice },
  sousTitreDoc: { fontSize: 10, textAlign: 'center', marginBottom: 10, color: BRAND.color.stone, ...WEB_TYPE.voiceItalic },
  identiteGrille: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, fontSize: 10 },
  etiquette: { fontSize: 8, color: BRAND.color.stone, ...WEB_TYPE.label },
  titreBloc: { fontSize: 8, marginBottom: 6, color: BRAND.color.primary, ...WEB_TYPE.label },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 9, marginBottom: 10, border: `0.5pt solid ${BRAND.color.rule}` },
  tableInterne: { width: '100%', borderCollapse: 'collapse' },
  th: { border: `0.5pt solid ${BRAND.color.primary}`, padding: '4px 5px', fontSize: 7, background: BRAND.color.primary, color: BRAND.color.white, verticalAlign: 'middle', ...WEB_TYPE.label },
  ligneZebre: { background: BRAND.color.zebra },
  ligneNormale: { background: BRAND.color.white },
  ligneTotal: { background: BRAND.color.tint, borderTop: `1pt solid ${BRAND.color.primary}` },
  // Les heures sont des montants : elles se lisent en Lora.
  valeur: { textAlign: 'right', ...WEB_TYPE.voice },
  depassement: { textAlign: 'right', color: BRAND.color.primary, ...WEB_TYPE.voice },
  signatureLigne: { borderBottom: `0.5pt solid ${BRAND.color.rule}`, height: 40 },
  mentionLegale: { fontSize: 8, color: BRAND.color.stone, marginTop: 8, textAlign: 'center', ...WEB_TYPE.data },
};

const pls = {
  root: { display: 'flex', flexDirection: 'column', gap: 14 },
  // Compte du bouton « À traiter ».
  compteTraiter: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 22, height: 22, padding: '0 6px', marginLeft: 2, borderRadius: 'var(--r-full)', background: 'var(--piste)', color: 'var(--text)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', fontFamily: 'var(--font-num)' },
  pointBtn: { padding: '10px 16px', background: 'var(--success-fill)', color: 'var(--on-success)', border: 'none', borderRadius: 'var(--r)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', cursor: 'pointer', fontFamily: 'var(--font)', flex: 1 },
  // Texte lu par le lecteur d'écran seul (en-tête de la colonne des personnes).
  horsEcran: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' },
  // Téléphone (consultant / patron), sous le nom (PhoneLink).
  phoneLink: { display: 'inline-block', marginTop: 2, fontSize: 'var(--t1)' },
  // Mobile : cible de tap confortable sans agrandir la carte.
  mobilePhone: { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', minHeight: 32, fontSize: 'var(--t2)' },
  // Glisser-déposer (useGlisserHoraires) : un horaire attrapable ne sélectionne
  // pas de texte et n'ouvre pas le menu d'appui long ; l'horaire traîné pâlit,
  // celui de l'appui long se soulève. Case visée : filet intérieur en ombre
  // (jamais en bordure), fond et filet selon la règle de dépôt.
  horaireAttrapable: { userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' },
  horaireOrigine: { opacity: 0.35, outline: '2px dashed var(--onglet)', outlineOffset: -2 },
  horaireSouleve: { transform: 'scale(1.04)', zIndex: 2 },
  caseVisee: {
    ok: { background: 'var(--selection)', boxShadow: 'inset 0 0 0 2px var(--onglet)' },
    avertir: { background: 'var(--warning-bg)', boxShadow: 'inset 0 0 0 2px var(--warning-text)' },
    refus: { background: 'var(--danger-bg)', boxShadow: 'inset 0 0 0 2px var(--danger-strong)' },
  },
  // Fenêtre « Un horaire » : chevauchement refusé, absence dite avant d'enregistrer.
  saisieConflit: { fontSize: 'var(--t2)', color: 'var(--danger-text)', lineHeight: 1.4 },
  saisieAbsence: { fontSize: 'var(--t2)', color: 'var(--warning-text)', lineHeight: 1.4 },
  mobileCheckbox: { width: 22, height: 22, flexShrink: 0, accentColor: 'var(--accent)' },

  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
  modal: { ...fen.cadreDefilant, width: 480 },
  modalHeader: fen.enteteColle,
  modalTitle: fen.titre,
  closeBtn: fen.fermer,
  // Le pied d'une fenêtre : ce qui va être fait à gauche, puis les gestes.
  pied: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px 18px', marginTop: 8 },
  apercu: { flex: '1 1 200px', minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.45 },
  // Une rubrique et son geste (« Tout sélectionner »), sur une ligne.
  tete: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0 18px' },
  fieldLabel: { display: 'block', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', marginBottom: 6 },
  fieldInput: { width: '100%', padding: '9px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', color: 'var(--text)', background: 'var(--surface)', fontFamily: 'var(--font)', boxSizing: 'border-box' },
};

export { ccnt, ccntCell, pls };
