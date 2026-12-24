import React from 'react';
import { Btn, Compte } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { pdfUtils } from '../../services/pdf.js';
import {
  REGLAGES_DEMANDES_QR_DEFAUT, ecrireReglagesDemandesQr, lireJetonsChambres, lireReglagesDemandesQr, preparerJetons, renouvelerJeton,
} from '../../services/demandesQrService.js';
import { trierChambres, useChambres } from '../hebergement/hotelData.js';
import QrLien from '../caisse/commandeQr/QrLien.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import { Ligne } from '../compte/sections/reglagesUi.jsx';

// Demande par le QR de la chambre (lot 17 du panel), bloc de Réglages,
// Demandes. La direction (consultant, patron : la base refuse les autres
// rôles) allume le service, choisit les demandes courantes ouvertes aux hôtes
// et imprime un QR par chambre, ou un seul. « Refaire le QR » remplace le jeton
// d'une chambre : l'ancien QR ne mène plus nulle part.
// Les affiches (#demandes-qr-affiches, #demandes-qr-affiche-seule) sont dans la
// page sans être montrées : l'impression copie leur contenu.
//
// Chaque geste écrit tout de suite ; une écriture refusée remet l'écran dans
// l'état d'avant et passe par notify. Numéros de chambre, nom de la maison et
// libellés sont des données : data-no-translate.

const cle = (t) => String(t ?? '').trim().toLowerCase();

export default function BlocDemandesQr({ etablissement, categories, categoriesReglees, enregistrerCategories, version = 0 }) {
  const etabId = etablissement?.id || null;
  const { rows: chambresBrutes, status: statutChambres } = useChambres(etabId);
  const chambres = React.useMemo(() => trierChambres(chambresBrutes.filter((c) => c.actif)), [chambresBrutes]);
  const [etat, setEtat] = React.useState('lecture'); // lecture | lue | echec
  const [reglages, setReglages] = React.useState(REGLAGES_DEMANDES_QR_DEFAUT);
  const [jetons, setJetons] = React.useState({});
  const [occupe, setOccupe] = React.useState(false);
  const [ouverte, setOuverte] = React.useState(null); // chambre dont le QR est montré
  const [confirmer, setConfirmer] = React.useState(false);
  const preparation = React.useRef(false);

  const lire = React.useCallback(async () => {
    if (!etabId) return;
    setEtat((e) => (e === 'lue' ? e : 'lecture'));
    const [r, j] = await Promise.all([lireReglagesDemandesQr(etabId), lireJetonsChambres(etabId)]);
    if (r.error || j.error) { setEtat('echec'); return; }
    setReglages(r.data);
    setJetons(j.data);
    setEtat('lue');
  }, [etabId]);
  React.useEffect(() => { lire(); }, [lire, version]);

  // Une chambre active sans jeton en reçoit un (une fois par ouverture du bloc).
  const manquants = chambres.filter((c) => !jetons[c.id]).length;
  React.useEffect(() => {
    if (etat !== 'lue' || statutChambres !== 'ready' || manquants === 0 || preparation.current) return;
    preparation.current = true;
    (async () => {
      const { error } = await preparerJetons(etabId);
      if (error) { notify(error, 'error'); return; }
      const j = await lireJetonsChambres(etabId);
      if (!j.error) setJetons(j.data);
    })();
  }, [etat, statutChambres, manquants, etabId]);

  async function ecrire(partiel) {
    if (occupe) return false;
    const avant = reglages;
    const apres = { ...avant, ...partiel };
    setReglages(apres);
    setOccupe(true);
    try {
      const { data, error } = await ecrireReglagesDemandesQr(etabId, apres);
      if (error) { setReglages(avant); notify(error, 'error'); return false; }
      setReglages(data);
      return true;
    } finally {
      setOccupe(false);
    }
  }

  async function basculerLibelle(libelle) {
    if (occupe) return;
    // D7 : une maison qui n'a jamais réglé ses demandes courantes les écrit
    // d'abord telles qu'affichées ; le serveur ne lit que la base.
    if (!categoriesReglees) {
      const ok = await enregistrerCategories(categories);
      if (!ok) return;
    }
    const liste = reglages.libelles || [];
    const ouvert = liste.some((l) => cle(l) === cle(libelle));
    ecrire({ libelles: ouvert ? liste.filter((l) => cle(l) !== cle(libelle)) : [...liste, libelle] });
  }

  async function refaire(chambreId) {
    setConfirmer(false);
    setOccupe(true);
    const { error } = await renouvelerJeton(chambreId);
    if (error) { setOccupe(false); notify(error, 'error'); return; }
    const j = await lireJetonsChambres(etabId);
    setOccupe(false);
    if (j.error) { notify(j.error, 'error'); return; }
    setJetons(j.data);
    notify('Votre nouveau QR code est prêt. Vous pouvez l’imprimer pour remplacer l’ancien.', 'success');
  }

  const imprimer = (zone) => pdfUtils.printElement(zone, 'QR des chambres', { noHeader: true });

  if (!etabId) return null;
  if (etat === 'lecture') return <Ligne ancre="qr-chambres" titre="Demandes par QR dans la chambre" aide="Chargement des réglages" />;
  if (etat === 'echec') {
    return (
      <Ligne ancre="qr-chambres" titre="Demandes par QR dans la chambre" aide="Nous n’avons pas pu récupérer les réglages de vos QR codes.">
        <Btn onClick={lire}>Réessayer</Btn>
      </Ligne>
    );
  }

  const ouverts = new Set((reglages.libelles || []).map(cle));
  const origine = window.location.origin;
  const aImprimer = chambres.filter((c) => jetons[c.id]);

  return (
    <>
      <Ligne ancre="qr-chambres" titre="Demandes par QR dans la chambre" aide="Vos hôtes scannent le QR code de la chambre et écrivent sans créer de compte. Le pôle concerné reçoit la demande ici.">
        <Interrupteur checked={reglages.actif} disabled={occupe} label="Demandes par QR dans la chambre" onChange={() => ecrire({ actif: !reglages.actif })} />
      </Ligne>
      <Ligne colonne titre="Demandes ouvertes aux hôtes" aide="Les autres restent réservées à l’équipe.">
        <div className="cases" role="group" aria-label="Demandes ouvertes aux hôtes">
          {categories.map((c) => (
            <label key={c.libelle}>
              <input type="checkbox" checked={ouverts.has(cle(c.libelle))} disabled={occupe} onChange={() => basculerLibelle(c.libelle)} />
              <span data-no-translate="">{c.libelle}</span>
            </label>
          ))}
        </div>
        {reglages.actif && ouverts.size === 0 && (
          <p className="phrase" data-ton="warning">Vous n’avez ouvert aucune demande aux hôtes. Les QR codes les orientent vers la réception.</p>
        )}
        {!reglages.actif && <p className="phrase">Le service est désactivé. Les QR codes orientent vos hôtes vers la réception.</p>}
      </Ligne>
      <section className="groupe">
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="QR des chambres" n={chambres.length} /></h2>
          {aImprimer.length > 0 && <Btn ariaLabel="Imprimer tous les QR" onClick={() => imprimer('demandes-qr-affiches')}>Tout imprimer</Btn>}
        </div>
        {chambres.length === 0 ? (
          <div className="regl-gestes">
            <p className="phrase">Aucune chambre active. Vous pouvez régler vos chambres dans Hébergement.</p>
            <Btn onClick={() => ouvrirCompte('hebergement_chambres')}>Ouvrir les chambres</Btn>
          </div>
        ) : (
          <>
            <p className="phrase" style={{ paddingTop: 0 }}>Chaque chambre a son QR code. Touchez une chambre pour voir le sien.</p>
            <div className="touches touches--libres" style={{ '--case': '104px' }}>
              {chambres.map((c) => (
                <button key={c.id} type="button" data-chambre-ouvrir={c.numero} onClick={() => { setConfirmer(false); setOuverte(c); }}>
                  <span className="regl-compte">Chambre</span> <span data-no-translate="">{c.numero}</span>
                </button>
              ))}
            </div>
            <div hidden>
              <div id="demandes-qr-affiches" style={s.grille}>
                {aImprimer.map((c) => <Affiche key={c.id} chambre={c} maison={etablissement?.nom} lien={`${origine}/chambre/${jetons[c.id]}`} />)}
              </div>
              {ouverte && jetons[ouverte.id] && (
                <div id="demandes-qr-affiche-seule" style={s.grille}>
                  <Affiche chambre={ouverte} maison={etablissement?.nom} lien={`${origine}/chambre/${jetons[ouverte.id]}`} />
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {ouverte && (
        <Fenetre
          id="qr-chambre" titre="QR de la chambre" largeur={380} onClose={() => setOuverte(null)}
          sousTitre={<><span>Chambre</span> <span data-no-translate="">{ouverte.numero}</span></>}
          pied={confirmer ? (
            <>
              <Btn onClick={() => setConfirmer(false)}>Garder ce QR</Btn>
              <Btn variant="danger" disabled={occupe} onClick={() => refaire(ouverte.id)}>Confirmer</Btn>
            </>
          ) : (
            <>
              <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={occupe || !jetons[ouverte.id]} onClick={() => setConfirmer(true)}>Refaire le QR</Btn>
              <Btn variant="primary" disabled={occupe || !jetons[ouverte.id]} onClick={() => imprimer('demandes-qr-affiche-seule')}>Imprimer</Btn>
            </>
          )}
        >
          <div style={{ display: 'grid', justifyItems: 'center' }}>
            {jetons[ouverte.id]
              ? <QrLien texte={`${origine}/chambre/${jetons[ouverte.id]}`} taille={220} label="QR de la chambre" />
              : <p className="phrase">Nous préparons votre QR code…</p>}
          </div>
          {confirmer && <p className="phrase" data-ton="warning" role="alert">L’ancien QR code ne fonctionnera plus. Pensez à le remplacer dans la chambre.</p>}
        </Fenetre>
      )}
    </>
  );
}

function Affiche({ chambre, maison, lien }) {
  return (
    <section data-cadre="" style={s.carte} data-chambre-qr={chambre.numero}>
      <p style={s.carteNom} data-no-translate="">{maison}</p>
      <p style={s.carteChambre}><span>Chambre</span> <span data-no-translate="">{chambre.numero}</span></p>
      <QrLien texte={lien} taille={150} label="QR de la chambre" />
      <p style={s.carteTexte}>Besoin de quelque chose ? Scannez ce QR code pour écrire à notre équipe.</p>
      <p style={s.carteAutre} lang="en" data-no-translate="">Scan to ask the team for anything.</p>
      <p style={s.carteAutre} lang="de" data-no-translate="">Scannen Sie, um das Team um etwas zu bitten.</p>
    </section>
  );
}

const s = {
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16, marginTop: 8 },
  carte: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '16px 14px',
    background: 'var(--zone)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh)',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', breakInside: 'avoid', pageBreakInside: 'avoid', minWidth: 0,
  },
  carteNom: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', textAlign: 'center', overflowWrap: 'anywhere' },
  carteChambre: { margin: 0, fontSize: 'var(--t4)', fontWeight: 'var(--g2)', color: 'var(--text)', textAlign: 'center' },
  carteTexte: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text)', textAlign: 'center' },
  carteAutre: { margin: 0, fontSize: 'var(--t1)', color: 'var(--text2)', textAlign: 'center' },
};
