import React from 'react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fs } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import { ChoixMultiple } from '../compte/sections/reglagesMaisonUi.jsx';
import { CaseReglage, EtatModule } from '../compte/sections/reglagesModulesUi.jsx';
import { JOURS_SEMAINE } from '../haccp/JoursCreneau.jsx';
import { isPageActiveForEtab } from '../moduleConfig.js';
import { TYPES_MENAGE } from '../etages/controles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Section « SOP » de la page des réglages (plan 15, lot 2) : pour chaque
// procédure de la maison, sa fréquence, les rôles qui la font et son rappel
// (colonnes de sops : frequence, roles_designes, rappel_actif, rappel_moment,
// rappel_heure, rappel_jours). Les colonnes de réglage s'écrivent par la
// direction de la maison (déclencheur en base) ; le lot 5 les lit pour
// « À faire maintenant ». Le contenu des procédures reste dans le module.
//
// Lot 5 de la refonte Hôtel (H13) : quand Étages est ouvert, une procédure
// peut servir de checklist au contrôle après ménage (menage_checklist), pour
// des catégories de chambre et des types de ménage, avec double validation et
// photo. La base réserve ces colonnes à la direction et au droit Inspecter
// (sops_menage_garde) ; la section reste celle de la direction.
// ─────────────────────────────────────────────────────────────────────────────

const FREQUENCES = [
  { id: 'quotidienne', label: 'Quotidienne' },
  { id: 'hebdomadaire', label: 'Hebdomadaire' },
  { id: 'mensuelle', label: 'Mensuelle' },
  { id: 'ponctuelle', label: 'Ponctuelle' },
];
const ROLES = [
  { id: 'patron', label: 'Patron' },
  { id: 'resp_cuisine', label: 'Responsable cuisine' },
  { id: 'cuisinier', label: 'Cuisinier' },
  { id: 'serveur', label: 'Serveur' },
  { id: 'hote', label: 'Hôte' },
  // Rôles hôtel (revue du 27.11.2026) : ils ouvrent les SOP (moduleConfig).
  { id: 'receptionniste', label: 'Réceptionniste' },
  { id: 'gouvernante', label: 'Gouvernante' },
  { id: 'femme_de_chambre', label: 'Femme / valet de chambre' },
  { id: 'technicien', label: 'Technicien(ne)' },
];
const MOMENTS = [
  { id: 'ouverture', label: "À l'ouverture" },
  { id: 'avant_service', label: 'Avant le service' },
  { id: 'apres_service', label: 'Après le service' },
  { id: 'fermeture', label: 'À la fermeture' },
  { id: 'heure', label: 'À une heure précise' },
];

// Catégories de chambre de la maison, pour viser une checklist (Étages).
function useCategoriesChambres(etabId, actif) {
  const [categories, setCategories] = React.useState([]);
  React.useEffect(() => {
    if (!etabId || !actif) return undefined;
    let vivant = true;
    supabase.from('chambres').select('categorie').eq('etablissement_id', etabId).then(({ data, error }) => {
      if (error) { console.error('[sops] catégories de chambre', error); return; }
      const vues = [...new Set((data || []).map((r) => String(r.categorie || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
      if (vivant) setCategories(vues);
    });
    return () => { vivant = false; };
  }, [etabId, actif]);
  return categories;
}

function useSops(etabId) {
  const [etat, setEtat] = React.useState({ sops: [], status: 'loading' });
  const relire = React.useCallback(async () => {
    if (!etabId) return;
    const { data, error } = await supabase.from('sops').select('*')
      .eq('etablissement_id', etabId).eq('is_template', false).eq('actif', true).order('titre');
    if (error) { console.error('[sops] lecture', error); setEtat((e) => ({ ...e, status: 'error' })); return; }
    setEtat({ sops: data || [], status: 'ready' });
  }, [etabId]);
  React.useEffect(() => {
    relire();
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload ? realtime.subscribeReload(['sops'], relire) : null;
    return () => { if (unsub) unsub(); };
  }, [relire]);
  return { ...etat, relire };
}

export default function SectionReglagesSop({ etablissement }) {
  const etabId = etablissement?.id || null;
  const { sops, status, relire } = useSops(etabId);
  const [edition, setEdition] = React.useState(null);
  const avecMenage = Boolean(etabId) && isPageActiveForEtab(etablissement, 'etages');
  const categories = useCategoriesChambres(etabId, avecMenage);
  if (!etabId) return null;
  if (status !== 'ready') return <EtatModule status={status} />;

  return (
    <div data-section-reglages="sop">
      <p className="phrase">Choisissez la fréquence, les personnes et le rappel pour chaque procédure. Rédigez les consignes dans SOP.</p>
      <div className="bandes">
        {sops.length === 0 && <p>Vous n’avez aucune procédure pour le moment.</p>}
        {sops.map((s) => (
          <Rangee
            key={s.id} brut titre={s.titre} data-sop-reglage="" onClick={() => setEdition(s)}
            detail={(
              <>
                <span>{FREQUENCES.find((f) => f.id === s.frequence)?.label || 'Ponctuelle'}</span>
                {', '}
                {s.roles_designes?.length
                  ? s.roles_designes.map((r, i) => (
                    <React.Fragment key={r}>{i > 0 && ', '}<span>{ROLES.find((x) => x.id === r)?.label || r}</span></React.Fragment>
                  ))
                  : <span>toute l’équipe</span>}
                {s.rappel_actif && <>{', '}<span>avec rappel</span></>}
                {avecMenage && s.menage_checklist && <>{', '}<span>checklist de ménage</span></>}
              </>
            )}
            droite={<span className="regl-action">Modifier</span>}
          />
        ))}
      </div>
      {edition && (
        <FenetreSop
          sop={edition} avecMenage={avecMenage} categories={categories}
          onClose={() => setEdition(null)} onSaved={() => { setEdition(null); relire(); }}
        />
      )}
    </div>
  );
}

function FenetreSop({ sop, avecMenage = false, categories = [], onClose, onSaved }) {
  const [f, setF] = React.useState(() => ({
    frequence: sop.frequence || 'ponctuelle',
    roles: sop.roles_designes || [],
    rappelActif: !!sop.rappel_actif,
    moment: sop.rappel_moment || 'avant_service',
    heure: sop.rappel_heure ? String(sop.rappel_heure).slice(0, 5) : '',
    jours: Array.isArray(sop.rappel_jours) && sop.rappel_jours.length ? sop.rappel_jours : [1, 2, 3, 4, 5, 6, 7],
    checklist: sop.menage_checklist === true,
    categories: Array.isArray(sop.menage_categories) ? sop.menage_categories : [],
    types: Array.isArray(sop.menage_types) ? sop.menage_types : [],
    doubleValidation: sop.controle_double_validation === true,
    photo: sop.controle_photo_requise === true,
  }));
  // Une catégorie déjà visée reste proposée, même sans chambre aujourd'hui.
  const optionsCategories = [...new Set([...categories, ...f.categories])].map((c) => ({ id: c, label: c }));
  const [enCours, setEnCours] = React.useState(false);
  const enregistrer = async () => {
    if (f.rappelActif && f.moment === 'heure' && !/^\d{2}:\d{2}$/.test(f.heure)) { notify("Indiquez l’heure du rappel.", 'warning'); return; }
    if (f.rappelActif && !f.jours.length) { notify('Choisissez au moins un jour de rappel.', 'warning'); return; }
    setEnCours(true);
    const menage = !avecMenage ? {} : {
      menage_checklist: f.checklist,
      menage_categories: f.checklist ? f.categories : [],
      menage_types: f.checklist ? f.types : [],
      controle_double_validation: f.checklist && f.doubleValidation,
      controle_photo_requise: f.checklist && f.photo,
      // Une checklist garde ensuite ces colonnes telles que le module SOP les
      // renvoie (ordre 0, active, hors bibliothèque) : la garde de la base
      // n'y voit alors aucun changement quand l'équipe corrige un texte.
      ...(f.checklist && sop.ordre == null ? { ordre: 0 } : {}),
      ...(f.checklist && sop.actif == null ? { actif: true } : {}),
      ...(f.checklist && sop.is_template == null ? { is_template: false } : {}),
      ...(f.checklist && sop.source_template === '' ? { source_template: null } : {}),
    };
    const { error } = await supabase.from('sops').update({
      ...menage,
      frequence: f.frequence,
      roles_designes: f.roles,
      rappel_actif: f.rappelActif,
      rappel_moment: f.rappelActif ? f.moment : null,
      rappel_heure: f.rappelActif && f.moment === 'heure' ? `${f.heure}:00` : null,
      rappel_jours: f.rappelActif && f.jours.length < 7 ? f.jours : null,
    }).eq('id', sop.id);
    setEnCours(false);
    if (error) {
      console.error('[sops] réglage', error);
      notify(String(error.code) === '42501' ? 'Pour modifier ces réglages, adressez-vous à la direction de votre établissement.' : "Nous n’avons pas pu enregistrer les réglages. Réessayez dans un instant.", 'error');
      return;
    }
    notify('La procédure a été réglée.', 'success');
    onSaved();
  };
  return (
    <Fenetre
      id="sop-reglage"
      titre={sop.titre}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={enCours} onClick={enregistrer}>Enregistrer</Btn>
        </>
      )}
    >
      <div style={fs.section}>
        <span style={fs.label}>Fréquence</span>
        <ChoixPilules label="Fréquence" valeur={f.frequence} options={FREQUENCES} onChange={(v) => setF({ ...f, frequence: v })} />
      </div>
      <div style={fs.section}>
        <span style={fs.label}>Rôles</span>
        <ChoixMultiple label="Rôles" options={ROLES} valeurs={f.roles} onChange={(roles) => setF({ ...f, roles })} />
        <span style={fs.remarque}>Vous n’avez pas choisi de rôle. Toute l’équipe est concernée.</span>
      </div>
      <div style={fs.section}>
        <CaseReglage libelle="Rappeler la procédure" coche={f.rappelActif} onChange={(v) => setF({ ...f, rappelActif: v })} />
        {f.rappelActif && (
          <>
            <div style={fs.section}>
              <span style={fs.label}>Moment du rappel</span>
              <ChoixPilules label="Moment du rappel" valeur={f.moment} options={MOMENTS} onChange={(v) => setF({ ...f, moment: v })} />
            </div>
            {f.moment === 'heure' && (
              <label style={fs.section}>
                <span style={fs.label}>Heure</span>
                <input type="time" style={{ ...fs.champ, maxWidth: 200 }} value={f.heure} onChange={(e) => setF({ ...f, heure: e.target.value })} />
              </label>
            )}
            <div style={fs.section}>
              <span style={fs.label}>Jours du rappel</span>
              <ChoixMultiple label="Jours du rappel" options={JOURS_SEMAINE} valeurs={f.jours} onChange={(jours) => setF({ ...f, jours })} />
            </div>
          </>
        )}
      </div>
      {avecMenage && (
        <div style={fs.section} data-sop-menage="">
          <CaseReglage libelle="Contrôle après le ménage" coche={f.checklist} onChange={(v) => setF({ ...f, checklist: v })} />
          <span style={fs.remarque}>Les étapes de la procédure sont vérifiées après chaque ménage.</span>
          {f.checklist && (
            <>
              {optionsCategories.length > 0 && (
                <div style={fs.section}>
                  <span style={fs.label}>Catégories de chambre</span>
                  <ChoixMultiple label="Catégories de chambre" options={optionsCategories} valeurs={f.categories} onChange={(v) => setF({ ...f, categories: v })} />
                  <span style={fs.remarque}>Vous n’avez pas choisi de catégorie. Toutes les chambres sont concernées.</span>
                </div>
              )}
              <div style={fs.section}>
                <span style={fs.label}>Types de ménage</span>
                <ChoixMultiple label="Types de ménage" options={TYPES_MENAGE} valeurs={f.types} onChange={(v) => setF({ ...f, types: v })} />
                <span style={fs.remarque}>Vous n’avez pas choisi de type. Tous les ménages sont concernés.</span>
              </div>
              <CaseReglage libelle="Double validation" coche={f.doubleValidation} onChange={(v) => setF({ ...f, doubleValidation: v })} />
              <span style={fs.remarque}>Contrôle validé par une deuxième personne.</span>
              <CaseReglage libelle="Photo demandée" coche={f.photo} onChange={(v) => setF({ ...f, photo: v })} />
            </>
          )}
        </div>
      )}
    </Fenetre>
  );
}
