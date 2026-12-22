import React from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { notify } from '../../../components/toast/index.js';
import { useMenuConfig } from '../../../hooks/useMenuConfig.js';
import { listerTaux } from '../../../services/tva.js';
import { ouvrirCompte } from '../../../services/navigationService.js';
import { estDirectionHotel } from '../../hebergement/gardesHotel.js';
import { useReglagesHotel } from '../../hebergement/hotelData.js';
import { isModuleActiveForEtab } from '../../moduleConfig.js';
import { PAYS } from '../../demarrage/configuration.js';
import { reportHotel } from '../../demarrage/fiscalite.js';
import TaxesEditeur from '../../demarrage/TaxesEditeur.jsx';
import { Ligne, ui } from './reglagesUi.jsx';
import { st } from '../../../components/ui/Fenetres.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Section « TVA et taxes » : la fiche gardée avec l'établissement
// (reglages_maison.menu.configuration.fiscalite), commencée dans la première
// configuration. Elle ne change aucune vente. Pour un hôtel, les montants qui
// ont leur place dans « Tarifs et taxes » s'y reportent sur demande, après
// comparaison : les notes déjà faites gardent leurs lignes.
// ─────────────────────────────────────────────────────────────────────────────

const CHAMPS_HOTEL = {
  commune: 'Commune', taxe_sejour_adulte: 'Taxe de séjour, adulte', taxe_sejour_enfant: 'Taxe de séjour, enfant', age_enfant_exonere: 'Exonéré avant (ans)',
  age_enfant_reduit: 'Tarif enfant avant (ans)', taxe_hebergement: "Taxe d'hébergement", tva_taux: 'TVA hébergement (%)',
};

function ReportHotel({ fiscalite, pays, etabId }) {
  const reglages = useReglagesHotel(etabId);
  const [enCours, setEnCours] = React.useState(false);
  const verrou = React.useRef(false);
  if (reglages.status === 'loading') return <p className="pc-aide">Chargement des tarifs de l'hôtel…</p>;
  if (reglages.status !== 'ready') return <p className="pc-aide" role="alert">Les tarifs de l'hôtel n'ont pas pu être lus. Rien n'a été reporté.</p>;
  const existant = reglages.rows[0] || null;
  const { valeurs, ecarts, ailleurs } = reportHotel(fiscalite, pays, existant);
  const reporter = async () => {
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    try {
      const r = existant ? await reglages.modifier(etabId, valeurs) : await reglages.inserer(valeurs);
      notify(r.error || "Les montants sont reportés dans Tarifs et taxes. Les notes déjà faites ne changent pas.", r.error ? 'error' : 'success');
    } finally { verrou.current = false; setEnCours(false); }
  };
  return (
    <Ligne colonne derniere titre="Notes de séjour" aide="Les notes de séjour se calculent avec les montants de Tarifs et taxes.">
      {ecarts.length ? (
        <>
          <ul className="pc-lignes">
            {ecarts.map((e) => <li key={e.cle} className="pc-ligne"><span>{CHAMPS_HOTEL[e.cle]}</span><span>{e.avant == null || e.avant === '' ? null : <><span>Aujourd'hui</span> <span data-no-translate>{e.avant}</span>{', '}</>}<span>nouveau</span> <span data-no-translate>{e.apres}</span></span></li>)}
          </ul>
          <div><Btn disabled={enCours} onClick={reporter}>{enCours ? 'Enregistrement…' : 'Reporter dans Tarifs et taxes'}</Btn></div>
        </>
      ) : <p className="pc-aide">Tarifs et taxes est à jour, ou aucun montant n'est à reporter.</p>}
      {ailleurs.length > 0 && <p className="pc-aide"><span>À saisir sur la note de séjour :</span> {ailleurs.map((t, i) => <React.Fragment key={t.id}>{i ? ', ' : ''}<span>{t.nom}</span></React.Fragment>)}</p>}
    </Ligne>
  );
}

export default function SectionTaxes({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const { maisonBrut, lu, enregistrerEspacesMaison } = useMenuConfig({ etabId, userId: user?.id });
  const garde = maisonBrut?.configuration || null;
  const [brouillon, setBrouillon] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const [taux, setTaux] = React.useState({ status: 'loading', liste: [] });
  React.useEffect(() => {
    let vivant = true;
    listerTaux().then((liste) => { if (vivant) setTaux({ status: 'ready', liste }); }).catch(() => { if (vivant) setTaux({ status: 'error', liste: [] }); });
    return () => { vivant = false; };
  }, []);
  if (!lu) return <p className="pc-aide" aria-live="polite">Chargement…</p>;
  const pays = brouillon?.pays || garde?.pays || 'CH';
  const fiscalite = brouillon ? brouillon.fiscalite : garde?.fiscalite || null;
  const hotel = isModuleActiveForEtab(etablissement, 'hebergement');
  const enregistrer = async () => {
    if (enCours) return;
    setEnCours(true);
    try {
      const { error } = await enregistrerEspacesMaison({}, { configuration: { v: 1, ...(garde || {}), pays, fiscalite } });
      notify(error || 'La TVA et les taxes sont enregistrées.', error ? 'error' : 'success');
      if (!error) setBrouillon(null);
    } finally { setEnCours(false); }
  };
  return (
    <div style={ui.liste}>
      <Ligne titre="Pays" aide="Chaque pays garde ses propres taux : rien n'est repris d'un pays à l'autre.">
        <select aria-label="Pays" style={{ ...st.champ, width: 200 }} value={pays} onChange={(e) => setBrouillon({ pays: e.target.value, fiscalite })}>{PAYS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
      </Ligne>
      <div style={{ padding: '16px 0' }}>
        <TaxesEditeur fiscalite={fiscalite} pays={pays} taux={taux} hotel={hotel} onChange={(f) => setBrouillon({ pays, fiscalite: f })} />
      </div>
      <div className="pc-actions" style={{ paddingBottom: 16 }}>
        <Btn variant="primary" disabled={!brouillon || enCours} onClick={enregistrer}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        {brouillon && <Btn disabled={enCours} onClick={() => setBrouillon(null)}>Annuler</Btn>}
      </div>
      {isModuleActiveForEtab(etablissement, 'caisse') && (
        <Ligne titre="Ventes de la caisse" aide="La caisse applique le taux de chaque catégorie, puis le fige à l'encaissement."><Btn onClick={() => ouvrirCompte('caisse')}>Réglages de la caisse</Btn></Ligne>
      )}
      {hotel && !brouillon && estDirectionHotel(user?.role) && <ReportHotel fiscalite={fiscalite} pays={pays} etabId={etabId} />}
    </div>
  );
}
