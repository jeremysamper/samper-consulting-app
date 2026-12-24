import { fen } from '../../components/ui/fenetreStyles.js';
export const hs = {
  root:{display:'flex',flexDirection:'column',gap:14},
  // Contexte de l'en-tête d'un écran, posé sur la page : le jour, la période.
  contexte:{fontSize: 'var(--t2)',color:'var(--text2)',minWidth:0},
  zoneGrid:{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))',gap:'4px 40px'},
  zoneTile:{borderRadius: 'var(--r)',padding:'14px 16px',display:'flex',alignItems:'center',gap:12},
  // Tableau d'un registre : un panneau (fond --zone, filet --rule-soft) que
  // l'élément marque data-cadre ; les lignes sur des filets doux.
  tableCard:{background:'var(--zone)',borderWidth:1,borderStyle:'solid',borderColor:'var(--rule-soft)',borderRadius:'var(--r-lg)',overflow:'hidden'},
  tableCardHeader:{padding:'13px 18px',borderBottom:'1px solid var(--rule-soft)',fontSize: 'var(--t2)',fontWeight: 'var(--g3)',color:'var(--text)'},
  empty:{padding:'18px',color:'var(--text2)',fontSize: 'var(--t2)'},
  relHead:{display:'grid',gridTemplateColumns:'2fr 60px 90px 120px 110px 2fr',padding:'8px 18px',fontSize: 'var(--t1)',fontWeight: 'var(--g3)',color:'var(--text2)',borderBottom:'1px solid var(--rule-soft)',gap:10},
  relRow:{display:'grid',gridTemplateColumns:'2fr 60px 90px 120px 110px 2fr',padding:'11px 18px',borderBottom:'1px solid var(--rule-soft)',gap:10,alignItems:'center'},
  cell:{fontSize: 'var(--t2)',color:'var(--text)'},
  overlay:{position:'fixed',inset:0,background:'rgba(0,0,0,0.45)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:1000,padding:16},
  modal:{...fen.cadreDefilant,width:500},
  modalHeader:fen.enteteColle,
  modalTitle:fen.titre,
  closeBtn:fen.fermer,
  modalBody:fen.corpsSuivi,
  field:{display:'flex',flexDirection:'column',gap:6},
  fLabel:{fontSize: 'var(--t1)',fontWeight: 'var(--g2)',color:'var(--text2)'},
  // Champ : contour --champ-bord, fond de surface.
  fInput:{padding:'9px 12px',borderWidth:1,borderStyle:'solid',borderColor:'var(--champ-bord)',borderRadius: 'var(--r)',fontSize: 'var(--t2)',color:'var(--text)',background:'var(--surface)',fontFamily:'var(--font)',outline:'none',width:'100%',boxSizing:'border-box'},
  // Rubrique d'un formulaire, et le pied d'une fenêtre qui défile en entier.
  rubrique:fen.rubrique,
  pied:{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'flex-end',gap:'6px 18px',marginTop:20},
  // Le point de couleur d'un état, devant son mot.
  point:{width:10,height:10,borderRadius:'50%',flexShrink:0},
  // Un lien qui ouvre un fichier, à la forme d'un bouton secondaire.
  lien:{flexShrink:0,display:'inline-flex',alignItems:'center',minHeight:44,color:'var(--lien)',fontSize: 'var(--t2)',fontWeight: 'var(--g3)',textDecoration:'none'},

  // ─── Lien « Revoir l'aide », en bas de l'accueil ───
  // Un lien texte, 44 px au doigt, sans cadre.
  lienAide: { minHeight:44, padding:'8px 0', background:'none', border:'none', color: 'var(--lien)', fontFamily:'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', textDecoration:'underline', textUnderlineOffset:3, cursor:'pointer' },
};
