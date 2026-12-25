import { Fragment, useMemo, useState } from 'react';
import { Phone } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn, SegmentedTabs, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { BoutonActions, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import { pdfUtils } from '../../services/pdf.js';
import { libelleDerniereLecture } from '../../services/offline/lecturesHorsLigne.js';
import { labelAllergene, sortAllergenes } from '../../utils/allergenes.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import ChoixGroupe from './ChoixGroupe.jsx';
import DegustationFenetre from './DegustationFenetre.jsx';
import { brouillonDe, dateDuSejour } from './demande/changement.js';
import { estFixe } from './demande/demande.js';
import { ouvrirEmail, ouvrirSms } from './demande/DemandeSuite.jsx';
import { choixEstVide, ligneServieLe, lignesLibresRemplies, mentionPoste, rubriquesDuChoix } from './choixMenu.js';
import { rubriquesAPreciser, sectionsDepuisPostes, sourceDepuisGroupe } from './degustation.js';
import { menuEffectif, productionEffective } from './devis/menuPersonnalise.js';
import {
  allergenesEnConflit, computeListeCourses, formatQuantiteCourses, payloadCoursesPdf,
} from './listeCourses.js';
import { dateComplete, enTeteCourses, payloadFicheGroupe } from './pdfGroupe.js';
import NomGroupe from './NomGroupe.jsx';
import { heuresDuMoment, menuEcrit, trierDeroule } from './deroule.js';
import { NUMERO_COMPLEMENTS, lignesParSection, metaStatut, motMenu, statutsActifs, typeMenu } from './typesGroupe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'un groupe : ce que la brigade lit, et l'endroit où elle dit qu'elle
// l'a lu.
//
// L'état se règle d'un tap sur un sélecteur à trois positions (À lire, Lu,
// Prêt), ouvert à TOUS les rôles : c'est la cuisine qui fait passer la case du
// rouge au vert, pas le patron. « Lu par » et l'heure sont posés par la base.
//
// Trois onglets : la fiche (les plats choisis et leurs quantités, ou le menu
// de la saison tant que rien n'est choisi), le choix du client (cocher), et la
// liste de courses calculée sur ce qui est choisi. Fiche et courses
// s'exportent en PDF dans la DA de la maison.
//
// Hors ligne (lot 24) : la fiche se lit sur la dernière lecture gardée par le
// service worker, avec son heure. Rien ne s'écrit : état, choix, modifier,
// annuler, supprimer et la facturation sont éteints (« Disponible avec le
// réseau. »). Une fiche jamais ouverte avec le réseau sur cet appareil le dit.
//
// Menu ajusté au devis (lot 3 des devis) : la fiche, la production, la liste
// de courses, les allergènes et le PDF lisent menuEffectif / productionEffective
// (le menu vendu, sans ses plats retirés), avec en tête « Menu ajusté au devis
// DEV-… », les plats retirés barrés et les plats ajoutés marqués. Sans menu
// ajusté, tout reste lu sur le menu modèle, comme avant.
// ─────────────────────────────────────────────────────────────────────────────

function horodatage(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('fr-CH', {
    timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export default function GroupeFiche({
  groupe, menu, complements = null, menus = [], menusStatus = 'ready', cuisine, etablissement,
  canEdit = false, voirPrix = false, menuDe = null, onRevenirModele = null,
  onStatut, onEnregistrerChoix, onEdit, onSupprimer, onClose, ongletInitial = 'fiche',
  // onAnnuler(groupe, 'annuler' | 'reporter'), onRetablir, onRefaire(groupe).
  onAnnuler, onRetablir, onRefaire,
  // Les jours d'un même séjour, le groupe compris. `report` : la demande qui
  // attend la nouvelle date d'un groupe reporté, reprise par onNouvelleDate.
  jours = [groupe], report = null, onNouvelleDate, maison = {},
  // Onglet ajouté par Groupes (« Devis et factures », droit factures_groupes) :
  // { id, label, rendu() }.
  ongletSupplementaire = null,
  // Hors ligne : lecture seule, heure de la dernière lecture faite avec le
  // réseau, et fiche jamais ouverte avec le réseau sur cet appareil (D2).
  horsLigne = false, jamaisOuverte = false, derniereLecture = null,
  // Mariage : « Réserver la dégustation » pose une table dans Réservations
  // (droit Modifier de Réservations, comme reservations_insert en base).
  peutReserverDegustation = false,
}) {
  const [onglet, setOnglet] = useState(ongletInitial);
  const lu = libelleDerniereLecture(derniereLecture);
  // Écrire : avec le réseau seulement. Les boutons restent visibles, éteints.
  const eteint = horsLigne
    ? { disabled: true, title: 'Disponible avec le réseau.', 'aria-describedby': 'groupe-fiche-reseau' }
    : {};
  const [statutEnCours, setStatutEnCours] = useState(false);

  // Le menu que lit la cuisine : l'ajusté du devis s'il correspond au menu du
  // groupe, sinon le modèle (menu et compléments passés par Groupes).
  const lireMenu = useMemo(() => menuDe || ((t, n) => (
    Number(n) === NUMERO_COMPLEMENTS ? complements : (t === typeMenu(groupe) && Number(n) === Number(groupe.menuNumero) ? menu : null)
  )), [menuDe, menu, complements, groupe]);
  const effectif = useMemo(() => menuEffectif(groupe, lireMenu), [groupe, lireMenu]);
  const menuVu = effectif.principal;
  const ajuste = effectif.ajuste;
  // Plats ajoutés ou remplacés au devis, par id de ligne (marques de la fiche).
  const origines = useMemo(() => new Map((ajuste?.menu?.lignes || [])
    .filter((l) => l && !l.retire && l.origine && l.origine !== 'modele')
    .map((l) => [l.id, l])), [ajuste]);
  const libelleDe = (id) => (ajuste?.menu?.lignes || []).find((l) => l?.id === id)?.libelle || '';
  const marquePlat = (l) => (l.origine === 'remplacement' && libelleDe(l.remplace)
    ? `remplace « ${libelleDe(l.remplace)} » au devis` : 'ajouté au devis');

  // Menu servi à la date du groupe : la saison ET la fenêtre de chaque plat
  // (une salade de janvier à avril n'apparaît pas pour un groupe de novembre).
  // Un menu ajusté garde ses plats retirés, barrés.
  const sections = useMemo(
    () => lignesParSection((ajuste?.menu?.lignes || menuVu?.lignes || []).filter((l) => l && ligneServieLe(l, groupe.dateEvenement))),
    [ajuste, menuVu, groupe.dateEvenement]
  );
  const allergenes = sortAllergenes(groupe.allergenesIds || []);
  const meta = metaStatut(groupe.statut);

  // Ce que la cuisine produit : les plats choisis, chacun pour ses couverts.
  const production = useMemo(() => {
    const p = productionEffective({ groupe, menuDe: lireMenu, menus });
    // Un menu écrit dans le déroulé n'attend aucun choix.
    return !groupe.menuNumero && menuEcrit(groupe) ? { ...p, aChoisir: [] } : p;
  }, [groupe, lireMenu, menus]);
  // Choix saisis, ou menu entièrement servi (apéro dînatoire) : la fiche
  // montre la production. Sinon, le menu de la saison en attendant.
  // Les plats écrits dans le déroulé se lisent dans leur moment, pas dans le menu.
  const postesMenu = useMemo(() => production.postes.filter((p) => !p.moment), [production]);
  const moments = useMemo(() => trierDeroule(groupe.deroule), [groupe.deroule]);
  const avecChoix = !choixEstVide(groupe.choix)
    || (postesMenu.length > 0 && production.aChoisir.length === 0);
  // Lignes libres du choix du client : la brigade en lit le texte, sans prix.
  const demandesSpeciales = useMemo(
    () => lignesLibresRemplies(groupe.choix).filter((l) => l.libelle.trim()),
    [groupe.choix]
  );
  const parSection = useMemo(() => {
    const map = new Map();
    postesMenu.forEach((p) => {
      if (!map.has(p.sectionLabel)) map.set(p.sectionLabel, []);
      map.get(p.sectionLabel).push(p);
    });
    return [...map.entries()];
  }, [postesMenu]);

  const allergiesMenu = useMemo(() => allergenesEnConflit({
    postes: production.postes,
    allergenesGroupe: groupe.allergenesIds,
    plats: cuisine.plats,
    recettes: cuisine.recettes,
  }), [production, groupe.allergenesIds, cuisine.plats, cuisine.recettes]);
  const conflits = allergiesMenu.conflits;

  const liste = useMemo(() => computeListeCourses({
    postes: production.postes,
    plats: cuisine.plats,
    recettes: cuisine.recettes,
    catalogue: cuisine.catalogue,
  }), [production, cuisine.plats, cuisine.recettes, cuisine.catalogue]);
  const estimation = production.postes.some((p) => p.estimation);

  // Dégustation : les plats servis à tous et ceux que le client a cochés.
  // Une rubrique pas encore choisie part « à préciser » (mail au client),
  // jamais remplacée par tout le menu. Calculée à l'ouverture de la fenêtre.
  const [degustation, setDegustation] = useState(false);
  const sourceDegustation = useMemo(() => {
    if (!degustation) return null;
    const rubriques = rubriquesDuChoix({
      menu: effectif.principal, complements: effectif.complements,
      typeGroupe: typeMenu(groupe), dateISO: groupe.dateEvenement,
    });
    const prixModele = groupe.menuNumero ? lireMenu(typeMenu(groupe), groupe.menuNumero)?.prixPax : null;
    return sourceDepuisGroupe(groupe, {
      menu: menuVu,
      sections: sectionsDepuisPostes(production.postes),
      aPreciser: rubriquesAPreciser(rubriques, production.aChoisir),
      prixModele,
    });
  }, [degustation, effectif, production, menuVu, groupe, lireMenu]);
  // Joindre le client, avec ce qui est réservé, dans sa langue.
  const client = { ...brouillonDe(groupe), dates: [dateDuSejour(jours)] };
  const numero = client.telephone.replace(/[^0-9+]/g, '');
  const message = { suite: report ? 'reportee' : groupe.annule ? 'annulee' : 'groupe', maison, etablissementNom: etablissement?.nom || '' };
  const voirDegustation = peutReserverDegustation && groupe.typeGroupe === 'mariage' && !groupe.annule;

  async function choisirStatut(statut) {
    if (statut === groupe.statut || statutEnCours) return;
    setStatutEnCours(true);
    try {
      const { error } = await onStatut(groupe.id, statut);
      if (error) notify(error, 'error');
    } finally {
      setStatutEnCours(false);
    }
  }

  const donneesPretes = menusStatus === 'ready' && cuisine.status === 'ready';

  function exporterFiche() {
    if (menusStatus !== 'ready') { notify('Le menu est encore en cours de chargement.', 'info'); return; }
    const { payload, filename } = payloadFicheGroupe({
      groupe, menu: menuVu, production: avecChoix ? { ...production, postes: postesMenu } : null, ajuste, servis: effectif.servis,
    });
    pdfUtils.exportGroupeMenuPdf(payload, { etablissement, filename }).catch(() => {});
  }

  function exporterCourses() {
    if (!donneesPretes) { notify('La liste est encore en cours de calcul.', 'info'); return; }
    if (!liste.items.length) { notify('Vous n’avez aucun ingrédient à lister pour ces choix.', 'info'); return; }
    const entete = enTeteCourses(groupe);
    const remarques = [];
    if (production.aChoisir.length) {
      remarques.push({
        label: 'Pas encore choisi',
        texte: `${production.aChoisir.join(', ')} : absents du calcul.`,
      });
    }
    if (estimation) {
      remarques.push({
        label: 'Répartition estimée',
        texte: 'Quantités par plat non saisies. Convives répartis à parts égales.',
      });
    }
    if (liste.nonChiffres.length) {
      remarques.push({
        label: 'À commander à la main',
        texte: `Ces plats n’ont pas de fiche technique. Ils ne sont pas inclus dans le calcul. ${liste.nonChiffres.join(' ; ')}`,
      });
    }
    if (liste.aVerifier.length) {
      remarques.push({
        label: 'Fiches à compléter',
        texte: `Nombre de portions manquant, fiches non comptées : ${liste.aVerifier.join(', ')}.`,
      });
    }
    const payload = { ...payloadCoursesPdf({ liste, titre: entete.titre, sousTitre: entete.sousTitre }), remarques };
    pdfUtils.exportCommandePdf(payload, { etablissement, filename: entete.filename }).catch(() => {});
  }

  return (
    <div
      className="modal-full-overlay"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 1000, padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="modal-full"
        style={{
          background: 'var(--surface)', width: 720, maxWidth: '100%', maxHeight: '92vh',
          borderRadius: 'var(--r-xl)', display: 'flex', flexDirection: 'column',
          boxShadow: 'var(--sh-lg)', overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={fen.entete}>
          <div style={{ minWidth: 0 }}>
            <div style={fen.titre}><NomGroupe g={groupe} />, <span data-no-translate="">{groupe.nom}</span></div>
            <div style={fen.sousTitre}>
              {dateComplete(groupe.dateEvenement)}{groupe.heure ? ` à ${groupe.heure}` : ''}, {groupe.nbPax} <span>{groupe.nbPax > 1 ? 'couverts' : 'couvert'}</span>
              {menuVu?.nom ? `, ${menuVu.nom}` : ''}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="ui-fermer" style={fen.fermer}>×</button>
        </div>

        <div style={fen.corps}>
        <div style={fen.colonne}>
          {jamaisOuverte && (
            <div style={st.vide} data-groupe-jamais-ouverte="">
              Cette fiche n’a pas encore été ouverte sur cet appareil.
            </div>
          )}
          {!jamaisOuverte && (<>
          {horsLigne && (
            <div style={{ ...st.encart, ...st.encartAttention }} data-groupe-hors-ligne="">
              {lu.texte}{lu.valeur && <> <span data-no-translate>{lu.valeur}</span>.</>}
            </div>
          )}
          {report && (
            <div className="grp-appel" style={st.appelChoix} data-cadre data-groupe-reporte="">
              <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                <div style={{ fontWeight: 'var(--g3)' }}>Reporté, date à définir</div>
                <div style={{ color: 'var(--text2)', marginTop: 2 }}>Plats, devis et factures sont gardés.</div>
              </div>
              {canEdit && <Btn onClick={() => onNouvelleDate(report)} {...eteint}>Choisir la nouvelle date</Btn>}
            </div>
          )}
          {groupe.annule && !report && (
            <div style={{ ...st.encart, ...st.encartDanger }}>
              <span>Le groupe a été annulé.</span>{canEdit && <> <span>Vous pouvez le rétablir dans « Gérer ».</span></>}
            </div>
          )}

          {/* ── État de préparation ── */}
          {!groupe.annule && (
            <div>
              <div
                className="mots" data-tuto="groupe-statut" style={horsLigne ? st.eteint : undefined}
                role="radiogroup" aria-label="État de préparation"
                aria-describedby={horsLigne ? 'groupe-fiche-reseau' : undefined}
              >
                {statutsActifs(groupe.statut).map((sid) => {
                  const m = metaStatut(sid);
                  return (
                    <button
                      key={sid} type="button" role="radio" aria-checked={groupe.statut === sid}
                      disabled={statutEnCours || horsLigne}
                      title={horsLigne ? 'Disponible avec le réseau.' : undefined}
                      onClick={() => choisirStatut(sid)}
                    >
                      <span aria-hidden="true" className="grp-point" style={{ color: m.barre }} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <div style={st.trace}>
                {groupe.statut === 'a_lire' && (groupe.modifieAt
                  ? `Modifié le ${horodatage(groupe.modifieAt)} : à relire par la brigade.`
                  : 'La brigade n’a pas encore consulté ces informations.')}
                {groupe.statut !== 'a_lire' && groupe.luAt
                  && `Lu par ${userDisplayName(groupe.luPar)} le ${horodatage(groupe.luAt)}`}
                {groupe.statut === 'pret' && groupe.pretAt
                  && `${groupe.luAt ? '. ' : ''}Préparé par ${userDisplayName(groupe.pretPar)} le ${horodatage(groupe.pretAt)}`}
              </div>
            </div>
          )}

          <SegmentedTabs
            tabs={[
              { id: 'fiche', label: 'Fiche' },
              { id: 'choix', label: 'Choix du client' },
              { id: 'courses', label: 'Liste de courses' },
              ...(ongletSupplementaire ? [{ id: ongletSupplementaire.id, label: ongletSupplementaire.label }] : []),
            ]}
            active={onglet}
            onChange={setOnglet}
          />

          {onglet === 'fiche' && (
            <>
              {ajuste && (
                <div className="grp-appel" style={st.appelChoix} data-cadre data-menu-ajuste="">
                  <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                    <div style={{ fontWeight: 'var(--g3)' }}>Menu ajusté au devis <span data-no-translate>{ajuste.devisNumero}</span></div>
                    <div style={{ fontSize: 12, marginTop: 2 }}>
                      {[
                        ajuste.retires.length ? `Retiré : ${ajuste.retires.map((l) => l.libelle).join(', ')}` : '',
                        ajuste.ajouts.length ? `Ajouté : ${ajuste.ajouts.map((l) => l.libelle).join(', ')}` : '',
                        effectif.servis.length ? `Servi à part : ${effectif.servis.map((m) => `${m.nom} (${m.nombre})`).join(', ')}` : '',
                      ].filter(Boolean).join('. ') || 'Menu du devis, à la place du menu modèle.'}
                    </div>
                  </div>
                  {canEdit && onRevenirModele && !groupe.annule && (
                    <Btn onClick={() => onRevenirModele(groupe)} {...eteint}>Revenir au menu modèle</Btn>
                  )}
                </div>
              )}
              {effectif.ecart === 'menu_change' && (
                <div style={{ ...st.encart, ...st.encartAttention }} data-menu-ecart="">
                  Le menu a changé depuis le devis <span data-no-translate>{groupe.menuPersonnalise?.devisNumero || ''}</span>. La cuisine voit le menu modèle.
                  {canEdit && onRevenirModele && !groupe.annule && !horsLigne && (
                    <> <button type="button" onClick={() => onRevenirModele(groupe)} style={st.lienBouton}>Oublier le menu du devis</button></>
                  )}
                </div>
              )}
              {/* Le chemin vers les choix, en tête de fiche tant que rien n'est
                  coché : sans lui, l'onglet passait inaperçu et l'on cherchait
                  les cases dans Menus. */}
              {canEdit && !groupe.annule && groupe.menuNumero && choixEstVide(groupe.choix) && (
                <div className="grp-appel" style={st.appelChoix} data-cadre>
                  <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                    <div style={{ fontWeight: 'var(--g3)' }}>Choix du client à cocher</div>
                    <div style={{ color: 'var(--text2)', marginTop: 2 }}>
                      Plats, apéritif, gâteau et mignardises.
                    </div>
                  </div>
                  <Btn onClick={() => setOnglet('choix')} {...eteint}>Cocher les choix du client</Btn>
                </div>
              )}
              {conflits.length > 0 && (
                <div style={{ ...st.encart, ...st.encartDanger }}>
                  <strong style={encadreTitreStyle('erreur')}>Allergènes présents dans le menu.</strong>{' '}
                  {conflits.map((c) => `${c.label} (${c.plats.join(', ')})`).join(' ; ')}.
                  {' '}À vérifier sur les fiches techniques.
                </div>
              )}
              {allergenes.length > 0 && allergiesMenu.nonVerifies.length > 0 && (
                <div style={{ ...st.encart, ...st.encartAttention }}>
                  Allergènes non vérifiés, plats sans fiche technique&nbsp;: {allergiesMenu.nonVerifies.join(' ; ')}.
                </div>
              )}
              {avecChoix && production.aChoisir.length > 0 && (
                <div style={{ ...st.encart, ...st.encartAttention }}>
                  Il vous reste à choisir {production.aChoisir.join(', ')}.
                </div>
              )}

              {(allergenes.length > 0 || groupe.allergiesNote) && (
                <div>
                  <div style={fen.rubrique}>Allergies et régimes</div>
                  {allergenes.length > 0 && (
                    <div style={st.allergenes}>
                      {allergenes.map((id, i) => <span key={id}>{i > 0 && ', '}<span>{labelAllergene(id)}</span></span>)}
                    </div>
                  )}
                  {groupe.allergiesNote && <div style={fen.texte}>{groupe.allergiesNote}</div>}
                </div>
              )}

              {groupe.modifications && (
                <div style={{ ...st.encart, ...st.encartAttention }}>
                  <div style={{ ...encadreTitreStyle('alerte'), marginBottom: 2 }}>Modifications du menu</div>
                  <div style={fen.texte}>{groupe.modifications}</div>
                </div>
              )}

              {demandesSpeciales.length > 0 && (
                <div data-demandes-speciales="">
                  <div style={fen.rubrique}>Demandes spéciales</div>
                  {demandesSpeciales.map((l) => (
                    <div key={l.id} style={fen.texte}>{l.libelle}</div>
                  ))}
                </div>
              )}

              {moments.length > 0 && (
                <div data-deroule="">
                  <div style={fen.rubrique}>Déroulé</div>
                  <div className="grp-menu grp-moments">
                    {moments.map((m) => (
                      <div key={m.id}>
                        <span className="grp-heures" data-no-translate="">{heuresDuMoment(m)}</span>
                        <div>
                          <p>
                            <b>{m.titre}</b>
                            <span>{[
                              !m.heure && !m.titre && !m.lieu && 'Heure à définir',
                              m.lieu,
                              m.nb && m.nb !== groupe.nbPax && <Fragment key="nb"><span data-no-translate="">{m.nb}</span> <span>{m.nb > 1 ? 'personnes' : 'personne'}</span></Fragment>,
                            ].filter(Boolean).map((x, i) => <Fragment key={i}>{i > 0 && ', '}<span>{x}</span></Fragment>)}</span>
                          </p>
                          {production.postes.filter((p) => p.moment === m.id).map((p) => (
                            <p key={p.ligneId}><span className="grp-plat">{p.libelle}</span><span>{mentionPoste(p)}</span></p>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(groupe.menuNumero || avecChoix || !menuEcrit(groupe)) && <div>
                <div className="grp-menu-tete">
                  <div style={{ ...fen.rubrique, margin: 0 }}>
                    <span>{motMenu(groupe) ? motMenu(groupe).replace(/^m/, 'M') : 'Menu'}</span>{menuVu?.nom ? <>, <span>{menuVu.nom}</span></> : null}
                  </div>
                  {canEdit && !groupe.annule && groupe.menuNumero && !choixEstVide(groupe.choix) && (
                    <Btn onClick={() => setOnglet('choix')} {...eteint}>Modifier les choix</Btn>
                  )}
                </div>
                {!groupe.menuNumero && <div style={st.vide}>Menu à définir.</div>}
                {avecChoix && (
                  <div className="grp-menu">
                    {parSection.map(([label, postes]) => (
                      <div key={label}>
                        <span>{label}</span>
                        <div>
                          {postes.map((p) => (
                            <p key={`${p.ligneId}-${p.vege ? 'v' : ''}`}>
                              <b>{p.libelle}</b>
                              <span>
                                {mentionPoste(p)}{p.emprunt ? ', pris dans un autre menu' : ''}
                                {origines.has(p.ligneId) ? `, ${marquePlat(origines.get(p.ligneId))}` : ''}
                              </span>
                            </p>
                          ))}
                        </div>
                      </div>
                    ))}
                    {ajuste && ajuste.retires.length > 0 && (
                      <div>
                        <span>Retiré au devis</span>
                        <div>{ajuste.retires.map((l) => <p key={l.id}><b style={st.platRetire}>{l.libelle}</b></p>)}</div>
                      </div>
                    )}
                  </div>
                )}
                {!avecChoix && groupe.menuNumero && sections.length > 0 && (
                  <div style={st.aide}>
                    Voici le menu de saison. Il vous reste à cocher les choix du client.
                  </div>
                )}
                {!avecChoix && groupe.menuNumero && !sections.length && (
                  <div style={st.vide}>
                    {menusStatus === 'ready'
                      ? "Ce menu n’a pas encore été composé (onglet Menus)."
                      : menusStatus === 'error' ? 'Le menu n’est pas disponible pour le moment. Vérifiez votre connexion.' : 'Nous chargeons le menu…'}
                  </div>
                )}
                {!avecChoix && sections.length > 0 && (
                  <div className="grp-menu">
                    {sections.map((sec) => (
                      <div key={sec.id}>
                        <span>{sec.label}</span>
                        <div>
                          {sec.lignes.map((l) => (
                            <p key={l.id} data-retire={l.retire ? '' : undefined}>
                              <b style={l.retire ? st.platRetire : undefined}>
                                {l.libelle}
                                {l.retire ? <span style={st.menuMention}>, retiré au devis</span> : null}
                                {!l.retire && origines.has(l.id) ? <span style={st.menuMention}>, {marquePlat(l)}</span> : null}
                                {Number(l.parPersonne) > 0 && Number(l.parPersonne) !== 1
                                  ? <span style={st.menuMention}>, {String(l.parPersonne).replace('.', ',')} par personne</span>
                                  : null}
                              </b>
                              {l.description && !l.retire && <small>{l.description}</small>}
                            </p>
                          ))}
                        </div>
                      </div>
                    ))}
                    {effectif.servis.map((m) => (
                      <div key={m.id}>
                        <span>{m.nom}, <span data-no-translate>{m.nombre}</span> {m.nombre > 1 ? 'couverts' : 'couvert'}</span>
                        <div>{m.lignes.filter((l) => ligneServieLe(l, groupe.dateEvenement)).map((l) => <p key={l.id}><b>{l.libelle}</b></p>)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>}

              {groupe.commentaires && (
                <div>
                  <div style={fen.rubrique}>Commentaires</div>
                  <div style={fen.texte}>{groupe.commentaires}</div>
                </div>
              )}

              {groupe.contact && (
                <div>
                  <div style={fen.rubrique}>Contact</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <div style={fen.texte} data-no-translate>{groupe.contact}</div>
                    {numero && <a className="dmg-appel" href={`tel:${numero}`} aria-label="Appeler" title="Appeler"><Phone size={20} strokeWidth={1.75} aria-hidden="true" /></a>}
                  </div>
                </div>
              )}
            </>
          )}

          {onglet === 'choix' && (
            <ChoixGroupe
              groupe={groupe}
              menu={menuVu}
              ajuste={ajuste}
              complements={complements}
              menus={menus}
              canEdit={canEdit && !groupe.annule && !horsLigne}
              voirPrix={voirPrix}
              onSave={onEnregistrerChoix}
            />
          )}

          {/* Devis, factures et paiements : en ligne seulement. */}
          {ongletSupplementaire && onglet === ongletSupplementaire.id && (
            horsLigne ? <div style={st.vide}>Disponible avec le réseau.</div> : ongletSupplementaire.rendu()
          )}

          {onglet === 'courses' && (
            <ListeCourses
              liste={liste} groupe={groupe} menu={menuVu} production={production} estimation={estimation}
              chargement={cuisine.status === 'loading' || menusStatus === 'loading'}
              indisponible={cuisine.status === 'error' || menusStatus === 'error'}
            />
          )}
          </>)}
        </div>
        </div>

        {!jamaisOuverte && (
        <div style={fen.pied}>
          {/* Seulement une fois barré : annuler d'abord, supprimer ensuite. */}
          <BoutonActions
            id="groupe-gerer" label="Gérer" titre="Gérer le groupe" sousTitre={<span data-no-translate="">{groupe.nom}</span>} style={fst.secondaire}
            sections={[{
              titre: 'Client',
              items: canEdit ? [
                numero && { titre: 'Appeler', detail: <span data-no-translate="">{client.telephone}</span>, onClick: () => { window.location.href = `tel:${numero}`; } },
                client.email && { titre: 'Envoyer un e-mail', detail: 'Récapitulatif de la réservation.', onClick: () => ouvrirEmail(client, message) },
                numero && !estFixe(client.telephone) && { titre: 'Envoyer un SMS', detail: 'Récapitulatif de la réservation.', onClick: () => ouvrirSms(client, message) },
              ] : [],
            }, {
              titre: 'Groupe',
              items: [
                voirDegustation && { titre: 'Réserver la dégustation', detail: 'Une table dans les réservations.', onClick: () => setDegustation(true), disabled: horsLigne },
                canEdit && { titre: 'Refaire ce groupe', detail: 'Nouvelle demande avec le même client et le même menu.', onClick: () => onRefaire(groupe) },
                canEdit && !groupe.annule && { titre: 'Reporter sans date', detail: 'Le client donnera sa nouvelle date plus tard.', onClick: () => onAnnuler(groupe, 'reporter'), disabled: horsLigne },
                canEdit && (groupe.annule
                  ? { titre: 'Rétablir le groupe', detail: 'À la même date.', onClick: () => onRetablir(groupe), disabled: horsLigne }
                  : { titre: 'Annuler le groupe', detail: 'Barré dans la liste. Il peut être rétabli.', danger: true, onClick: () => onAnnuler(groupe, 'annuler'), disabled: horsLigne }),
                canEdit && groupe.annule && onSupprimer && { titre: 'Supprimer définitivement', detail: 'La fiche et ses choix disparaissent.', danger: true, onClick: () => onSupprimer(groupe), disabled: horsLigne },
              ],
            }]}
          />
          <BoutonActions
            id="groupe-exporter" label="Exporter" titre="Exporter" sousTitre={<span data-no-translate="">{groupe.nom}</span>} style={{ ...fst.secondaire, marginLeft: 'auto' }}
            sections={[{
              items: [
                { titre: 'Menu PDF', detail: 'Fiche du groupe, plats et allergies', onClick: exporterFiche },
                { titre: 'Courses PDF', detail: 'Produits à commander pour ce groupe', onClick: exporterCourses },
              ],
            }]}
          />
          {canEdit && !groupe.annule && <Btn variant={onglet === 'choix' ? 'ghost' : 'primary'} onClick={() => onEdit(groupe)} {...eteint}>Modifier</Btn>}
          {horsLigne && (
            <div id="groupe-fiche-reseau" style={st.noteReseau}>Disponible avec le réseau.</div>
          )}
        </div>
        )}
        {/* Dans la carte de la fiche : les clics de la fenêtre (rendue en
            portail) s'arrêtent ici et ne referment pas la fiche. */}
        {degustation && sourceDegustation && (
          <DegustationFenetre
            etablissement={etablissement} source={sourceDegustation} voirPrix={voirPrix}
            onClose={() => setDegustation(false)}
            onCocherChoix={canEdit && !horsLigne ? () => { setDegustation(false); setOnglet('choix'); } : null}
          />
        )}
      </div>
    </div>
  );
}

function ListeCourses({ liste, groupe, menu, production, estimation, chargement, indisponible }) {
  if (chargement) return <div style={st.vide}>Calcul de la liste…</div>;
  // Une liste vide née d'une lecture en échec aurait l'air juste : on le dit.
  if (indisponible) return <div style={st.vide}>La liste n’est pas disponible pour le moment. Vérifiez votre connexion.</div>;
  // Les plats écrits dans le déroulé se commandent aussi, avec ou sans menu.
  const ecrits = production.postes.some((p) => p.moment);
  if (!groupe.menuNumero && !ecrits) return <div style={st.vide}>Choisissez d’abord un menu pour ce groupe.</div>;
  if (!(menu?.lignes || []).length && !ecrits) {
    return <div style={st.vide}>Ce menu n’a pas encore été composé : aucune liste à calculer.</div>;
  }
  const { adultes, enfants } = production.convives;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {groupe.menuNumero ? (
        <div style={fen.texte}>
          {enfants ? 'Les fiches des plats choisis donnent les quantités pour ' : 'Quantités pour '}
          <strong style={{ fontWeight: 'var(--g3)' }}>{adultes} convives</strong>
          {enfants ? `, arrondies au supérieur. Les ${enfants} enfants ont leur propre menu.` : ', d’après les fiches des plats choisis. Nous arrondissons au supérieur.'}
          {ecrits && <> <span>Les plats du déroulé suivent le nombre de leur moment.</span></>}
        </div>
      ) : <div style={fen.texte}>Quantités calculées sur les plats du déroulé, à partir des fiches techniques, arrondies au-dessus.</div>}

      {groupe.menuNumero && !(menu?.lignes || []).length ? (
        <div style={{ ...st.encart, ...st.encartAttention }}>{"Ce menu n’a pas encore été composé (onglet Menus)."}</div>
      ) : null}
      {production.aChoisir.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Ce choix reste à faire et n’entre pas encore dans le calcul ({production.aChoisir.join(', ')}).
        </div>
      )}
      {estimation && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Quantités par plat non saisies. Convives répartis à parts égales.
        </div>
      )}

      {liste.nonChiffres.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Ces plats n’ont pas de fiche technique. Pensez à les commander séparément. {liste.nonChiffres.join(' ; ')}
        </div>
      )}
      {liste.aVerifier.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Fiches sans nombre de portions, non comptées&nbsp;: {liste.aVerifier.join(', ')}.
        </div>
      )}
      {!liste.items.length && <div style={st.vide}>Vous n’avez aucun ingrédient à lister.</div>}

      {liste.groupes.map((g) => (
        <div key={g.categorie}>
          <div style={fen.rubrique}>{g.categorie}</div>
          <div className="grp-courses">
            {g.items.map((it) => (
              <div key={it.cle}><span>{it.nom}</span><b>{formatQuantiteCourses(it.besoin, it.unite)}</b></div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
const st = {
  trace: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 6, minHeight: 16 },
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  aide: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45, marginBottom: 8 },
  appelChoix: {
    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 16px',
    padding: '12px 14px', borderRadius: 'var(--r)', fontSize: 'var(--t2)', lineHeight: 1.45,
    background: 'var(--zone-demi)', color: 'var(--text)',
  },
  allergenes: { color: 'var(--danger-text)', fontSize: 'var(--t3)', fontWeight: 'var(--g3)', lineHeight: 1.35 },
  encart: { fontSize: 'var(--t2)', lineHeight: 1.5 },
  encartDanger: encadreStyle('erreur'),
  encartAttention: encadreStyle('alerte'),
  menuMention: { color: 'var(--text2)', fontWeight: 'var(--g1)' },
  platRetire: { color: 'var(--text2)', textDecoration: 'line-through' },
  lienBouton: { background: 'none', borderWidth: 0, padding: 0, minHeight: 32, color: 'var(--lien)', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 'var(--t2)' },
  // Hors ligne : action éteinte, lisible (0,65 au plus bas).
  eteint: { opacity: 0.65, cursor: 'not-allowed' },
  noteReseau: { flex: '1 1 100%', fontSize: 'var(--t1)', color: 'var(--text2)' },
};
