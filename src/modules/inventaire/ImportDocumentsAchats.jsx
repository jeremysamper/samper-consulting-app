import React from 'react';
import { FolderOpen, ScanLine } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { normalizeName } from '../../services/recipeProductMatching.js';
import { TYPES_DOCUMENT, devinerTypeDocument, trouverDoublon } from './achatsLogic.js';
import { estPdfFichier, preparerPieces } from './achatsPieces.jsx';
import { montantTvaAEnregistrer } from './tvaAchats.js';
import { dateCH } from './inventaireLignes.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { ecartSignificatif } from './lectureControle.js';
import { inscrireGeste } from '../../services/tempsGagne.js';

// Phrases fixes, dans leur propre nœud : le glossaire les traduit sans appel IA.
const ALERTE_PHOTO = 'Photo peu lisible. Reprenez-la à plat, bien éclairée, le document entier dans le cadre.';
const ALERTE_TOTAL = 'Les lignes lues ne donnent pas le total du document. Vérifiez la lecture.';
// Import dont la réponse se perd (P0-B-24, étape 4) : le document est relu par
// son identifiant avant de toucher aux pièces.
const NOTE_RELU = "Document enregistré. La réponse du serveur s'était perdue : le document a été relu.";
const PIECE_RETIREE = 'La photo ou le PDF déposé a été retiré.';
const PIECE_RESTEE = "La photo ou le PDF déposé n'a pas pu être retiré : il reste à retirer.";
const ENREGISTREMENT_INCERTAIN = "Enregistrement incertain : la connexion s'est coupée. Rouvrez la liste des documents avant de réessayer.";
// Même fournisseur et même numéro déjà en base (décision D-24-6) : un
// avertissement, jamais un refus (avoir, facture rectificative).
const ALERTE_DOUBLON = "Un document de ce fournisseur porte déjà ce numéro. Vérifiez qu'il ne s'agit pas d'un doublon avant de l'importer quand même.";

// ─────────────────────────────────────────────────────────────────────────────
// Dépôt des bons et des factures : deux grandes tuiles, « Photographier »
// (appareil photo de la tablette ou du téléphone) et « Choisir un PDF ou une
// photo » (reçus par mail ou déjà sur l'appareil, plusieurs à la fois). L'IA
// lit chaque document, qui est enregistré dans achats_documents avec sa pièce
// (pièce AVANT l'upsert : quand le document apparaît sur une autre tablette,
// sa photo est déjà là) ; l'appelant l'envoie ensuite à « Vérifier la lecture ».
//
// `type` : type donné par la tuile d'entrée (bon de livraison, facture).
// « Autre type de document » déplie la liste complète (bon de commande,
// type deviné d'après le nom du fichier).
//
// Principe de sûreté : l'IA ne fait que LIRE. Elle n'écrit ni dans le
// catalogue ni dans les prix. La lecture est ouverte à toute l'équipe qui a
// accès à l'inventaire (ai-proxy : parse-facture autorisé pour tous les rôles).
// ─────────────────────────────────────────────────────────────────────────────

const CONCURRENCE = 3;

// Taux de TVA lu : nombre de 0 à moins de 100, sinon null (contrainte
// achats_documents_tva_taux_chk).
const tauxLu = (v) => {
  const n = v != null && v !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
};

export default function ImportDocumentsAchats({
  user, etabId, perimetreActif, docsRef, onImporte, tableAbsente, type = 'facture', fournisseurs = [],
}) {
  const legacySB = dbService.getBridge();
  const [file, setFile] = React.useState([]); // travaux de lecture
  const [typeImport, setTypeImport] = React.useState(type);
  const [autreType, setAutreType] = React.useState(false);
  const [grouper, setGrouper] = React.useState(false);
  const fileRef = React.useRef(null);
  const cameraRef = React.useRef(null);
  const enCoursRef = React.useRef(0);
  const attenteRef = React.useRef([]);

  // La tuile d'entrée change (Livraison reçue puis Facture reçue) : le type
  // suit, la liste repliée.
  React.useEffect(() => { setTypeImport(type); setAutreType(false); }, [type]);

  const majTravail = (key, patch) => setFile(f => f.map(t => (t.key === key ? { ...t, ...patch } : t)));

  const trouverFournisseurId = (nom) => {
    const n = normalizeName(nom);
    if (!n) return null;
    const f = fournisseurs.find(x => normalizeName(x.nom) === n)
      || fournisseurs.find(x => { const y = normalizeName(x.nom); return y && (y.includes(n) || n.includes(y)); });
    return f?.id || null;
  };

  // Lecture par l'IA : le document à enregistrer, ou null quand rien n'est
  // lisible (le travail passe alors en erreur).
  const lire = async (travail) => {
    const { parseFacture } = await import('../../services/aiService.js');
    const res = await parseFacture(travail.fichiers);
    const doc = {
      id: 'achat-' + Date.now() + '-' + Math.floor(Math.random() * 1e6),
      etablissementId: etabId,
      perimetre: travail.perimetre,
      typeDocument: travail.type === 'auto' ? devinerTypeDocument(travail.nom) : travail.type,
      fournisseurNom: res.fournisseur || '',
      fournisseurId: trouverFournisseurId(res.fournisseur),
      numero: res.numeroFacture || '',
      dateDocument: res.dateFacture || null,
      totalHT: res.totalHT,
      totalTTC: res.totalTTC,
      dateEcheance: res.dateEcheance || null,
      // Taux lu par l'IA (2.6 alimentaire, 8.1 sinon), nombre ou null ; un
      // taux hors de 0 à 100 % est une lecture fausse, gardé non lu (la base
      // le refuserait et toute la pièce avec). Le montant n'est écrit que
      // quand les deux totaux sont lus.
      tvaTaux: tauxLu(res.tauxTva),
      montantTva: montantTvaAEnregistrer({ totalHT: res.totalHT, totalTTC: res.totalTTC }),
      lignes: (res.lignes || []).map(l => ({
        libelle: l.libelle,
        referenceFourn: l.referenceFourn || '',
        quantite: l.quantite,
        conditionnement: l.conditionnement || '',
        quantiteTotale: l.quantiteTotale,
        uniteTotale: l.uniteTotale,
        montantLigne: l.montantLigne,
        issues: l.issues || [],
        // Ligne imprimée telle que recopiée par la lecture : la preuve de ce
        // que le modèle a vu, pour revoir une ligne contestée.
        ...(l.brut ? { brut: l.brut } : {}),
      })),
      source: res.source,
      nomFichier: travail.nom,
      createdBy: user?.id || null,
    };
    if (!doc.lignes.length) {
      majTravail(travail.key, { statut: 'erreur', message: 'Aucune ligne de produit lisible.', alerte: res.lisibilite && res.lisibilite !== 'bonne' ? ALERTE_PHOTO : '' });
      return null;
    }
    // Les pages telles que lues (photo redressée) quand la lecture les rend.
    const fichiersLus = Array.isArray(res.fichiers) && res.fichiers.length === travail.fichiers.length
      ? res.fichiers : travail.fichiers;
    return { doc, res, fichiersLus };
  };

  // Avertissement de doublon (décision D-24-6) : calculé sur la base, qui voit
  // les documents importés depuis les autres appareils ; la liste de l'écran
  // sert de repli quand la base ne répond pas. Aucun refus : « Importer quand
  // même » reste offert (avoir, facture rectificative).
  const chercherDoublon = async (doc) => {
    if (!String(doc.numero || '').trim()) return null;
    let candidats = docsRef.current || [];
    try {
      candidats = [...await legacySB.db.listAchatsDocumentsParNumero(etabId, doc.numero), ...candidats];
    } catch (err) {
      console.warn('[import achats doublon]', err);
    }
    return trouverDoublon(candidats, doc);
  };

  const enregistrer = async (travail, { doc, res, fichiersLus }) => {
    // La photo ou le PDF est gardé pour être revu (« Voir la photo »).
    // Enregistré AVANT le document : quand il apparaît sur une autre
    // tablette, sa pièce est déjà là. Un échec ici n'annule pas la lecture.
    let pieceGardee = false;
    try {
      await legacySB.db.uploadAchatsPieces(etabId, doc.id, await preparerPieces(fichiersLus));
      pieceGardee = true;
    } catch (err) {
      console.error('[import achats pièces]', err);
    }
    let enregistre;
    let note = '';
    try {
      enregistre = await legacySB.db.upsertAchatsDocument(doc, { creation: true });
    } catch (err) {
      // Échec apparent : la réponse a pu se perdre après l'enregistrement. Le
      // document est relu par son identifiant avant de toucher aux pièces :
      // retirer celles d'un document bien enregistré lui ôterait son
      // justificatif (P0-B-24, étape 4).
      const message = 'Document non enregistré. ' + messageErreur(err, 'import des achats');
      let relu;
      try {
        relu = await legacySB.db.getAchatsDocument(doc.id);
      } catch (errLecture) {
        // Ni présent ni absent : rien n'est retiré à l'aveugle.
        console.error('[import achats relecture]', errLecture);
        majTravail(travail.key, { statut: 'erreur', lu: null, message: messageErreur(err, 'import des achats'), alerte: ENREGISTREMENT_INCERTAIN });
        return;
      }
      if (!relu) {
        let alerte = '';
        if (pieceGardee) {
          let restees = 0;
          try {
            restees = await legacySB.db.removeAchatsPieces(etabId, doc.id);
          } catch (errRetrait) {
            console.error('[import achats retrait]', errRetrait);
            restees = 1;
          }
          alerte = restees ? PIECE_RESTEE : PIECE_RETIREE;
        }
        majTravail(travail.key, { statut: 'erreur', lu: null, message, alerte });
        return;
      }
      enregistre = relu;
      note = NOTE_RELU;
    }
    onImporte(enregistre, pieceGardee);
    inscrireGeste(etabId, 'facture_lue', doc.lignes.length);
    majTravail(travail.key, {
      statut: 'ok',
      lu: null,
      message: `${doc.fournisseurNom || 'Fournisseur non lu'}, ${doc.lignes.length} ligne${doc.lignes.length > 1 ? 's' : ''}`
        + (doc.dateDocument ? `, ${dateCH(doc.dateDocument)}` : ', date non lue')
        + (pieceGardee ? '' : estPdfFichier(travail.fichiers[0]) ? ', PDF non conservé' : ', photo non conservée'),
      alerte: res.lisibilite === 'mauvaise' ? ALERTE_PHOTO
        : ecartSignificatif(res.ecartTotal, res.totalHT) ? ALERTE_TOTAL : '',
      note,
    });
  };

  const traiter = async (travail) => {
    majTravail(travail.key, { statut: 'lecture' });
    try {
      // Lecture déjà faite (« Importer quand même ») : elle n'est pas refaite.
      const lu = travail.lu || await lire(travail);
      if (!lu) return;
      if (!travail.forcer) {
        const doublon = await chercherDoublon(lu.doc);
        if (doublon) {
          majTravail(travail.key, {
            statut: 'doublon', lu, message: `Déjà importé (${lu.doc.fournisseurNom} n° ${lu.doc.numero})`, alerte: ALERTE_DOUBLON,
          });
          return;
        }
      }
      await enregistrer(travail, lu);
    } catch (err) {
      majTravail(travail.key, { statut: 'erreur', lu: null, message: messageErreur(err, 'import des achats') });
    }
  };

  // File à concurrence bornée : trois lectures en parallèle, pas trente.
  const pomper = () => {
    while (enCoursRef.current < CONCURRENCE && attenteRef.current.length) {
      const travail = attenteRef.current.shift();
      enCoursRef.current += 1;
      traiter(travail).finally(() => { enCoursRef.current -= 1; pomper(); });
    }
  };

  const deposer = (liste) => {
    const fichiers = Array.from(liste || []);
    if (!fichiers.length) return;
    const pdfs = fichiers.filter(estPdfFichier);
    const images = fichiers.filter(f => !estPdfFichier(f));
    const travaux = pdfs.map(f => [f]);
    if (grouper && images.length) {
      for (let i = 0; i < images.length; i += 5) travaux.push(images.slice(i, i + 5));
    } else {
      images.forEach(f => travaux.push([f]));
    }
    const nouveaux = travaux.map((fs, i) => ({
      key: `${Date.now()}-${i}-${fs[0].name}`,
      fichiers: fs,
      nom: fs.length > 1 ? `${fs[0].name} (+${fs.length - 1} page${fs.length > 2 ? 's' : ''})` : fs[0].name,
      type: typeImport,
      perimetre: perimetreActif,
      statut: 'attente',
      message: '',
    }));
    setFile(f => [...nouveaux, ...f]);
    attenteRef.current.push(...nouveaux);
    pomper();
  };

  // « Réessayer » relit le document : un nouvel identifiant, sans reprendre
  // une lecture ni un choix d'avant (la pièce d'un essai incertain reste sous
  // l'ancien identifiant, l'avertissement de doublon jouera s'il a été gardé).
  const relancer = (travail) => {
    const suite = { ...travail, lu: null, forcer: false };
    majTravail(travail.key, { statut: 'attente', message: '', alerte: '', note: '', lu: null, forcer: false });
    attenteRef.current.push(suite);
    pomper();
  };

  // Avertissement de doublon lu : la personne décide d'importer quand même,
  // sans nouvelle lecture.
  const importerQuandMeme = (travail) => {
    const suite = { ...travail, forcer: true };
    majTravail(travail.key, { statut: 'attente', message: '', alerte: '', forcer: true });
    attenteRef.current.push(suite);
    pomper();
  };

  const enAttente = file.filter(t => t.statut === 'attente' || t.statut === 'lecture').length;
  const typeCourant = TYPES_DOCUMENT.find(t => t.id === typeImport);

  return (
    <div style={st.root}>
      <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple style={{ display: 'none' }}
        onChange={e => { deposer(e.target.files); e.target.value = ''; }} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
        onChange={e => { deposer(e.target.files); e.target.value = ''; }} />

      <div className="accueil-grille">
        <button type="button" className="accueil-tuile" data-cadre="" data-tuile-import="photo" style={st.tuile} disabled={tableAbsente} onClick={() => cameraRef.current?.click()}>
          <span className="accueil-tuile-picto" aria-hidden="true"><ScanLine size={24} strokeWidth={1.75} /></span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={st.libelle}>Photographier</span>
            <span style={st.etat}>la feuille seule et droite dans le cadre, une page après l’autre</span>
          </span>
        </button>
        <button type="button" className="accueil-tuile" data-cadre="" data-tuile-import="fichier" style={st.tuile} disabled={tableAbsente} onClick={() => fileRef.current?.click()}>
          <span className="accueil-tuile-picto" aria-hidden="true"><FolderOpen size={24} strokeWidth={1.75} /></span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={st.libelle}>Choisir un PDF ou une photo</span>
            <span style={st.etat}>reçus par mail ou déjà sur l’appareil, plusieurs à la fois</span>
          </span>
        </button>
      </div>

      <div style={st.options}>
        <label style={st.caseLabel}>
          <input type="checkbox" checked={grouper} onChange={e => setGrouper(e.target.checked)} style={{ width: 18, height: 18 }} />
          Plusieurs pages d’un même document
        </label>
        {autreType ? (
          <select value={typeImport} onChange={e => setTypeImport(e.target.value)} style={st.select} aria-label="Type des documents">
            <option value="auto">Type : deviner</option>
            {TYPES_DOCUMENT.map(t => <option key={t.id} value={t.id}>Type : {t.pluriel}</option>)}
          </select>
        ) : (
          <button type="button" style={st.lien} onClick={() => setAutreType(true)}>
            Autre type de document{typeCourant ? <> <span>({typeCourant.pluriel})</span></> : null}
          </button>
        )}
      </div>

      {tableAbsente && (
        <div style={st.alerte}>
          La table des documents d'achat n'existe pas encore sur la base : la migration
          « 20260928_achats_documents » est à appliquer. En attendant, rien ne peut être enregistré ici.
        </div>
      )}

      {file.length > 0 && (
        <div style={st.file}>
          {enAttente > 0 && <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginBottom: 6 }}>Lecture en cours : <span>{enAttente}</span> {enAttente > 1 ? 'documents' : 'document'}. Vous pouvez continuer à compter en attendant.</div>}
          {file.map(t => (
            <div key={t.key} style={st.travail}>
              <span style={{ width: 20, textAlign: 'center', flexShrink: 0 }}>
                {t.statut === 'ok' ? '✓' : t.statut === 'erreur' ? '!' : t.statut === 'doublon' ? '≡' : t.statut === 'lecture' ? '…' : '○'}
              </span>
              <span data-no-translate style={{ flex: '1 1 160px', minWidth: 0, wordBreak: 'break-word', fontWeight: 'var(--g2)' }}>{t.nom}</span>
              <span style={{ flex: '2 1 200px', minWidth: 0, color: t.statut === 'erreur' ? 'var(--danger-text)' : 'var(--text2)' }}>
                {t.statut === 'attente' ? 'en attente' : t.statut === 'lecture' ? 'lecture en cours…' : t.message}
              </span>
              {t.statut === 'erreur' && <button type="button" style={st.btnMini} onClick={() => relancer(t)}>Réessayer</button>}
              {t.statut === 'doublon' && t.lu && <button type="button" style={st.btnMini} onClick={() => importerQuandMeme(t)}>Importer quand même</button>}
              {t.alerte && <span style={st.alerteLecture}>{t.alerte}</span>}
              {t.note && <span style={st.noteLecture}>{t.note}</span>}
            </div>
          ))}
          {enAttente === 0 && <button type="button" style={{ ...st.lien, marginTop: 4 }} onClick={() => setFile([])}>Effacer cette liste</button>}
        </div>
      )}
    </div>
  );
}

const st = {
  root: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 },
  // Tuile de l'accueil du module (AccueilInventaire.jsx) : même hauteur, même fond.
  tuile: {
    position: 'relative', display: 'flex', alignItems: 'center', gap: 8, minHeight: 72, width: '100%',
    padding: '22px 10px', borderRadius: 'var(--r-lg)', background: 'var(--surface)', color: 'var(--lien)',
    border: 'none', boxShadow: 'inset 0 0 0 1px var(--rule-soft), var(--sh)', fontFamily: 'var(--font)', fontSize: 15, fontWeight: 'var(--g3)', lineHeight: 1.2, textAlign: 'left', cursor: 'pointer',
  },
  libelle: { display: 'block' },
  etat: { display: 'block', marginTop: 4, fontSize: 'var(--t1)', fontWeight: 'var(--g1)', color: 'var(--text2)', lineHeight: 1.35 },
  options: { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', minWidth: 0 },
  caseLabel: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t2)', color: 'var(--text)', minHeight: 44, cursor: 'pointer' },
  select: { padding: '8px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', minHeight: 44 },
  lien: { background: 'none', border: 'none', padding: '6px 0', color: 'var(--lien)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44 },
  alerte: { fontSize: 'var(--t1)', lineHeight: 1.5, padding: '10px 0 10px 12px', color: 'var(--warning-text)', borderLeft: '2px solid var(--warning-bd)' },
  btnMini: { padding: '6px 10px', borderRadius: 'var(--r)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)', fontWeight: 'var(--g2)', fontSize: 'var(--t1)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 36, whiteSpace: 'nowrap' },
  file: { display: 'flex', flexDirection: 'column', gap: 4, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r)', padding: '12px 16px', minWidth: 0 },
  travail: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 'var(--t1)', padding: '4px 0', color: 'var(--text)' },
  alerteLecture: { flex: '1 1 100%', paddingLeft: 28, color: 'var(--warning-text)', lineHeight: 1.4 },
  noteLecture: { flex: '1 1 100%', paddingLeft: 28, color: 'var(--text2)', lineHeight: 1.4 },
};
