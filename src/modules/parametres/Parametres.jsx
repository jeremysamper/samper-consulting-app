import React from 'react';
import { ArrowLeft, HardDrive, PencilLine, Plus } from 'lucide-react';
import { getDemoData } from '../../data/demoData.js';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import {
  navItems as NAV_ITEMS, defaultEtabModuleKeys, etabToggleableModules, optInModuleKeys,
  TYPES_ETABLISSEMENT, estTypeSpa, estTypeHotel, modulesParDefautDuType, fonctionsActivables,
} from '../../modules/moduleConfig.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useModuleLabels } from '../../hooks/useModuleLabels.js';
import { fen, st } from '../../components/ui/Fenetres.jsx';
import PhoneLink from '../../components/PhoneLink.jsx';
import Portail from '../../components/ui/Portail.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { Btn, Compte, Etat, GroupeListe, Precisions, Rangee, encadreStyle } from '../../components/ui/index.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { useEcranModule, ECRAN_ACCUEIL } from '../../components/parcours/useEcranModule.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import CompteEtablissement from '../comptes/CompteEtablissement.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import { GROUPES_MODULES, modulesAllumes, nombreModules, nombrePersonnes, trierEtablissements } from './rangementEtablissements.js';
import '../roles/roles.css';
import './parametres.css';

// ─────────────────────────────────────────────────────
// ÉTABLISSEMENT (Réglages > Comptes) : le compte de chaque établissement.
//
// Une case par établissement, avec son interrupteur, comme une personne dans
// Utilisateurs (demande de Jérémy, 26.12.2026). Une case touchée ouvre la fiche,
// seule à l'écran : ses informations, son identifiant de connexion, les comptes
// affichés, les appareils connectés et ses modules, rangés par pôle. Mêmes
// classes que Utilisateurs (roles.css).
//
// Désactiver un établissement (colonne `actif`) : la base ferme ses cartes en
// ligne, ses QR codes et la connexion d'un nouvel appareil ; l'application ne
// l'ouvre plus à son équipe (utils/etablissementsOuverts.js). Il n'y a pas de
// suppression : la base la refuse, les tickets de caisse se gardent.
//
// Consultant : tous les établissements, tout se modifie. Patron : les siens ;
// il gère l'identifiant et les appareils, le reste se lit (la base réserve
// l'écriture de la table etablissements au consultant).
// Les noms des modules et la copie de l'appareil, communs à tous, ont leur écran.
// ─────────────────────────────────────────────────────

// Exactement les modules standard = null : les modules ajoutés plus tard à
// l'app apparaîtront d'office pour cet établissement, comme avant le réglage.
// Les fonctions à activer (lot RH-R1) sont gardées avec les modules.
const CLES_GARDEES = [...etabToggleableModules.map((item) => item.permKey), ...fonctionsActivables.map((f) => f.permKey)];
const normaliserModules = (keys) => {
  const next = CLES_GARDEES.filter((key) => keys.includes(key));
  const standard = next.length === defaultEtabModuleKeys.length
    && defaultEtabModuleKeys.every((key) => next.includes(key));
  return standard ? null : next;
};

// Ligne envoyée à upsertEtablissement : la même pour « Enregistrer » de la
// fenêtre et pour un interrupteur. modulesReady : sans la colonne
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
  logo_url: r.logo_url, // lu par les PDF de facture dans DEMO_DATA.etablissements
  modulesActifs: Array.isArray(r.modules_actifs) ? r.modules_actifs : null,
  hasModulesColumn: Object.prototype.hasOwnProperty.call(r, 'modules_actifs'),
});

// Le choix des modules à la création ; ensuite, ils se règlent dans la fiche.
const EtabModulesPicker = ({ value, onChange, getLabel, sansTableauDeBord = false }) => {
  // null = tous les modules standard : tout coché sauf les modules « à
  // activer » (spa), qui ne s'affichent que cochés explicitement.
  const selected = modulesAllumes(value);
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
        Chacun voit les modules cochés, selon ses droits.
        {sansTableauDeBord ? ' Vos outils de consultant restent visibles.' : ' Le tableau de bord et vos outils de consultant restent visibles.'}
      </p>
      {GROUPES_MODULES.map((groupe) => (
        <div key={groupe.id} style={{ marginBottom: 14 }}>
          <h4 className="pm-sous-titre">{groupe.label}</h4>
          <div className="cases">
            {groupe.modules.map((item) => caseModule(item, groupe.id !== 'fonctions' && getLabel ? getLabel(item.id, item.label) : item.label))}
          </div>
        </div>
      ))}
    </div>
  );
};

const EtabForm = ({ etab, onSave, onCancel, modulesReady, getLabel }) => {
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

  const modulesChanges = Boolean(etab?.id) && JSON.stringify(f.modulesActifs ?? null) !== JSON.stringify(etab.modulesActifs ?? null);

  const handleSave = () => {
    if (!f.nom.trim()) { alertLegacy('Indiquez le nom pour continuer.'); return; }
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
          {!etab?.id && estTypeSpa(f.type) && (
            <p style={{ ...encadreStyle('info'), margin: 0 }}>
              Utilisez « Spa & clients » et « Planning & Pointage ». À l’ouverture, vous arrivez dans le spa.
            </p>
          )}
          {!etab?.id && modulesReady && (
            <EtabModulesPicker
              value={f.modulesActifs ?? null}
              onChange={(modulesActifs) => setF({ ...f, modulesActifs })}
              getLabel={getLabel}
              sansTableauDeBord={estTypeSpa(f.type)}
            />
          )}
          {modulesChanges && (
            <p style={{ ...encadreStyle('info'), margin: 0 }}>Ce type change les modules ouverts. Vérifiez-les ensuite dans la fiche de l’établissement.</p>
          )}
          <div style={ps.pied}>
            <Btn onClick={onCancel}>Annuler</Btn>
            <Btn variant="primary" onClick={handleSave}>{etab?.id ? 'Enregistrer' : "Créer l'établissement"}</Btn>
          </div>
        </div>
      </div>
    </div></Portail>
  );
};

const Parametres = ({ user }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const [etablissements, setEtablissements] = React.useState(demoData.etablissements || []);
  const [showForm, setShowForm] = React.useState(false);
  const [editEtab, setEditEtab] = React.useState(null);

  const canEdit = user.role === 'consultant';
  const [choisiId, setChoisiId] = React.useState(null);
  const [recherche, setRecherche] = React.useState('');
  // Un nom de module vaut pour toutes les maisons de l'app : le consultant
  // seul le change (même garde que la policy module_labels_write).
  const canEditLabels = user?.role === 'consultant';
  const { getLabelForModule, updateLabel, resetLabel, labels: customLabels } = useModuleLabels();
  const [editingLabelKey, setEditingLabelKey] = React.useState(null);
  const [editingLabelValue, setEditingLabelValue] = React.useState('');
  const [labelSaving, setLabelSaving] = React.useState(false);

  // L'accueil (les cases, ou une fiche), ou un écran commun à tous.
  const { ecran, setEcran, retourAccueil } = useEcranModule('parametres', {
    surRetour: () => setEditingLabelKey(null),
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
  const openEdit = (e) => { if (!canEdit) return; setEditEtab(voulu(e)); setShowForm(true); };

  const save = async (etab) => {
    if (!canEdit) {
      alertLegacy("Pour modifier les établissements, contactez votre consultant.");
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
          notifyLegacy("Nous n’avons pas pu enregistrer l’établissement. Réessayez, puis vérifiez vos droits.", 'error');
          return;
        }
        setChoisiId(saved.id);
        // Force un reload local pour ne pas attendre le realtime
        try {
          const rows = await legacySB.db.listEtablissements();
          const mapped = (rows || []).map(mapEtabFromRow);
          setEtablissements(mapped);
          demoData.etablissements = mapped;
        } catch (e) { console.warn('[Parametres] reload fail', e); }
      } catch (err) {
        console.error('[Parametres save]', err);
        notifyLegacy(`Vos modifications n’ont pas été enregistrées. ${messageErreur(err, 'paramètres')}`, 'error');
        return;
      }
    } else {
      setEtablissements(prev => prev.find(x=>x.id===etab.id) ? prev.map(x=>x.id===etab.id?etab:x) : [...prev, etab]);
    }
    setShowForm(false);
  };

  const handleReset = () => {
    if (typeof scResetAllData === 'function') scResetAllData();
  };

  // ── Les interrupteurs : l'établissement et ses modules ──
  // Chaque interrupteur écrit tout de suite, par le même upsertEtablissement
  // et la même ligne que « Enregistrer » de la fenêtre pour ce seul
  // changement. Les écritures partent l'une après l'autre, chacune avec
  // l'état voulu le plus récent ; tant qu'une écriture attend, l'écran montre
  // l'état voulu, puis la ligne enregistrée. Échec : l'état d'avant revient de
  // lui-même (la liste n'est changée qu'au succès), sans relecture.
  const etablissementsRef = React.useRef(etablissements);
  etablissementsRef.current = etablissements;
  const enCoursRef = React.useRef({});
  const fileRef = React.useRef(Promise.resolve());
  const [, rafraichir] = React.useReducer((n) => n + 1, 0);
  const voulu = (etab) => ({ ...etab, ...enCoursRef.current[etab.id]?.valeurs });

  // Rend la promesse de l'écriture : vrai une fois la ligne enregistrée.
  function ecrire(etab, changement, echec) {
    const avant = enCoursRef.current[etab.id];
    enCoursRef.current[etab.id] = { valeurs: { ...avant?.valeurs, ...changement }, n: (avant?.n || 0) + 1 };
    rafraichir();
    const suite = fileRef.current.then(async () => {
      const courant = etablissementsRef.current.find((e) => e.id === etab.id) || etab;
      try {
        const saved = await legacySB.db.upsertEtablissement(payloadEtab(voulu(courant), modulesReady));
        if (!saved || !saved.id) throw new Error("L’établissement n’a pas été enregistré.");
        setEtablissements((prev) => {
          const lignes = prev.map((e) => (e.id === saved.id ? mapEtabFromRow(saved) : e));
          demoData.etablissements = lignes;
          return lignes;
        });
        return true;
      } catch (err) {
        notifyLegacy(`${echec} ${messageErreur(err, 'paramètres')}`, 'error');
        return false;
      } finally {
        const attente = enCoursRef.current[etab.id];
        if (attente) { attente.n -= 1; if (!attente.n) delete enCoursRef.current[etab.id]; }
        rafraichir();
      }
    });
    fileRef.current = suite;
    return suite;
  }

  function basculerModule(etab, key) {
    if (!canEdit || !legacySB) return;
    const allumes = modulesAllumes(voulu(etab).modulesActifs);
    ecrire(
      etab,
      { modulesActifs: normaliserModules(allumes.includes(key) ? allumes.filter((k) => k !== key) : [...allumes, key]) },
      'Nous n’avons pas pu enregistrer les modules.',
    );
  }

  // Activer se fait d'un geste. Désactiver demande confirmation : l'équipe perd
  // l'établissement, parfois en plein service.
  async function basculerEtablissement(etab) {
    if (!canEdit || !legacySB) return;
    const actif = voulu(etab).actif === false;
    if (!actif && !confirmLegacy(
      `Voulez-vous désactiver « ${etab.nom} » ? L’équipe ne pourra plus l’ouvrir. Ses cartes en ligne et ses QR codes seront fermés. Ses données restent enregistrées.`
    )) return;
    if (await ecrire(etab, { actif }, 'Nous n’avons pas pu modifier l’établissement.')) {
      notifyLegacy(actif ? 'L’établissement est activé.' : 'L’établissement est désactivé.', 'success');
    }
  }

  const nbNomsPerso = NAV_ITEMS.filter((item) => customLabels[item.id]).length;

  // ── Les cases et la fiche ──
  const miens = trierEtablissements((canEdit ? etablissements : etablissements.filter((e) => (user.etablissementIds || []).includes(e.id))).map(voulu));
  const correspond = makeSearchMatcher(recherche);
  const cases = miens.filter((e) => correspond(`${e.nom || ''} ${e.type || ''} ${e.adresse || ''}`));
  // Un patron d'un seul établissement : sa fiche, sans case à toucher.
  const seul = !canEdit && miens.length === 1;
  const affiche = miens.find((e) => e.id === choisiId) || (seul ? miens[0] : null);
  const enFiche = !seul && Boolean(affiche);

  const placeListe = React.useRef(0);
  const ouvrirFiche = (e) => {
    placeListe.current = rootRef.current?.closest('main')?.scrollTop || 0;
    setChoisiId(e.id);
  };
  const revenirListe = () => setChoisiId(null);
  useBackLayer(pageActive && ecran === ECRAN_ACCUEIL && enFiche, revenirListe, 'parametres-fiche');
  // La fiche s'ouvre en haut ; au retour, les cases se retrouvent là où elles
  // étaient, et le clavier sur la case quittée (même règle que Utilisateurs).
  const ficheId = enFiche ? affiche.id : null;
  const ficheAvant = React.useRef(null);
  React.useLayoutEffect(() => {
    if (ficheAvant.current === ficheId) return;
    const page = rootRef.current;
    const defile = page?.closest('main');
    page?.querySelector(ficheId ? '.roles-tete-nom' : `[data-etablissement="${ficheAvant.current}"]`)?.focus({ preventScroll: true });
    if (defile) defile.scrollTop = ficheId ? 0 : placeListe.current;
    ficheAvant.current = ficheId;
  }, [ficheId]);

  const interrupteurEtablissement = (e) => (
    <Interrupteur checked={e.actif !== false} label="Établissement actif" onChange={() => basculerEtablissement(e)} />
  );
  const equipeDe = (e) => {
    const n = nombrePersonnes(e.id, demoData.utilisateurs);
    return n ? <><span data-no-translate>{n}</span> <span>{n > 1 ? 'personnes' : 'personne'}</span></> : <span>Aucune personne</span>;
  };

  const caseDe = (e) => {
    const n = nombreModules(e.modulesActifs);
    return (
      <div key={e.id} className="roles-tuile" role="group" aria-labelledby={`etab-nom-${e.id}`} data-inactif={e.actif === false ? '' : undefined}>
        <button type="button" className="roles-tuile-ouvrir" data-etablissement={e.id} onClick={() => ouvrirFiche(e)}>
          <span className="roles-tuile-nom" id={`etab-nom-${e.id}`} data-no-translate>{e.nom}</span>
          <span>{e.type}</span>
          <span className="roles-tuile-detail">{equipeDe(e)}</span>
          <span className="roles-tuile-detail">
            {e.actif === false ? <Etat>Établissement inactif</Etat>
              : <><span data-no-translate>{n}</span> <span>{n > 1 ? 'modules ouverts' : 'module ouvert'}</span></>}
          </span>
        </button>
        {canEdit && interrupteurEtablissement(e)}
      </div>
    );
  };

  const nomModule = (g, m) => (g.id === 'fonctions' ? m.label : getLabelForModule(m.id, m.label));
  const ficheModules = (etab) => {
    const allumes = modulesAllumes(etab.modulesActifs);
    const ouverts = (g) => g.modules.filter((m) => allumes.includes(m.permKey));
    if (!canEdit) {
      return (
        <section className="groupe" aria-label="Modules">
          <div className="groupe-tete"><h2 className="groupe-titre">Modules</h2></div>
          <div className="bandeau">
            <dl className="donnees">
              {GROUPES_MODULES.filter((g) => ouverts(g).length).map((g) => (
                <React.Fragment key={g.id}>
                  <dt>{g.label}</dt>
                  <dd>{ouverts(g).map((m, i) => <React.Fragment key={m.id}>{i > 0 && ', '}<span>{nomModule(g, m)}</span></React.Fragment>)}</dd>
                </React.Fragment>
              ))}
            </dl>
            <p className="phrase" style={{ paddingBottom: 0 }}>Votre consultant active ou désactive les modules.</p>
          </div>
        </section>
      );
    }
    if (!modulesReady) {
      return <p className="phrase">Pour choisir les modules par établissement, demandez la mise à jour 20260927_etablissements_modules_actifs.</p>;
    }
    return (
      <>
        <div className="roles-depart">
          <p className="phrase">Allumez un module pour le mettre dans le menu de l’équipe. Chacun le voit ensuite selon ses droits.</p>
        </div>
        {GROUPES_MODULES.map((g) => (
          <GroupeListe key={g.id} titre={<Compte titre={g.label} n={ouverts(g).length} />}>
            {g.modules.map((m) => {
              const nom = nomModule(g, m);
              return (
                <div key={m.permKey} className="roles-module ligne-libre">
                  <span className="rangee-corps">
                    <span className="rangee-titre">{nom}</span>
                    {g.id === 'fonctions' && m.detail && <span className="rangee-detail">{m.detail}</span>}
                  </span>
                  <Interrupteur checked={allumes.includes(m.permKey)} label={nom} onChange={() => basculerModule(etab, m.permKey)} />
                </div>
              );
            })}
          </GroupeListe>
        ))}
        <Precisions titre="Modules et désactivation">
          <p>Un module éteint quitte le menu de toute l’équipe. Ses données restent enregistrées.</p>
          <p>Un établissement inactif ne s’ouvre plus pour son équipe. Vous le voyez toujours, et vous pouvez le réactiver.</p>
          <p>Ses cartes en ligne, ses QR codes et la connexion de nouveaux appareils sont fermés.</p>
          <p>La réservation en ligne et la borne de pointage restent ouvertes. Vous pouvez les arrêter dans leurs réglages.</p>
        </Precisions>
      </>
    );
  };

  const information = (valeur) => (valeur ? <span data-no-translate>{valeur}</span> : <span>non renseigné</span>);
  const fiche = affiche && (
    <div className="roles-seule" key={affiche.id}>
      <div className="roles-tete">
        <h2 className="roles-tete-nom" tabIndex={-1} data-no-translate>{affiche.nom}</h2>
        {canEdit ? (
          <div className="roles-actif" role="group" aria-label="Établissement">
            <span>{affiche.actif === false ? 'Établissement inactif' : 'Établissement actif'}</span>
            {interrupteurEtablissement(affiche)}
          </div>
        ) : affiche.actif === false && <Etat>Établissement inactif</Etat>}
      </div>
      <section className="groupe" aria-label="Informations">
        <div className="groupe-tete">
          <h2 className="groupe-titre">Informations</h2>
          {canEdit && <Btn onClick={() => openEdit(affiche)}>Modifier les informations</Btn>}
        </div>
        <div className="bandeau">
          <dl className="donnees">
            <dt>Type</dt><dd>{affiche.type || <span>non renseigné</span>}</dd>
            <dt>Équipe</dt><dd>{equipeDe(affiche)}</dd>
            <dt>Adresse</dt><dd>{information(affiche.adresse)}</dd>
            <dt>Téléphone</dt><dd>{affiche.tel ? <PhoneLink tel={affiche.tel} /> : information(null)}</dd>
            <dt>E-mail</dt><dd>{information(affiche.email)}</dd>
            {canEdit && affiche.notes && <><dt>Notes internes</dt><dd>{information(affiche.notes)}</dd></>}
          </dl>
        </div>
      </section>
      <CompteEtablissement user={user} etab={affiche} />
      {ficheModules(affiche)}
    </div>
  );

  return (
    <div className="roles-page pm-page" ref={rootRef}>
      <div className="pile">
      {ecran === ECRAN_ACCUEIL && (
        <>
          {enFiche && (
            <Btn style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={revenirListe}>
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>Tous les établissements</span>
            </Btn>
          )}
          {fiche || (
            <>
              {canEdit && (
                <div className="pile-tete no-print tete-courte">
                  <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher un établissement" />
                  <Btn variant="primary" onClick={openAdd}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter un établissement</span></Btn>
                </div>
              )}
              {cases.length === 0 && <p className="phrase">{recherche ? 'Nous n’avons trouvé aucun établissement.' : 'Vous n’avez aucun établissement pour le moment.'}</p>}
              {cases.length > 0 && (
                <section className="roles-groupe" aria-label="Établissements">
                  <h2 className="groupe-titre"><Compte titre="Établissements" n={cases.length} /></h2>
                  <div className="roles-tuiles">{cases.map(caseDe)}</div>
                </section>
              )}
              {canEditLabels && !recherche && (
                <GroupeListe titre="Pour tous les établissements">
                  <Rangee
                    titre="Noms des modules"
                    detail={nbNomsPerso > 0 ? <><span data-no-translate>{nbNomsPerso}</span> <span>{nbNomsPerso > 1 ? 'personnalisés' : 'personnalisé'}</span></> : null}
                    avant={<PencilLine className="pm-signe" size={20} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => setEcran('noms')}
                  />
                  <Rangee
                    titre="Copie de cet appareil"
                    avant={<HardDrive className="pm-signe" size={20} strokeWidth={1.6} aria-hidden="true" />}
                    onClick={() => setEcran('donnees')}
                  />
                </GroupeListe>
              )}
            </>
          )}
        </>
      )}

      {/* Personnalisation des modules */}
      {ecran === 'noms' && canEditLabels && (
        <EcranTache titre="Noms des modules" onRetour={retourAccueil}>
          <p className="phrase">Toute l’équipe verra le nouveau nom dans le menu de chaque établissement.</p>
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

      {/* Ce bouton n'a jamais effacé que les copies gardées par le navigateur : la
          base n'est pas touchée (scResetAllData, src/data/legacyData.js). */}
      {ecran === 'donnees' && (
        <EcranTache titre="Copie de cet appareil" onRetour={retourAccueil}>
          <section className="bandeau" style={{ marginTop: 18 }}>
            <p className="phrase" style={{ paddingTop: 0 }}>
              Jouanet garde une copie de quelques données sur cet appareil. Videz-la si un écran affiche d’anciennes informations. Vos données enregistrées ne changent pas.
            </p>
            <Btn style={{ marginLeft: -8 }} onClick={handleReset}>Vider la copie</Btn>
          </section>
        </EcranTache>
      )}
      </div>

      {showForm && <EtabForm etab={editEtab} onSave={save} onCancel={()=>setShowForm(false)} modulesReady={modulesReady} getLabel={getLabelForModule}/>}
    </div>
  );
};
const ps = {
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:12 },
  modal: { ...fen.cadreDefilant, width: 640 },
  pied: { display:'flex', flexWrap:'wrap', alignItems:'center', justifyContent:'flex-end', gap:'6px 18px', marginTop:4 },
};

export default Parametres;
