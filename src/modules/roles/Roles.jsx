import React from 'react';
import { getDemoData, getRoleInfo } from '../../data/demoData.js';
import {
  manageableModules, getDefaultManageRoles, navItems, defaultPermissions, rolesEcritureBase, droitsAction,
} from '../moduleConfig.js';
import { alertLegacy, confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { profileService } from '../../services/supabase.js';
import { useModuleLabels } from '../../hooks/useModuleLabels.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import PhoneLink from '../../components/PhoneLink.jsx';
import { ArrowLeft, Plus } from 'lucide-react';
import { Btn, Compte, Etat, GroupeListe, Precisions, encadreStyle } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { BoutonActions, fen, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { ESPACES, MODULES_GLOBAUX, espacesDuModule } from '../../utils/espaces.js';
import { messageErreur } from '../../utils/messageErreur.js';
import Interrupteur, { LigneInterrupteur } from './Interrupteur.jsx';
import FenetreCodePin from '../auth/FenetreCodePin.jsx';
import { gestesPermis, niveauSession, personnesPinMaison } from '../../services/postePartage.js';
import { estSessionPin } from '../../services/sessionAppareil.js';
import './roles.css';

// ═══════════════════════════════════════════════════════════════════════════
// RÔLES & ACCÈS : les comptes et leurs droits, personne par personne.
//
// Un seul écran (demande de Jérémy, 30.09.2026) : à gauche l'équipe, « Qui
// fait quoi », une carte par personne (rôle, établissements, modules
// ouverts) ; à droite la personne choisie avec, pour chaque module, un
// interrupteur « Accès » (le voir dans le menu) et dessous, quand il est
// ouvert, « Modifier » (créer, modifier, supprimer) et ses droits d'action.
// Il y avait trois onglets (permissions par rôle, droits d'action,
// utilisateurs) et tout se réglait par rôle.
//
// Le rôle reste le point de départ : ses droits (table `permissions`, complétés
// par les défauts du code) s'appliquent tant qu'on n'a rien changé. Une case
// changée n'enregistre que l'ÉCART de cette personne à son rôle (table
// `permissions_utilisateurs`) ; « Revenir aux droits du rôle » efface ses
// écarts. Le consultant voit et gère tout, il n'a rien à régler.
//
// L'équipe tient dans une liste blanche ; la personne choisie se lit à côté,
// ses modules rangés dans les quatre espaces de l'app.
// ═══════════════════════════════════════════════════════════════════════════

// Modules réglables : ceux du menu. Les outils du consultant (et ses pages
// Factures, Établissements, Rôles & accès) sont réservés à son rôle par
// LegacyModuleHost : aucune case ne pourrait les ouvrir à quelqu'un d'autre.
// Une entrée rattachée (Factures & achats) suit la ligne de son module.
const MODULES = navItems.filter((n) => n.permKey !== 'consultant_tools' && !n.rattacheA);
const GERABLES = new Set(manageableModules.map((m) => m.id));

// Les modules rangés comme dans le menu : ce qui sert partout, puis les quatre
// espaces. Un module partagé se règle une fois, dans son premier espace.
const RANGS = [
  { id: 'partout', label: 'Dans toute l\'app', modules: MODULES.filter((m) => MODULES_GLOBAUX.includes(m.id)) },
  ...ESPACES.map((e) => ({
    ...e, modules: MODULES.filter((m) => !MODULES_GLOBAUX.includes(m.id) && espacesDuModule(m)[0] === e.id),
  })),
].filter((r) => r.modules.length);

// Droits d'action (moduleConfig.droitsAction), rangés sous leur module : une
// case de plus sous la ligne du module, réglée comme « Modifier » (clé
// manage:<id>, seul l'écart au rôle est enregistré). Indépendants de
// « Modifier » : la base ne vérifie que ce droit-là (user_peut_gerer), on peut
// donc régler les factures sans pouvoir modifier l'inventaire.
const DROITS_PAR_MODULE = droitsAction.reduce((acc, d) => {
  (acc[d.module] = acc[d.module] || []).push(d);
  return acc;
}, {});

// Gardes dures par rôle dans LegacyModuleHost : ces modules ne s'ouvrent qu'à
// ces rôles, quelle que soit la case.
const ACCES_RESERVE = {
  kds: ['consultant', 'resp_cuisine', 'cuisinier'],
  journal: ['consultant', 'patron'],
};

const aCle = (obj, cle) => Object.prototype.hasOwnProperty.call(obj || {}, cle);
const cleGerer = (moduleId) => 'manage:' + moduleId;

const listeRoles = (liste) => liste.map((r) => getRoleInfo(r).label).join(', ');

// Droits de départ d'un rôle (base + défauts du code), pour un module.
function droitsDuRole(rolePerms, role, moduleId) {
  const base = { ...(defaultPermissions[role] || {}), ...(rolePerms[role] || {}) };
  const acces = base[moduleId] !== false;
  const gerer = aCle(base, cleGerer(moduleId))
    ? !!base[cleGerer(moduleId)]
    : getDefaultManageRoles(moduleId).includes(role);
  return { acces, gerer };
}

// État d'un module pour une personne : droits du rôle, écarts appliqués,
// verrous (rôle hors de la garde du module, base qui refuse l'écriture).
function etatModule(rolePerms, personne, ecarts, moduleId) {
  const role = personne.role;
  const duRole = droitsDuRole(rolePerms, role, moduleId);
  const reserveA = ACCES_RESERVE[moduleId];
  const accesVerrouille = !!reserveA && !reserveA.includes(role);
  const ecriture = rolesEcritureBase[moduleId];
  const gererVerrouille = !GERABLES.has(moduleId) || (!!ecriture && !ecriture.includes(role));
  const acces = accesVerrouille ? false : (aCle(ecarts, moduleId) ? !!ecarts[moduleId] : duRole.acces);
  const gererBrut = aCle(ecarts, cleGerer(moduleId)) ? !!ecarts[cleGerer(moduleId)] : duRole.gerer;
  return {
    duRole,
    acces,
    gerer: !gererVerrouille && acces && gererBrut,
    accesVerrouille,
    gererVerrouille,
    reserveA,
    ecriture,
    ajuste: aCle(ecarts, moduleId) || aCle(ecarts, cleGerer(moduleId)),
  };
}

// État d'un droit d'action pour une personne. Valeur du rôle calculée par
// droitsDuRole, comme la case « Modifier » : sinon une case remise à la
// valeur du rôle resterait enregistrée comme écart. Aucun verrou par rôle
// (rolesEcritureBase ne les vise pas) : n'importe quel compte peut le
// recevoir, un comptable par exemple. Sans accès au module, l'onglet est
// introuvable : la case est montrée décochée et grisée, comme « Modifier ».
function etatDroitAction(rolePerms, personne, ecarts, droitId, accesModule) {
  const cle = cleGerer(droitId);
  const duRole = droitsDuRole(rolePerms, personne.role, droitId).gerer;
  const brut = aCle(ecarts, cle) ? !!ecarts[cle] : duRole;
  return { duRole, actif: accesModule && brut, ajuste: aCle(ecarts, cle) };
}

// Une case et son nom, dans la même cible de 44 px : une case nue se rate au
// doigt sur l'iPad, et le toucher raté passe pour un défaut.
function Case({ checked, disabled, onChange, label, texte, titre }) {
  return (
    <label title={titre} className="roles-case" data-eteinte={disabled ? '' : undefined}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />
      <span>{texte}</span>
    </label>
  );
}

const Roles = ({ user, etablissement }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const isMobile = useIsMobile();
  const { getLabelForModule } = useModuleLabels();
  const [rolePerms, setRolePerms] = React.useState(() => demoData.permissions || {});
  const [utilisateurs, setUtilisateurs] = React.useState(() => demoData.utilisateurs || []);
  // Écarts de chaque personne. null tant qu'ils ne sont pas lus : sans eux,
  // l'écran montrerait les droits du rôle et un clic écraserait des écarts
  // existants.
  const [ecartsParId, setEcartsParId] = React.useState(null);
  const [erreurEcarts, setErreurEcarts] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState(null);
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
        const [profiles, perms, contacts] = await Promise.all([
          legacySB.db.listProfiles(),
          legacySB.db.listPermissions(),
          // Un échec de lecture des numéros ne doit pas vider la liste des comptes.
          profileService.listContacts().catch((err) => { console.warn('[Roles] téléphones', err); return null; }),
        ]);
        if (!vivant) return;
        if (contacts) setPhones(contacts);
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

  // Une case qui revient à la valeur du rôle n'est plus un écart : la clé est
  // retirée, et la personne retombe sur son rôle pour ce module.
  function basculer(personne, cle, valeurDuRole, valeurActuelle) {
    if (!canEdit || !legacySB || ecartsParId === null) return;
    const suivant = { ...(ecartsRef.current[personne.id] || {}) };
    const nouvelle = !valeurActuelle;
    if (nouvelle === valeurDuRole) delete suivant[cle]; else suivant[cle] = nouvelle;
    enregistrerEcarts(personne, suivant);
  }

  function revenirAuRole(personne) {
    if (!canEdit || ecartsParId === null) return;
    if (!confirmLegacy(`Rendre à ${personne.prenom} ${personne.nom} les droits de son rôle (${getRoleInfo(personne.role).label}) ?`)) return;
    enregistrerEcarts(personne, {});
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
        // Repli sans la fonction de suppression : seul le profil est parti.
        if (res?.method === 'db_fallback') notifyLegacy(res.message, 'warning');
      } catch (err) {
        notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'rôles')}`, 'error');
      }
    } else {
      setUtilisateurs(prev => prev.filter(x => x.id !== u.id));
    }
  };

  const toggleUserActif = async (u) => {
    const newActif = u.actif === false;
    if (legacySB) {
      try {
        await legacySB.db.updateProfile(u.id, { actif: newActif });
        setUtilisateurs(prev => prev.map(x => x.id === u.id ? { ...x, actif: newActif } : x));
      } catch (err) { notifyLegacy(messageErreur(err, 'rôles'), 'error'); }
    } else {
      setUtilisateurs(prev => prev.map(x => x.id === u.id ? { ...x, actif: newActif } : x));
    }
  };

  const toggleEtabForUser = (etabId) => {
    const current = editingUser.etablissementIds || [];
    const next = current.includes(etabId) ? current.filter(id => id !== etabId) : [...current, etabId];
    setEditingUser({ ...editingUser, etablissementIds: next });
  };


  // ═══════════════ RENDU ═══════════════
  const correspond = makeSearchMatcher(recherche);
  const personnes = [...(utilisateurs || [])]
    .filter((u) => correspond(`${u.prenom || ''} ${u.nom || ''} ${u.email || ''} ${u.poste || ''} ${getRoleInfo(u.role).label}`))
    .sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, 'fr'));
  const choisie = (utilisateurs || []).find((u) => u.id === selectedId) || null;
  // Sur grand écran, la première personne est ouverte d'office : un panneau
  // vide à droite ne dit pas quoi faire.
  const affichee = choisie || (!isMobile ? personnes[0] || null : null);
  const listePersonnes = (
    <div className="roles-equipe">
      <h2 className="roles-equipe-titre"><Compte titre="Équipe" n={personnes.length} /></h2>
      {personnes.length === 0 && <p className="phrase">Nous n’avons trouvé aucune personne.</p>}
      {personnes.map((u) => {
        const role = getRoleInfo(u.role);
        const ajustee = !!(ecartsParId && ecartsParId[u.id] && Object.keys(ecartsParId[u.id]).length);
        const active = affichee?.id === u.id;
        // Modules ouverts : ceux dont l'accès est ouvert, rôle et écarts compris
        // (rien tant que les écarts ne sont pas lus).
        const ouverts = u.role === 'consultant' || ecartsParId === null ? null
          : MODULES.filter((m) => etatModule(rolePerms, u, ecartsParId[u.id] || {}, m.permKey).acces).length;
        return (
          <button key={u.id} type="button" className="roles-personne" onClick={() => setSelectedId(u.id)} aria-pressed={active} data-inactif={u.actif === false ? '' : undefined}>
            <span className="rangee-corps">
              <span className="rangee-titre"><span className="roles-nom" data-no-translate>{u.prenom} {u.nom}</span></span>
              <span className="rangee-detail">
                <span>{role.label}</span>
                {u.role === 'consultant' ? <>, <span>tous les modules</span></>
                  : ouverts !== null && <>, <span data-no-translate>{ouverts}</span> <span>{ouverts > 1 ? 'modules ouverts' : 'module ouvert'}</span></>}
              </span>
            </span>
            {u.actif === false ? <Etat>Inactif</Etat> : ajustee && <span className="rangee-detail">ajusté</span>}
          </button>
        );
      })}
    </div>
  );

  let panneau = null;
  if (affichee) {
    const u = affichee;
    const role = getRoleInfo(u.role);
    const etabs = (demoData.etablissements || []).filter(e => u.etablissementIds?.includes(e.id));
    const ecarts = (ecartsParId && ecartsParId[u.id]) || {};
    const ajustee = Object.keys(ecarts).length > 0;
    const estConsultant = u.role === 'consultant';
    const casesActives = canEdit && ecartsParId !== null && !estConsultant;

    const ligneModule = (m) => {
      const e = etatModule(rolePerms, u, ecarts, m.permKey);
      const label = getLabelForModule(m.id, m.label);
      const notes = [];
      if (e.accesVerrouille) notes.push(`Réservé aux rôles ${listeRoles(e.reserveA)}`);
      else {
        if (e.ajuste) {
          const roleGere = GERABLES.has(m.permKey) && e.duRole.acces ? (e.duRole.gerer ? ', modifie' : ', consulte') : '';
          notes.push(`Ajusté pour ${u.prenom} (rôle : ${e.duRole.acces ? 'accès' : 'pas d’accès'}${roleGere})`);
        }
        // Case « Modifier » grisée : dire pourquoi, sinon elle passe
        // pour un bug.
        if (e.acces && GERABLES.has(m.permKey) && e.ecriture && !e.ecriture.includes(u.role)) {
          notes.push(`Consultation seule. Rôles qui peuvent modifier : ${listeRoles(e.ecriture)}`);
        }
      }
      // Sur la ligne du module, quand il est ouvert : « Modifier » et ses
      // droits d'action, chacun une case nommée, puis l'interrupteur. Fermé,
      // ils ne s'appliquent pas : rendus (grisés) seulement s'ils portent un
      // écart.
      const montrerGerer = (e.acces || aCle(ecarts, cleGerer(m.permKey))) && GERABLES.has(m.permKey);
      const droits = (DROITS_PAR_MODULE[m.permKey] || []).map((d) => {
        const da = etatDroitAction(rolePerms, u, ecarts, d.id, e.acces);
        // Droit qui demande aussi « Modifier » (fiches) : sans lui, la case est
        // vide et inactive, la valeur stockée reste.
        const sansGerer = d.requiertGerer && !e.gerer;
        if (da.ajuste) notes.push(`${d.label} : ajusté pour ${u.prenom} (rôle : ${da.duRole ? 'autorisé' : 'non autorisé'})`);
        return { d, da, sansGerer };
      }).filter(({ da }) => e.acces || da.ajuste);
      const cases = (montrerGerer ? 1 : 0) + droits.length;
      return (
        <div key={m.permKey} className="roles-module" data-cases={cases > 1 ? 'plusieurs' : undefined} data-eteint={e.accesVerrouille ? '' : undefined}>
          <span className="rangee-corps">
            <span className="rangee-titre">{label}</span>
            {notes.length > 0 && <span className="rangee-detail">{notes.join('. ')}</span>}
          </span>
          {cases > 0 && (
            <span className="roles-cases">
              {montrerGerer && (
                <Case
                  texte="Modifier"
                  checked={e.gerer}
                  disabled={!casesActives || e.gererVerrouille || !e.acces}
                  label={`Modifier dans ${label} pour ${u.prenom}`}
                  onChange={() => basculer(u, cleGerer(m.permKey), e.duRole.gerer, e.gerer)}
                />
              )}
              {droits.map(({ d, da, sansGerer }) => (
                <Case
                  key={d.id}
                  texte={d.label}
                  titre={sansGerer ? 'Demande le droit Modifier' : undefined}
                  checked={da.actif && !sansGerer}
                  disabled={!casesActives || !e.acces || sansGerer}
                  label={`${d.label} dans ${label} pour ${u.prenom}`}
                  onChange={() => basculer(u, cleGerer(d.id), da.duRole, da.actif)}
                />
              ))}
            </span>
          )}
          <Interrupteur
            checked={e.acces}
            disabled={!casesActives || e.accesVerrouille}
            label={`Accès à ${label} pour ${u.prenom}`}
            onChange={() => basculer(u, m.permKey, e.duRole.acces, e.acces)}
          />
        </div>
      );
    };

    panneau = (
      <div className="roles-fiche">
        {/* ── La personne ── */}
        <div className="roles-tete">
          <div style={{ minWidth: 0 }}>
            <h2 className="roles-tete-nom" data-no-translate>{u.prenom} {u.nom}</h2>
            <p className="roles-tete-ligne">
              <span>{role.label}</span>{u.poste && <>, <span>{u.poste}</span></>}
              {etabs.length ? <>, <span data-no-translate>{etabs.map(e => e.nom).join(', ')}</span></> : <>, <span>aucun établissement</span></>}
            </p>
            <p className="roles-tete-ligne roles-tete-contact">
              <span data-no-translate>{u.email}</span>
              {phones[u.id] && <PhoneLink tel={phones[u.id]} />}
            </p>
            {u.actif === false && <Etat ton="danger">Compte inactif</Etat>}
          </div>
          {canEdit && (
            <BoutonActions
              id={`roles-compte-${u.id}`}
              label="Gérer le compte"
              style={stFenetre.secondaire}
              titre={`${u.prenom} ${u.nom}`}
              sousTitre={u.email}
              sections={[
                {
                  items: [
                    { titre: 'Modifier le compte', detail: 'Nom, e-mail, rôle, poste et établissements.', onClick: () => openEditUser(u) },
                    u.actif === false
                      ? { titre: 'Activer', detail: "La personne retrouve son accès à l’application.", onClick: () => toggleUserActif(u) }
                      : { titre: 'Désactiver', detail: 'La personne ne peut plus se connecter. Son historique reste.', onClick: () => toggleUserActif(u) },
                    !estConsultant && u.actif !== false && peutInviterPin(u.id)
                      && { titre: 'Code PIN', detail: 'Pour entrer sur les appareils de l’établissement et pointer à la borne.', onClick: () => ouvrirCodePin(u) },
                  ],
                },
                {
                  items: [
                    u.id !== user.id && !estConsultant && { titre: 'Supprimer le compte', danger: true, onClick: () => deleteUser(u) },
                  ],
                },
              ]}
            />
          )}
        </div>

        {/* ── Ses droits ── */}
        {estConsultant ? (
          <p className="phrase">Accès complet à tous les modules.</p>
        ) : (
          <>
            <div className="roles-depart">
              <p className="phrase">Les droits partent du rôle <strong>{role.label}</strong>. Ce que vous changez ici ne vaut que pour <span data-no-translate>{u.prenom}</span>.</p>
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
            {RANGS.map((r) => (
              <GroupeListe
                key={r.id}
                titre={<Compte titre={r.label} n={ecartsParId === null ? '' : r.modules.filter((m) => etatModule(rolePerms, u, ecarts, m.permKey).acces).length} />}
              >
                {r.modules.map(ligneModule)}
              </GroupeListe>
            ))}
            <Precisions titre="Droits des modules">
              <p>L’interrupteur ouvre ou ferme le module dans le menu de la personne.</p>
              <p>« Modifier » permet de créer, de changer et de supprimer. Sans cette case, la personne consulte seulement.</p>
              <p>Enregistrement automatique. Le chiffre près de chaque espace indique le nombre de modules accessibles.</p>
            </Precisions>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="roles-page">
      <div className="pile">
        {!(isMobile && affichee) && (
          <div className="pile-tete no-print tete-courte">
            <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher une personne" />
            {canEdit && <Btn variant="primary" onClick={openNewUser}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter une personne</span></Btn>}
          </div>
        )}
        {isMobile ? (
          affichee ? (
            <>
              <Btn style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={() => setSelectedId(null)}>
                <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" /><span>Toute l'équipe</span>
              </Btn>
              {panneau}
            </>
          ) : listePersonnes
        ) : (
          <div className="roles-corps">
            {listePersonnes}
            {panneau || <div className="roles-fiche"><p className="phrase">Choisissez une personne.</p></div>}
          </div>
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
              <LigneInterrupteur
                checked={editingUser.actif !== false}
                onChange={() => setEditingUser({ ...editingUser, actif: editingUser.actif === false })}
                label="Compte actif"
                detail="La personne peut se connecter."
              >Compte actif</LigneInterrupteur>
              <div style={ros.pied}>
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
