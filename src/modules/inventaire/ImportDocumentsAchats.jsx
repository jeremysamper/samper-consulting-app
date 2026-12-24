import React from 'react';
import { FolderOpen, ScanLine } from 'lucide-react';
import { Btn, Etat, GroupeListe, Rangee } from '../../components/ui/index.jsx';
import ChoixFiltre from '../../components/ui/ChoixFiltre.jsx';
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

// L'état d'une lecture : son mot, et le ton de son point.
const ETATS = {
  attente: { ton: 'neutre', mot: 'en attente' },
  lecture: { ton: 'info', mot: 'lecture en cours' },
  ok: { ton: 'success', mot: 'lu' },
  doublon: { ton: 'warning', mot: 'déjà importé' },
  erreur: { ton: 'danger', mot: 'non lu' },
};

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

  const traiter = async (travail) => {
    majTravail(travail.key, { statut: 'lecture' });
    try {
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
        majTravail(travail.key, { statut: 'erreur', message: 'Nous n’avons pas pu lire les lignes de produits.', alerte: res.lisibilite && res.lisibilite !== 'bonne' ? ALERTE_PHOTO : '' });
        return;
      }
      const doublon = trouverDoublon(docsRef.current || [], doc);
      if (doublon) {
        majTravail(travail.key, { statut: 'doublon', message: `Déjà importé (${doc.fournisseurNom} n° ${doc.numero})` });
        return;
      }
      // La photo ou le PDF est gardé pour être revu (« Voir la photo »).
      // Enregistré AVANT le document : quand il apparaît sur une autre
      // tablette, sa pièce est déjà là. Un échec ici n'annule pas la lecture.
      // Les pages telles que lues (photo redressée) quand la lecture les rend.
      const fichiersLus = Array.isArray(res.fichiers) && res.fichiers.length === travail.fichiers.length
        ? res.fichiers : travail.fichiers;
      let pieceGardee = false;
      try {
        await legacySB.db.uploadAchatsPieces(etabId, doc.id, await preparerPieces(fichiersLus));
        pieceGardee = true;
      } catch (err) {
        console.error('[import achats pièces]', err);
      }
      let enregistre;
      try {
        enregistre = await legacySB.db.upsertAchatsDocument(doc, { creation: true });
      } catch (err) {
        if (pieceGardee) legacySB.db.removeAchatsPieces(etabId, doc.id).catch(() => {});
        throw err;
      }
      onImporte(enregistre, pieceGardee);
      inscrireGeste(etabId, 'facture_lue', doc.lignes.length);
      majTravail(travail.key, {
        statut: 'ok',
        message: `${doc.fournisseurNom ? `${doc.fournisseurNom},` : 'Nous n’avons pas pu récupérer le fournisseur.'} ${doc.lignes.length} ligne${doc.lignes.length > 1 ? 's' : ''}`
          + (doc.dateDocument ? `, ${dateCH(doc.dateDocument)}` : ', date non lue')
          + (pieceGardee ? '' : estPdfFichier(travail.fichiers[0]) ? ', PDF non conservé' : ', photo non conservée'),
        alerte: res.lisibilite === 'mauvaise' ? ALERTE_PHOTO
          : ecartSignificatif(res.ecartTotal, res.totalHT) ? ALERTE_TOTAL : '',
      });
    } catch (err) {
      majTravail(travail.key, { statut: 'erreur', message: messageErreur(err, 'import des achats') });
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

  const relancer = (travail) => {
    majTravail(travail.key, { statut: 'attente', message: '', alerte: '' });
    attenteRef.current.push(travail);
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
            <span style={st.etat}>une page à la fois, bien droite dans le cadre</span>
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

      <div className="pile-tete">
        <label className="ach-valider">
          <span className="ach-case"><input type="checkbox" checked={grouper} onChange={e => setGrouper(e.target.checked)} /></span>
          <span>Plusieurs pages d’un même document</span>
        </label>
        {autreType ? (
          <ChoixFiltre
            libelle="Type des documents" valeur={typeImport} onChange={setTypeImport}
            options={[{ id: 'auto', label: 'Deviner le type' }, ...TYPES_DOCUMENT.map(t => ({ id: t.id, label: t.label }))]}
          />
        ) : (
          <Btn onClick={() => setAutreType(true)}>
            <span><span>Autre type de document</span>{typeCourant ? <> <span>({typeCourant.pluriel})</span></> : null}</span>
          </Btn>
        )}
      </div>

      {tableAbsente && (
        <p className="phrase" data-ton="warning" role="alert">
          Enregistrement indisponible. Demandez au support d’activer les documents d’achat avec la mise à jour « 20260928_achats_documents ».
        </p>
      )}

      {file.length > 0 && (
        <GroupeListe
          titre="Documents déposés"
          outils={enAttente === 0 ? <Btn onClick={() => setFile([])}>Effacer cette liste</Btn> : (
            <span className="rangee-detail"><span data-no-translate="">{enAttente}</span> <span>{enAttente > 1 ? 'documents en lecture. Vous pouvez continuer à en déposer.' : 'document en lecture. Vous pouvez continuer à en déposer.'}</span></span>
          )}
        >
          {file.map(t => {
            const etat = ETATS[t.statut] || ETATS.attente;
            return (
              <Rangee
                key={t.key} brut titre={t.nom}
                detail={(t.message || t.alerte) ? (
                  <>
                    {t.message && <span style={t.statut === 'erreur' ? { color: 'var(--danger-text)' } : undefined}>{t.message}</span>}
                    {t.alerte && <span style={{ display: 'block', color: 'var(--warning-text)' }}>{t.alerte}</span>}
                  </>
                ) : null}
                droite={<Etat ton={etat.ton}>{etat.mot}</Etat>}
                geste={t.statut === 'erreur' ? <span className="rangee-gestes"><Btn onClick={() => relancer(t)}>Réessayer</Btn></span> : null}
              />
            );
          })}
        </GroupeListe>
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
};
