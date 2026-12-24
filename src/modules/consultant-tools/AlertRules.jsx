import React from 'react';
import { BoutonActions, st as fst } from '../../components/ui/Fenetres.jsx';
import { Btn, ChoixFiltre, Etat, Rangee } from '../../components/ui/index.jsx';
import { useAlertRules } from '../../hooks/useAlertRules.js';
import { notify } from '../../components/toast/index.js';
import { confirmLegacy } from '../../legacy/legacyApi.js';
import AlertRuleForm, { GRAVITES, typeAlerte } from './AlertRuleForm.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > Notifications et connexions > Alertes : ce que l'app surveille
// toute seule, une ligne par alerte. Une ligne s'ouvre pour la modifier ; son
// menu la coupe, la rallume ou la supprime.
// ─────────────────────────────────────────────────────────────────────────────

const JOURS = ['', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
const graviteDe = (regle) => GRAVITES.find((g) => g.id === regle.severity) || GRAVITES[1];

// Quand elle est vérifiée, un mot par nœud : les heures et les nombres ne
// passent pas par le traducteur.
function Horaire({ regle }) {
  if (regle.schedule_type === 'hourly') return <span>Vérifiée toutes les heures</span>;
  const jours = regle.schedule_days?.length && regle.schedule_days.length < 7 ? [...regle.schedule_days].sort() : null;
  return (
    <>
      <span>Vérifiée à</span> <span data-no-translate="">{(regle.schedule_time || '00:00').slice(0, 5)}</span>
      {jours
        ? jours.map((j) => <React.Fragment key={j}>, <span>{JOURS[j]}</span></React.Fragment>)
        : <span>, tous les jours</span>}
    </>
  );
}

function Derniere({ iso }) {
  if (!iso) return <span>jamais déclenchée</span>;
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 60) return <span>dernière alerte il y a moins d’une heure</span>;
  const heures = Math.floor(minutes / 60);
  const n = heures < 24 ? heures : Math.floor(heures / 24);
  const unite = heures < 24 ? (n > 1 ? 'heures' : 'heure') : (n > 1 ? 'jours' : 'jour');
  return <span>{`dernière alerte il y a ${n} ${unite}`}</span>;
}

function LigneAlerte({ regle, onModifier, onSupprimer, onBasculer }) {
  const gravite = graviteDe(regle);
  const type = typeAlerte(regle.rule_type);
  return (
    <Rangee
      data-alerte={regle.id}
      onClick={onModifier}
      brut titre={regle.name}
      detail={(
        <>
          {type && type.label !== regle.name && <><span>{type.label}</span>. </>}
          <Horaire regle={regle} />, <Derniere iso={regle.last_triggered_at} />
          {regle.description && <><br /><span data-no-translate="">{regle.description}</span></>}
        </>
      )}
      droite={regle.is_active ? <Etat ton={gravite.ton}>{gravite.label}</Etat> : <Etat>Coupée</Etat>}
      geste={(
        <BoutonActions
          id={`alerte-gerer-${regle.id}`}
          label="Gérer"
          style={fst.secondaire}
          titre="Gérer"
          sousTitre={<span data-no-translate="">{regle.name}</span>}
          sections={[
            {
              items: [
                { titre: 'Modifier', detail: 'Déclenchement, fréquence et destinataires', onClick: onModifier },
                regle.is_active
                  ? { titre: 'Couper', detail: 'Règle gardée, sans envoi', onClick: onBasculer }
                  : { titre: 'Rallumer', detail: 'Règle de nouveau active', onClick: onBasculer },
                { titre: 'Supprimer', danger: true, onClick: onSupprimer },
              ],
            },
          ]}
        />
      )}
    />
  );
}

export default function AlertRules({ etablissement }) {
  const etabId = etablissement?.id;
  const { rules, createRule, updateRule, deleteRule, toggleActive, loading, error } = useAlertRules(etabId);
  // null, 'neuve' ou l'alerte ouverte.
  const [edition, setEdition] = React.useState(null);
  const [gravite, setGravite] = React.useState('all');
  const [etat, setEtat] = React.useState('all');
  const fermer = React.useCallback(() => setEdition(null), []);

  const supprimer = async (id) => {
    if (!confirmLegacy("Voulez-vous supprimer cette alerte ? Les messages qu’elle a déjà envoyés dans la cloche disparaissent aussi.")) return;
    const { error: refus } = await deleteRule(id);
    if (refus) notify(refus, 'error');
    else notify('Votre alerte a été supprimée.', 'success');
  };

  const basculer = async (id) => {
    const { error: refus } = await toggleActive(id);
    if (refus) notify(refus, 'error');
  };

  const enregistrer = async (donnees) => {
    const ouverte = edition === 'neuve' ? null : edition;
    const { error: refus } = ouverte ? await updateRule(ouverte.id, donnees) : await createRule(donnees);
    if (refus) { notify(refus, 'error'); return false; }
    notify(ouverte ? 'Votre alerte a été modifiée.' : 'Votre alerte a été créée.', 'success');
    fermer();
    return true;
  };

  if (loading) return <p className="phrase">Chargement…</p>;
  if (error && !rules.length) return <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les alertes. Vérifiez votre connexion, puis rouvrez cette page.</p>;

  const visibles = rules.filter((r) => {
    if (gravite !== 'all' && r.severity !== gravite) return false;
    if (etat === 'active' && !r.is_active) return false;
    return !(etat === 'inactive' && r.is_active);
  });

  return (
    <div data-alertes="">
      <div className="pile-tete">
        {rules.length > 3 ? (
          <div className="mots">
            <ChoixFiltre
              libelle="Gravité" valeur={gravite} defaut="all" onChange={setGravite} court
              options={[{ id: 'all', label: 'Toutes les gravités' }, ...GRAVITES.map((g) => ({ id: g.id, label: g.label }))]}
            />
            <ChoixFiltre
              libelle="État" valeur={etat} defaut="all" onChange={setEtat} court
              options={[{ id: 'all', label: 'Toutes les alertes' }, { id: 'active', label: 'Allumées' }, { id: 'inactive', label: 'Coupées' }]}
            />
          </div>
        ) : (
          <p className="phrase">
            {rules.length
              ? "Elles arrivent dans la cloche des personnes choisies."
              : "Aucune alerte. Les oublis de pointage, relevés manquants et stocks trop bas apparaîtront ici."}
          </p>
        )}
        <Btn variant="primary" onClick={() => setEdition('neuve')}>Nouvelle alerte</Btn>
      </div>

      {rules.length > 0 && (
        <div className="bandes">
          {visibles.map((r) => (
            <LigneAlerte
              key={r.id} regle={r}
              onModifier={() => setEdition(r)}
              onSupprimer={() => supprimer(r.id)}
              onBasculer={() => basculer(r.id)}
            />
          ))}
          {!visibles.length && <p>Aucune de vos alertes ne correspond à ces filtres.</p>}
        </div>
      )}

      {edition && (
        <AlertRuleForm
          regle={edition === 'neuve' ? null : edition}
          etablissementId={etabId}
          onSave={enregistrer}
          onClose={fermer}
        />
      )}
    </div>
  );
}
