import React from 'react';

import { Btn, Panneau, ligneStyle } from '../../components/ui/index.jsx';
import { BoutonActions, Fenetre, Options, st as stF } from '../../components/ui/Fenetres.jsx';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { lireReglePourboiresBrute } from '../../hooks/usePlanningGroupes.js';
import { lireReglePourboires } from '../caisse/pourboires.js';
import { pls } from './Planning.styles.js';
import {
  ROLES_HORS_PLANNING, bilanSuppression, changementsRoles, ordreApresDeplacement, rolesDeCategorie,
} from './categoriesEquipe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Catégories de l'équipe (les groupes du planning), section de la page des
// réglages, espace Établissement et équipe (SectionsPlanning.jsx).
//
//   * Catégories : Salle et Cuisine au départ, puis celles de la maison.
//     Chacune a ses rôles d'office : une personne de ces rôles y entre sans
//     affectation. Créer, renommer, ordonner, supprimer et régler les rôles
//     d'office : le droit « Gérer les catégories de l'équipe » (canGerer,
//     même règle que la base). Une suppression dit ce qu'elle touche et fait
//     choisir une catégorie d'accueil.
//   * Personnes : chacune dans une catégorie ; « Selon le rôle » la remet dans
//     celle de son rôle. Qui gère le planning (canAffecter).
//   * Comptes de pointage partagés : un compte d'appareil (iPad du restaurant)
//     qui pointe l'arrivée et le départ des membres des catégories cochées.
//     Consultant et patron seulement (canPostes), comme en base.
//
// Avant la migration 20261211 (rolesModifiables faux) : rôles d'office lus
// de la famille, non réglables, Salle et Cuisine non supprimables.
// ─────────────────────────────────────────────────────────────────────────────

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

export default function GroupesModal({ groupesEtab, personnes, comptes, canGerer, canAffecter, canPostes, roles, etabId = null, signaler = null }) {
  const {
    groupes, groupeDe, affectations, rolesOffice, rolesModifiables, postesParCompte, peutSupprimer,
    creerGroupe, renommerGroupe, ordonnerGroupes, reglerRolesOffice, supprimerGroupe, affecter, reglerPoste,
  } = groupesEtab;
  const [enCours, setEnCours] = React.useState(null);
  // { type: 'ajout' } | { type: 'nom' | 'roles' | 'suppression', groupe }
  const [fenetre, setFenetre] = React.useState(null);
  const [compteAjoute, setCompteAjoute] = React.useState('');

  const ordreRoles = React.useMemo(() => Object.keys(roles || {}), [roles]);
  const libelleRole = React.useCallback((r) => roles?.[r]?.label || r, [roles]);
  // Rôles proposés comme rôles d'office : ceux de l'app qu'on planifie, plus
  // un rôle inconnu de cet écran déjà rangé en base (on ne le perd pas de vue).
  const rolesProposes = React.useMemo(() => {
    const liste = ordreRoles.filter((r) => !ROLES_HORS_PLANNING.includes(r));
    rolesOffice.forEach((_, r) => { if (!liste.includes(r)) liste.push(r); });
    return liste;
  }, [ordreRoles, rolesOffice]);
  const nomDe = React.useCallback((id) => groupes.find((g) => g.id === id)?.nom || '', [groupes]);

  const tries = React.useMemo(
    () => [...personnes].sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, 'fr')),
    [personnes]
  );
  const sansCategorie = personnes.filter((p) => !groupeDe(p)).length;
  const comptesPostes = comptes.filter((c) => postesParCompte.has(c.id));
  const comptesDisponibles = comptes.filter((c) => !postesParCompte.has(c.id));

  async function agir(cle, action) {
    if (enCours) return false;
    setEnCours(cle);
    try {
      const { error } = await action();
      if (error) { notifyLegacy(error, 'error'); return false; }
      signaler?.();
      return true;
    } finally {
      setEnCours(null);
    }
  }

  async function ajouterCategorie({ nom, roles: coches }) {
    let creee = null;
    const ok = await agir('nouvelle', async () => {
      const r = await creerGroupe(nom);
      creee = r.id || null;
      return r;
    });
    if (!ok) return false;
    if (creee && coches.length) {
      // La catégorie existe : un refus sur les rôles n'empêche pas de fermer.
      await agir(`roles-${creee}`, () => reglerRolesOffice(creee, coches));
    }
    return true;
  }

  async function deplacer(g, sens) {
    const ids = ordreApresDeplacement(groupes, g.id, sens);
    if (ids) await agir(`ordre-${g.id}`, () => ordonnerGroupes(ids));
  }

  async function supprimer(g, accueil) {
    let bilan = null;
    const ok = await agir(`suppr-${g.id}`, async () => {
      const r = await supprimerGroupe(g.id, accueil);
      bilan = r.bilan;
      return r;
    });
    if (!ok) return false;
    const detaches = Number(bilan?.postes_detaches) || 0;
    notifyLegacy(
      `Catégorie « ${g.nom} » supprimée.${detaches ? ` ${pluriel(detaches, 'compte partagé a', 'comptes partagés ont')} perdu ce rattachement.` : ''}`,
      'success'
    );
    return true;
  }

  async function ajouterCompte() {
    if (!compteAjoute || !groupes.length) return;
    // Premier rattachement : à la catégorie de son rôle s'il en a une, sinon à la première.
    const compte = comptes.find((c) => c.id === compteAjoute);
    const cible = groupeDe(compte) || groupes[0].id;
    const ok = await agir(`poste-${compteAjoute}`, () => reglerPoste(compteAjoute, cible, true));
    if (ok) setCompteAjoute('');
  }

  return (
    <div role="region" aria-label="Catégories de l'équipe" style={{ width: '100%', maxWidth: 560, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* ── Catégories ── */}
      <section style={s.section}>
        <div style={s.tete}>
          <div style={s.titre}>Catégories</div>
          {canGerer && (
            <Btn variant="primary" onClick={() => setFenetre({ type: 'ajout' })} disabled={!!enCours}>Ajouter une catégorie</Btn>
          )}
        </div>
        <p style={s.aide}>Chaque personne entre dans la catégorie de son rôle, sauf si vous la placez ailleurs plus bas.</p>
        <Panneau style={s.panneau}>
          {!groupes.length && <p style={{ ...s.aide, padding: '12px 0' }}>Aucune catégorie. Ajoutez-en une pour ranger l'équipe.</p>}
          {groupes.map((g, i) => {
            const nb = personnes.filter((p) => groupeDe(p) === g.id).length;
            const rolesG = rolesDeCategorie(rolesOffice, g.id, ordreRoles);
            const avant = groupes[i - 1];
            const apres = groupes[i + 1];
            return (
              <div key={g.id} style={{ ...ligneStyle({ derniere: i === groupes.length - 1 }), padding: '8px 0' }}>
                <span style={{ flex: '1 1 auto', minWidth: 0 }}>
                  <span style={s.nom}>{g.nom}</span>
                  <span style={s.detail}>{rolesG.length ? <>Rôles d'office : {rolesG.map(libelleRole).join(', ')}</> : "Aucun rôle d'office"}</span>
                </span>
                <span style={s.compte}>{nb} pers.</span>
                {canGerer && (
                  <BoutonActions
                    id={`categorie-${g.id}`}
                    label="Gérer"
                    ariaLabel={`Gérer la catégorie ${g.nom}`}
                    style={s.gerer}
                    disabled={!!enCours}
                    titre={g.nom}
                    sousTitre={pluriel(nb, 'personne', 'personnes')}
                    sections={[
                      {
                        items: [
                          { titre: 'Renommer', detail: 'Le nouveau nom s\'affiche partout : planning, caisse et rapports.', onClick: () => setFenetre({ type: 'nom', groupe: g }) },
                          rolesModifiables && { titre: "Rôles d'office", detail: 'Les rôles qui entrent dans cette catégorie sans affectation.', onClick: () => setFenetre({ type: 'roles', groupe: g }) },
                          avant && { titre: 'Monter', detail: `Passe avant ${avant.nom} dans le planning.`, onClick: () => deplacer(g, -1) },
                          apres && { titre: 'Descendre', detail: `Passe après ${apres.nom} dans le planning.`, onClick: () => deplacer(g, 1) },
                        ],
                      },
                      {
                        items: [
                          peutSupprimer(g) && { titre: 'Supprimer', detail: 'Vous voyez ce qu\'elle touche et vous choisissez où va son équipe.', danger: true, onClick: () => setFenetre({ type: 'suppression', groupe: g }) },
                        ],
                      },
                    ]}
                  />
                )}
              </div>
            );
          })}
        </Panneau>
        {sansCategorie > 0 && (
          <p style={s.aide}>{pluriel(sansCategorie, 'personne est', 'personnes sont')} sans catégorie.</p>
        )}
      </section>

      {/* ── Personnes ── */}
      <section style={s.section}>
        <div style={s.titre}>Qui est dans quelle catégorie</div>
        {!tries.length && <div style={s.aide}>Aucun équipier dans cet établissement.</div>}
        {tries.length > 0 && (
          <Panneau style={s.panneau}>
            {tries.map((p, i) => {
              const explicite = affectations.get(p.id);
              const actuel = groupeDe(p);
              const valeur = explicite && groupes.some((g) => g.id === explicite) ? explicite : '';
              const groupeRole = groupes.find((g) => g.id === rolesOffice.get(p.role));
              return (
                <div key={p.id} style={{ ...ligneStyle({ derniere: i === tries.length - 1 }), padding: '8px 0' }}>
                  <span style={{ flex: '1 1 auto', minWidth: 0 }}>
                    <span style={s.nom} data-no-translate>{p.prenom} {p.nom}</span>
                    <span style={s.detail}>{libelleRole(p.role)}</span>
                  </span>
                  {canAffecter ? (
                    <select
                      value={valeur}
                      disabled={enCours === `membre-${p.id}`}
                      onChange={(e) => agir(`membre-${p.id}`, () => affecter(p.id, e.target.value || null))}
                      style={{ ...pls.fieldInput, width: 'auto', maxWidth: '50%', minHeight: 44, flexShrink: 0 }}
                      aria-label={`Catégorie de ${p.prenom} ${p.nom}`}
                    >
                      <option value="">{groupeRole ? `Selon le rôle (${groupeRole.nom})` : 'Sans catégorie'}</option>
                      {groupes.map((g) => <option key={g.id} value={g.id}>{g.nom}</option>)}
                    </select>
                  ) : (
                    <span style={s.compte}>{nomDe(actuel) || 'Sans catégorie'}</span>
                  )}
                </div>
              );
            })}
          </Panneau>
        )}
      </section>

      {/* ── Comptes de pointage partagés ── */}
      {(canPostes || comptesPostes.length > 0) && (
        <section style={s.section}>
          <div style={s.titre}>Comptes de pointage partagés</div>
          <div style={s.aide}>
            Un compte partagé (par exemple l'iPad de la salle ou de la cuisine) peut pointer l'arrivée et le départ des membres des catégories cochées.
            Chacun garde son pointage sur son propre compte. Ces comptes n'apparaissent plus dans le planning.
          </div>
          {comptesPostes.length > 0 && (
            <Panneau style={s.panneau}>
              {comptesPostes.map((c, i) => {
                const rattaches = postesParCompte.get(c.id) || new Set();
                return (
                  <div key={c.id} style={{ ...ligneStyle({ derniere: i === comptesPostes.length - 1 }), padding: '8px 0', flexWrap: 'wrap' }}>
                    <span style={{ flex: '1 1 160px', minWidth: 0 }}>
                      <span style={s.nom} data-no-translate>{c.prenom} {c.nom}</span>
                      <span style={s.detail}>{c.email || libelleRole(c.role)}</span>
                    </span>
                    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {groupes.map((g) => {
                        const coche = rattaches.has(g.id);
                        return (
                          <label key={g.id} style={{ ...s.case, ...(coche ? s.caseOn : null), opacity: canPostes ? 1 : 0.7 }}>
                            <input
                              type="checkbox"
                              checked={coche}
                              disabled={!canPostes || enCours === `poste-${c.id}`}
                              onChange={() => agir(`poste-${c.id}`, () => reglerPoste(c.id, g.id, !coche))}
                            />
                            {g.nom}
                          </label>
                        );
                      })}
                    </span>
                  </div>
                );
              })}
            </Panneau>
          )}
          {canPostes && comptesDisponibles.length > 0 && (
            <div style={s.ajoutCompte}>
              <select value={compteAjoute} onChange={(e) => setCompteAjoute(e.target.value)} style={{ ...pls.fieldInput, flex: '1 1 auto', minWidth: 0, minHeight: 44 }} aria-label="Compte à rendre partagé">
                <option value="">Choisir un compte…</option>
                {comptesDisponibles.map((c) => <option key={c.id} value={c.id}>{c.prenom} {c.nom}{c.email ? ` (${c.email})` : ''}</option>)}
              </select>
              {/* Secondaire : une seule pilule sombre par écran, celle de la catégorie à ajouter. */}
              <Btn variant="ghost" style={{ flexShrink: 0 }} disabled={!compteAjoute || !!enCours} onClick={ajouterCompte}>Ajouter</Btn>
            </div>
          )}
          {canPostes && comptesPostes.length > 0 && (
            <div style={s.aide}>Pour retirer un compte partagé, décochez toutes ses catégories.</div>
          )}
        </section>
      )}

      {fenetre && fenetre.type !== 'suppression' && (
        <FenetreCategorie
          mode={fenetre.type}
          groupe={fenetre.groupe || null}
          groupes={groupes}
          rolesOffice={rolesOffice}
          rolesModifiables={rolesModifiables}
          rolesProposes={rolesProposes}
          libelleRole={libelleRole}
          nomDe={nomDe}
          onClose={() => setFenetre(null)}
          onValider={async ({ nom, roles: coches }) => {
            if (fenetre.type === 'ajout') return ajouterCategorie({ nom, roles: rolesModifiables ? coches : [] });
            if (fenetre.type === 'nom') return agir(`nom-${fenetre.groupe.id}`, () => renommerGroupe(fenetre.groupe.id, nom));
            return agir(`roles-${fenetre.groupe.id}`, () => reglerRolesOffice(fenetre.groupe.id, coches));
          }}
        />
      )}
      {fenetre?.type === 'suppression' && (
        <FenetreSuppression
          groupe={fenetre.groupe}
          groupes={groupes}
          etabId={etabId}
          personnes={personnes}
          affectations={affectations}
          rolesOffice={rolesOffice}
          postesParCompte={postesParCompte}
          comptes={comptes}
          ordreRoles={ordreRoles}
          libelleRole={libelleRole}
          onClose={() => setFenetre(null)}
          onSupprimer={(accueil) => supprimer(fenetre.groupe, accueil)}
        />
      )}
    </div>
  );
}

// Ajouter une catégorie (nom et rôles d'office), la renommer, ou régler ses
// rôles d'office. Un rôle déjà rangé ailleurs le dit : « Le rôle Serveur
// quitte Salle. »
function FenetreCategorie({ mode, groupe, groupes, rolesOffice, rolesModifiables, rolesProposes, libelleRole, nomDe, onClose, onValider }) {
  const avecNom = mode !== 'roles';
  const avecRoles = mode !== 'nom' && rolesModifiables;
  const [nom, setNom] = React.useState(groupe?.nom || '');
  const [coches, setCoches] = React.useState(() => new Set(groupe ? rolesDeCategorie(rolesOffice, groupe.id) : []));
  const [envoi, setEnvoi] = React.useState(false);
  const { quittent } = changementsRoles(rolesOffice, groupe?.id || null, [...coches]);
  const nomPropre = nom.trim();
  const doublon = avecNom && groupes.some((g) => g.id !== groupe?.id && g.nom.trim().toLowerCase() === nomPropre.toLowerCase());
  const peutValider = !envoi
    && (!avecNom || (nomPropre.length > 0 && !doublon))
    && (mode !== 'nom' || nomPropre !== groupe.nom);

  async function valider() {
    if (!peutValider) return;
    setEnvoi(true);
    const ok = await onValider({ nom: nomPropre, roles: [...coches] });
    setEnvoi(false);
    if (ok) onClose();
  }

  const basculer = (r) => setCoches((avant) => {
    const suite = new Set(avant);
    if (suite.has(r)) suite.delete(r); else suite.add(r);
    return suite;
  });

  const titre = mode === 'ajout' ? 'Ajouter une catégorie' : mode === 'nom' ? 'Renommer la catégorie' : "Rôles d'office";
  return (
    <Fenetre
      id="categorie-equipe"
      titre={titre}
      sousTitre={mode === 'ajout' ? null : groupe.nom}
      onClose={onClose}
      pied={(
        <>
          <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={valider} disabled={!peutValider}>{mode === 'ajout' ? 'Ajouter' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      {avecNom && (
        <label style={s.bloc}>
          <span style={stF.label}>Nom</span>
          <input
            type="text"
            maxLength={40}
            value={nom}
            autoFocus
            onChange={(e) => setNom(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') valider(); }}
            placeholder="Ex. Plonge, Spa, Réception"
            style={stF.champ}
          />
          {doublon && <span style={stF.remarque}>Une catégorie porte déjà ce nom.</span>}
        </label>
      )}
      {avecRoles && (
        <div style={s.bloc}>
          <span style={stF.label}>Rôles d'office</span>
          <span style={stF.remarque}>Une personne de ces rôles entre ici d'office, sauf si vous la placez ailleurs.</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {rolesProposes.map((r) => {
              const coche = coches.has(r);
              const ailleurs = rolesOffice.get(r) && rolesOffice.get(r) !== groupe?.id ? nomDe(rolesOffice.get(r)) : '';
              return (
                <label key={r} style={{ ...s.case, ...(coche ? s.caseOn : null) }} title={ailleurs ? `Aujourd'hui : ${ailleurs}` : undefined}>
                  <input type="checkbox" checked={coche} onChange={() => basculer(r)} />
                  {libelleRole(r)}
                </label>
              );
            })}
          </div>
          {quittent.map((q) => (
            <span key={q.role} style={stF.remarque}>{`Le rôle ${libelleRole(q.role)} quitte ${nomDe(q.depuis)}.`}</span>
          ))}
        </div>
      )}
      {mode === 'ajout' && !rolesModifiables && (
        <span style={stF.remarque}>Les rôles d'office se régleront une fois la mise à jour de la base posée.</span>
      )}
    </Fenetre>
  );
}

// Supprimer une catégorie : ce qu'elle touche, puis la catégorie d'accueil.
function FenetreSuppression({ groupe, groupes, etabId, personnes, affectations, rolesOffice, postesParCompte, comptes, ordreRoles, libelleRole, onClose, onSupprimer }) {
  const [regle, setRegle] = React.useState(null);
  const [accueil, setAccueil] = React.useState(null); // null : pas encore choisi
  const [envoi, setEnvoi] = React.useState(false);

  React.useEffect(() => {
    let vivant = true;
    lireReglePourboiresBrute(etabId).then((brute) => { if (vivant) setRegle(lireReglePourboires(brute)); });
    return () => { vivant = false; };
  }, [etabId]);

  const bilan = bilanSuppression({ groupeId: groupe.id, personnes, affectations, rolesOffice, groupes, postesParCompte, reglePourboires: regle, ordreRoles });
  const autres = groupes.filter((g) => g.id !== groupe.id);
  const nomCompte = (id) => { const c = comptes.find((x) => x.id === id); return c ? `${c.prenom} ${c.nom}`.trim() : 'un compte'; };
  const choixFait = bilan.vide || accueil !== null;

  const lignes = [];
  if (bilan.affectees.length) lignes.push(`${pluriel(bilan.affectees.length, 'personne y est placée', 'personnes y sont placées')} à la main.`);
  if (bilan.parRole.length) lignes.push(bilan.parRole.length > 1 ? `${bilan.parRole.length} personnes y entrent par leur rôle.` : '1 personne y entre par son rôle.');
  if (bilan.roles.length) lignes.push(`Rôles d'office : ${bilan.roles.map(libelleRole).join(', ')}.`);
  if (bilan.comptes.length) lignes.push(`Comptes de pointage partagés : ${bilan.comptes.map(nomCompte).join(', ')}.`);
  if (bilan.pourboires) lignes.push('La règle de partage des pourboires de la caisse cite cette catégorie. Elle passera à revoir : vous la corrigerez dans Réglages, Caisse, Pourboires.');

  async function confirmer() {
    if (!choixFait || envoi) return;
    setEnvoi(true);
    const ok = await onSupprimer(accueil || null);
    setEnvoi(false);
    if (ok) onClose();
  }

  return (
    <Fenetre
      id="categorie-suppression"
      titre={`Supprimer « ${groupe.nom} » ?`}
      onClose={onClose}
      pied={(
        <>
          <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
          <Btn variant="danger" onClick={confirmer} disabled={!choixFait || envoi}>Supprimer</Btn>
        </>
      )}
    >
      {bilan.vide ? (
        <p style={stF.apercu}>Rien n'est rattaché à cette catégorie : aucune personne, aucun rôle d'office, aucun compte partagé.</p>
      ) : (
        <>
          <div style={s.bloc}>
            <span style={stF.label}>Ce qu'elle touche</span>
            {lignes.map((l) => <span key={l} style={stF.apercu}>{l}</span>)}
          </div>
          <div style={s.bloc}>
            <span style={stF.label}>Où va son équipe</span>
            <Options
              nom="Catégorie d'accueil"
              valeur={accueil}
              onChange={setAccueil}
              options={[
                ...autres.map((g) => ({
                  v: g.id,
                  label: `Tout faire passer dans ${g.nom}`,
                  detail: "Les personnes placées ici, les rôles d'office et les comptes partagés y passent.",
                })),
                {
                  v: '',
                  label: "Sans catégorie d'accueil",
                  detail: 'Les personnes placées ici reviennent à la catégorie de leur rôle. Celles qui y entraient par leur rôle restent sans catégorie. Les comptes partagés perdent ce rattachement.',
                },
              ]}
            />
          </div>
        </>
      )}
      <span style={stF.remarque}>Les horaires et les heures pointées ne changent pas : ils appartiennent aux personnes.</span>
    </Fenetre>
  );
}

const s = {
  section: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
  tete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  titre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  aide: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  // Carte imbriquée dans la carte de la section : garde son filet, perd son ombre.
  panneau: { padding: '0 14px', boxShadow: 'none' },
  nom: { display: 'block', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  detail: { display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.4 },
  compte: { fontSize: 'var(--t1)', color: 'var(--text2)', flexShrink: 0 },
  gerer: { ...stF.secondaire, padding: '0 14px', flexShrink: 0 },
  bloc: { display: 'flex', flexDirection: 'column', gap: 6 },
  ajoutCompte: { display: 'flex', alignItems: 'center', gap: 10 },
  case: {
    display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 12px', borderRadius: 'var(--r)', fontSize: 'var(--t2)',
    cursor: 'pointer', background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)', color: 'var(--text)',
  },
  caseOn: { background: 'var(--selection)', borderColor: 'var(--onglet)', color: 'var(--lien)', fontWeight: 'var(--g2)' },
};
