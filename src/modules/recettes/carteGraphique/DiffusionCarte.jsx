import React from 'react';
import { Btn, ligneStyle } from '../../../components/ui/index.jsx';
import { BoutonActions, st as fst } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { changerQrTable, lireTablesQr, messageErreurQr } from './carteGraphiqueService.js';
import { nomFichierChevalets, pagesChevalets, tablesDesChevalets } from './chevalets.js';
import { ORIGINE_PUBLIQUE, codeWidgetCarte, libelleTable } from './zones.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive, lot 2 : la diffusion, dans la carte « Publication ».
//
// QR des tables : chaque table du plan de salle a son QR permanent
// (/carte/<adresse>?t=<jeton>) ; la planche des chevalets les imprime tous,
// quatre par page A4. « Changer le QR » tire un jeton neuf pour une table
// (QR volé) : réservé à qui peut modifier le plan de salle (policy
// salle_tables_update, même règle que peutGererReservations), la base refuse
// les autres. Le jeton n'est jamais gardé sur l'appareil.
//
// Sur le site : le code du widget à coller, et « Copier le code ».
// Chevalets et code pointent toujours vers jouanet.com.
// ─────────────────────────────────────────────────────────────────────────────

const ds = {
  section: {
    display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 14,
    borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--rule-soft)',
  },
  titre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, margin: 0 },
  alerte: { fontSize: 'var(--t1)', color: 'var(--danger-strong)', lineHeight: 1.45, margin: 0 },
  barre: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  liste: { display: 'flex', flexDirection: 'column', maxHeight: 300, overflowY: 'auto' },
  nom: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 },
  table: { fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  salle: { fontSize: 'var(--t1)', color: 'var(--text3)', overflowWrap: 'anywhere' },
  gerer: { ...fst.secondaire, minHeight: 36, padding: '0 14px', fontSize: 'var(--t1)', flexShrink: 0 },
  code: {
    margin: 0, padding: '10px 12px', borderRadius: 'var(--r)', background: 'var(--piste)', color: 'var(--text)',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 'var(--t1)', lineHeight: 1.5,
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'all',
  },
};

export default function DiffusionCarte({ etablissement, adresse, peutChangerQr = false }) {
  const etabId = etablissement?.id;
  const [lecture, setLecture] = React.useState('lecture');
  const [tables, setTables] = React.useState([]);
  const [occupe, setOccupe] = React.useState(null);
  const verrou = React.useRef(false);

  const charger = React.useCallback(async () => {
    if (!etabId) return;
    setLecture('lecture');
    const r = await lireTablesQr(etabId);
    if (r.erreur) { setLecture('erreur'); return; }
    setTables(tablesDesChevalets(r.tables, r.salles));
    setLecture('pret');
  }, [etabId]);

  React.useEffect(() => { charger(); }, [charger]);

  // Un seul geste à la fois : deux appuis avant le rendu suivant ne lancent
  // pas deux impressions ni deux changements de QR.
  const geste = async (cle, f) => {
    if (verrou.current) return;
    verrou.current = true;
    setOccupe(cle);
    try { await f(); } finally { verrou.current = false; setOccupe(null); }
  };

  const imprimer = (entrees, filename) => geste(filename, async () => {
    try {
      const { pdfUtils } = await import('../../../services/pdf.js');
      const pages = pagesChevalets(entrees, { maison: etablissement?.nom, adresse, origine: ORIGINE_PUBLIQUE });
      await pdfUtils.exportChevaletsTablesPdf({ pages }, { filename });
    } catch {
      notify('La planche n\'a pas pu être créée. Réessayez.', 'error');
    }
  });

  const changer = (t) => {
    const nom = libelleTable(t.nom);
    if (!window.confirm(`Changer le QR de la ${nom.charAt(0).toLowerCase()}${nom.slice(1)} ? L'ancien QR ne mènera plus à cette table : imprimez son nouveau chevalet.`)) return;
    geste(`qr-${t.id}`, async () => {
      const { data, error } = await changerQrTable(t.id);
      if (error || !data) { notify(messageErreurQr(error), 'error'); return; }
      setTables((l) => l.map((x) => (x.id === t.id ? { ...x, jeton: data } : x)));
      notify(`QR changé pour la ${nom.charAt(0).toLowerCase()}${nom.slice(1)}. Imprimez son nouveau chevalet.`, 'success');
    });
  };

  const code = codeWidgetCarte(adresse);
  const copierCode = async () => {
    try { await navigator.clipboard.writeText(code); notify('Code copié.', 'success'); } catch { notify('Le code n\'a pas pu être copié.', 'error'); }
  };

  return (
    <>
      <div style={ds.section} data-reglage-ancre="qr-tables">
        <div style={ds.titre}>QR des tables</div>
        <p style={ds.texte}>
          Chaque table a son QR : la carte sait à quelle table elle est lue. Les QR restent les mêmes quand vous publiez une nouvelle carte.
        </p>
        {lecture === 'lecture' && <p style={ds.texte}>Lecture des tables…</p>}
        {lecture === 'erreur' && (
          <>
            <p style={ds.alerte}>Les tables n'ont pas pu être lues. Vérifiez la connexion puis réessayez.</p>
            <div><Btn small onClick={charger}>Réessayer</Btn></div>
          </>
        )}
        {lecture === 'pret' && tables.length === 0 && (
          <p style={ds.texte}>Aucune table dans le plan de salle. Posez les tables dans Réservations, plan de salle, puis revenez ici.</p>
        )}
        {lecture === 'pret' && tables.length > 0 && (
          <>
            <div style={ds.barre}>
              <Btn small disabled={!!occupe} onClick={() => imprimer(tables, nomFichierChevalets(adresse))}>
                {occupe === nomFichierChevalets(adresse) ? 'Préparation…' : `Planche des chevalets (${tables.length})`}
              </Btn>
            </div>
            <div style={ds.liste}>
              {tables.map((t, i) => (
                <div key={t.id} style={{ ...ligneStyle({ serree: true, derniere: i === tables.length - 1 }), justifyContent: 'space-between' }}>
                  <div style={ds.nom}>
                    <span style={ds.table} data-no-translate="">{libelleTable(t.nom)}</span>
                    {t.salle && <span style={ds.salle} data-no-translate="">{t.salle}</span>}
                  </div>
                  <BoutonActions
                    id={`qr-table-${t.id}`}
                    label={occupe === `qr-${t.id}` ? 'Changement…' : 'Gérer'}
                    ariaLabel={`Gérer le QR de la ${libelleTable(t.nom)}`}
                    style={ds.gerer}
                    disabled={!!occupe}
                    titre={libelleTable(t.nom)}
                    sousTitre={t.salle || undefined}
                    sections={[{
                      items: [
                        {
                          titre: 'Imprimer son chevalet',
                          detail: 'Une page A4 avec ce seul chevalet.',
                          onClick: () => imprimer([t], `chevalet-${adresse}-${String(t.nom).replace(/[^a-z0-9-]+/gi, '-')}.pdf`),
                        },
                        peutChangerQr && {
                          titre: 'Changer le QR de cette table',
                          detail: 'Si le QR a été volé ou photographié. L\'ancien ne mènera plus à la table.',
                          onClick: () => changer(t),
                        },
                      ],
                    }]}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div style={ds.section}>
        <div style={ds.titre}>Sur le site de la maison</div>
        <p style={ds.texte}>
          Collez ce code sur le site du restaurant : un bouton « Voir la carte » ouvre la carte par-dessus le site.
        </p>
        <pre style={ds.code} data-no-translate="">{code}</pre>
        <div style={ds.barre}>
          <Btn small onClick={copierCode}>Copier le code</Btn>
        </div>
      </div>
    </>
  );
}
