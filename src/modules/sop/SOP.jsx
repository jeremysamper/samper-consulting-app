import React from 'react';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { dbService } from '../../services/dbService.js';
import { useSelection } from '../../hooks/useSelection.js';
import { SelectionToolbar } from '../../components/ui/SelectionToolbar.jsx';
import { canManageModule, getPermissionsForRole } from '../../data/demoData.js';
import { isPageActiveForEtab, peutOuvrirPage } from '../moduleConfig.js';
import { navigateToPage } from '../../services/navigationService.js';
import { Anneau, Btn, GroupeListe } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import PhotoUploader from '../consultant-tools/PhotoUploader.jsx';
import { normalizeSearch } from '../../utils/searchText.js';
import { ArrowLeft, Check, ChevronDown, ChevronRight, FilePlus2, History, Library, MoreHorizontal, Play, Plus, Trash2, X } from 'lucide-react';
import { BoutonActions, Fenetre } from '../../components/ui/Fenetres.jsx';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { useEcranModule } from '../../components/parcours/useEcranModule.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useDemandeOuverture } from '../../hooks/useDemandeOuverture.js';
import { UI_STORAGE_KEYS } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import './sop.css';

// ═══════════════════════════════════════════════════════════════
// SAMPER CONSULTING - MODULE SOP & CHECKLISTS
// ═══════════════════════════════════════════════════════════════

const SOP_CATEGORIES = ['Service', 'Ouverture / Fermeture', 'Hygiène', 'Stock', 'HACCP', 'Sécurité', 'Autre'];
const SOP_FREQUENCES = [
  { id: 'quotidienne',   label: 'Quotidienne' },
  { id: 'hebdomadaire',  label: 'Hebdomadaire' },
  { id: 'mensuelle',     label: 'Mensuelle' },
  { id: 'ponctuelle',    label: 'Ponctuelle' },
];

const FREQ_MAP = Object.fromEntries(SOP_FREQUENCES.map(f => [f.id, f]));

// Le mot-clé d'une SOP à connaître en premier (liste « Nouveau cuisinier »).
const TAG_ESSENTIELLE = 'essentielle';

// ─── Composant racine ───
// Le module s'ouvre sur la liste des procédures, comme avant : lancer une
// checklist reste à deux gestes depuis l'accueil de l'app. Les autres tâches
// sont de gros boutons posés au-dessus de la liste (Historique pour tous ;
// Nouvelle procédure et Modèles pour qui gère, mêmes droits qu'avant).
// Historique est un écran de tâche (Retour, geste retour et Échap ramènent
// à la liste) ; la checklist et l'éditeur se referment aussi par le retour.
const SOP = ({ user, etablissement }) => {
  // Renvoi vers le module Inventaire (procédure d'inventaire) : seulement si
  // le module est activé pour l'établissement et ouvert à la personne.
  const versInventaire = isPageActiveForEtab(etablissement, 'inventaire') && peutOuvrirPage('inventaire', user, getPermissionsForRole(user?.role));
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const canManage = canManageModule(user.role, 'sop');

  const [sops, setSops] = React.useState([]);
  const [sopTemplates, setSopTemplates] = React.useState([]);
  const [executions, setExecutions] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const { ecran, setEcran, retourAccueil } = useEcranModule('sop');
  const [selectedSop, setSelectedSop] = React.useState(null);  // pour éditer
  const [runningExec, setRunningExec] = React.useState(null);  // pour exécuter
  const [showTemplates, setShowTemplates] = React.useState(false);
  // Plan 15, lot 5 : « Lancer » ou « Reprendre » depuis « À faire maintenant »
  // (ouvrirSop) : la demande attend la fin du chargement.
  const demandeRef = React.useRef(null);
  const [tourDemande, setTourDemande] = React.useState(0);
  useDemandeOuverture(UI_STORAGE_KEYS.sopOuvrir, 'sc:sop-ouvrir', (d) => {
    demandeRef.current = d;
    setTourDemande((n) => n + 1);
  });

  // Chargement initial + realtime
  React.useEffect(() => {
    if (!legacySB) { setLoading(false); return; }
    let mounted = true;

    const refresh = async () => {
      try {
        const [sopsList, execList, tplList] = await Promise.all([
          legacySB.db.listSops(etabId),
          legacySB.db.listSopExecutions(etabId, { limit: 100 }),
          legacySB.db.listSopTemplates(),
        ]);
        if (mounted) {
          setSops(sopsList);
          setExecutions(execList);
          setSopTemplates(Array.isArray(tplList) ? tplList : []);
          setLoading(false);
        }
      } catch (err) { console.error('[SOP load]', err); if (mounted) setLoading(false); }
    };
    refresh();

    const u1 = legacySB.realtime.subscribeReload(['sops', 'sop_executions'], refresh);
    return () => { mounted = false; u1 && u1(); };
  }, [etabId]);

  // Place une SOP existante dans la bibliothèque de templates (copie, is_template).
  const addToTemplates = async (sop) => {
    if (!legacySB || !sop) return;
    const key = (sop.titre || '').trim().toLowerCase();
    if (sopTemplates.some(t => (t.titre || '').trim().toLowerCase() === key)) {
      notifyLegacy('Cette SOP est déjà dans la bibliothèque.', 'info');
      return;
    }
    try {
      await legacySB.db.upsertSop({
        etablissementId: sop.etablissementId || etabId,
        titre: sop.titre,
        description: sop.description,
        categorie: sop.categorie,
        frequence: sop.frequence,
        sections: sop.sections,
        tags: sop.tags,
        isTemplate: true,
        sourceTemplate: sop.id || null,
        actif: true,
      });
      notifyLegacy('SOP ajoutée à la bibliothèque.', 'success');
    } catch (err) {
      notifyLegacy(messageErreur(err, 'sop'), 'error');
    }
  };

  // Lance une exécution neuve. Celle qu'on a commencée et pas finie se reprend
  // par setRunningExec : la checklist relit ses étapes cochées.
  const lancer = async (sop) => {
    try {
      const exec = await legacySB.db.startSopExecution({
        sopId: sop.id, etabId, userId: user.id, userName: user.nom || user.email
      });
      setRunningExec(exec);
    } catch (err) { notifyLegacy(messageErreur(err, 'sop'), 'error'); }
  };
  const lancerRef = React.useRef(lancer);
  lancerRef.current = lancer;

  React.useEffect(() => {
    const d = demandeRef.current;
    if (!d || loading) return;
    demandeRef.current = null;
    const exec = d.execId ? executions.find((e) => e.id === d.execId && e.statut === 'en_cours') : null;
    if (exec) { setRunningExec(exec); return; }
    const sop = sops.find((x) => x.id === d.sopId && x.actif);
    if (sop) lancerRef.current(sop);
  }, [loading, tourDemande, executions, sops]);

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>Chargement…</div>;

  // ─── Vue : exécution en cours d'une SOP ───
  if (runningExec) {
    return <SopChecklist
      execution={runningExec}
      sop={sops.find(s => s.id === runningExec.sopId)}
      user={user}
      etablissement={etablissement}
      onBack={() => setRunningExec(null)}
    />;
  }

  // ─── Vue : édition d'une SOP ───
  if (selectedSop !== null && canManage) {
    return <SopEditor
      sop={selectedSop}
      etabId={etabId}
      onBack={() => setSelectedSop(null)}
      onSaved={(saved) => { setSelectedSop(null); }}
    />;
  }

  // ─── Écran : l'historique des exécutions ───
  if (ecran === 'historique') {
    return (
      <div style={ss.root}>
        <EcranTache titre="Historique" onRetour={retourAccueil}>
          <div style={{ marginTop: 16 }}>
            <SopHistory executions={executions} sops={sops} user={user} canManage={canManage} etablissement={etablissement} />
          </div>
        </EcranTache>
      </div>
    );
  }

  const tuiles = [
    // Lignes d'état courtes : sur téléphone, une tuile de plus haut repousse la
    // dernière procédure d'un défilement.
    { id: 'historique', Icone: History, libelle: 'Historique', etat: <>Procédures faites</>, onClick: () => setEcran('historique') },
    { id: 'nouvelle', Icone: FilePlus2, libelle: 'Nouvelle procédure', etat: <>Étapes, photos</>, visible: canManage, onClick: () => setSelectedSop({}) },
    { id: 'modeles', Icone: Library, libelle: 'Modèles', etat: <>À importer</>, visible: canManage, onClick: () => setShowTemplates(true) },
  ];

  return (
    <div style={ss.root}>
      {/* Les autres tâches, en gros boutons au-dessus de la liste */}
      <div style={{ marginBottom: 16 }}>
        <AccueilModule tuiles={tuiles} />
      </div>

      <SopList
        versInventaire={versInventaire}
        /* Fréquence, rôles et rappel de chaque procédure : Réglages > SOP. */
        regler={<BoutonRegler section="sop" user={user} etablissement={etablissement} />}
        sops={sops}
        sopTemplates={sopTemplates}
        executions={executions}
        user={user}
        canManage={canManage}
        etabId={etabId}
        legacySB={legacySB}
        onEdit={(s) => setSelectedSop(s)}
        onAddToTemplates={addToTemplates}
        onStart={lancer}
        onResume={(exec) => setRunningExec(exec)}
      />

      {/* Modale templates */}
      {showTemplates && (
        <SopTemplatesModal
          etabId={etabId}
          existingSops={sops}
          dbTemplates={sopTemplates}
          onClose={() => setShowTemplates(false)}
        />
      )}
    </div>
  );
};

// ─── Liste des SOPs ───
const SopList = ({ sops, sopTemplates = [], executions = [], user, canManage, etabId, legacySB, onEdit, onStart, onResume, onAddToTemplates, versInventaire = false, regler = null }) => {
  const [search, setSearch] = React.useState('');
  const sel = useSelection();
  const [bulkBusy, setBulkBusy] = React.useState(false);
  // Titres déjà présents dans la bibliothèque de templates (pour le badge des cartes).
  const templateTitles = React.useMemo(
    () => new Set((sopTemplates || []).map(t => (t.titre || '').trim().toLowerCase())),
    [sopTemplates],
  );

  // ─── Mode sélection : suppression et ajout aux templates en lot ───
  const bulkDelete = async () => {
    if (sel.count === 0) return;
    if (!confirmLegacy(sel.count > 1 ? `Voulez-vous supprimer ${sel.count} SOP ?` : 'Voulez-vous supprimer cette SOP ?')) return;
    setBulkBusy(true);
    let ok = 0;
    for (const id of Array.from(sel.ids)) {
      if (legacySB) {
        try { await legacySB.db.deleteSop(id); ok += 1; }
        catch (err) { console.error('[deleteSop]', err); }
      } else { ok += 1; }
    }
    setBulkBusy(false);
    sel.exit();
    notifyLegacy(ok < sel.count ? `SOP supprimées : ${ok}. Échecs : ${sel.count - ok}.` : `SOP supprimées : ${ok}.`, ok < sel.count ? 'warning' : 'success');
  };

  const bulkAddToTemplates = async () => {
    if (sel.count === 0 || !legacySB) return;
    setBulkBusy(true);
    let ok = 0;
    let skip = 0;
    for (const id of Array.from(sel.ids)) {
      const sop = sops.find(s => s.id === id);
      if (!sop) continue;
      if (templateTitles.has((sop.titre || '').trim().toLowerCase())) { skip += 1; continue; }
      try {
        await legacySB.db.upsertSop({
          etablissementId: sop.etablissementId || etabId,
          titre: sop.titre,
          description: sop.description,
          categorie: sop.categorie,
          frequence: sop.frequence,
          sections: sop.sections,
          tags: sop.tags,
          isTemplate: true,
          sourceTemplate: sop.id || null,
          actif: true,
        });
        ok += 1;
      } catch (err) { console.error('[bulkAddToTemplates]', err); }
    }
    setBulkBusy(false);
    sel.exit();
    notifyLegacy(
      `${ok} SOP ajoutée${ok > 1 ? 's' : ''} à la bibliothèque${skip > 0 ? `, ${skip} y ${skip > 1 ? 'étaient' : 'était'} déjà` : ''}.`,
      'success',
    );
  };
  // Fréquences repliées : la liste reste groupée par fréquence, et le titre
  // d'un groupe le replie d'un geste (ce que faisait l'ancien filtre : amener
  // les procédures hebdomadaires ou ponctuelles en haut, en autant de gestes).
  const [plies, setPlies] = React.useState(() => new Set());
  const basculerFrequence = (id) => setPlies(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  // Mode « Nouveau cuisinier » : ne montre que les SOP marquées 'essentielle'
  const [onboardingMode, setOnboardingMode] = React.useState(false);

  // Tag conventionnel pour marquer une SOP "à faire pour un nouveau cuisinier"

  // ─── Carte des SOPs déjà exécutées (terminées) aujourd'hui ───
  // Permet d'afficher un badge "Fait aujourd'hui" et d'éviter les doublons accidentels.
  // On ne compte que les exécutions au statut 'terminee' du jour courant.
  // Jour de Zurich (et non d'UTC : entre minuit et 1 h, c'était la veille).
  const todayStr = zurichToday();
  // Plan 15, lot 5 : une exécution commencée par la personne aujourd'hui et
  // pas finie se reprend là où elle s'est arrêtée.
  const enCoursMap = React.useMemo(() => {
    const map = {};
    (executions || []).forEach(e => {
      if (e.statut !== 'en_cours' || e.operateurId !== user.id) return;
      if ((e.dateExecution || '').slice(0, 10) !== todayStr) return;
      if (!map[e.sopId] || String(e.heureDebut || '') > String(map[e.sopId].heureDebut || '')) map[e.sopId] = e;
    });
    return map;
  }, [executions, todayStr, user.id]);
  const doneTodayMap = React.useMemo(() => {
    const map = {};
    (executions || []).forEach(e => {
      if (e.statut !== 'terminee') return;
      if ((e.dateExecution || '').slice(0, 10) !== todayStr) return;
      // On garde la dernière exécution du jour
      if (!map[e.sopId] || new Date(e.heureFin || e.heureDebut) > new Date(map[e.sopId].heureFin || map[e.sopId].heureDebut)) {
        map[e.sopId] = e;
      }
    });
    return map;
  }, [executions, todayStr]);

  // Wrapper onStart qui demande confirmation si déjà fait aujourd'hui (pour SOPs quotidiennes)
  const handleStart = (sop) => {
    const alreadyDone = doneTodayMap[sop.id];
    if (alreadyDone && sop.frequence === 'quotidien') {
      const heure = new Date(alreadyDone.heureFin || alreadyDone.heureDebut)
        .toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' });
      const op = alreadyDone.operateurNom || 'Quelqu\'un';
      if (!confirmLegacy(
        `Cette procédure quotidienne a déjà été validée aujourd’hui à ${heure} par ${op}.\n\nVoulez-vous la relancer ?`
      )) return;
    }
    onStart(sop);
  };

  const filtered = sops.filter(s => {
    if (!s.actif) return false;
    if (search !== '' && !normalizeSearch(s.titre).includes(normalizeSearch(search))) return false;
    if (onboardingMode && !(s.tags || []).includes(TAG_ESSENTIELLE)) return false;
    return true;
  });

  // Compteur de SOPs essentielles disponibles (pour afficher "(N)" sur le bouton)
  const essentialCount = sops.filter(s => s.actif && (s.tags || []).includes(TAG_ESSENTIELLE)).length;

  // Grouper par fréquence
  const byFreq = {};
  filtered.forEach(s => { (byFreq[s.frequence] = byFreq[s.frequence] || []).push(s); });

  return (
    <div>
      {/* Filtres */}
      <div style={ss.filtersBar}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', minWidth: 0 }}>
          {/* Mode nouveau cuisinier - toggle dédié */}
          {essentialCount > 0 && (
            <Btn choisi={onboardingMode} onClick={() => setOnboardingMode(prev => !prev)} title="Ne montrer que les SOP essentielles">
              Nouveau cuisinier ({essentialCount})
            </Btn>
          )}
          {canManage && !sel.active && (
            <Btn onClick={sel.enter} title="Sélectionner plusieurs SOP">Sélectionner</Btn>
          )}
          {!sel.active && regler}
        </div>
        <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher…" />
      </div>

      {/* Barre d'outils du mode sélection */}
      {sel.active && (
        <SelectionToolbar
          count={sel.count}
          total={filtered.length}
          allSelected={sel.count > 0 && sel.count === filtered.length}
          onToggleAll={() => (sel.count === filtered.length ? sel.clear() : sel.selectAll(filtered.map(s => s.id)))}
          onDelete={bulkDelete}
          onExport={bulkAddToTemplates}
          exportLabel="Ajouter aux modèles"
          onCancel={sel.exit}
          busy={bulkBusy}
        />
      )}

      {/* Bandeau d'info quand mode nouveau cuisinier actif */}
      {onboardingMode && (
        <div style={{
          marginBottom: 12, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5,
        }}>
          SOP à connaître en premier. Pour en ajouter une, modifiez-la et choisissez « Pour un nouveau cuisinier ».
        </div>
      )}

      {filtered.length === 0 && (
        <div style={ss.empty}>
          <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', marginTop: 10 }}>
            {sops.length === 0 ? 'Aucune procédure' : 'Aucun résultat'}
          </div>
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text3)', marginTop: 4 }}>
            {sops.length === 0 ? 'Créez une procédure avec « Nouvelle procédure », ou importez-en une depuis « Modèles ».' : 'Modifiez vos filtres.'}
          </div>
        </div>
      )}

      {SOP_FREQUENCES.filter(f => byFreq[f.id]?.length > 0).map(freq => {
        const plie = plies.has(freq.id);
        const Chevron = plie ? ChevronRight : ChevronDown;
        return (
        <div key={freq.id} style={{ marginBottom: 24 }}>
          <button type="button" className="mini touch-target" style={ss.groupHeader} onClick={() => basculerFrequence(freq.id)} aria-expanded={!plie}>
            <Chevron size={16} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text2)' }} />
            <span style={ss.groupTitle}>{freq.label}</span>
            <span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>({byFreq[freq.id].length})</span>
          </button>
          {!plie && <div className="grille">
            {byFreq[freq.id].map(sop => {
              const totalSteps = (sop.sections || []).reduce((s, sec) => s + (sec.etapes || []).length, 0);
              const doneToday = doneTodayMap[sop.id];
              const inTemplates = templateTitles.has((sop.titre || '').trim().toLowerCase());
              return (
                <div key={sop.id} style={{
                  ...ss.sopCard,
                  ...(sel.active && sel.isSelected(sop.id) ? { outline: '3px solid var(--accent-encre)', outlineOffset: -3 } : {}),
                }}>
                  {sel.active && (
                    <label style={ss.caseCible}>
                      <input
                        type="checkbox"
                        aria-label={sop.titre}
                        checked={sel.isSelected(sop.id)}
                        onChange={() => sel.toggle(sop.id)}
                        style={{ width: 24, height: 24, margin: 0, cursor: 'pointer' }}
                      />
                    </label>
                  )}
                  <div style={ss.sopCardCorps}>
                    {/* « Lancer » seul sur la ligne d'actions (lot 3) : la
                        gestion de la procédure passe dans le menu qui suit
                        son titre, pour qui gère les SOP. */}
                    <div style={ss.sopCardTete}>
                      <div style={{ ...ss.sopCardTitle, flex: '1 1 auto', minWidth: 0 }}>{sop.titre}</div>
                      {canManage && !sel.active && (
                        <BoutonActions
                          id={`sop-gerer-${sop.id}`}
                          label={<MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />}
                          ariaLabel="Gérer"
                          style={ss.menuRond}
                          titre={sop.titre}
                          sousTitre={(
                            <>
                              {sop.categorie || 'SOP'}, {totalSteps} {totalSteps > 1 ? 'étapes' : 'étape'}
                              {inTemplates && <>. <span>Déjà dans la bibliothèque</span>.</>}
                            </>
                          )}
                          sections={[{
                            items: [
                              { titre: 'Modifier', detail: 'Titre, description, fréquence, sections et étapes.', onClick: () => onEdit(sop) },
                              !inTemplates && { titre: 'Ajouter à la bibliothèque', detail: 'Vos autres établissements pourront la reprendre.', onClick: () => onAddToTemplates && onAddToTemplates(sop) },
                            ],
                          }]}
                        />
                      )}
                    </div>
                    {sop.description && <div style={ss.sopCardDesc}>{sop.description}</div>}
                    {versInventaire && /inventaire/i.test(sop.titre || '') && (
                      <div style={ss.sopCardDesc} data-sop-renvoi="inventaire">
                        <span>Vous pouvez compter vos produits dans le module Inventaire.</span>{' '}
                        <button type="button" className="touch-target" style={ss.lienRenvoi} onClick={() => navigateToPage('inventaire')}>Ouvrir l’inventaire</button>
                      </div>
                    )}
                    <div style={ss.sopCardPied}>
                      <span style={ss.sopCardMeta}>
                        <span>
                          <span>{sop.categorie}</span>{', '}
                          <span>{`${totalSteps} ${totalSteps > 1 ? 'étapes' : 'étape'}`}</span>
                          {/* La catégorie une seule fois : un tag qui la répète n'est pas redit. */}
                          {(sop.tags || []).filter(t => normalizeSearch(t) !== normalizeSearch(sop.categorie)).map(t => (
                            <React.Fragment key={t}>{', '}<span>{t}</span></React.Fragment>
                          ))}
                        </span>
                        {doneToday && (
                          <span
                            style={ss.sopCardFait}
                            title={`Validée à ${new Date(doneToday.heureFin || doneToday.heureDebut).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })} par ${doneToday.operateurNom || '-'}`}
                          ><Check size={16} strokeWidth={2.25} aria-hidden="true" /><span>Fait aujourd'hui</span></span>
                        )}
                      </span>
                      {enCoursMap[sop.id] && onResume ? (
                        <Btn
                          style={ss.sopCardLancer}
                          onClick={() => onResume(enCoursMap[sop.id])}
                          title="Reprendre la procédure"
                          data-sop-reprendre=""
                        ><Play size={16} strokeWidth={2} aria-hidden="true" /><span>Reprendre</span></Btn>
                      ) : (
                        <Btn
                          style={ss.sopCardLancer}
                          data-tuto="sop-lancer"
                          onClick={() => handleStart(sop)}
                          title={doneToday && sop.frequence === 'quotidien'
                              ? "Relancer (déjà validée aujourd’hui)"
                              : "Lancer la checklist"}
                        ><Play size={16} strokeWidth={2} aria-hidden="true" /><span>{doneToday && sop.frequence === 'quotidien' ? 'Relancer' : 'Lancer'}</span></Btn>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>}
        </div>
        );
      })}
    </div>
  );
};

// ─── Vue checklist mobile-first (exécution en cours) ───
const SopChecklist = ({ execution, sop, user, etablissement, onBack }) => {
  const legacySB = dbService.getBridge();
  const [stepStates, setStepStates] = React.useState({});  // { 'sectionId:stepId' : { cochee, note } }
  const [notes, setNotes] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  // Photos de référence dépliées, par stepPath. Repliées par défaut : en service
  // on veut la liste des étapes lisible d'un coup d'œil, la photo à la demande.
  const [openPhotos, setOpenPhotos] = React.useState(() => new Set());
  const [zoomPhoto, setZoomPhoto] = React.useState(null); // { url, label } en plein écran

  const togglePhoto = (path) => {
    setOpenPhotos(prev => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  };

  // Charger états initiaux
  React.useEffect(() => {
    if (!legacySB || !execution) return;
    legacySB.db.listSopStepStates(execution.id).then(states => {
      const map = {};
      states.forEach(s => { map[s.stepPath] = { cochee: s.cochee, note: s.note }; });
      setStepStates(map);
    }).catch(() => {});
    setNotes(execution.notes || '');
  }, [execution?.id]);

  // Le geste retour et Échap (hors du champ de notes, hors de la photo
  // agrandie) referment la checklist, comme le bouton « Retour ».
  useBackLayer(true, onBack, 'sop-checklist');
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || zoomPhoto) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      onBack();
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, [onBack, zoomPhoto, pageActive]);

  if (!sop) return (
    <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>
      Nous n’avons pas retrouvé cette SOP. <Btn onClick={onBack}>Retour</Btn>
    </div>
  );

  const allEtapes = (sop.sections || []).flatMap(sec =>
    (sec.etapes || []).map(e => ({ ...e, sectionId: sec.id, sectionTitre: sec.titre }))
  );
  const totalSteps = allEtapes.length;
  const checkedSteps = allEtapes.filter(e => stepStates[`${e.sectionId}:${e.id}`]?.cochee).length;
  const progress = totalSteps > 0 ? Math.round(checkedSteps / totalSteps * 100) : 0;

  const toggleStep = async (sectionId, stepId) => {
    const path = `${sectionId}:${stepId}`;
    const current = stepStates[path] || { cochee: false, note: '' };
    const newState = { ...current, cochee: !current.cochee };
    setStepStates({ ...stepStates, [path]: newState });
    if (legacySB) {
      try {
        await legacySB.db.toggleSopStep({
          executionId: execution.id, stepPath: path,
          cochee: newState.cochee, note: newState.note,
        });
      } catch (err) { console.error(err); }
    }
  };

  const finish = async (statut) => {
    if (busy) return;
    if (statut === 'abandonnee' && !confirmLegacy('Voulez-vous abandonner cette exécution ? Les cases cochées seront conservées dans l’historique.')) return;
    if (statut === 'terminee' && checkedSteps < totalSteps && !confirmLegacy(`Étapes non cochées : ${totalSteps - checkedSteps}. Voulez-vous valider quand même ?`)) return;
    setBusy(true);
    try {
      await legacySB.db.finishSopExecution(execution.id, {
        totalEtapes: totalSteps, etapesCochees: checkedSteps, notes, statut,
      });
      onBack();
    } catch (err) {
      notifyLegacy(messageErreur(err, 'sop'), 'error');
      setBusy(false);
    }
  };

  return (
    <div style={ss.checklistRoot}>
      {/* La tête reste en haut de l'écran pendant qu'on coche (sop.css). */}
      <div className="sop-encours-tete">
        <Btn variant="ghost" onClick={onBack} style={ss.retourBtn} aria-label="Retour">
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Retour</span>
        </Btn>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sop-encours-titre">{sop.titre}</div>
          <div style={ss.checklistQuand}>
            {new Date(execution.heureDebut).toLocaleString('fr-CH', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            {execution.operateurNom && <>, <span data-no-translate="">{execution.operateurNom}</span></>}
          </div>
        </div>
        {/* La part faite : un anneau, son compte écrit à côté. */}
        <div style={ss.part}>
          <div>
            <div style={{ ...ss.partCompte, color: progress === 100 ? 'var(--success-text)' : 'var(--text)' }}>
              {checkedSteps}/{totalSteps}
            </div>
          </div>
          <Anneau part={totalSteps > 0 ? checkedSteps / totalSteps : 0} couleur={progress === 100 ? 'var(--success-strong)' : 'var(--accent-encre)'} piste="var(--selection)" />
        </div>
      </div>

      {/* Sections + étapes */}
      <div style={ss.corps}>
        {(sop.sections || []).map(section => {
          const sectionSteps = section.etapes || [];
          const sectionChecked = sectionSteps.filter(e => stepStates[`${section.id}:${e.id}`]?.cochee).length;
          return (
            <GroupeListe
              key={section.id}
              className="suite"
              titre={section.titre || null}
              outils={section.titre ? <span style={ss.sectionCount} data-no-translate>{sectionChecked}/{sectionSteps.length}</span> : null}
            >
              {sectionSteps.map(etape => {
                const path = `${section.id}:${etape.id}`;
                const state = stepStates[path] || {};
                const photoOpen = openPhotos.has(path);
                return (
                  <div key={etape.id}
                    style={ss.etapeRow}
                    onClick={() => toggleStep(section.id, etape.id)}
                  >
                    <div style={{ ...ss.checkbox, ...(state.cochee ? ss.checkboxChecked : {}) }}>
                      {state.cochee && <Check size={20} strokeWidth={2.5} aria-hidden="true" style={{ color: 'var(--on-success)' }} />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...ss.etapeLabel, ...(state.cochee ? ss.etapeLabelChecked : {}) }}>
                        {etape.critique && <span style={ss.criticalDot} title="Étape critique" aria-label="Étape critique" role="img" />}
                        {etape.label}
                      </div>
                      {etape.info && (
                        <div style={ss.etapeInfo}>{etape.info}</div>
                      )}
                      {/* Photo de référence : repliée par défaut, le clic ne coche pas l'étape */}
                      {etape.photoUrl && (
                        <>
                          <Btn
                            style={ss.photoToggle}
                            onClick={(e) => { e.stopPropagation(); togglePhoto(path); }}
                            aria-expanded={photoOpen}
                          >
                            {photoOpen ? 'Masquer la photo' : 'Voir la photo'}
                          </Btn>
                          {photoOpen && (
                            <img
                              src={etape.photoUrl}
                              alt={etape.label || 'Photo de référence'}
                              loading="lazy"
                              style={ss.etapePhoto}
                              title="Agrandir"
                              onClick={(e) => { e.stopPropagation(); setZoomPhoto({ url: etape.photoUrl, label: etape.label }); }}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </GroupeListe>
          );
        })}

        {/* Notes */}
        <div style={{ marginTop: 20 }}>
          <label style={ss.notesLabel}>Notes (optionnel)</label>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Anomalies, remarques, observations…"
            rows={3}
            style={ss.notesInput}
          />
        </div>
      </div>

      {/* Barre d'action sticky en bas */}
      <div style={ss.checklistFooter}>
        <Btn variant="danger" style={ss.abandonBtn} onClick={() => finish('abandonnee')} disabled={busy}>Abandonner</Btn>
        <Btn variant="primary" style={ss.validateBtn} onClick={() => finish('terminee')} disabled={busy}>
          {busy ? 'Enregistrement…' : `Valider (${checkedSteps}/${totalSteps})`}
        </Btn>
      </div>

      {/* Photo en plein écran (utile sur téléphone au poste) */}
      {zoomPhoto && (
        <div style={ss.zoomOverlay} onClick={() => setZoomPhoto(null)}>
          <button type="button" style={ss.zoomClose} onClick={() => setZoomPhoto(null)} title="Fermer" aria-label="Fermer">×</button>
          <img src={zoomPhoto.url} alt={zoomPhoto.label || 'Photo de référence'} style={ss.zoomImg} onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};

// ─── Historique des exécutions ───
// Une exécution restée ouverte plus d'un jour n'est plus « en cours » : elle a
// été abandonnée sans validation, et un contrôle doit le lire tel quel.
const UN_JOUR_MS = 24 * 60 * 60 * 1000;
const libelleStatutExecution = (exec) => {
  if (exec.statut === 'terminee') return 'Terminée';
  if (exec.statut === 'abandonnee') return 'Abandonnée';
  const debut = new Date(exec.heureDebut || `${exec.dateExecution}T12:00:00`).getTime();
  return Number.isFinite(debut) && Date.now() - debut > UN_JOUR_MS ? 'Non terminée' : 'En cours';
};

const jourEnTitre = (date) => {
  const t = new Date(date + 'T12:00:00').toLocaleDateString('fr-CH', { weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const SopHistory = ({ executions, sops, user, canManage, etablissement }) => {
  const legacySB = dbService.getBridge();
  const sopMap = Object.fromEntries(sops.map(s => [s.id, s]));
  const sorted = [...executions].sort((a, b) => new Date(b.heureDebut) - new Date(a.heureDebut));
  const [pdfBusyId, setPdfBusyId] = React.useState(null);

  // ─── Export PDF d'une exécution (audit HACCP / ISO) ───
  // Les états des étapes ne sont PAS portés par la ligne d'exécution : ils
  // vivent dans la table sop_step_states, clés par `sectionId:etapeId`.
  // On les charge donc avant de construire le document.
  const exportExecutionPDF = async (exec) => {
    const sop = sopMap[exec.sopId];
    if (!sop) {
      notifyLegacy('La SOP utilisée est introuvable. Nous ne pouvons pas reconstituer ce document.', 'error');
      return;
    }
    if (pdfBusyId) return;
    setPdfBusyId(exec.id);
    try {
      const states = legacySB ? await legacySB.db.listSopStepStates(exec.id) : [];
      const stateByPath = {};
      (states || []).forEach(s => { stateByPath[s.stepPath] = s; });

      const heureCourte = (iso) => iso
        ? new Date(iso).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })
        : '';

      const sections = (sop.sections || []).map(sec => ({
        titre: sec.titre,
        etapes: (sec.etapes || []).map(et => {
          const st = stateByPath[`${sec.id}:${et.id}`] || {};
          return {
            label: et.label,
            critique: !!et.critique,
            cochee: !!st.cochee,
            heure: st.cochee ? heureCourte(st.heureCheck) : '',
            note: st.note || '',
          };
        }),
      }));

      // Les compteurs enregistrés à la validation font foi (la SOP a pu être
      // modifiée depuis). On ne recalcule que si l'exécution est encore en cours.
      const allEtapes = sections.flatMap(s => s.etapes);
      const total = exec.totalEtapes > 0 ? exec.totalEtapes : allEtapes.length;
      const cochees = exec.totalEtapes > 0 ? exec.etapesCochees : allEtapes.filter(e => e.cochee).length;

      const statutLabel = libelleStatutExecution(exec);
      // Vert seulement si tout est validé : une checklist terminée à 8/10 n'est
      // pas conforme, et c'est précisément ce qu'un contrôle doit voir.
      const statutOk = exec.statut === 'terminee' ? (total > 0 && cochees >= total)
                     : exec.statut === 'abandonnee' ? false
                     : null;

      const dateLabel = new Date(exec.dateExecution + 'T12:00:00').toLocaleDateString('fr-CH', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
      });
      const slug = (sop.titre || 'checklist').toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

      await pdfUtils.exportSopExecutionPdf({
        titre: sop.titre,
        categorie: sop.categorie,
        dateLabel,
        heureDebut: heureCourte(exec.heureDebut) || '-',
        heureFin: heureCourte(exec.heureFin) || '-',
        operateur: exec.operateurNom || '-',
        statutLabel, statutOk, total, cochees,
        notes: exec.notes || '',
        sections,
      }, {
        etablissement,
        filename: `checklist-${slug}-${exec.dateExecution}.pdf`,
      });
    } catch (err) {
      // exportSopExecutionPdf notifie déjà en cas d'échec du rendu ; ce filet
      // couvre le chargement des états d'étapes.
      console.error('[exportExecutionPDF]', err);
    } finally {
      setPdfBusyId(null);
    }
  };

  if (sorted.length === 0) return (
    <div style={ss.empty}>
      <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', marginTop: 10 }}>Aucune exécution n’a été enregistrée.</div>
      <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 4 }}>Vous retrouverez ici vos checklists une fois que vous les aurez validées.</div>
    </div>
  );

  // Grouper par date
  const byDate = {};
  sorted.forEach(e => {
    const d = e.dateExecution;
    (byDate[d] = byDate[d] || []).push(e);
  });

  return (
    <div>
      {Object.keys(byDate).map(date => (
        <GroupeListe key={date} titre={jourEnTitre(date)}>
          {byDate[date].map(exec => {
            const sop = sopMap[exec.sopId];
            // Compteurs écrits seulement à la validation : avant, même repli que
            // l'export PDF (le nombre d'étapes de la SOP), sans inventer de cochées.
            const compteursConnus = exec.totalEtapes > 0;
            const etapesSop = (sop?.sections || []).reduce((n, sec) => n + (sec.etapes || []).length, 0);
            const totalProgress = compteursConnus ? Math.round(exec.etapesCochees / exec.totalEtapes * 100) : 0;
            const couleur = exec.statut === 'terminee'
              ? (totalProgress === 100 ? 'var(--success-text)' : 'var(--warning-text)')
              : exec.statut === 'abandonnee' ? 'var(--danger-text)' : 'var(--info-text)';
            return (
              <div key={exec.id} style={ss.histRow}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' }}>
                    {sop ? sop.titre : '(SOP supprimée)'}
                  </div>
                  <div style={ss.histDetail}>
                    {new Date(exec.heureDebut).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })}
                    {exec.heureFin && <> à {new Date(exec.heureFin).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })}</>}
                    {exec.operateurNom && <>, <span data-no-translate="">{exec.operateurNom}</span></>}
                  </div>
                  {exec.notes && (
                    <div style={{ ...ss.histDetail, color: 'var(--text)' }}>{exec.notes}</div>
                  )}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontFamily: 'var(--font-num)', fontSize: 'var(--t3)', color: 'var(--text)' }}>
                    {compteursConnus
                      ? <>{exec.etapesCochees}/{exec.totalEtapes}</>
                      : etapesSop > 0 && `${etapesSop} ${etapesSop > 1 ? 'étapes' : 'étape'}`}
                  </div>
                  <div style={{ ...ss.histDetail, color: couleur, fontWeight: 'var(--g2)' }}>
                    {libelleStatutExecution(exec)}
                  </div>
                </div>
                <Btn
                  onClick={(e) => { e.stopPropagation(); exportExecutionPDF(exec); }}
                  disabled={!!pdfBusyId}
                  title="Exporter cette exécution en PDF (audit)"
                >{pdfBusyId === exec.id ? 'PDF…' : 'PDF'}</Btn>
              </div>
            );
          })}
        </GroupeListe>
      ))}
    </div>
  );
};

// ─── Modale bibliothèque de templates SOP ───
// Bibliothèque gérable (templates en base) + modèles Samper prêts à l'emploi.
// Permet d'importer une SOP dans l'établissement courant et de retirer un
// template de la bibliothèque.
const SopTemplatesModal = ({ etabId, existingSops, dbTemplates = [], onClose }) => {
  const legacySB = dbService.getBridge();
  const [selected, setSelected] = React.useState(new Set());
  const [busy, setBusy] = React.useState(false);

  // SOP déjà présentes dans l'établissement courant (par titre normalisé).
  const existingTitles = new Set((existingSops || []).map(s => (s.titre || '').trim().toLowerCase()));

  // Items de la bibliothèque de templates (en base, éditables).
  const dbItems = (dbTemplates || []).map(t => ({ key: 'db:' + t.id, source: 'db', tpl: t }));

  const importSelected = async () => {
    setBusy(true);
    let count = 0;
    for (const item of dbItems) {
      if (!selected.has(item.key)) continue;
      const tpl = item.tpl;
      try {
        await legacySB.db.upsertSop({
          etablissementId: etabId,
          titre: tpl.titre,
          description: tpl.description,
          categorie: tpl.categorie,
          frequence: tpl.frequence,
          sections: tpl.sections,
          tags: tpl.tags,
          isTemplate: false,
          sourceTemplate: tpl.id,
          actif: true,
        });
        count += 1;
      } catch (err) { console.error('[importSop]', err); }
    }
    setBusy(false);
    alertLegacy(`${count} SOP importée${count > 1 ? 's' : ''} dans cet établissement.`);
    onClose();
  };

  const removeTemplate = async (tpl) => {
    if (!confirmLegacy(
      `Voulez-vous retirer « ${tpl.titre} » de la bibliothèque ?\n\n` +
      'Les SOP déjà importées restent dans leurs établissements.'
    )) return;
    try {
      await legacySB.db.deleteSop(tpl.id);
      notifyLegacy('SOP retirée de la bibliothèque.', 'success');
    } catch (err) { notifyLegacy(messageErreur(err, 'sop'), 'error'); }
  };

  // Templates de la bibliothèque (en base) actuellement cochés - supprimables en lot.
  const selectedDbItems = dbItems.filter(it => selected.has(it.key));

  const removeSelected = async () => {
    if (!selectedDbItems.length) return;
    if (!confirmLegacy(
      `Voulez-vous retirer ${selectedDbItems.length > 1 ? `${selectedDbItems.length} SOP` : 'cette SOP'} de la bibliothèque ?\n\n` +
      'Les SOP déjà importées restent dans leurs établissements.'
    )) return;
    setBusy(true);
    let count = 0;
    for (const item of selectedDbItems) {
      try { await legacySB.db.deleteSop(item.tpl.id); count += 1; }
      catch (err) { console.error('[removeSop]', err); }
    }
    setBusy(false);
    setSelected(prev => {
      const next = new Set(prev);
      selectedDbItems.forEach(item => next.delete(item.key));
      return next;
    });
    notifyLegacy(`${count} SOP retirée${count > 1 ? 's' : ''} de la bibliothèque.`, 'success');
  };

  const renderItem = (item) => {
    const tpl = item.tpl;
    const alreadyExists = existingTitles.has((tpl.titre || '').trim().toLowerCase());
    const checked = selected.has(item.key);
    const totalSteps = (tpl.sections || []).reduce((s, sec) => s + (sec.etapes || []).length, 0);
    return (
      <div key={item.key}
        style={{ padding: '12px 0', display: 'flex', gap: 12, alignItems: 'flex-start', cursor: alreadyExists ? 'default' : 'pointer', opacity: alreadyExists ? 0.65 : 1 }}
        onClick={() => {
          if (alreadyExists) return;
          const next = new Set(selected);
          checked ? next.delete(item.key) : next.add(item.key);
          setSelected(next);
        }}
      >
        <input type="checkbox" checked={checked} disabled={alreadyExists} readOnly
          style={{ width: 20, height: 20, accentColor: 'var(--accent)', marginTop: 1 }}/>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' }}>{tpl.titre}</div>
          {tpl.description && <div style={ss.histDetail}>{tpl.description}</div>}
          <div style={ss.histDetail}>
            <span>{tpl.categorie}</span>
            {FREQ_MAP[tpl.frequence] && <>{', '}<span>{FREQ_MAP[tpl.frequence].label}</span></>}
            {', '}<span>{totalSteps} étapes, {(tpl.sections || []).length} sections</span>
            {(tpl.tags || []).map(t => <React.Fragment key={t}>{', '}<span>{t}</span></React.Fragment>)}
          </div>
          {alreadyExists && <div style={{ fontSize: 'var(--t2)', color: 'var(--success-text)', fontWeight: 'var(--g2)', marginTop: 4 }}>Déjà dans cet établissement</div>}
        </div>
        {item.source === 'db' && (
          <button
            type="button"
            className="picto picto--danger"
            onClick={(e) => { e.stopPropagation(); removeTemplate(tpl); }}
            title="Retirer de la bibliothèque"
            aria-label="Retirer de la bibliothèque"
          ><Trash2 size={18} strokeWidth={1.75} aria-hidden="true" /></button>
        )}
      </div>
    );
  };

  // Fenetre : portail, rôle de dialogue, Échap, « × » nommé, geste retour.
  return (
    <Fenetre
      id="sop-templates"
      titre="Bibliothèque de SOP"
      sousTitre="Importez vos SOP ici. Pour en partager une, touchez « Gérer », puis « Ajouter à la bibliothèque »."
      onClose={onClose}
      largeur={640}
      pied={(
        <>
          <span style={{ fontSize: 'var(--t2)', color: 'var(--text2)', flex: 1 }}>
            {selected.size > 1 ? `${selected.size} sélectionnées` : `${selected.size} sélectionnée`}
          </span>
          {selectedDbItems.length > 0 && (
            <Btn variant="danger" onClick={removeSelected} disabled={busy}>Supprimer ({selectedDbItems.length})</Btn>
          )}
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn variant="primary" onClick={importSelected} disabled={selected.size === 0 || busy}>
            {busy ? 'Import…' : `Importer ici (${selected.size})`}
          </Btn>
        </>
      )}
    >
        <div className="bandes" style={{ maxHeight: '56vh', overflowY: 'auto' }}>
          {dbItems.length === 0 && (
            <div style={{ padding: '24px 0', fontSize: 'var(--t2)', color: 'var(--text2)', textAlign: 'center' }}>
              Bibliothèque vide. Sur une SOP, touchez « Gérer », puis « Ajouter à la bibliothèque ».
            </div>
          )}
          {dbItems.map(renderItem)}
        </div>
    </Fenetre>
  );
};

// ─── Éditeur de SOP ───
// Hauteur d'un champ qui montre tout son texte, là où field-sizing n'existe pas.
const rangsPour = (texte, parLigne) => Math.max(1, Math.ceil(String(texte || '').length / parLigne));

const SopEditor = ({ sop, etabId, onBack, onSaved }) => {
  const legacySB = dbService.getBridge();
  const etroit = useIsMobile();
  const isNew = !sop?.id;
  const [data, setData] = React.useState({
    titre: '', categorie: 'Service', frequence: 'ponctuelle', description: '',
    sections: [{ id: 's-' + Date.now(), titre: '', etapes: [] }],
    tags: [], actif: true,
    ...sop,
  });
  const [saving, setSaving] = React.useState(false);
  // Le geste retour referme l'éditeur, comme le bouton « Retour » (sans enregistrer).
  useBackLayer(true, onBack, 'sop-editeur');

  const setField = (k, v) => setData(prev => ({ ...prev, [k]: v }));
  const essentielle = (data.tags || []).includes(TAG_ESSENTIELLE);

  const addSection = () => {
    setData(prev => ({ ...prev, sections: [...prev.sections, { id: 's-' + Date.now(), titre: '', etapes: [] }] }));
  };
  const removeSection = (idx) => {
    // La croix est désactivée sur la dernière section : rien à faire ici.
    if ((data.sections || []).length <= 1) return;
    setData(prev => ({ ...prev, sections: prev.sections.filter((_, i) => i !== idx) }));
  };
  const updateSection = (idx, patch) => {
    setData(prev => ({ ...prev, sections: prev.sections.map((s, i) => i === idx ? { ...s, ...patch } : s) }));
  };
  const addEtape = (sectionIdx) => {
    setData(prev => ({
      ...prev,
      sections: prev.sections.map((s, i) => i === sectionIdx
        ? { ...s, etapes: [...(s.etapes || []), { id: 'e-' + Date.now(), label: '', critique: false, info: '' }] }
        : s),
    }));
  };
  const removeEtape = (sectionIdx, etapeIdx) => {
    setData(prev => ({
      ...prev,
      sections: prev.sections.map((s, i) => i === sectionIdx
        ? { ...s, etapes: s.etapes.filter((_, j) => j !== etapeIdx) }
        : s),
    }));
  };
  const updateEtape = (sectionIdx, etapeIdx, patch) => {
    setData(prev => ({
      ...prev,
      sections: prev.sections.map((s, i) => i === sectionIdx
        ? { ...s, etapes: s.etapes.map((e, j) => j === etapeIdx ? { ...e, ...patch } : e) }
        : s),
    }));
  };

  const save = async () => {
    if (!data.titre?.trim()) { alertLegacy('Indiquez le titre pour continuer.'); return; }
    const totalSteps = (data.sections || []).reduce((s, sec) => s + (sec.etapes || []).length, 0);
    if (totalSteps === 0) { alertLegacy('Ajoutez au moins une étape.'); return; }
    setSaving(true);
    try {
      const saved = await legacySB.db.upsertSop({ ...data, etablissementId: etabId });
      onSaved(saved);
    } catch (err) {
      notifyLegacy(messageErreur(err, 'sop'), 'error');
      setSaving(false);
    }
  };

  const deleteSop = async () => {
    if (!data.id) return;
    if (!confirmLegacy(`Voulez-vous supprimer la SOP "${data.titre}" ? L’historique d’exécution sera également supprimé.`)) return;
    try {
      await legacySB.db.deleteSop(data.id);
      onBack();
    } catch (err) { notifyLegacy(messageErreur(err, 'sop'), 'error'); }
  };

  const envoyerPhoto = async (sIdx, eIdx, etape, file) => {
    try {
      const { url } = await legacySB.db.uploadRecettePhoto({ etabId, type: 'sop', id: etape.id, file });
      updateEtape(sIdx, eIdx, { photoUrl: url });
    } catch (err) { notifyLegacy(`Nous n’avons pas pu envoyer votre fichier. ${messageErreur(err, 'sop')}`, 'error'); }
  };
  const seule = (data.sections || []).length <= 1;

  return (
    <div className="sop-edit">
      <div className="sop-tete">
        <Btn onClick={onBack} data-tuto="sop-retour" style={ss.retourBtn}><ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>Retour</span></Btn>
        {!isNew && <Btn variant="danger" onClick={deleteSop}>Supprimer</Btn>}
        <Btn variant="primary" onClick={save} disabled={saving} data-tuto="sop-creer" style={ss.retourBtn}>
          {saving ? 'Enregistrement…' : (isNew ? 'Créer' : 'Enregistrer')}
        </Btn>
      </div>

      <div className="bandeaux">
        <section className="bandeau">
          <input
            type="text"
            className="sop-champ sop-nom"
            aria-label="Titre"
            value={data.titre}
            onChange={e => setField('titre', e.target.value)}
            placeholder="Titre de la SOP"
          />
          <textarea
            className="sop-champ sop-description"
            aria-label="Description"
            value={data.description || ''}
            onChange={e => setField('description', e.target.value)}
            placeholder="Description (facultatif)"
            rows={rangsPour(data.description, etroit ? 38 : 84)}
          />
          <div className="sop-reglages">
            <label>
              <span style={ss.fieldLabel}>Catégorie</span>
              <select value={data.categorie} onChange={e => setField('categorie', e.target.value)} style={ss.select}>
                {SOP_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label>
              <span style={ss.fieldLabel}>Fréquence</span>
              <select value={data.frequence} onChange={e => setField('frequence', e.target.value)} style={ss.select}>
                {SOP_FREQUENCES.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            {/* Le mot-clé que lit la liste « Nouveau cuisinier ». */}
            <LigneInterrupteur
              label="Pour un nouveau cuisinier"
              checked={essentielle}
              onChange={() => setField('tags', essentielle
                ? (data.tags || []).filter(t => t !== TAG_ESSENTIELLE)
                : [...(data.tags || []), TAG_ESSENTIELLE])}
            >
              Pour un nouveau cuisinier
            </LigneInterrupteur>
          </div>
        </section>

        {(data.sections || []).map((section, sIdx) => (
          <section key={section.id} className="bandeau">
            <div className="sop-section-tete">
              <input
                type="text"
                className="sop-champ sop-section-nom"
                aria-label="Titre de la section"
                value={section.titre || ''}
                onChange={e => updateSection(sIdx, { titre: e.target.value })}
                placeholder="Titre de la section (facultatif)"
              />
              {/* Une SOP garde au moins une section. */}
              <button type="button" className="picto" onClick={() => removeSection(sIdx)} disabled={seule} title="Supprimer la section" aria-label="Supprimer la section">
                <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            {(section.etapes || []).map((etape, eIdx) => (
              <div key={etape.id} className="sop-etape">
                <span className="sop-numero" data-no-translate>{eIdx + 1}</span>
                <textarea
                  className="sop-champ sop-texte"
                  aria-label="Étape"
                  rows={rangsPour(etape.label, etroit ? 28 : 50)}
                  value={etape.label || ''}
                  onChange={e => updateEtape(sIdx, eIdx, { label: e.target.value })}
                  placeholder="Décrivez l’étape…"
                />
                {/* Photo de référence de l'étape (une table dressée, par
                    exemple) : elle s'ouvre à la demande dans la checklist. */}
                {!etape.photoUrl && (
                  <span className="sop-photo"><PhotoUploader picto onUpload={(file) => envoyerPhoto(sIdx, eIdx, etape, file)} /></span>
                )}
                <button type="button" className="picto" onClick={() => removeEtape(sIdx, eIdx)} title="Supprimer l’étape" aria-label="Supprimer l’étape">
                  <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <textarea
                  className="sop-champ sop-precision"
                  aria-label="Précision"
                  rows={rangsPour(etape.info, etroit ? 38 : 32)}
                  value={etape.info || ''}
                  onChange={e => updateEtape(sIdx, eIdx, { info: e.target.value })}
                  placeholder="Précision"
                />
                <label className="sop-critique">
                  <input type="checkbox" checked={!!etape.critique} onChange={e => updateEtape(sIdx, eIdx, { critique: e.target.checked })} />
                  <span>Critique</span>
                </label>
                {etape.photoUrl && (
                  <div className="sop-vue">
                    <PhotoUploader
                      photoUrl={etape.photoUrl}
                      size={72}
                      onUpload={(file) => envoyerPhoto(sIdx, eIdx, etape, file)}
                      onRemove={() => updateEtape(sIdx, eIdx, { photoUrl: null })}
                    />
                  </div>
                )}
              </div>
            ))}
            <Btn onClick={() => addEtape(sIdx)} data-tuto="sop-etape" style={ss.addStepBtn}><Plus size={18} strokeWidth={2} aria-hidden="true" /><span>Ajouter une étape</span></Btn>
          </section>
        ))}

        <div style={ss.pied}><Btn onClick={addSection}><Plus size={18} strokeWidth={2} aria-hidden="true" /><span>Nouvelle section</span></Btn></div>
      </div>
    </div>
  );
};

// ─── Styles ───
// Les procédures en grille de toute la largeur (.grille), la checklist
// et l'historique en bandes (GroupeListe) : ni carte, ni étiquette, ni contour.
// La marge de page vient de la coque.

const ss = {
  root: {},
  filtersBar: { display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  empty: { padding: '40px 0', textAlign: 'center' },
  // Titre d'un groupe de fréquence : un bouton qui replie le groupe.
  groupHeader: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minHeight: 24, padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'var(--font)', textAlign: 'left' },
  groupTitle: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  sopCard: { display: 'flex', alignItems: 'stretch', gap: 10 },
  sopCardCorps: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
  sopCardTitle: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)', lineHeight: 1.3 },
  sopCardDesc: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.45 },
  lienRenvoi: { display: 'inline-flex', alignItems: 'center', background: 'none', borderWidth: 0, borderStyle: 'none', padding: '6px 0', minHeight: 32, color: 'var(--lien)', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'var(--t1)' },
  // Au pied de la fiche : ce qu'elle est, puis son geste, à gauche.
  sopCardPied: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, paddingTop: 6 },
  sopCardMeta: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.4 },
  sopCardFait: { display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--success-text)', fontWeight: 'var(--g2)' },
  sopCardLancer: { flexShrink: 0, marginInline: -8 },
  sopCardTete: { display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 },
  menuRond: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, margin: '-11px -12px -11px 0', padding: 0, borderWidth: 0, background: 'transparent', color: 'var(--text2)', cursor: 'pointer' },
  // Case de sélection : le label est la cible, 44 x 44 (règle de l'iPad).
  caseCible: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, flexShrink: 0, alignSelf: 'center', cursor: 'pointer' },

  // Checklist : retour, titre et part faite posés sur la page (sop.css).
  checklistRoot: { background: 'var(--bg)', minHeight: '100vh', position: 'relative' },
  // « Retour » de la checklist : celui des écrans de tâche (EcranTache), 44 px.
  retourBtn: { minHeight: 44, flexShrink: 0 },
  checklistQuand: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2 },
  part: { display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 },
  partCompte: { fontSize: 'var(--t4)', fontWeight: 'var(--g-chiffre)', fontFamily: 'var(--font-num)', lineHeight: 1, color: 'var(--text)', textAlign: 'right' },
  corps: { padding: '4px 0 16px' },
  sectionCount: { fontSize: 'var(--t3)', color: 'var(--text2)', fontFamily: 'var(--font-num)' },
  // Étapes en grandes cases : case de 30 px, la ligne entière coche, même
  // hauteur de ligne qu'avant (le rembourrage cède ce que la case gagne).
  etapeRow: { display: 'flex', alignItems: 'flex-start', gap: 14, padding: '11px 0', cursor: 'pointer' },
  checkbox: { width: 30, height: 30, borderRadius: 'var(--r-sm)', borderWidth: 2, borderStyle: 'solid', borderColor: 'var(--champ-bord)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 0 },
  checkboxChecked: { background: 'var(--success-fill)', borderColor: 'var(--success-fill)' },
  etapeLabel: { fontSize: 'var(--t3)', color: 'var(--text)', lineHeight: 1.35, paddingTop: 3 },
  etapeLabelChecked: { textDecoration: 'line-through', color: 'var(--text2)' },
  criticalDot: { display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: 'var(--danger-strong)', marginRight: 8 },
  etapeInfo: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 4 },
  photoToggle: { marginLeft: -8 },
  etapePhoto: { display: 'block', width: '100%', maxWidth: 420, height: 'auto', maxHeight: 340, objectFit: 'contain', marginTop: 8, borderRadius: 'var(--r)', border: '1px solid var(--rule-soft)', background: 'var(--bg)', cursor: 'zoom-in' },
  zoomOverlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: 16, cursor: 'zoom-out' },
  zoomImg: { maxWidth: '96vw', maxHeight: '86vh', objectFit: 'contain', borderRadius: 'var(--r)', cursor: 'default' },
  zoomClose: { position: 'absolute', top: 12, right: 12, width: 40, height: 40, borderRadius: 'var(--r-full)', background: 'rgba(255,255,255,0.15)', color: '#fff', border: 'none', fontSize: 'var(--t3)', cursor: 'pointer' },
  notesLabel: { display: 'block', marginBottom: 6, fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  notesInput: { width: '100%', padding: '10px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', background: 'var(--surface)', color: 'var(--text)', boxSizing: 'border-box', resize: 'vertical', marginTop: 6 },
  // Barre d'action collante, de toute la largeur, sur le fond de la page.
  checklistFooter: { position: 'sticky', bottom: 'calc(-1 * var(--bas-page, 0px))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px var(--debord, 0px)', marginInline: 'calc(-1 * var(--debord, 0px))', background: 'var(--bg)', zIndex: 10 },
  abandonBtn: { minHeight: 48 },
  validateBtn: { minHeight: 48, flex: '0 1 320px', fontSize: 'var(--t3)' },

  // Historique
  histRow: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' },
  histDetail: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.4, marginTop: 2 },

  // Éditeur
  pied: { padding: '16px 0' },
  fieldLabel: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text2)', display: 'block', marginBottom: 6 },
  select: { padding: '8px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', background: 'var(--surface)', color: 'var(--text)', width: '100%', cursor: 'pointer', boxSizing: 'border-box' },
  addStepBtn: { marginTop: 6, marginLeft: -8 },
};

export default SOP;
