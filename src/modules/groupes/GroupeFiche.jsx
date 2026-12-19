import { useMemo, useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { SegmentedTabs, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { pdfUtils } from '../../services/pdf.js';
import { libelleDerniereLecture } from '../../services/offline/lecturesHorsLigne.js';
import { labelAllergene, sortAllergenes } from '../../utils/allergenes.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import ChoixGroupe from './ChoixGroupe.jsx';
import DegustationFenetre from './DegustationFenetre.jsx';
import { choixEstVide, ligneServieLe, lignesLibresRemplies, mentionPoste, rubriquesDuChoix } from './choixMenu.js';
import { rubriquesAPreciser, sectionsDepuisPostes, sourceDepuisGroupe } from './degustation.js';
import { menuEffectif, productionEffective } from './devis/menuPersonnalise.js';
import {
  allergenesEnConflit, computeListeCourses, formatQuantiteCourses, payloadCoursesPdf,
} from './listeCourses.js';
import { dateComplete, enTeteCourses, payloadFicheGroupe } from './pdfGroupe.js';
import { NUMERO_COMPLEMENTS, libelleGroupe, lignesParSection, metaStatut, statutsActifs } from './typesGroupe.js';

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
  onStatut, onEnregistrerChoix, onEdit, onAnnuler, onSupprimer, onClose, ongletInitial = 'fiche',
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
    Number(n) === NUMERO_COMPLEMENTS ? complements : (t === groupe.typeGroupe && Number(n) === Number(groupe.menuNumero) ? menu : null)
  )), [menuDe, menu, complements, groupe.typeGroupe, groupe.menuNumero]);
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
  const production = useMemo(
    () => productionEffective({ groupe, menuDe: lireMenu, menus }),
    [groupe, lireMenu, menus]
  );
  // Choix saisis, ou menu entièrement servi (apéro dînatoire) : la fiche
  // montre la production. Sinon, le menu de la saison en attendant.
  const avecChoix = !choixEstVide(groupe.choix)
    || (production.postes.length > 0 && production.aChoisir.length === 0);
  // Lignes libres du choix du client : la brigade en lit le texte, sans prix.
  const demandesSpeciales = useMemo(
    () => lignesLibresRemplies(groupe.choix).filter((l) => l.libelle.trim()),
    [groupe.choix]
  );
  const parSection = useMemo(() => {
    const map = new Map();
    production.postes.forEach((p) => {
      if (!map.has(p.sectionLabel)) map.set(p.sectionLabel, []);
      map.get(p.sectionLabel).push(p);
    });
    return [...map.entries()];
  }, [production]);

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
      typeGroupe: groupe.typeGroupe, dateISO: groupe.dateEvenement,
    });
    const prixModele = groupe.menuNumero ? lireMenu(groupe.typeGroupe, groupe.menuNumero)?.prixPax : null;
    return sourceDepuisGroupe(groupe, {
      menu: menuVu,
      sections: sectionsDepuisPostes(production.postes),
      aPreciser: rubriquesAPreciser(rubriques, production.aChoisir),
      prixModele,
    });
  }, [degustation, effectif, production, menuVu, groupe, lireMenu]);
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
      groupe, menu: menuVu, production: avecChoix ? production : null, ajuste, servis: effectif.servis,
    });
    pdfUtils.exportGroupeMenuPdf(payload, { etablissement, filename }).catch(() => {});
  }

  function exporterCourses() {
    if (!donneesPretes) { notify('La liste est encore en cours de calcul.', 'info'); return; }
    if (!liste.items.length) { notify('Aucun ingrédient à lister pour ces choix.', 'info'); return; }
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
        texte: 'Les quantités par plat du plan de table ne sont pas encore saisies : convives répartis à parts égales.',
      });
    }
    if (liste.nonChiffres.length) {
      remarques.push({
        label: 'À commander à la main',
        texte: `Plats sans fiche technique, absents du calcul : ${liste.nonChiffres.join(' ; ')}.`,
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
          borderRadius: 14, display: 'flex', flexDirection: 'column',
          boxShadow: '0 20px 60px rgba(0,0,0,0.2)', overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Liseré à la couleur de l'état : la fiche se reconnaît avant d'être lue */}
        <div style={{ height: 5, background: meta.barre, flexShrink: 0 }} />

        <div style={st.entete}>
          <div style={{ minWidth: 0 }}>
            <div style={st.titre}>{libelleGroupe(groupe.typeGroupe, groupe.menuNumero)}, {groupe.nom}</div>
            <div style={st.sousTitre}>
              {dateComplete(groupe.dateEvenement)}{groupe.heure ? ` à ${groupe.heure}` : ''}, {groupe.nbPax} couvert{groupe.nbPax > 1 ? 's' : ''}
              {menuVu?.nom ? `, menu ${menuVu.nom}` : ''}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="ui-fermer" style={st.fermer}>×</button>
        </div>

        <div style={st.corps}>
        <div style={st.colonne}>
          {jamaisOuverte && (
            <div style={st.vide} data-groupe-jamais-ouverte="">
              Cette fiche n'a pas encore été ouverte sur cet appareil.
            </div>
          )}
          {!jamaisOuverte && (<>
          {horsLigne && (
            <div style={{ ...st.encart, ...st.encartAttention }} data-groupe-hors-ligne="">
              {lu.texte}{lu.valeur && <> <span data-no-translate>{lu.valeur}</span>.</>}
            </div>
          )}
          {groupe.annule && (
            <div style={{ ...st.encart, ...st.encartDanger }}>
              Ce groupe est annulé : il reste barré dans « groupes annulés ».
              {canEdit && ' Vous pouvez le rétablir'}
              {canEdit && onSupprimer && ' ou le supprimer définitivement'}
              {canEdit && '.'}
            </div>
          )}

          {/* ── État de préparation ── */}
          {!groupe.annule && (
            <div>
              <div
                style={{ ...st.selecteur, ...(horsLigne ? st.eteint : null) }}
                role="radiogroup" aria-label="État de préparation"
                aria-describedby={horsLigne ? 'groupe-fiche-reseau' : undefined}
              >
                {statutsActifs(groupe.statut).map((sid) => {
                  const m = metaStatut(sid);
                  const actif = groupe.statut === sid;
                  return (
                    <button
                      key={sid} type="button" role="radio" aria-checked={actif}
                      disabled={statutEnCours || horsLigne}
                      title={horsLigne ? 'Disponible avec le réseau.' : undefined}
                      onClick={() => choisirStatut(sid)}
                      style={{
                        ...st.position,
                        ...(horsLigne ? { cursor: 'not-allowed' } : null),
                        ...(actif ? { background: m.fond, color: m.texte, borderColor: m.barre } : null),
                      }}
                    >
                      <span aria-hidden="true" style={{ ...st.pastilleEtat, background: m.barre }} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <div style={st.trace}>
                {groupe.statut === 'a_lire' && (groupe.modifieAt
                  ? `Modifié le ${horodatage(groupe.modifieAt)} : à relire par la brigade.`
                  : 'Pas encore lu par la brigade.')}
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
                <div style={st.appelChoix} data-cadre data-menu-ajuste="">
                  <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                    <div style={{ fontWeight: 700 }}>Menu ajusté au devis <span data-no-translate>{ajuste.devisNumero}</span></div>
                    <div style={{ fontSize: 12, marginTop: 2 }}>
                      {[
                        ajuste.retires.length ? `Retiré : ${ajuste.retires.map((l) => l.libelle).join(', ')}` : '',
                        ajuste.ajouts.length ? `Ajouté : ${ajuste.ajouts.map((l) => l.libelle).join(', ')}` : '',
                        effectif.servis.length ? `Servi à part : ${effectif.servis.map((m) => `${m.nom} (${m.nombre})`).join(', ')}` : '',
                      ].filter(Boolean).join('. ') || 'Le menu vendu au devis remplace le menu modèle pour ce groupe.'}
                    </div>
                  </div>
                  {canEdit && onRevenirModele && !groupe.annule && (
                    <button
                      type="button" onClick={() => onRevenirModele(groupe)} {...eteint}
                      style={{ ...st.bouton, flex: '0 0 auto', ...(horsLigne ? st.eteint : null) }}
                    >
                      Revenir au menu modèle
                    </button>
                  )}
                </div>
              )}
              {effectif.ecart === 'menu_change' && (
                <div style={{ ...st.encart, ...st.encartAttention }} data-menu-ecart="">
                  Le menu de ce groupe a changé depuis le devis <span data-no-translate>{groupe.menuPersonnalise?.devisNumero || ''}</span> : la cuisine lit le menu modèle.
                  {canEdit && onRevenirModele && !groupe.annule && !horsLigne && (
                    <> <button type="button" onClick={() => onRevenirModele(groupe)} style={st.lienBouton}>Oublier le menu du devis</button></>
                  )}
                </div>
              )}
              {/* Le chemin vers les choix, en tête de fiche : sans lui, l'onglet
                  passait inaperçu et l'on cherchait les cases dans Menus. */}
              {canEdit && !groupe.annule && groupe.menuNumero && (
                choixEstVide(groupe.choix) ? (
                  <div style={st.appelChoix} data-cadre>
                    <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                      <div style={{ fontWeight: 700 }}>Les choix du client ne sont pas encore cochés.</div>
                      <div style={{ fontSize: 12, marginTop: 2 }}>
                        Plats, apéritif, gâteau et mignardises se cochent dans « Choix du client ».
                      </div>
                    </div>
                    <button
                      type="button" onClick={() => setOnglet('choix')} {...eteint}
                      style={{ ...st.bouton, ...st.boutonPrincipal, flex: '0 0 auto', ...(horsLigne ? st.eteint : null) }}
                    >
                      Cocher les choix du client
                    </button>
                  </div>
                ) : (
                  <button
                    type="button" onClick={() => setOnglet('choix')} {...eteint}
                    style={{ ...st.bouton, alignSelf: 'flex-start', flex: '0 0 auto', ...(horsLigne ? st.eteint : null) }}
                  >
                    Modifier les choix du client
                  </button>
                )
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
                  Allergènes non vérifiés, plats sans fiche technique : {allergiesMenu.nonVerifies.join(' ; ')}.
                </div>
              )}
              {avecChoix && production.aChoisir.length > 0 && (
                <div style={{ ...st.encart, ...st.encartAttention }}>
                  Pas encore choisi : {production.aChoisir.join(', ')}.
                </div>
              )}

              {(allergenes.length > 0 || groupe.allergiesNote) && (
                <div>
                  <div style={st.rubrique}>Allergies et régimes</div>
                  {allergenes.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: groupe.allergiesNote ? 8 : 0 }}>
                      {allergenes.map((id) => (
                        <span key={id} style={st.allergene}>{labelAllergene(id)}</span>
                      ))}
                    </div>
                  )}
                  {groupe.allergiesNote && <div style={st.texte}>{groupe.allergiesNote}</div>}
                </div>
              )}

              {groupe.modifications && (
                <div style={{ ...st.encart, ...st.encartAttention }}>
                  <div style={{ ...st.rubrique, ...encadreTitreStyle('alerte') }}>Modifications du menu</div>
                  <div style={st.texte}>{groupe.modifications}</div>
                </div>
              )}

              {demandesSpeciales.length > 0 && (
                <div data-demandes-speciales="">
                  <div style={st.rubrique}>Demandes spéciales</div>
                  {demandesSpeciales.map((l) => (
                    <div key={l.id} style={st.texte}>{l.libelle}</div>
                  ))}
                </div>
              )}

              <div>
                <div style={st.rubrique}>
                  {groupe.menuNumero ? `Menu n°${groupe.menuNumero}` : 'Menu'}{menuVu?.nom ? ` : ${menuVu.nom}` : ''}
                </div>
                {!groupe.menuNumero && <div style={st.vide}>Menu à définir.</div>}
                {avecChoix && (
                  <div style={st.menu}>
                    {parSection.map(([label, postes]) => (
                      <div key={label}>
                        <div style={st.menuSection}>{label}</div>
                        {postes.map((p) => (
                          <div key={`${p.ligneId}-${p.vege ? 'v' : ''}`} style={{ marginBottom: 4 }}>
                            <div style={st.menuPlat}>{p.libelle}</div>
                            <div style={st.menuNote}>
                              {mentionPoste(p)}{p.emprunt ? ', pris dans un autre menu' : ''}
                              {origines.has(p.ligneId) ? `, ${marquePlat(origines.get(p.ligneId))}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                    {ajuste && ajuste.retires.length > 0 && (
                      <div>
                        <div style={st.menuSection}>Retiré au devis</div>
                        {ajuste.retires.map((l) => (
                          <div key={l.id} style={{ ...st.menuPlat, ...st.platRetire }}>{l.libelle}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {!avecChoix && groupe.menuNumero && sections.length > 0 && (
                  <div style={st.aide}>
                    Choix du client pas encore saisis : voici le menu de la saison (onglet « Choix du client » pour cocher).
                  </div>
                )}
                {!avecChoix && groupe.menuNumero && !sections.length && (
                  <div style={st.vide}>
                    {menusStatus === 'ready'
                      ? "Ce menu n'a pas encore été composé (onglet Menus)."
                      : menusStatus === 'error' ? 'Menu indisponible pour le moment (connexion ?).' : 'Chargement du menu…'}
                  </div>
                )}
                {!avecChoix && sections.length > 0 && (
                  <div style={st.menu}>
                    {sections.map((sec) => (
                      <div key={sec.id}>
                        <div style={st.menuSection}>{sec.label}</div>
                        {sec.lignes.map((l) => (
                          <div key={l.id} style={{ marginBottom: 4 }} data-retire={l.retire ? '' : undefined}>
                            <div style={l.retire ? { ...st.menuPlat, ...st.platRetire } : st.menuPlat}>
                              {l.libelle}
                              {l.retire ? <span style={st.menuMention}>, retiré au devis</span> : null}
                              {!l.retire && origines.has(l.id) ? <span style={st.menuMention}>, {marquePlat(l)}</span> : null}
                              {Number(l.parPersonne) > 0 && Number(l.parPersonne) !== 1
                                ? <span style={st.menuMention}>, {String(l.parPersonne).replace('.', ',')} par personne</span>
                                : null}
                            </div>
                            {l.description && !l.retire && <div style={st.menuNote}>{l.description}</div>}
                          </div>
                        ))}
                      </div>
                    ))}
                    {effectif.servis.map((m) => (
                      <div key={m.id}>
                        <div style={st.menuSection}>{m.nom}, <span data-no-translate>{m.nombre}</span> {m.nombre > 1 ? 'couverts' : 'couvert'}</div>
                        {m.lignes.filter((l) => ligneServieLe(l, groupe.dateEvenement)).map((l) => (
                          <div key={l.id} style={{ marginBottom: 4 }}><div style={st.menuPlat}>{l.libelle}</div></div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {groupe.commentaires && (
                <div>
                  <div style={st.rubrique}>Commentaires</div>
                  <div style={st.texte}>{groupe.commentaires}</div>
                </div>
              )}

              {groupe.contact && (
                <div>
                  <div style={st.rubrique}>Contact</div>
                  <div style={st.texte} data-no-translate>{groupe.contact}</div>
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
        <div style={st.pied}>
          <button type="button" onClick={exporterFiche} style={st.bouton}>Menu PDF</button>
          <button type="button" onClick={exporterCourses} style={st.bouton}>Courses PDF</button>
          {voirDegustation && (
            <button
              type="button" onClick={() => setDegustation(true)} {...eteint} data-groupe-degustation=""
              style={{ ...st.bouton, ...(horsLigne ? st.eteint : null) }}
            >
              Réserver la dégustation
            </button>
          )}
          {canEdit && !groupe.annule && (
            <button
              type="button" onClick={() => onEdit(groupe)} {...eteint}
              style={{ ...st.bouton, ...st.boutonPrincipal, ...(horsLigne ? st.eteint : null) }}
            >
              Modifier
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => onAnnuler(groupe, !groupe.annule)}
              {...eteint}
              style={{ ...st.bouton, ...(groupe.annule ? null : st.boutonDanger), ...(horsLigne ? st.eteint : null) }}
            >
              {groupe.annule ? 'Rétablir le groupe' : 'Annuler le groupe'}
            </button>
          )}
          {/* Seulement une fois barré : annuler d'abord, supprimer ensuite. */}
          {canEdit && groupe.annule && onSupprimer && (
            <button
              type="button"
              onClick={() => onSupprimer(groupe)}
              {...eteint}
              style={{ ...st.bouton, ...st.boutonDanger, ...(horsLigne ? st.eteint : null) }}
            >
              Supprimer définitivement
            </button>
          )}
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
  if (indisponible) return <div style={st.vide}>Liste indisponible pour le moment (connexion ?).</div>;
  if (!groupe.menuNumero) return <div style={st.vide}>Choisissez d'abord un menu pour ce groupe.</div>;
  if (!(menu?.lignes || []).length) {
    return <div style={st.vide}>Ce menu n'a pas encore été composé : aucune liste à calculer.</div>;
  }
  const { adultes, enfants } = production.convives;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={st.texte}>
        Quantités calculées sur les plats choisis, pour <strong style={{ fontWeight: 700 }}>{adultes} convives</strong>
        {enfants ? ` (les ${enfants} enfants ont leur menu à part)` : ''}, à partir des fiches techniques, arrondies au-dessus.
      </div>

      {production.aChoisir.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Pas encore choisi, absent du calcul : {production.aChoisir.join(', ')}.
        </div>
      )}
      {estimation && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Quantités par plat du plan de table pas encore saisies : convives répartis à parts égales en attendant.
        </div>
      )}

      {liste.nonChiffres.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Plats sans fiche technique, absents du calcul et à commander à la main : {liste.nonChiffres.join(' ; ')}.
        </div>
      )}
      {liste.aVerifier.length > 0 && (
        <div style={{ ...st.encart, ...st.encartAttention }}>
          Fiches sans nombre de portions, non comptées : {liste.aVerifier.join(', ')}.
        </div>
      )}
      {!liste.items.length && <div style={st.vide}>Aucun ingrédient à lister.</div>}

      {liste.groupes.map((g) => (
        <div key={g.categorie}>
          <div style={st.rubrique}>{g.categorie}</div>
          <div style={st.tableau}>
            {g.items.map((it, i) => (
              <div key={it.cle} style={{ ...st.ligneCourse, ...(i % 2 ? st.ligneCourseAlt : null) }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{it.nom}</span>
                <span style={st.quantite}>{formatQuantiteCourses(it.besoin, it.unite)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const st = {
  entete: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
    padding: '14px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0,
  },
  titre: { fontWeight: 700, fontSize: 17, fontFamily: 'var(--font-serif)', color: 'var(--text)', lineHeight: 1.25 },
  sousTitre: { fontSize: 13, color: 'var(--text2)', marginTop: 3 },
  fermer: {
    background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', flexShrink: 0,
    color: 'var(--text2)', padding: 4, lineHeight: 1, minWidth: 44,
  },
  // Bloc scrollable ; la colonne flex vit à l'intérieur (st.colonne). Poser le
  // flex ici ferait rétrécir les enfants à overflow non visible (onglets,
  // tableaux arrondis) dès que la modale atteint sa hauteur maximale.
  corps: { flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '16px 20px' },
  colonne: { display: 'flex', flexDirection: 'column', gap: 16 },
  pied: {
    display: 'flex', flexWrap: 'wrap', gap: 8, flexShrink: 0,
    padding: '12px 20px', borderTop: '1px solid var(--border)',
  },
  selecteur: { display: 'flex', gap: 6 },
  // borderWidth / borderStyle / borderColor : la position active surcharge
  // borderColor, la base ne peut donc pas être écrite en raccourci `border`.
  position: {
    flex: '1 1 0', minWidth: 0, minHeight: 48, padding: '8px 6px', borderRadius: 10, cursor: 'pointer',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
    fontSize: 13, fontWeight: 700, fontFamily: 'var(--font)',
    borderWidth: 2, borderStyle: 'solid', borderColor: 'var(--border)',
    background: 'var(--bg)', color: 'var(--text2)',
  },
  pastilleEtat: { width: 9, height: 9, borderRadius: 5, flexShrink: 0 },
  trace: { fontSize: 12, color: 'var(--text2)', marginTop: 6, minHeight: 16 },
  rubrique: {
    fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase',
    color: 'var(--text3)', marginBottom: 6,
  },
  texte: { fontSize: 14, color: 'var(--text)', lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  vide: { fontSize: 13, color: 'var(--text2)', fontStyle: 'italic' },
  aide: { fontSize: 12, color: 'var(--text2)', lineHeight: 1.45, marginBottom: 8 },
  appelChoix: {
    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12,
    padding: '12px 14px', borderRadius: 10, fontSize: 13, lineHeight: 1.45,
    background: 'var(--accent-light)', color: 'var(--text)', border: '1px solid var(--accent-bd)',
  },
  allergene: {
    padding: '5px 11px', borderRadius: 16, fontSize: 13, fontWeight: 700,
    background: 'var(--danger-bg)', color: 'var(--danger-text)', border: '1px solid var(--danger-bd)',
  },
  // Encadrés de statut : filet gauche au ton, sans fond ni coins (Encadre).
  encart: { paddingTop: 2, paddingBottom: 2, fontSize: 13, lineHeight: 1.5 },
  encartDanger: encadreStyle('erreur'),
  encartAttention: encadreStyle('alerte'),
  menu: {
    padding: '14px 16px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--border)',
    display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'center',
  },
  menuSection: {
    fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase',
    color: 'var(--text3)', marginBottom: 4,
  },
  menuPlat: { fontSize: 15, fontFamily: 'var(--font-serif)', color: 'var(--text)', lineHeight: 1.35 },
  menuMention: { fontSize: 12, fontFamily: 'var(--font)', color: 'var(--text2)' },
  menuNote: { fontSize: 12, color: 'var(--text2)', fontStyle: 'italic', lineHeight: 1.4 },
  platRetire: { color: 'var(--text3)', textDecoration: 'line-through' },
  lienBouton: { background: 'none', border: 'none', padding: 0, minHeight: 32, color: 'var(--lien)', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'var(--font)', fontSize: 13 },
  tableau: { border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' },
  ligneCourse: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    padding: '9px 12px', fontSize: 14, color: 'var(--text)', background: 'var(--surface)',
  },
  ligneCourseAlt: { background: 'var(--bg)' },
  quantite: { flexShrink: 0, fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--accent)', whiteSpace: 'nowrap' },
  bouton: {
    flex: '1 1 auto', minHeight: 44, padding: '9px 14px', borderRadius: 8, cursor: 'pointer',
    fontSize: 13, fontWeight: 500, fontFamily: 'var(--font)',
    background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)',
  },
  boutonPrincipal: { background: 'var(--accent)', color: 'var(--on-accent)', border: '1px solid var(--accent)' },
  boutonDanger: { background: 'var(--danger-bg-soft)', color: 'var(--danger-text)', border: '1px solid transparent' },
  // Hors ligne : action éteinte, lisible (0,65 au plus bas, direction Galet).
  eteint: { opacity: 0.65, cursor: 'not-allowed' },
  noteReseau: { flex: '1 1 100%', fontSize: 'var(--t1)', color: 'var(--text2)' },
};
