import React from 'react';
import { getDemoData, getRoleInfo } from '../../data/demoData.js';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { profileService } from '../../services/supabase.js';
import { useModuleLabels } from '../../hooks/useModuleLabels.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { sansComptesDemo } from '../../utils/comptesDemo.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import { ArrowLeft, Plus } from 'lucide-react';
import { Btn, Compte, Etat, GroupeListe, Precisions, encadreStyle } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { fen, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { usePageActive } from '../../components/parcours/pageActive.js';
import { messageErreur } from '../../utils/messageErreur.js';
import Interrupteur from './Interrupteur.jsx';
import { modulesDeLaPersonne, rangerEquipe, rangerModules } from './rangement.js';
import { departDuRole, ecartsDuRole, estAjustee, estReserveAUnAutreRole, etatModule, reglerAcces, reglerGeste } from './droits.js';
import FenetreCodePin from '../auth/FenetreCodePin.jsx';
import { gestesPermis, niveauSession, personnesPinMaison } from '../../services/postePartage.js';
import { estSessionPin } from '../../services/sessionAppareil.js';
import './roles.css';

// ═══════════════════════════════════════════════════════════════════════════
// RÔLES & ACCÈS : les comptes et leurs droits, personne par personne.
//
// L'équipe se lit en cases, une par personne, rangées par pôle (demande de
// Jérémy, 25.12.2026) : le nom, le rôle, les établissements et un interrupteur
// qui active ou désactive le compte. Une case touchée ouvre la fiche de la
// personne, qui porte tout le reste : son compte, puis pour chaque module un
// interrupteur (le module est dans son menu) et, quand il est ouvert, une case
// par geste en plus, dit en clair (droits.js).
//
// Le rôle reste le point de départ : ses droits (table `permissions`, complétés
// par les défauts du code) s'appliquent tant qu'on n'a rien changé. Une case
// changée n'enregistre que l'ÉCART de cette personne à son rôle (table
// `permissions_utilisateurs`) ; « Revenir aux droits du rôle » efface ses
// écarts. Le consultant voit et gère tout, il n'a rien à régler.
//
// Un rôle n'ouvre que les modules de son pôle et ceux de tous les pôles
// (utils/poles.js). La fiche suit cet ordre : son pôle, tous les pôles, puis les
// autres pôles, repliés. Un module qu'aucun de ses établissements n'utilise ne
// s'y montre pas (rangement.js).
// ═══════════════════════════════════════════════════════════════════════════

// Une case et son nom, dans la même cible de 44 px : une case nue se rate au
// doigt sur l'iPad, et le toucher raté passe pour un défaut.
function Case({ checked, disabled, onChange, texte }) {
  return (
    <label className="roles-case" data-eteinte={disabled ? '' : undefined}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} />
      <span>{texte}</span>
    </label>
  );
}

const Roles = ({ user, etablissement }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const { getLabelForModule } = useModuleLabels();
  const [rolePerms, setRolePerms] = React.useState(() => demoData.permissions || {});
  const [utilisateurs, setUtilisateurs] = React.useState(() => demoData.utilisateurs || []);
  // Écarts de chaque personne. null tant qu'ils ne sont pas lus : sans eux,
  // l'écran montrerait les droits du rôle et un clic écraserait des écarts
  // existants.
  const [ecartsParId, setEcartsParId] = React.useState(null);
  const [erreurEcarts, setErreurEcarts] = React.useState(false);
  // Établissements lus en base, avec leurs modules actifs. null tant qu'ils ne
  // sont pas lus : tous les modules se montrent alors.
  const [etabsLus, setEtabsLus] = React.useState(null);
  const [selectedId, setSelectedId] = React.useState(null);
  const [autresPoles, setAutresPoles] = React.useState(false);
  const [bascule, setBascule] = React.useState(null); // compte dont l'interrupteur s'enregistre
  const pageActive = usePageActive();
  const pageRef = React.useRef(null);
  const placeListe = React.useRef(0);
  // Mode PIN : « Code PIN » d'une personne, pour la maison ouverte, proposé
  // seulement pour qui la base laisse inviter (peut_inviter). La double
  // authentification et l'état du code sont relus à l'ouverture.
  const [codePin, setCodePin] = React.useState(null);
  const [pinsMaison, setPinsMaison] = React.useState([]);
  const etabCourantId = etablissement?.id != null ? String(etablissement.id) : null;
  const directionPin = user?.role === 'consultant' || user?.role === 'patron';
  React.useEffect(() => {
    if (!directionPin || !etabCourantId) { setPinsMaison([]); return undefined; }
    let actif = true;
    personnesPinMaison(etabCourantId)
      .then((liste) => { if (actif) setPinsMaison(liste); })
      .catch(() => { if (actif) setPinsMaison([]); });
    return () => { actif = false; };
  }, [directionPin, etabCourantId]);
  const peutInviterPin = (id) => pinsMaison.some((x) => String(x.user_id) === String(id) && x.peut_inviter === true);
  const ouvrirCodePin = async (u) => {
    const [niveau, pins] = await Promise.all([
      niveauSession(),
      personnesPinMaison(etabCourantId).catch(() => null),
    ]);
    if (pins) setPinsMaison(pins);
    const etat = (pins || pinsMaison).find((x) => String(x.user_id) === String(u.id));
    setCodePin({ personne: u, permis: gestesPermis(user?.role, niveau, estSessionPin(user?.id)), aPin: Boolean(etat?.a_un_pin) });
  };
  const [recherche, setRecherche] = React.useState('');
  const [editingUser, setEditingUser] = React.useState(null);
  const [showUserForm, setShowUserForm] = React.useState(false);
  // Téléphones saisis par chacun dans « Mon compte » (table profile_contacts) :
  // lecture seule ici, seul le titulaire modifie son numéro.
  const [phones, setPhones] = React.useState({});
  const canEdit = user.role === 'consultant';

  // Les écritures d'une même personne partent l'une après l'autre, et chacune
  // envoie l'état le plus récent : deux cases cochées vite ne peuvent pas
  // arriver dans le désordre et laisser en base l'avant-dernier état.
  const ecartsRef = React.useRef({});
  ecartsRef.current = ecartsParId || {};
  const fileRef = React.useRef({});
  const ecritureEnCoursRef = React.useRef({});
  const reloadRef = React.useRef(null);

  // ═══ Charger depuis Supabase + Realtime ═══
  React.useEffect(() => {
    if (!legacySB) return undefined;
    let vivant = true;

    const reload = async () => {
      try {
        const [profiles, perms, etabs, contacts] = await Promise.all([
          legacySB.db.listProfiles(),
          legacySB.db.listPermissions(),
          legacySB.db.listEtablissements().catch(() => null),
          // Un échec de lecture des numéros ne doit pas vider la liste des comptes.
          profileService.listContacts().catch((err) => { console.warn('[Roles] téléphones', err); return null; }),
        ]);
        if (!vivant) return;
        if (contacts) setPhones(contacts);
        if (etabs?.length) {
          setEtabsLus(etabs.map((e) => ({
            id: e.id, nom: e.nom, type: e.type, modulesActifs: Array.isArray(e.modules_actifs) ? e.modules_actifs : null,
          })));
        }
        const mapped = profiles.map(p => ({
          id: p.id, email: p.email, prenom: p.prenom, nom: p.nom,
          avatar: p.avatar || ((p.prenom?.[0] || '') + (p.nom?.[0] || '')).toUpperCase(),
          role: p.role, poste: p.poste,
          etablissementIds: p.etablissement_ids || [],
          actif: p.actif,
        }));
        setUtilisateurs(mapped);
        demoData.utilisateurs = mapped;
        if (perms && Object.keys(perms).length) {
          setRolePerms((prev) => ({ ...prev, ...perms }));
          demoData.permissions = { ...demoData.permissions, ...perms };
        }
      } catch (err) { console.error('[Roles reload]', err); }

      try {
        const ecarts = await legacySB.db.listPermissionsUtilisateurs();
        if (!vivant) return;
        // Une écriture en cours garde la main : la relecture ne doit pas
        // remettre à l'écran l'état d'avant le dernier clic.
        setEcartsParId((prev) => {
          if (!prev) return ecarts;
          const suite = { ...ecarts };
          for (const id of Object.keys(ecritureEnCoursRef.current)) {
            if (prev[id]) suite[id] = prev[id]; else delete suite[id];
          }
          return suite;
        });
        setErreurEcarts(false);
      } catch (err) {
        console.error('[Roles] droits personnels', err);
        if (vivant) setErreurEcarts(true);
      }
    };

    reloadRef.current = reload;
    reload();
    const unsub = legacySB.realtime.subscribeReload(['profiles', 'permissions', 'permissions_utilisateurs'], reload);
    return () => { vivant = false; unsub && unsub(); };
  }, []);

  // En mémoire seulement (B1-QA, D12) : rangée sur l'appareil, la liste des
  // comptes survivait à la déconnexion et se relisait dans la session suivante.
  React.useEffect(() => {
    demoData.utilisateurs = utilisateurs;
  }, [utilisateurs]);

  // ═══════════════ DROITS D'UNE PERSONNE ═══════════════
  function enregistrerEcarts(personne, suivant) {
    const id = personne.id;
    const avant = ecartsRef.current[id];
    const next = { ...ecartsRef.current };
    if (Object.keys(suivant).length) next[id] = suivant; else delete next[id];
    ecartsRef.current = next;
    setEcartsParId(next);
    ecritureEnCoursRef.current[id] = (ecritureEnCoursRef.current[id] || 0) + 1;
    fileRef.current[id] = (fileRef.current[id] || Promise.resolve()).then(async () => {
      try {
        await legacySB.db.setPermissionsUtilisateur(id, ecartsRef.current[id] || {});
      } catch (err) {
        notifyLegacy(`Nous n’avons pas pu enregistrer les droits de ${personne.prenom} ${personne.nom}. ${messageErreur(err, 'rôles')}`, 'error');
        const retour = { ...ecartsRef.current };
        if (avant && Object.keys(avant).length) retour[id] = avant; else delete retour[id];
        ecartsRef.current = retour;
        setEcartsParId(retour);
      } finally {
        ecritureEnCoursRef.current[id] -= 1;
        if (!ecritureEnCoursRef.current[id]) delete ecritureEnCoursRef.current[id];
      }
    });
  }

  // regle : (écarts actuels) => écarts suivants (droits.js).
  function changer(personne, regle) {
    if (!canEdit || !legacySB || ecartsParId === null) return;
    enregistrerEcarts(personne, regle(ecartsRef.current[personne.id] || {}));
  }

  function revenirAuRole(personne) {
    if (!canEdit || ecartsParId === null) return;
    if (!confirmLegacy(`Rendre à ${personne.prenom} ${personne.nom} les droits de son rôle (${getRoleInfo(personne.role).label}) ?`)) return;
    enregistrerEcarts(personne, ecartsDuRole(personne.role, ecartsRef.current[personne.id]));
  }

  // ═══════════════ USER CRUD ═══════════════
  const openNewUser = () => {
    setEditingUser({
      id: null, prenom: '', nom: '', email: '', password: '',
      role: 'cuisinier', poste: '', avatar: '',
      etablissementIds: [demoData.etablissements[0]?.id].filter(Boolean),
      actif: true,
    });
    setShowUserForm(true);
  };

  const openEditUser = (u) => { setEditingUser({ ...u, password: '', _originalEmail: u.email || '' }); setShowUserForm(true); };

  const saveUser = async () => {
    const u = editingUser;
    if (!u.prenom || !u.nom || !u.email) { alertLegacy('Prénom, nom et e-mail sont requis.'); return; }
    if (!u.etablissementIds || u.etablissementIds.length === 0) { alertLegacy('Attribuez au moins un établissement.'); return; }
    const avatar = u.avatar || (u.prenom[0] + u.nom[0]).toUpperCase();

    if (legacySB) {
      if (u.id) {
        // Mise à jour d'un profil existant
        const newEmail = u.email.trim().toLowerCase();
        const emailChanged = newEmail !== (u._originalEmail || '').trim().toLowerCase();
        const wantsPassword = !!(u.password && u.password.length);

        if (wantsPassword && u.password.length < 6) {
          alertLegacy('Choisissez un mot de passe d’au moins 6 caractères.');
          return;
        }

        // 1. Changement d'identifiants auth (e-mail / mot de passe) via Edge Function.
        //    Fait en premier : si ça échoue, on n'altère pas le profil.
        if (emailChanged || wantsPassword) {
          try {
            await legacySB.db.updateUserAuthViaEdge({
              user_id: u.id,
              email: emailChanged ? newEmail : undefined,
              password: wantsPassword ? u.password : undefined,
            });
          } catch (err) {
            notifyLegacy('Identifiants non mis à jour. ' + messageErreur(err, 'rôles'), 'error');
            return;
          }
        }

        // 2. Mise à jour des champs de profil.
        try {
          await legacySB.db.updateProfile(u.id, {
            prenom: u.prenom, nom: u.nom, email: newEmail,
            role: u.role, poste: u.poste, avatar,
            etablissement_ids: u.etablissementIds, actif: u.actif !== false,
          });
        } catch (err) { notifyLegacy(`Nous n’avons pas pu terminer la mise à jour. ${messageErreur(err, 'rôles')}`, 'error'); return; }

        if (emailChanged || wantsPassword) {
          const parts = [];
          if (emailChanged) parts.push('Email : ' + newEmail);
          if (wantsPassword) parts.push('Mot de passe : ' + u.password);
          alertLegacy(`Identifiants de ${u.prenom} ${u.nom} mis à jour.\n\nTransmettez-lui :\n${parts.join('\n')}`);
        }
      } else {
        // Nouveau compte : créer via Edge Function
        if (!u.password || u.password.length < 6) {
          alertLegacy('Choisissez un mot de passe de 6 caractères minimum.');
          return;
        }
        try {
          await legacySB.db.createUserViaEdge({
            email: u.email.trim().toLowerCase(),
            password: u.password,
            prenom: u.prenom, nom: u.nom,
            role: u.role, poste: u.poste || null,
            etablissement_ids: u.etablissementIds,
          });
          alertLegacy(`Compte de ${u.prenom} ${u.nom} créé.\n\nTransmettez-lui l’e-mail ${u.email} et le mot de passe\n${u.password}\n\nL’accès est immédiat.`);
        } catch (err) {
          notifyLegacy(`Nous n’avons pas pu créer le compte. ${messageErreur(err, 'rôles')}`, 'error');
          return;
        }
      }
    } else {
      // fallback local
      if (u.id) {
        setUtilisateurs(prev => prev.map(x => x.id === u.id ? { ...u, avatar } : x));
      } else {
        setUtilisateurs(prev => [...prev, { ...u, id: 'u' + Date.now(), avatar }]);
      }
    }

    setShowUserForm(false);
    setEditingUser(null);
  };

  // Le compte tel qu'il est enregistré, jamais le formulaire : un rôle changé
  // sans être enregistré ferait passer un consultant pour un cuisinier.
  const compteOuvert = editingUser?.id ? utilisateurs.find((x) => x.id === editingUser.id) || null : null;

  const deleteUser = async (u) => {
    if (u.id === user.id) { alertLegacy('Vous ne pouvez pas supprimer votre propre compte.'); return; }
    if (u.role === 'consultant') { notifyLegacy('Vous ne pouvez pas supprimer un compte consultant.', 'error'); return; }
    if (!confirmLegacy(
      `Supprimer définitivement le compte de connexion de ${u.prenom} ${u.nom} et toutes ses données ?`
    )) return;

    if (legacySB) {
      try {
        const res = await legacySB.db.deleteUserViaEdge(u.id);
        setUtilisateurs(prev => prev.filter(x => x.id !== u.id));
        setShowUserForm(false);
        setEditingUser(null);
        // Repli sans la fonction de suppression : seul le profil est parti.
        if (res?.method === 'db_fallback') notifyLegacy(res.message, 'warning');
      } catch (err) {
        notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'rôles')}`, 'error');
      }
    } else {
      setUtilisateurs(prev => prev.filter(x => x.id !== u.id));
    }
  };

  // Activer se fait d'un geste. Désactiver demande confirmation : la personne
  // perd son accès sur-le-champ, parfois en plein service.
  const basculerCompte = async (u) => {
    if (!canEdit || bascule || u.id === user.id) return;
    const newActif = u.actif === false;
    if (!newActif && !confirmLegacy(
      `Voulez-vous désactiver le compte « ${u.prenom} ${u.nom} » ? Cette personne ne pourra plus se connecter. Son historique reste.`
    )) return;
    setBascule(u.id);
    try {
      if (legacySB) await legacySB.db.updateProfile(u.id, { actif: newActif });
      setUtilisateurs(prev => prev.map(x => x.id === u.id ? { ...x, actif: newActif } : x));
      notifyLegacy(newActif ? 'Le compte est activé.' : 'Le compte est désactivé.', 'success');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu modifier le compte. ${messageErreur(err, 'rôles')}`, 'error');
    } finally {
      setBascule(null);
    }
  };

  const toggleEtabForUser = (etabId) => {
    const current = editingUser.etablissementIds || [];
    const next = current.includes(etabId) ? current.filter(id => id !== etabId) : [...current, etabId];
    setEditingUser({ ...editingUser, etablissementIds: next });
  };

  // ═══════════════ RENDU ═══════════════
  const nomsEtabs = (u) => (etabsLus || demoData.etablissements || []).filter((e) => u.etablissementIds?.includes(e.id)).map((e) => e.nom);
  // Un module réservé à d'autres rôles (Journal, KDS) ne s'ouvrirait pas : pas de ligne.
  const modulesDe = (u) => modulesDeLaPersonne((etabsLus || []).filter((e) => u.etablissementIds?.includes(e.id)))
    .filter((m) => !estReserveAUnAutreRole(u.role, m.permKey));
  const nbEtabs = (etabsLus || demoData.etablissements || []).length;
  const correspond = makeSearchMatcher(recherche);
  // L'équipe fictive de Démo ne se montre que dans Démo : ailleurs, une ligne dit
  // combien de comptes sont cachés.
  const visibles = sansComptesDemo(utilisateurs, etabCourantId);
  const nbCaches = (utilisateurs || []).length - visibles.length;
  const equipe = rangerEquipe(visibles
    .filter((u) => correspond(`${u.prenom || ''} ${u.nom || ''} ${u.email || ''} ${u.poste || ''} ${getRoleInfo(u.role).label} ${nomsEtabs(u).join(' ')}`)));
  const affichee = (utilisateurs || []).find((u) => u.id === selectedId) || null;

  const ouvrirFiche = (u) => {
    placeListe.current = pageRef.current?.closest('main')?.scrollTop || 0;
    setAutresPoles(false);
    setSelectedId(u.id);
  };
  const revenirEquipe = () => setSelectedId(null);
  useBackLayer(pageActive && Boolean(affichee), revenirEquipe, 'roles-fiche');
  // La fiche s'ouvre en haut ; au retour, l'équipe se retrouve là où elle était,
  // et le clavier sur la case quittée.
  const ficheId = affichee?.id || null;
  const ficheAvant = React.useRef(null);
  React.useLayoutEffect(() => {
    if (ficheAvant.current === ficheId) return;
    const page = pageRef.current;
    const defile = page?.closest('main');
    page?.querySelector(ficheId ? '.roles-tete-nom' : `[data-personne="${ficheAvant.current}"]`)?.focus({ preventScroll: true });
    if (defile) defile.scrollTop = ficheId ? 0 : placeListe.current;
    ficheAvant.current = ficheId;
  }, [ficheId]);

  const etablissementsDe = (u) => {
    const noms = nomsEtabs(u);
    if (!noms.length) return <span>Aucun établissement</span>;
    return nbEtabs > 1 && noms.length === nbEtabs ? <span>Tous les établissements</span> : <span data-no-translate>{noms.join(', ')}</span>;
  };
  const interrupteurCompte = (u) => (
    <Interrupteur
      checked={u.actif !== false}
      disabled={!canEdit || u.id === user.id || bascule === u.id}
      label="Compte actif"
      onChange={() => basculerCompte(u)}
    />
  );

  const caseDe = (u) => {
    const modules = modulesDe(u);
    const ecarts = (ecartsParId && ecartsParId[u.id]) || {};
    // Rien tant que les écarts et les établissements ne sont pas lus.
    const lu = u.role !== 'consultant' && ecartsParId !== null && etabsLus !== null;
    const depart = lu ? departDuRole(u.role, rolePerms) : null;
    const ouverts = lu ? modules.filter((m) => etatModule(u.role, depart, ecarts, m.permKey).acces).length : 0;
    return (
      <div key={u.id} className="roles-tuile" role="group" aria-labelledby={`roles-nom-${u.id}`} data-inactif={u.actif === false ? '' : undefined}>
        <button type="button" className="roles-tuile-ouvrir" data-personne={u.id} onClick={() => ouvrirFiche(u)}>
          <span className="roles-tuile-nom" id={`roles-nom-${u.id}`} data-no-translate>{u.prenom} {u.nom}</span>
          <span>{getRoleInfo(u.role).label}</span>
          <span className="roles-tuile-detail">{etablissementsDe(u)}</span>
          <span className="roles-tuile-detail">
            {u.actif === false ? <Etat>Compte inactif</Etat>
              : u.role === 'consultant' ? <span>Tous les modules</span>
                : lu && (
                  <>
                    <span data-no-translate>{ouverts}</span> <span>{ouverts > 1 ? 'modules ouverts' : 'module ouvert'}</span>
                    {estAjustee(u.role, depart, ecarts, modules) && <>, <span>ajustés</span></>}
                  </>
                )}
          </span>
        </button>
        {interrupteurCompte(u)}
      </div>
    );
  };

  let panneau = null;
  if (affichee) {
    const u = affichee;
    const role = getRoleInfo(u.role);
    const ecarts = (ecartsParId && ecartsParId[u.id]) || {};
    const modules = modulesDe(u);
    const { groupes, autres } = rangerModules(u.role, modules);
    const depart = departDuRole(u.role, rolePerms);
    const ajustee = estAjustee(u.role, depart, ecarts, modules);
    const estConsultant = u.role === 'consultant';
    const casesActives = canEdit && ecartsParId !== null && !estConsultant;
    const ouvert = (m) => etatModule(u.role, depart, ecarts, m.permKey).acces;
    // Un module d'un autre pôle ouvert à cette personne reste en vue.
    const autresEnVue = autresPoles ? autres : autres.filter(ouvert);

    const ligneModule = (m) => {
      const e = etatModule(u.role, depart, ecarts, m.permKey);
      const label = getLabelForModule(m.id, m.label);
      return (
        <div key={m.permKey} className="roles-module ligne-libre" role="group" aria-label={label}>
          <span className="rangee-corps">
            <span className="rangee-titre">{label}</span>
            {(m.pole || e.ajuste) && (
              <span className="rangee-detail">
                {m.pole && <span>{m.pole}</span>}{m.pole && e.ajuste && ', '}{e.ajuste && <span>ajusté pour cette personne</span>}
              </span>
            )}
          </span>
          <Interrupteur
            checked={e.acces}
            disabled={!casesActives}
            label={label}
            onChange={() => changer(u, (avant) => reglerAcces(u.role, depart, avant, m.permKey, !e.acces))}
          />
          {e.gestes.length > 0 && (
            <span className="roles-cases">
              {e.gestes.map((g) => (
                <Case
                  key={g.id}
                  texte={g.texte}
                  checked={g.actif}
                  disabled={!casesActives}
                  onChange={() => changer(u, (avant) => reglerGeste(u.role, depart, avant, m.permKey, g.id, !g.actif))}
                />
              ))}
            </span>
          )}
        </div>
      );
    };

    panneau = (
      <div className="roles-seule">
        <div className="roles-tete">
          <h2 className="roles-tete-nom" tabIndex={-1} data-no-translate>{u.prenom} {u.nom}</h2>
          <div className="roles-actif" role="group" aria-label="Compte">
            <span>{u.actif === false ? 'Compte inactif' : 'Compte actif'}</span>
            {interrupteurCompte(u)}
          </div>
        </div>

        <section className="groupe" aria-label="Compte">
          <div className="groupe-tete">
            <h2 className="groupe-titre">Compte</h2>
            {canEdit && (
              <span className="rangee-gestes">
                {!estConsultant && u.actif !== false && peutInviterPin(u.id) && <Btn onClick={() => ouvrirCodePin(u)}>Code PIN</Btn>}
                <Btn onClick={() => openEditUser(u)}>Modifier le compte</Btn>
              </span>
            )}
          </div>
          <div className="bandeau">
            <dl className="donnees">
              <dt>Rôle</dt><dd>{role.label}</dd>
              {u.poste && <><dt>Poste</dt><dd>{u.poste}</dd></>}
              <dt>Établissements</dt><dd>{etablissementsDe(u)}</dd>
              <dt>E-mail</dt><dd data-no-translate>{u.email}</dd>
              {phones[u.id] && <><dt>Téléphone</dt><dd><PhoneLink tel={phones[u.id]} /></dd></>}
            </dl>
          </div>
        </section>

        {/* ── Ses droits ── */}
        {estConsultant ? (
          <p className="phrase">Accès complet à tous les modules.</p>
        ) : (
          <>
            <div className="roles-depart">
              <p className="phrase">Allumez un module pour l’ajouter à son menu. Cochez ensuite ce que cette personne peut y faire.</p>
              {canEdit && ajustee && (
                <Btn onClick={() => revenirAuRole(u)} disabled={ecartsParId === null}>Revenir aux droits du rôle</Btn>
              )}
            </div>
            {erreurEcarts && (
              <div role="alert" className="bandeau-alerte" style={encadreStyle('erreur')}>
                <span>Droits indisponibles. Réessayez plus tard pour les modifier.</span>
                <Btn onClick={() => reloadRef.current?.()}>Réessayer</Btn>
              </div>
            )}
            {groupes.map((g) => (
              <GroupeListe key={g.id} titre={<Compte titre={g.label} n={ecartsParId === null ? '' : g.modules.filter(ouvert).length} />}>
                {g.modules.map(ligneModule)}
              </GroupeListe>
            ))}
            {autres.length > 0 && (
              <GroupeListe
                titre={<Compte titre="Autres pôles" n={ecartsParId === null ? '' : autres.filter(ouvert).length} />}
                outils={autres.some((m) => !ouvert(m)) && (
                  <Btn aria-expanded={autresPoles} onClick={() => setAutresPoles((v) => !v)}>{autresPoles ? 'Masquer' : 'Afficher'}</Btn>
                )}
              >
                {autresEnVue.length ? autresEnVue.map(ligneModule) : <p>Aucun module d’un autre pôle n’est ouvert.</p>}
              </GroupeListe>
            )}
            <Precisions titre="Droits des modules">
              <p>Chaque personne commence avec les droits de son rôle. Ce que vous changez ici ne vaut que pour elle.</p>
              <p>Un rôle ouvre les modules de son pôle et ceux de tous les pôles. Vous pouvez aussi ouvrir un module d’un autre pôle.</p>
              <p>Une case vide retire ce geste à la personne. Le reste du module lui reste ouvert.</p>
              <p>Un module que vous rallumez reprend les droits du rôle.</p>
              <p>Un module éteint dans l’établissement ne se montre pas ici.</p>
            </Precisions>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="roles-page" ref={pageRef}>
      <div className="pile">
        {affichee ? (
          <>
            <Btn style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={revenirEquipe}>
              <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>Toute l'équipe</span>
            </Btn>
            {panneau}
          </>
        ) : (
          <>
            <div className="pile-tete no-print tete-courte">
              <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher une personne" />
              {canEdit && <Btn variant="primary" onClick={openNewUser}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une personne</span></Btn>}
            </div>
            {!equipe.length && <p className="phrase">Nous n’avons trouvé aucune personne.</p>}
            {equipe.map((g) => (
              <section key={g.id} className="roles-groupe" aria-label={g.label}>
                <h2 className="groupe-titre"><Compte titre={g.label} n={g.personnes.length} /></h2>
                <div className="roles-tuiles">{g.personnes.map(caseDe)}</div>
              </section>
            ))}
            {nbCaches > 0 && (
              <p className="phrase roles-caches">
                <span data-no-translate>{nbCaches}</span> <span>{nbCaches > 1 ? 'comptes de démonstration sont cachés.' : 'compte de démonstration est caché.'}</span>{' '}
                <span>Choisissez l’établissement Démo pour voir son équipe.</span>
              </p>
            )}
          </>
        )}
      </div>

      {/* La page est un conteneur de requêtes : une fenêtre fixe s'y calerait sur
          la page, pas sur l'écran. Elle se rend au bout du document. */}
      {showUserForm && editingUser && (
        <Portail><div className="modal-full-overlay" style={ros.overlay} onClick={() => setShowUserForm(false)}>
          <div className="modal-full" style={ros.modal} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="roles-fenetre-titre">
            <div style={fen.enteteColle}>
              <div id="roles-fenetre-titre" style={fen.titre} data-no-translate={editingUser.id ? '' : undefined}>{editingUser.id ? `${editingUser.prenom} ${editingUser.nom}` : 'Ajouter une personne'}</div>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={() => setShowUserForm(false)}>×</button>
            </div>
            <div style={{ ...fen.corpsSuivi, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="roles-champs">
                <div><label style={stFenetre.label} htmlFor="roles-prenom">Prénom</label><input id="roles-prenom" type="text" style={stFenetre.champ} value={editingUser.prenom} onChange={e => setEditingUser({ ...editingUser, prenom: e.target.value })} /></div>
                <div><label style={stFenetre.label} htmlFor="roles-nom">Nom</label><input id="roles-nom" type="text" style={stFenetre.champ} value={editingUser.nom} onChange={e => setEditingUser({ ...editingUser, nom: e.target.value })} /></div>
                <div>
                  <label style={stFenetre.label} htmlFor="roles-email">E-mail</label>
                  <input id="roles-email" type="email" style={stFenetre.champ} value={editingUser.email} onChange={e => setEditingUser({ ...editingUser, email: e.target.value })} />
                </div>
                <div><label style={stFenetre.label} htmlFor="roles-poste">Poste</label><input id="roles-poste" type="text" style={stFenetre.champ} value={editingUser.poste} placeholder="Cheffe de partie" onChange={e => setEditingUser({ ...editingUser, poste: e.target.value })} /></div>
              </div>
              {editingUser.id && <p className="phrase" style={{ paddingBlock: 0 }}>L’e-mail sert aussi à se connecter.</p>}
              <div>
                <label style={{ ...stFenetre.label, display: 'block', marginBottom: 6 }} htmlFor="roles-passe">{editingUser.id ? 'Nouveau mot de passe' : 'Mot de passe temporaire'}</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <input id="roles-passe" type="text" style={{ ...stFenetre.champ, flex: 1, minWidth: 0 }} value={editingUser.password || ''} placeholder={editingUser.id ? 'Laissez ce champ vide pour garder la valeur actuelle.' : '6 caractères au moins'}
                    onChange={e => setEditingUser({ ...editingUser, password: e.target.value })} />
                  <Btn onClick={() => {
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
                    const pwd = Array.from({length:10}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
                    setEditingUser({ ...editingUser, password: pwd });
                  }}>Générer</Btn>
                </div>
                <p className="phrase" style={{ paddingBlock: '6px 0' }}>
                  {editingUser.id
                    ? 'À remplir seulement pour le changer, puis à transmettre à la personne.'
                    : 'Transmettez-le à la personne. Elle pourra le changer après sa première connexion.'}
                </p>
              </div>
              {/* Le rôle se choisit d'un toucher (même valeur écrite que
                  l'ancienne liste déroulante). */}
              <div>
                <h3 id="roles-choix-role" style={fen.rubrique}>Rôle</h3>
                <div role="radiogroup" aria-labelledby="roles-choix-role" className="cases">
                  {Object.entries(demoData.roles).map(([k, v]) => (
                    <label key={k} data-role-choix={k}>
                      <input type="radio" name="roles-role" checked={editingUser.role === k} onChange={() => setEditingUser({ ...editingUser, role: k })} />
                      <span>{v.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <h3 style={fen.rubrique}>Établissements</h3>
                <div className="cases">
                  {(demoData.etablissements || []).map(e => (
                    <label key={e.id}>
                      <input type="checkbox" checked={Boolean(editingUser.etablissementIds?.includes(e.id))} onChange={() => toggleEtabForUser(e.id)} />
                      <span><span data-no-translate>{e.nom}</span><span className="cases-aide">{e.type}</span></span>
                    </label>
                  ))}
                </div>
              </div>
              <div style={ros.pied}>
                {compteOuvert && compteOuvert.id !== user.id && compteOuvert.role !== 'consultant' && (
                  <Btn variant="danger" style={{ marginRight: 'auto', marginLeft: -8 }} onClick={() => deleteUser(compteOuvert)}>Supprimer le compte</Btn>
                )}
                <Btn onClick={() => setShowUserForm(false)}>Annuler</Btn>
                <Btn variant="primary" onClick={saveUser}>{editingUser.id ? 'Enregistrer' : 'Créer le compte'}</Btn>
              </div>
            </div>
          </div>
        </div></Portail>
      )}

      {codePin && (
        <FenetreCodePin
          personne={codePin.personne}
          etablissementId={etabCourantId}
          aPin={codePin.aPin}
          permis={codePin.permis}
          role={user?.role}
          onClose={() => setCodePin(null)}
          onCree={() => personnesPinMaison(etabCourantId).then(setPinsMaison).catch(() => {})}
        />
      )}
    </div>
  );
};

const ros = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
  modal: { ...fen.cadreDefilant, width: 640 },
  pied: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px 18px', marginTop: 4 },
};

export default Roles;
