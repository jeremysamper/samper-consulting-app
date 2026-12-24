import React from 'react';
import { Btn, Compte, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, Options, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { lireReglePourboiresBrute } from '../../hooks/usePlanningGroupes.js';
import ListeTriable from '../caisse/ListeTriable.jsx';
import { lireReglePourboires } from '../caisse/pourboires.js';
import { ui } from '../compte/sections/reglagesUi.jsx';
import { ROLES_HORS_PLANNING, bilanSuppression, changementsRoles, rolesDeCategorie } from './categoriesEquipe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Catégories de l'équipe (les groupes du planning), section de la page des
// réglages, espace Établissement et équipe (SectionsPlanning.jsx).
//
//   * Catégories : Salle et Cuisine au départ, puis celles de la maison, dans
//     l'ordre du planning (glisser pour le changer). Toucher une catégorie
//     ouvre son nom et ses rôles d'office : une personne de ces rôles y entre
//     sans affectation. Le droit « Gérer les catégories de l'équipe »
//     (canGerer, même règle que la base). Une suppression dit ce qu'elle
//     touche et fait choisir une catégorie d'accueil.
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
const memes = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export default function GroupesModal({ groupesEtab, personnes, comptes, canGerer, canAffecter, canPostes, roles, etabId = null, signaler = null }) {
  const {
    groupes, groupeDe, affectations, rolesOffice, rolesModifiables, postesParCompte, peutSupprimer,
    creerGroupe, renommerGroupe, ordonnerGroupes, reglerRolesOffice, supprimerGroupe, affecter, reglerPoste,
  } = groupesEtab;
  const [enCours, setEnCours] = React.useState(null);
  // { type: 'categorie' | 'suppression' | 'compte', groupe | compte (null : neuf) }
  const [fenetre, setFenetre] = React.useState(null);
  const fermer = () => setFenetre(null);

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
      if (error) { notify(error, 'error'); return false; }
      signaler?.();
      return true;
    } finally {
      setEnCours(null);
    }
  }

  // Une catégorie neuve, ou le nom et les rôles d'office d'une autre.
  async function garderCategorie(g, { nom, roles: coches }) {
    let id = g?.id || null;
    if (!g || nom !== g.nom) {
      const ok = await agir('nom', async () => {
        const r = await (g ? renommerGroupe(g.id, nom) : creerGroupe(nom));
        id = id || r.id || null;
        return r;
      });
      if (!ok) return false;
    }
    if (!rolesModifiables || !id || memes(coches, g ? rolesDeCategorie(rolesOffice, g.id) : [])) return true;
    const ok = await agir('roles', () => reglerRolesOffice(id, coches));
    // La catégorie neuve existe : un refus sur les rôles n'empêche pas de fermer.
    return ok || !g;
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
    notify(
      detaches
        ? `Catégorie « ${g.nom} » supprimée. ${pluriel(detaches, 'compte partagé a', 'comptes partagés ont')} perdu ce rattachement.`
        : `La catégorie « ${g.nom} » a été supprimée.`,
      'success'
    );
    return true;
  }

  // Les catégories qu'un compte partagé pointe : une écriture par changement.
  async function garderCompte(compteId, voulues) {
    const avant = postesParCompte.get(compteId) || new Set();
    for (const g of groupes) {
      const voulu = voulues.has(g.id);
      if (voulu !== avant.has(g.id) && !(await agir(`poste-${compteId}`, () => reglerPoste(compteId, g.id, voulu)))) return false;
    }
    return true;
  }

  return (
    <div role="region" aria-label="Catégories de l’équipe" style={ui.liste}>
      <section className="groupe" style={{ paddingTop: 0 }}>
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="Catégories" n={groupes.length} /></h2>
          {canGerer && <Btn ariaLabel="Ajouter une catégorie" disabled={!!enCours} onClick={() => setFenetre({ type: 'categorie', groupe: null })}>Ajouter</Btn>}
        </div>
        {!groupes.length && <p className="phrase">Vous n’avez pas encore de catégorie. Vous pouvez en créer une pour organiser votre équipe.</p>}
        <ListeTriable
          items={groupes} cle={(g) => g.id} desactive={!canGerer || groupes.length < 2}
          onOrdonner={(ids) => agir('ordre', () => ordonnerGroupes(ids))}
          rendu={(g) => {
            const nb = personnes.filter((p) => groupeDe(p) === g.id).length;
            const rolesG = rolesDeCategorie(rolesOffice, g.id, ordreRoles);
            return (
              <Rangee
                titre={g.nom} data-categorie={g.id} onClick={canGerer ? () => setFenetre({ type: 'categorie', groupe: g }) : null}
                detail={rolesG.length ? rolesG.map(libelleRole).join(', ') : "Vous n’avez pas défini de rôle par défaut."}
                droite={<><span data-no-translate="">{nb}</span> <span>{nb > 1 ? 'personnes' : 'personne'}</span></>}
              />
            );
          }}
        />
        {sansCategorie > 0 && <p className="phrase" data-ton="warning">{pluriel(sansCategorie, 'personne est', 'personnes sont')} sans catégorie.</p>}
      </section>

      <section className="groupe">
        <div className="groupe-tete"><h2 className="groupe-titre">Catégories de l’équipe</h2></div>
        {!tries.length && <p className="phrase">Vous n’avez aucun équipier dans cet établissement.</p>}
        <div className="bandes">
          {tries.map((p) => {
            const explicite = affectations.get(p.id);
            const valeur = explicite && groupes.some((g) => g.id === explicite) ? explicite : '';
            const groupeRole = groupes.find((g) => g.id === rolesOffice.get(p.role));
            return (
              <Rangee
                key={p.id} titre={`${p.prenom} ${p.nom}`} brut detail={libelleRole(p.role)} data-personne={p.id}
                geste={canAffecter ? (
                  <select
                    value={valeur} disabled={enCours === `membre-${p.id}`} aria-label={`Catégorie de ${p.prenom} ${p.nom}`}
                    onChange={(e) => agir(`membre-${p.id}`, () => affecter(p.id, e.target.value || null))}
                  >
                    <option value="">{groupeRole ? `Selon le rôle (${groupeRole.nom})` : 'Sans catégorie'}</option>
                    {groupes.map((g) => <option key={g.id} value={g.id}>{g.nom}</option>)}
                  </select>
                ) : <span className="rangee-detail">{nomDe(groupeDe(p)) || 'Sans catégorie'}</span>}
              />
            );
          })}
        </div>
        <Precisions titre="Catégorie par défaut">
          <p>Chacun suit la catégorie de son rôle, sauf si vous en choisissez une autre.</p>
        </Precisions>
      </section>

      {(canPostes || comptesPostes.length > 0) && (
        <section className="groupe">
          <div className="groupe-tete">
            <h2 className="groupe-titre">Comptes de pointage partagés</h2>
            {canPostes && comptesDisponibles.length > 0 && groupes.length > 0 && (
              <Btn ariaLabel="Ajouter un compte partagé" disabled={!!enCours} onClick={() => setFenetre({ type: 'compte', compte: null })}>Ajouter</Btn>
            )}
          </div>
          {!comptesPostes.length && <p className="phrase">Vous n’avez aucun compte partagé.</p>}
          <div className="bandes">
            {comptesPostes.map((c) => (
              <Rangee
                key={c.id} titre={`${c.prenom} ${c.nom}`} brut data-compte-partage={c.id} onClick={canPostes ? () => setFenetre({ type: 'compte', compte: c }) : null}
                detail={<><span>Pointe pour</span> <span>{groupes.filter((g) => postesParCompte.get(c.id)?.has(g.id)).map((g) => g.nom).join(', ')}</span></>}
              />
            ))}
          </div>
          <Precisions titre="Compte partagé">
            <p>Le compte partagé permet de pointer pour les catégories cochées. Chacun peut aussi utiliser son compte personnel.</p>
            <p>Un compte partagé n’apparaît plus dans le planning.</p>
          </Precisions>
        </section>
      )}

      {fenetre?.type === 'categorie' && (
        <FenetreCategorie
          key={fenetre.groupe?.id || 'neuve'}
          groupe={fenetre.groupe}
          groupes={groupes}
          rolesOffice={rolesOffice}
          rolesModifiables={rolesModifiables}
          rolesProposes={rolesProposes}
          libelleRole={libelleRole}
          nomDe={nomDe}
          onClose={fermer}
          onValider={(valeur) => garderCategorie(fenetre.groupe, valeur)}
          onSupprimer={fenetre.groupe && peutSupprimer(fenetre.groupe) ? () => setFenetre({ type: 'suppression', groupe: fenetre.groupe }) : null}
        />
      )}
      {fenetre?.type === 'suppression' && (
        <FenetreSuppression
          key={`suppression-${fenetre.groupe.id}`}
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
          onClose={fermer}
          onSupprimer={(accueil) => supprimer(fenetre.groupe, accueil)}
        />
      )}
      {fenetre?.type === 'compte' && (
        <FenetreCompte
          key={fenetre.compte?.id || 'nouveau'}
          compte={fenetre.compte}
          disponibles={comptesDisponibles}
          groupes={groupes}
          // Premier rattachement : à la catégorie de son rôle s'il en a une, sinon à la première.
          depart={(c) => (postesParCompte.has(c?.id) ? postesParCompte.get(c.id) : new Set([groupeDe(c) || groupes[0]?.id].filter(Boolean)))}
          onClose={fermer}
          onValider={garderCompte}
        />
      )}
    </div>
  );
}

// Une catégorie : son nom et ses rôles d'office. Un rôle déjà rangé ailleurs le
// dit : « Le rôle Serveur quitte Salle. »
function FenetreCategorie({ groupe, groupes, rolesOffice, rolesModifiables, rolesProposes, libelleRole, nomDe, onClose, onValider, onSupprimer }) {
  const depart = groupe ? rolesDeCategorie(rolesOffice, groupe.id) : [];
  const [nom, setNom] = React.useState(groupe?.nom || '');
  const [coches, setCoches] = React.useState(() => new Set(depart));
  const [envoi, setEnvoi] = React.useState(false);
  const { quittent } = changementsRoles(rolesOffice, groupe?.id || null, [...coches]);
  const nomPropre = nom.trim();
  const doublon = groupes.some((g) => g.id !== groupe?.id && g.nom.trim().toLowerCase() === nomPropre.toLowerCase());
  const change = !groupe || nomPropre !== groupe.nom || !memes([...coches], depart);
  const peutValider = !envoi && nomPropre.length > 0 && !doublon && change;

  async function valider(e) {
    e?.preventDefault();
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

  return (
    <Fenetre
      id="categorie-equipe"
      titre={groupe?.nom || 'Nouvelle catégorie'}
      onClose={onClose}
      pied={(
        <>
          {onSupprimer && <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={envoi} onClick={onSupprimer}>Supprimer</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" type="submit" form="categorie-equipe-form" disabled={!peutValider}>{groupe ? 'Enregistrer' : 'Ajouter'}</Btn>
        </>
      )}
    >
      <form id="categorie-equipe-form" onSubmit={valider} style={fen.colonne}>
        <label style={s.bloc}>
          <span style={fst.label}>Nom</span>
          <input
            type="text" maxLength={40} value={nom} autoFocus={!groupe} placeholder="Plonge, spa, réception" style={fst.champ}
            onChange={(e) => setNom(e.target.value)}
          />
          {doublon && <span className="phrase" data-ton="danger" role="alert">Une catégorie porte déjà ce nom.</span>}
        </label>
        {rolesModifiables ? (
          <div style={s.bloc}>
            <span style={fst.label} id="categorie-roles">Rôles ajoutés d&apos;office</span>
            <div className="cases" role="group" aria-labelledby="categorie-roles">
              {rolesProposes.map((r) => {
                const ailleurs = rolesOffice.get(r) && rolesOffice.get(r) !== groupe?.id ? nomDe(rolesOffice.get(r)) : '';
                return (
                  <label key={r}>
                    <input type="checkbox" checked={coches.has(r)} onChange={() => basculer(r)} />
                    <span>{libelleRole(r)}{ailleurs && <span className="cases-aide">{ailleurs}</span>}</span>
                  </label>
                );
              })}
            </div>
            {quittent.map((q) => <span key={q.role} style={fst.remarque}>{`Le rôle ${libelleRole(q.role)} quitte ${nomDe(q.depuis)}.`}</span>)}
          </div>
        ) : <span style={fst.remarque}>Le réglage des rôles n’est pas disponible pour le moment.</span>}
      </form>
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
  if (bilan.roles.length) lignes.push(`Rôles par défaut · ${bilan.roles.map(libelleRole).join(', ')}`);
  if (bilan.comptes.length) lignes.push(`Comptes de pointage partagés : ${bilan.comptes.map(nomCompte).join(', ')}.`);
  if (bilan.pourboires) lignes.push('Cette catégorie sert à répartir les pourboires. Revoyez la règle dans Réglages › Caisse › Pourboires.');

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
      titre={`Voulez-vous supprimer « ${groupe.nom} » ?`}
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="danger" onClick={confirmer} disabled={!choixFait || envoi}>Supprimer</Btn>
        </>
      )}
    >
      {bilan.vide ? (
        <p style={fen.texte}>Vous n’avez encore associé ni personne, ni rôle, ni compte partagé à cette catégorie.</p>
      ) : (
        <>
          <div style={s.bloc}>
            <span style={fst.label}>Éléments liés</span>
            {lignes.map((l) => <span key={l} style={fen.texte}>{l}</span>)}
          </div>
          <div style={s.bloc}>
            <span style={fst.label}>Nouvelle catégorie de l’équipe</span>
            <Options
              nom="Catégorie d'accueil"
              valeur={accueil}
              onChange={setAccueil}
              options={[
                ...autres.map((g) => ({
                  v: g.id,
                  label: g.nom,
                  detail: "Personnes, rôles et comptes partagés compris.",
                })),
                {
                  v: '',
                  label: "Sans catégorie d’accueil",
                  detail: 'Chacun reprend la catégorie de son rôle, s’il en a une. Les comptes partagés sont détachés.',
                },
              ]}
            />
          </div>
        </>
      )}
      <span style={fst.remarque}>Les horaires et les heures pointées ne changent pas.</span>
    </Fenetre>
  );
}

// Un compte partagé et les catégories pour lesquelles il pointe. Sans catégorie
// cochée, le compte n'est plus partagé.
function FenetreCompte({ compte, disponibles, groupes, depart, onClose, onValider }) {
  const [id, setId] = React.useState(compte?.id || '');
  const [coches, setCoches] = React.useState(() => new Set(compte ? depart(compte) : []));
  const [envoi, setEnvoi] = React.useState(false);

  const choisir = (neuf) => {
    setId(neuf);
    setCoches(new Set(neuf ? depart(disponibles.find((c) => c.id === neuf)) : []));
  };
  const basculer = (g) => setCoches((avant) => {
    const suite = new Set(avant);
    if (suite.has(g)) suite.delete(g); else suite.add(g);
    return suite;
  });
  async function valider(e) {
    e?.preventDefault();
    if (!id || envoi || (!compte && !coches.size)) return;
    setEnvoi(true);
    const ok = await onValider(id, coches);
    setEnvoi(false);
    if (ok) onClose();
  }

  return (
    <Fenetre
      id="compte-partage"
      titre={compte ? `${compte.prenom} ${compte.nom}` : 'Nouveau compte partagé'}
      brut={Boolean(compte)}
      sousTitre={compte ? 'Compte de pointage partagé' : null}
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" type="submit" form="compte-partage-form" disabled={!id || envoi || (!compte && !coches.size)}>{compte ? 'Enregistrer' : 'Ajouter'}</Btn>
        </>
      )}
    >
      <form id="compte-partage-form" onSubmit={valider} style={fen.colonne}>
        {!compte && (
          <label style={s.bloc}>
            <span style={fst.label}>Compte</span>
            <select value={id} onChange={(e) => choisir(e.target.value)} style={fst.champ}>
              <option value="">Choisir un compte…</option>
              {disponibles.map((c) => <option data-no-translate="" key={c.id} value={c.id}>{c.prenom} {c.nom}{c.email ? ` (${c.email})` : ''}</option>)}
            </select>
          </label>
        )}
        {id && (
          <div style={s.bloc}>
            <span style={fst.label} id="compte-partage-categories">Catégories à pointer</span>
            <div className="cases" role="group" aria-labelledby="compte-partage-categories">
              {groupes.map((g) => (
                <label key={g.id}><input type="checkbox" checked={coches.has(g.id)} onChange={() => basculer(g.id)} /><span>{g.nom}</span></label>
              ))}
            </div>
            {compte && !coches.size && <p className="phrase" data-ton="warning" role="status">Sans catégorie, ce compte n’est plus partagé.</p>}
          </div>
        )}
      </form>
    </Fenetre>
  );
}

const s = { bloc: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } };
