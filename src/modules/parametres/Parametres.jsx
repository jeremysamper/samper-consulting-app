import React from 'react';
import { Building2, PencilLine, RotateCcw } from 'lucide-react';
import { getDemoData } from '../../data/demoData.js';
import { alertLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import {
  navItems as NAV_ITEMS, defaultEtabModuleKeys, etabToggleableModules, optInModuleKeys,
  TYPES_ETABLISSEMENT, estTypeSpa, estTypeHotel, modulesParDefautDuType, CATEGORIES_MENU, fonctionsActivables,
} from '../../modules/moduleConfig.js';
import { useModuleLabels } from '../../hooks/useModuleLabels.js';
import { fen, st } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { Btn, Compte, Etat, GroupeListe, Precisions, Rangee, encadreStyle } from '../../components/ui/index.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import Interrupteur, { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import './parametres.css';

// ─────────────────────────────────────────────────────
// PARAMÈTRES - Gestion des établissements (Consultant)
// + Maintenance des données
//
// La liste des établissements est le premier écran : une ligne s'ouvre pour
// modifier la maison, son geste « Modules » mène à ses interrupteurs. Les noms
// des modules et la remise à zéro suivent, chacun sur son écran.
// ─────────────────────────────────────────────────────

const ALL_MODULE_KEYS = etabToggleableModules.map((item) => item.permKey);
// Les modules à cocher, rangés dans les catégories du menu.
const MODULE_GROUPS = CATEGORIES_MENU.filter((c) => etabToggleableModules.some((item) => item.categorie === c.id));

// Exactement les modules standard = null : les modules ajoutés plus tard à
// l'app apparaîtront d'office pour cet établissement, comme avant le réglage.
// Les fonctions à activer (lot RH-R1) sont gardées avec les modules.
const CLES_GARDEES = [...ALL_MODULE_KEYS, ...fonctionsActivables.map((f) => f.permKey)];
const normaliserModules = (keys) => {
  const next = CLES_GARDEES.filter((key) => keys.includes(key));
  const standard = next.length === defaultEtabModuleKeys.length
    && defaultEtabModuleKeys.every((key) => next.includes(key));
  return standard ? null : next;
};

// Ligne envoyée à upsertEtablissement : la même pour « Enregistrer » de la
// fenêtre et pour un interrupteur de module. modulesReady : sans la colonne
// en base, la colonne n'est pas envoyée (voir mapEtabFromRow).
const payloadEtab = (etab, modulesReady) => {
  const payload = {
    id: etab.id,
    nom: etab.nom,
    type: etab.type || 'Restaurant',
    adresse: etab.adresse || null,
    tel: etab.tel || null,
    email: etab.email || null,
    couleur: etab.couleur || '#003042',
    actif: etab.actif !== false,
    notes: etab.notes || null,
    ccnt_heures_semaine: etab.ccntHeuresSemaine || 42,
  };
  if (modulesReady) payload.modules_actifs = Array.isArray(etab.modulesActifs) ? etab.modulesActifs : null;
  return payload;
};

// hasModulesColumn : la ligne porte la colonne modules_actifs (migration
// 20260927 appliquée). Sans elle, Paramètres n'envoie pas la colonne : un
// upsert avec une colonne inconnue ferait échouer toute la sauvegarde.
const mapEtabFromRow = (r) => ({
  id: r.id,
  nom: r.nom,
  type: r.type,
  adresse: r.adresse,
  tel: r.tel,
  email: r.email,
  couleur: r.couleur,
  actif: r.actif,
  notes: r.notes,
  ccntHeuresSemaine: r.ccnt_heures_semaine,
  modulesActifs: Array.isArray(r.modules_actifs) ? r.modules_actifs : null,
  hasModulesColumn: Object.prototype.hasOwnProperty.call(r, 'modules_actifs'),
});

const moduleCountLabel = (modulesActifs) => {
  if (!Array.isArray(modulesActifs)) return 'Tous les modules standard';
  const n = ALL_MODULE_KEYS.filter((key) => modulesActifs.includes(key)).length;
  return n === 1 ? '1 module activé' : `${n} modules activés`;
};

const EtabModulesPicker = ({ value, onChange, getLabel, sansTableauDeBord = false }) => {
  // null = tous les modules standard : tout coché sauf les modules « à
  // activer » (spa), qui ne s'affichent que cochés explicitement.
  const selected = Array.isArray(value) ? value : defaultEtabModuleKeys;
  const set = (keys) => onChange(normaliserModules(keys));
  // « Tout cocher » = tous les modules standard ; un module à activer déjà
  // coché le reste, mais n'est jamais coché en masse.
  const toutCocher = () => set([...defaultEtabModuleKeys, ...selected.filter((key) => optInModuleKeys.includes(key))]);
  const toggle = (key) => set(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  const caseModule = (item, nom) => (
    <label key={item.id}>
      <input type="checkbox" checked={selected.includes(item.permKey)} onChange={() => toggle(item.permKey)} />
      <span>{nom}{optInModuleKeys.includes(item.permKey) && <span className="cases-aide">à activer</span>}</span>
    </label>
  );

  return (
    <div>
      <div className="pm-tete">
        <h3 style={{ ...fen.rubrique, margin: 0 }}>Modules du menu</h3>
        <span className="rangee-gestes">
          <Btn onClick={toutCocher}>Tout cocher</Btn>
          <Btn onClick={() => set([])}>Tout décocher</Btn>
        </span>
      </div>
      <p className="phrase" style={{ paddingTop: 0 }}>
        L&apos;équipe voit les modules cochés, selon les droits de son rôle.
        {sansTableauDeBord ? ' Vos outils consultant restent toujours affichés.' : ' Le tableau de bord et vos outils consultant restent toujours affichés.'}
      </p>
      {MODULE_GROUPS.map((group) => (
        <div key={group.id} style={{ marginBottom: 14 }}>
          <h4 className="pm-sous-titre">{group.label}</h4>
          <div className="cases">
            {etabToggleableModules.filter((item) => item.categorie === group.id)
              .map((item) => caseModule(item, getLabel ? getLabel(item.id, item.label) : item.label))}
          </div>
        </div>
      ))}
      <h4 className="pm-sous-titre">Fonctions</h4>
      <div className="cases">
        {fonctionsActivables.map((item) => caseModule(item, item.label))}
      </div>
      <p className="phrase">{moduleCountLabel(value)}</p>
    </div>
  );
};

const EtabForm = ({ etab, onSave, onCancel, onSupprimer = null, modulesReady, getLabel }) => {
  const [f, setF] = React.useState(etab || {
    id:'', nom:'', type:'Restaurant', adresse:'', tel:'', email:'',
    couleur:'#003042', actif:true, notes:'', modulesActifs:null
  });

  // Un type ancien ou saisi ailleurs reste proposé tel quel.
  const TYPES = TYPES_ETABLISSEMENT.includes(f.type) || !f.type ? TYPES_ETABLISSEMENT : [f.type, ...TYPES_ETABLISSEMENT];
  // Choisir « Spa » coche d'office Spa & clients + Planning & Pointage ; un type
  // hôtel coche les modules standard plus Hébergement et Étages ; quitter l'un
  // de ces types rend les modules standard.
  const typeAvecDefauts = (type) => estTypeSpa(type) || estTypeHotel(type);
  const changerType = (type) => setF((prec) => {
    if (typeAvecDefauts(type)) return { ...prec, type, modulesActifs: modulesParDefautDuType(type) };
    if (typeAvecDefauts(prec.type)) return { ...prec, type, modulesActifs: null };
    return { ...prec, type };
  });
  const COULEURS = ['#003042','#1a5276','#1e6b40','#6c3483','#2e7ab8','#c0392b','#16a085','#7f8c8d'];

  const handleSave = () => {
    if (!f.nom.trim()) { alertLegacy('Le nom est obligatoire.'); return; }
    onSave({ ...f, id: f.id || 'etab-' + Date.now() });
  };

  const champ = (cle, libelle, props = {}) => (
    <div>
      <label style={st.label} htmlFor={`etab-${cle}`}>{libelle}</label>
      <input id={`etab-${cle}`} type="text" style={st.champ} value={f[cle] || ''} onChange={e => setF({ ...f, [cle]: e.target.value })} {...props} />
    </div>
  );

  // La page est un conteneur de requêtes : une fenêtre fixe s'y calerait sur la
  // page, pas sur l'écran. Elle se rend au bout du document.
  return (
    <Portail><div className="modal-full-overlay" style={ps.overlay} onClick={onCancel}>
      <div className="modal-full" style={ps.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="etab-fenetre-titre">
        <div style={fen.enteteColle}>
          <div id="etab-fenetre-titre" style={fen.titre} data-no-translate={etab?.id ? '' : undefined}>{etab?.id ? etab.nom : 'Ajouter un établissement'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={onCancel}>×</button>
        </div>
        <div style={{ ...fen.corpsSuivi, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="pm-champs">
            {champ('nom', "Nom de l'établissement", { placeholder: 'Hôtel Panorama' })}
            <div>
              <label style={st.label} htmlFor="etab-type">Type</label>
              <select id="etab-type" style={st.champ} value={f.type} onChange={e => changerType(e.target.value)}>
                {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            {champ('adresse', 'Adresse', { placeholder: 'Rue et ville' })}
            {champ('tel', 'Téléphone', { type: 'tel', placeholder: '+41' })}
            {champ('email', 'E-mail', { type: 'email', placeholder: 'contact@exemple.ch' })}
            <div>
              <span id="etab-couleur" style={st.label}>Couleur</span>
              <div role="radiogroup" aria-labelledby="etab-couleur" className="pm-couleurs">
                {COULEURS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={f.couleur === c} aria-label={`Couleur ${i + 1}`} onClick={() => setF({ ...f, couleur: c })}>
                    <span aria-hidden="true" data-couleur-maison="" style={{ background: c }} />
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div>
            <label style={{ ...st.label, display: 'block', marginBottom: 6 }} htmlFor="etab-notes">Notes internes, pour vous seul</label>
            <textarea id="etab-notes" style={{ ...st.champ, resize: 'vertical', minHeight: 72 }} placeholder="Suivi, contexte de la mission" value={f.notes || ''} onChange={e => setF({ ...f, notes: e.target.value })} />
          </div>
          <LigneInterrupteur checked={f.actif !== false} onChange={() => setF({ ...f, actif: !f.actif })} label="Établissement actif" detail="Visible dans l'application">Établissement actif</LigneInterrupteur>
          {estTypeSpa(f.type) && (
            <p style={{ ...encadreStyle('info'), margin: 0 }}>
              Modules activés : « Spa & clients » et « Planning & Pointage ». L&apos;app s&apos;ouvre sur le spa.
            </p>
          )}
          {modulesReady ? (
            <EtabModulesPicker
              value={f.modulesActifs ?? null}
              onChange={(modulesActifs) => setF({ ...f, modulesActifs })}
              getLabel={getLabel}
              sansTableauDeBord={estTypeSpa(f.type)}
            />
          ) : (
            <p className="phrase">Choix des modules par établissement : disponible une fois la migration 20260927_etablissements_modules_actifs appliquée.</p>
          )}
          <div style={ps.pied}>
            {onSupprimer && <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={onSupprimer}>Supprimer</Btn>}
            <Btn onClick={onCancel}>Annuler</Btn>
            <Btn variant="primary" onClick={handleSave}>{etab?.id ? 'Enregistrer' : "Créer l'établissement"}</Btn>
          </div>
        </div>
      </div>
    </div></Portail>
  );
};

const Parametres = ({ user, etablissement }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const [etablissements, setEtablissements] = React.useState(demoData.etablissements || []);
  const [showForm, setShowForm] = React.useState(false);
  const [editEtab, setEditEtab] = React.useState(null);
  const [showConfirm, setShowConfirm] = React.useState(null);

  const canEdit = user.role === 'consultant';
  // Un nom de module vaut pour toutes les maisons de l'app : le consultant
  // seul le change (même garde que la policy module_labels_write).
  const canEditLabels = user?.role === 'consultant';
  const { getLabelForModule, updateLabel, resetLabel, labels: customLabels } = useModuleLabels();
  const [editingLabelKey, setEditingLabelKey] = React.useState(null);
  const [editingLabelValue, setEditingLabelValue] = React.useState('');
  const [labelSaving, setLabelSaving] = React.useState(false);

  // Écran de tâche : l'accueil (établissements et gros boutons) ou une tâche.
  const [etabModulesId, setEtabModulesId] = React.useState(null);
  const { ecran, setEcran, retourAccueil } = useEcranModule('parametres', {
    surRetour: () => { setEtabModulesId(null); setEditingLabelKey(null); },
  });
  // Échap sous une fenêtre de la caisse (voile fixe dans la page, sans
  // rôle de fenêtre) : la fenêtre reste, l'écran aussi.
  const rootRef = React.useRef(null);
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || ecran === ECRAN_ACCUEIL) return undefined;
    const garde = (e) => {
      if (e.key === 'Escape' && rootRef.current?.querySelector('[style*="position: fixed"]')) e.preventDefault();
    };
    document.addEventListener('keydown', garde, true);
    return () => document.removeEventListener('keydown', garde, true);
  }, [ecran, pageActive]);

  const startEditLabel = (item) => {
    setEditingLabelKey(item.id);
    setEditingLabelValue(getLabelForModule(item.id, item.label));
  };

  const saveLabelEdit = async () => {
    if (!editingLabelKey) return;
    setLabelSaving(true);
    const { error } = await updateLabel(editingLabelKey, editingLabelValue);
    setLabelSaving(false);
    if (error) { notifyLegacy(error, 'error'); return; }
    notifyLegacy('Label mis à jour.', 'success');
    setEditingLabelKey(null);
  };

  const resetLabelItem = async (key) => {
    const { error } = await resetLabel(key);
    if (error) { notifyLegacy(error, 'error'); return; }
    notifyLegacy('Label réinitialisé.', 'success');
    if (editingLabelKey === key) setEditingLabelKey(null);
  };

  // Charger depuis Supabase + realtime
  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    let unsub = null;

    const reload = async () => {
      try {
        const rows = await legacySB.db.listEtablissements();
        if (!mounted) return;
        const mapped = (rows || []).map(mapEtabFromRow);
        setEtablissements(mapped);
        demoData.etablissements = mapped;
      } catch (err) { console.error('[Parametres load]', err); }
    };

    reload();
    unsub = legacySB.realtime.subscribeReload('etablissements', reload);
    return () => { mounted = false; unsub && unsub(); };
  }, []);

  // Colonne modules_actifs présente en base (lue sur n'importe quelle ligne).
  const modulesReady = etablissements.some((e) => e.hasModulesColumn);

  const openAdd = () => { if (!canEdit) return; setEditEtab(null); setShowForm(true); };
  const openEdit = (e) => { if (!canEdit) return; setEditEtab(e); setShowForm(true); };

  const save = async (etab) => {
    if (!canEdit) {
      alertLegacy("Vous n'avez pas les droits pour modifier les établissements (rôle consultant requis).");
      return;
    }
    // Si nouvel établissement, générer un ID propre
    if (!etab.id) {
      etab.id = 'etab-' + Date.now();
    }
    const payload = payloadEtab(etab, modulesReady);
    if (legacySB) {
      try {
        const saved = await legacySB.db.upsertEtablissement(payload);
        if (!saved || !saved.id) {
          // Écriture refusée sans erreur (RLS) : le détail reste en console.
          console.error('[Parametres] upsertEtablissement sans ligne renvoyée', payload);
          notifyLegacy("Établissement non enregistré. Réessayez, puis vérifiez vos droits.", 'error');
          return;
        }
        // Force un reload local pour ne pas attendre le realtime
        try {
          const rows = await legacySB.db.listEtablissements();
          const mapped = (rows || []).map(mapEtabFromRow);
          setEtablissements(mapped);
          demoData.etablissements = mapped;
        } catch (e) { console.warn('[Parametres] reload fail', e); }
      } catch (err) {
        console.error('[Parametres save]', err);
        notifyLegacy('Enregistrement impossible. ' + messageErreur(err, 'paramètres'), 'error');
        return;
      }
    } else {
      setEtablissements(prev => prev.find(x=>x.id===etab.id) ? prev.map(x=>x.id===etab.id?etab:x) : [...prev, etab]);
    }
    setShowForm(false);
  };

  const confirmDelete = async (id) => {
    if (!canEdit) return;
    if (legacySB) {
      try {
        await legacySB.db.deleteEtablissement(id);
        // Cascade automatique : toutes les données liées (shifts, recettes, pertes, HACCP, etc.) sont supprimées via ON DELETE CASCADE
      } catch (err) { notifyLegacy('Suppression impossible. ' + messageErreur(err, 'paramètres'), 'error'); return; }
    } else {
      setEtablissements(prev => prev.filter(e=>e.id!==id));
    }
    setShowConfirm(null);
  };

  const handleReset = () => {
    if (typeof scResetAllData === 'function') scResetAllData();
  };

  // ── Modules d'un établissement en interrupteurs ──
  // Chaque interrupteur écrit tout de suite, par le même upsertEtablissement
  // et la même ligne que « Enregistrer » de la fenêtre pour ce seul
  // changement. Les écritures partent l'une après l'autre, chacune avec
  // l'état voulu le plus récent ; tant qu'une écriture attend, l'écran montre
  // l'état voulu, puis la ligne enregistrée. Échec : l'état d'avant revient de
  // lui-même (la liste n'est changée qu'au succès), sans relecture.
  const etablissementsRef = React.useRef(etablissements);
  etablissementsRef.current = etablissements;
  const enCoursRef = React.useRef({});
  const fileModulesRef = React.useRef(Promise.resolve());
  const [, rafraichir] = React.useReducer((n) => n + 1, 0);
  const modulesDe = (etab) => (enCoursRef.current[etab.id] ? enCoursRef.current[etab.id].valeur : etab.modulesActifs);

  function basculerModule(etab, key) {
    if (!canEdit || !legacySB) return;
    const avant = modulesDe(etab);
    const selected = Array.isArray(avant) ? avant : defaultEtabModuleKeys;
    const valeur = normaliserModules(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
    enCoursRef.current[etab.id] = { valeur, n: (enCoursRef.current[etab.id]?.n || 0) + 1 };
    rafraichir();
    fileModulesRef.current = fileModulesRef.current.then(async () => {
      const courant = etablissementsRef.current.find((e) => e.id === etab.id) || etab;
      const voulu = enCoursRef.current[etab.id]?.valeur ?? null;
      try {
        const saved = await legacySB.db.upsertEtablissement(payloadEtab({ ...courant, modulesActifs: voulu }, modulesReady));
        if (!saved || !saved.id) throw new Error("L'établissement n'a pas été enregistré.");
        setEtablissements((prev) => {
          const suite = prev.map((e) => (e.id === saved.id ? mapEtabFromRow(saved) : e));
          demoData.etablissements = suite;
          return suite;
        });
      } catch (err) {
        console.error('[Parametres modules]', err);
        notifyLegacy(`Modules non enregistrés. ${messageErreur(err, 'paramètres')}`, 'error');
      } finally {
        const attente = enCoursRef.current[etab.id];
        if (attente) { attente.n -= 1; if (!attente.n) delete enCoursRef.current[etab.id]; }
        rafraichir();
      }
    });
  }

  const nbNomsPerso = NAV_ITEMS.filter((item) => customLabels[item.id]).length;

  // Un seul établissement : pas de choix à faire.
  const etabModules = etablissements.find((e) => e.id === etabModulesId) || (etablissements.length === 1 ? etablissements[0] : null);
  const nbModules = (valeur) => {
    if (!Array.isArray(valeur)) return 'Tous les modules standard';
    const n = ALL_MODULE_KEYS.filter((key) => valeur.includes(key)).length;
    return <><span>{n}</span> <span>{n > 1 ? 'modules activés' : 'module activé'}</span></>;
  };
  let ecranModules = null;
  if (ecran === 'modules') {
    if (!modulesReady) {
      ecranModules = (
        <p className="phrase">Choix des modules par établissement : disponible une fois la migration 20260927_etablissements_modules_actifs appliquée.</p>
      );
    } else if (!etabModules) {
      ecranModules = (
        <AccueilModule tuiles={etablissements.map((e) => ({
          id: e.id, libelle: e.nom, brut: true, Icone: Building2, etat: nbModules(modulesDe(e)), onClick: () => setEtabModulesId(e.id),
        }))} />
      );
    } else {
      const valeur = modulesDe(etabModules);
      const selected = Array.isArray(valeur) ? valeur : defaultEtabModuleKeys;
      const ligne = (item, nom, detail) => (
        <Rangee
          key={item.id}
          titre={nom}
          detail={detail || (optInModuleKeys.includes(item.permKey) ? 'à activer' : null)}
          geste={<Interrupteur checked={selected.includes(item.permKey)} disabled={!canEdit} label={nom} onChange={() => basculerModule(etabModules, item.permKey)} />}
        />
      );
      const ouverts = (items) => items.filter((item) => selected.includes(item.permKey)).length;
      ecranModules = (
        <>
          <p className="phrase">
            L&apos;équipe voit les modules ouverts, selon les droits de son rôle.
            {estTypeSpa(etabModules.type) ? ' Vos outils consultant restent toujours affichés.' : ' Le tableau de bord et vos outils consultant restent toujours affichés.'}
          </p>
          <div className="pm-groupes">
            {MODULE_GROUPS.map((group) => {
              const items = etabToggleableModules.filter((item) => item.categorie === group.id);
              return (
                <GroupeListe key={group.id} titre={<Compte titre={group.label} n={ouverts(items)} />}>
                  {items.map((item) => ligne(item, getLabelForModule(item.id, item.label)))}
                </GroupeListe>
              );
            })}
            <GroupeListe titre={<Compte titre="Fonctions" n={ouverts(fonctionsActivables)} />}>
              {fonctionsActivables.map((item) => ligne(item, item.label, item.detail))}
            </GroupeListe>
          </div>
        </>
      );
    }
  }

  return (
    <div className="pm-page" ref={rootRef}>
      <div className="pile">
      {ecran === ECRAN_ACCUEIL && (
        <>
          <GroupeListe
            className="pm-premier"
            titre={<Compte titre="Établissements" n={etablissements.length} />}
            outils={canEdit ? <Btn variant="primary" onClick={openAdd}>Ajouter un établissement</Btn> : null}
          >
            {etablissements.length === 0 && <p>Aucun établissement pour le moment.</p>}
            {(etablissements || []).map(etab => (
              <Rangee
                key={etab.id}
                className="pm-etab"
                brut
                avant={<span aria-hidden="true" data-couleur-maison="" className="pm-couleur" style={{ background: etab.couleur || 'var(--accent)' }} />}
                titre={etab.nom}
                detail={(
                  <>
                    <span>{etab.type}</span>, {etab.adresse ? <span data-no-translate>{etab.adresse}</span> : <span>adresse non renseignée</span>}
                    {(etab.tel || etab.email) && <span className="pm-contact" data-no-translate>{[etab.tel, etab.email].filter(Boolean).join(', ')}</span>}
                    {etab.actif === false && <Etat>Inactif</Etat>}
                  </>
                )}
                onClick={canEdit ? () => openEdit(etab) : null}
                geste={canEdit && modulesReady ? <Btn onClick={() => { setEtabModulesId(etab.id); setEcran('modules'); }}><span>{nbModules(modulesDe(etab))}</span></Btn> : null}
              />
            ))}
          </GroupeListe>
          <GroupeListe titre="Pour tous les établissements">
            {canEditLabels && (
              <Rangee
                avant={<PencilLine size={22} strokeWidth={1.6} aria-hidden="true" />}
                titre="Noms des modules"
                detail={nbNomsPerso ? <><span data-no-translate>{nbNomsPerso}</span> <span>{nbNomsPerso > 1 ? 'personnalisés' : 'personnalisé'}</span></> : 'Renommer un module dans le menu.'}
                onClick={() => setEcran('noms')}
              />
            )}
            <Rangee
              avant={<RotateCcw size={22} strokeWidth={1.6} aria-hidden="true" />}
              titre="Remettre à zéro"
              detail="Revenir aux données de démonstration."
              onClick={() => setEcran('donnees')}
            />
          </GroupeListe>
          {/* Lecture seule, comme avant : les identifiants se changent ailleurs. */}
          <Precisions titre="Mon compte consultant">
            <p><span data-no-translate>{user.prenom} {user.nom}</span>, <span>{demoData.roles[user.role]?.label}</span>{user.poste && <>, <span>{user.poste}</span></>}</p>
            <p data-no-translate>{user.email}</p>
            <p>Identifiants gérés par Samper Consulting.</p>
          </Precisions>
        </>
      )}

      {ecran === 'modules' && (
        <EcranTache
          titre="Modules de l'établissement"
          etat={etabModules ? <span data-no-translate>{etabModules.nom}</span> : 'Choisissez un établissement'}
          onRetour={retourAccueil}
          actions={etabModules && etablissements.length > 1 ? (
            <Btn onClick={() => setEtabModulesId(null)}>Un autre établissement</Btn>
          ) : null}
        >
          {ecranModules}
        </EcranTache>
      )}

      {/* Personnalisation des modules */}
      {ecran === 'noms' && canEditLabels && (
        <EcranTache titre="Noms des modules" onRetour={retourAccueil}>
          <p className="phrase">Le nouveau nom s'affiche dans le menu de tous les établissements.</p>
          <GroupeListe titre={<Compte titre="Modules" n={NAV_ITEMS.length} />}>
            {NAV_ITEMS.map((item) => {
              const customLabel = customLabels[item.id];
              if (editingLabelKey === item.id) {
                return (
                  <form key={item.id} className="rangee" style={{ flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); saveLabelEdit(); }}>
                    <input
                      type="text"
                      value={editingLabelValue}
                      onChange={(e) => setEditingLabelValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Escape') setEditingLabelKey(null); }}
                      autoFocus
                      aria-label={`Nouveau nom de ${item.label}`}
                      style={{ ...st.champ, flex: '1 1 200px', width: 'auto', maxWidth: 320 }}
                    />
                    <span className="rangee-gestes" style={{ marginLeft: 'auto' }}>
                      <Btn onClick={() => setEditingLabelKey(null)}>Annuler</Btn>
                      <Btn type="submit" variant="success" disabled={labelSaving}>{labelSaving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
                    </span>
                  </form>
                );
              }
              return (
                <Rangee
                  key={item.id}
                  titre={customLabel || item.label}
                  detail={customLabel ? <><span>À l'origine :</span> <span>{item.label}</span></> : null}
                  geste={(
                    <span className="rangee-gestes">
                      {customLabel && <Btn onClick={() => resetLabelItem(item.id)}>Rétablir</Btn>}
                      <Btn onClick={() => startEditLabel(item)}>Renommer</Btn>
                    </span>
                  )}
                />
              );
            })}
          </GroupeListe>
        </EcranTache>
      )}

      {/* Maintenance */}
      {ecran === 'donnees' && (
        <EcranTache titre="Remettre à zéro" onRetour={retourAccueil}>
          <section className="bandeau" style={{ marginTop: 18 }}>
            <p className="phrase" style={{ paddingTop: 0 }}>
              Toutes les données sont remplacées par celles de la démonstration, logo compris.
            </p>
            <p style={{ ...encadreStyle('erreur'), margin: '6px 0 14px' }}>
              <strong>Action irréversible.</strong> Toutes les données saisies seront effacées. Exportez vos documents importants avant de continuer.
            </p>
            <Btn variant="danger" style={{ marginLeft: -8 }} onClick={handleReset}>Réinitialiser toutes les données</Btn>
          </section>
        </EcranTache>
      )}
      </div>

      {showForm && <EtabForm etab={editEtab} onSave={save} onCancel={()=>setShowForm(false)} onSupprimer={editEtab?.id && canEdit ? () => { setShowForm(false); setShowConfirm(editEtab.id); } : null} modulesReady={modulesReady} getLabel={getLabelForModule}/>}

      {showConfirm && (
        <Portail><div className="modal-sheet-overlay" style={ps.overlay} onClick={()=>setShowConfirm(null)}>
          <div className="modal-sheet" style={{ ...ps.modal, width: 440 }} onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-labelledby="etab-suppression-titre">
            <div style={fen.enteteColle}>
              <div id="etab-suppression-titre" style={fen.titre}><span>Supprimer</span> <span data-no-translate>{etablissements.find(e => e.id === showConfirm)?.nom}</span> <span>?</span></div>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={() => setShowConfirm(null)}>×</button>
            </div>
            <div style={fen.corpsSuivi}>
              <p style={{ ...fen.texte, margin: '0 0 20px' }}>Action irréversible. Planning, recettes, inventaires, pertes et relevés HACCP seront supprimés aussi.</p>
              <div style={ps.pied}>
                <Btn onClick={() => setShowConfirm(null)}>Annuler</Btn>
                <Btn variant="danger" onClick={() => confirmDelete(showConfirm)}>Supprimer l'établissement</Btn>
              </div>
            </div>
          </div>
        </div></Portail>
      )}
    </div>
  );
};
const ps = {
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:12 },
  modal: { ...fen.cadreDefilant, width: 640 },
  pied: { display:'flex', flexWrap:'wrap', alignItems:'center', justifyContent:'flex-end', gap:'6px 18px', marginTop:4 },
};

export default Parametres;
