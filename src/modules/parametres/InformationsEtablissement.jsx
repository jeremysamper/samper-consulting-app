import React from 'react';
import { notify } from '../../components/toast/index.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { enregistrerFicheEtablissement, lireFicheEtablissement } from '../../services/ficheEtablissement.js';
import { formaterIban } from '../../services/qrFacture.js';
import { adresseSociete, ficheDe } from './ficheEtablissement.js';
import FenetreEtablissement from './FenetreEtablissement.jsx';

// Les informations d'un établissement, et la fenêtre qui les modifie. Un seul
// endroit pour l'adresse, la raison sociale, le numéro de TVA et l'IBAN : la
// caisse et les devis des groupes les reprennent d'ici.
export default function InformationsEtablissement({ etab, equipe, consultant, modulesReady, getLabel, onEnregistre }) {
  const [lecture, setLecture] = React.useState({ statut: 'attente', fiche: null, erreur: null });
  const [ouverte, setOuverte] = React.useState(false);
  // Un patron garde la fiche en main tant que l'établissement est actif.
  const permis = consultant || etab.actif !== false;

  const charger = React.useCallback(async () => {
    const { data, error } = await lireFicheEtablissement(etab.id);
    setLecture(error ? { statut: 'erreur', fiche: null, erreur: error } : { statut: 'lue', fiche: data, erreur: null });
  }, [etab.id]);
  // La fiche relue après un changement fait ailleurs (l'autre directeur, un
  // autre appareil) : la ligne de l'établissement change avec elle.
  React.useEffect(() => { if (permis) charger(); }, [charger, permis, etab.adresse, etab.tel, etab.email]);

  async function enregistrer(form) {
    const { ligne, fiche, error } = await enregistrerFicheEtablissement(etab.id, ficheDe(form, etab, { consultant, modulesReady }));
    if (error) { notify(error, 'error'); return; }
    setLecture({ statut: 'lue', fiche: fiche || {}, erreur: null });
    onEnregistre(ligne);
    setOuverte(false);
    notify('La fiche a été enregistrée.', 'success');
  }

  const { statut, fiche, erreur } = lecture;
  const societe = fiche ? adresseSociete(etab, fiche) : null;
  const heures = Number(etab.ccntHeuresSemaine) || 42;
  const valeur = (v) => (v ? <span data-no-translate="">{v}</span> : <span>À compléter</span>);
  return (
    <section className="groupe" aria-label="Informations">
      <div className="groupe-tete">
        <h2 className="groupe-titre">Informations</h2>
        {permis && <Btn disabled={statut !== 'lue'} onClick={() => setOuverte(true)}>Modifier les informations</Btn>}
      </div>
      <div className="bandeau">
        <dl className="donnees">
          <dt>Type</dt><dd>{etab.type || <span>À compléter</span>}</dd>
          <dt>Équipe</dt><dd>{equipe}</dd>
          <dt>Adresse</dt><dd>{valeur(etab.adresse)}</dd>
          <dt>Téléphone</dt><dd>{etab.tel ? <PhoneLink tel={etab.tel} /> : valeur(null)}</dd>
          <dt>E-mail</dt><dd>{valeur(etab.email)}</dd>
          <dt>Semaine de travail</dt><dd><span data-no-translate="">{String(heures).replace('.', ',')}</span> <span>heures</span></dd>
          {fiche && (
            <>
              <dt>Raison sociale</dt><dd>{valeur(fiche.raison_sociale)}</dd>
              {societe && <><dt>Adresse de la société</dt><dd>{valeur(societe)}</dd></>}
              <dt>Numéro de TVA</dt><dd>{valeur(fiche.numero_tva)}</dd>
              <dt>IBAN</dt><dd>{valeur(fiche.iban && formaterIban(fiche.iban))}</dd>
              {fiche.notes && <><dt>Notes internes</dt><dd style={{ whiteSpace: 'pre-line' }}>{valeur(fiche.notes)}</dd></>}
            </>
          )}
        </dl>
        {permis && statut === 'attente' && <p className="phrase" role="status" style={{ paddingBottom: 0 }}>Nous chargeons la fiche…</p>}
        {statut === 'erreur' && (
          <>
            <p className="phrase" data-ton="danger" role="alert" style={{ paddingBottom: 0 }}>{erreur}</p>
            <Btn style={{ marginLeft: -8 }} onClick={charger}>Réessayer</Btn>
          </>
        )}
      </div>
      {ouverte && (
        <FenetreEtablissement
          etab={etab} fiche={fiche} consultant={consultant} modulesReady={modulesReady} getLabel={getLabel}
          onEnregistrer={enregistrer} onFermer={() => setOuverte(false)}
        />
      )}
    </section>
  );
}
