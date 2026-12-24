import React from 'react';
import { Btn, Compte, Precisions } from '../../../components/ui/index.jsx';
import { BoutonActions } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { changerQrTable, lireTablesQr, messageErreurQr } from './carteGraphiqueService.js';
import { nomFichierChevalets, pagesChevalets, tablesDesChevalets } from './chevalets.js';
import { ORIGINE_PUBLIQUE, codeWidgetCarte, libelleTable } from './zones.js';
import './carteGraphique.css';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive, lot 2 : la diffusion.
//
// QrDesTables (vue « QR des tables ») : chaque table du plan de salle a son QR
// permanent (/carte/<adresse>?t=<jeton>) ; la planche des chevalets les imprime
// tous, quatre par page A4. « Changer le QR » tire un jeton neuf pour une table
// (QR volé) : réservé à qui peut modifier le plan de salle (policy
// salle_tables_update, même règle que peutGererReservations), la base refuse
// les autres. Le jeton n'est jamais gardé sur l'appareil.
//
// CodeDuSite (vue « Mise en ligne ») : le code du widget à coller sur le site
// de la maison. Chevalets et code pointent toujours vers jouanet.com.
// ─────────────────────────────────────────────────────────────────────────────

export function QrDesTables({ etablissement, adresse, peutChangerQr = false }) {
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
      notify('Nous n’avons pas pu créer la planche. Réessayez dans un instant.', 'error');
    }
  });

  const changer = (t) => {
    const nom = libelleTable(t.nom);
    if (!window.confirm(`Changer le QR code de la ${nom.charAt(0).toLowerCase()}${nom.slice(1)} ? L’ancien ne mènera plus à cette table. Imprimez le nouveau chevalet.`)) return;
    geste(`qr-${t.id}`, async () => {
      const { data, error } = await changerQrTable(t.id);
      if (error || !data) { notify(messageErreurQr(error), 'error'); return; }
      setTables((l) => l.map((x) => (x.id === t.id ? { ...x, jeton: data } : x)));
      notify(`QR changé pour la ${nom.charAt(0).toLowerCase()}${nom.slice(1)}. Imprimez son nouveau chevalet.`, 'success');
    });
  };

  // Les tables viennent déjà rangées par salle ; une seule salle ne se nomme pas.
  const salles = [...new Set(tables.map((t) => t.salle || ''))];
  const planche = nomFichierChevalets(adresse);

  return (
    <div data-reglage-ancre="qr-tables">
      {lecture === 'lecture' && <p className="phrase">Nous récupérons la liste des tables…</p>}
      {lecture === 'erreur' && (
        <div className="pile-tete">
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>Nous n’avons pas pu récupérer les tables. Vérifiez votre connexion et réessayez.</p>
          <Btn onClick={charger}>Réessayer</Btn>
        </div>
      )}
      {lecture === 'pret' && tables.length === 0 && (
        <p className="phrase">Aucune table pour le moment. Vous pouvez ajouter vos tables dans Réservations, sur le plan de salle.</p>
      )}
      {lecture === 'pret' && tables.length > 0 && (
        <>
          <div className="pile-tete">
            <h2 className="groupe-titre"><Compte titre="Tables" n={tables.length} /></h2>
            <Btn variant="primary" disabled={!!occupe} onClick={() => imprimer(tables, planche)}>
              {occupe === planche ? 'Préparation…' : 'Imprimer tous les chevalets'}
            </Btn>
          </div>
          {salles.map((salle) => (
            <React.Fragment key={salle || 'sans-salle'}>
              {salles.length > 1 && (
                <h3 className="groupe-titre" style={{ paddingBlock: '18px 10px' }}>
                  {salle ? <span data-no-translate="">{salle}</span> : 'Sans salle'}
                </h3>
              )}
              <div className="grille grille--serre cg-tables">
                {tables.filter((t) => (t.salle || '') === salle).map((t) => (
                  <BoutonActions
                    key={t.id}
                    id={`qr-table-${t.id}`}
                    label={occupe === `qr-${t.id}` ? 'Changement…' : <span data-no-translate="">{libelleTable(t.nom)}</span>}
                    disabled={!!occupe}
                    titre={<span data-no-translate="">{libelleTable(t.nom)}</span>}
                    sousTitre={t.salle ? <span data-no-translate="">{t.salle}</span> : undefined}
                    sections={[{
                      items: [
                        {
                          titre: 'Imprimer son chevalet',
                          detail: 'Vous pouvez imprimer ce chevalet seul sur une page A4.',
                          onClick: () => imprimer([t], `chevalet-${adresse}-${String(t.nom).replace(/[^a-z0-9-]+/gi, '-')}.pdf`),
                        },
                        peutChangerQr && {
                          titre: 'Changer le QR de cette table',
                          detail: 'En cas de vol ou de photo du QR. L’ancien ne fonctionnera plus.',
                          onClick: () => changer(t),
                        },
                      ],
                    }]}
                  />
                ))}
              </div>
            </React.Fragment>
          ))}
          <Precisions titre="QR par table">
            <p>Un QR par table, pour identifier la table du client. Il reste valable après une nouvelle publication.</p>
          </Precisions>
        </>
      )}
    </div>
  );
}

export function CodeDuSite({ adresse }) {
  const code = codeWidgetCarte(adresse);
  const copier = async () => {
    try { await navigator.clipboard.writeText(code); notify('Le code a été copié.', 'success'); } catch { notify('Nous n’avons pas pu copier le code.', 'error'); }
  };
  return (
    <Precisions titre="Afficher la carte sur le site de votre établissement">
      <p>Collez ce code sur votre site pour afficher un bouton « Voir la carte ».</p>
      <pre className="cg-code" data-no-translate="">{code}</pre>
      <div className="cg-gestes" style={{ paddingTop: 0 }}><Btn onClick={copier}>Copier le code</Btn></div>
    </Precisions>
  );
}
