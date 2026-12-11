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
import { BoutonActions, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import { messageErreur } from '../../utils/messageErreur.js';
import Interrupteur from './Interrupteur.jsx';
import FenetreCodePin from '../auth/FenetreCodePin.jsx';
import { gestesPermis, niveauSession, personnesPinMaison } from '../../services/postePartage.js';
import { estSessionPin } from '../../services/sessionAppareil.js';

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
// Direction Galet (lot 6) : une carte blanche par personne (initiales en
// cercle, rôle, sites), la personne choisie en carte à droite, boutons en
// pilules.
// ═══════════════════════════════════════════════════════════════════════════

// Modules réglables : ceux du menu. Les outils du consultant (et ses pages
// Factures, Établissements, Rôles & accès) sont réservés à son rôle par
// LegacyModuleHost : aucune case ne pourrait les ouvrir à quelqu'un d'autre.
// Une entrée rattachée (Factures & achats) suit la ligne de son module.
const MODULES = navItems.filter((n) => n.permKey !== 'consultant_tools' && !n.rattacheA);
const GERABLES = new Set(manageableModules.map((m) => m.id));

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

// Case à cocher avec une cible de 44 px : une case nue de 16 px se rate au
// doigt sur l'iPad, et le tap raté passe pour un bug.
// Avec `texte`, le libellé est écrit à gauche de la case, dans la même cible.
function Case({ checked, disabled, onChange, label, texte, titre }) {
  return (
    <label title={titre} style={{
      minWidth: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      padding: texte ? '0 4px 0 8px' : 0, boxSizing: 'border-box',
      fontSize: 'var(--t1)', color: disabled ? 'var(--text3)' : 'var(--text2)', whiteSpace: 'nowrap',
      cursor: disabled ? 'default' : 'pointer', flexShrink: 0,
    }}>
      {texte && <span>{texte}</span>}
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={label}
        style={{ width: 18, height: 18, accentColor: 'var(--accent)', cursor: disabled ? 'default' : 'pointer' }}
      />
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
        notifyLegacy(`Droits de ${personne.prenom} ${personne.nom} non enregistrés. ${messageErreur(err, 'rôles')}`, 'error');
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
          alertLegacy('Le mot de passe doit contenir au moins 6 caractères.');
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
        } catch (err) { notifyLegacy('Mise à jour impossible. ' + messageErreur(err, 'rôles'), 'error'); return; }

        if (emailChanged || wantsPassword) {
          const parts = [];
          if (emailChanged) parts.push('Email : ' + newEmail);
          if (wantsPassword) parts.push('Mot de passe : ' + u.password);
          alertLegacy(`Identifiants de ${u.prenom} ${u.nom} mis à jour.\n\nTransmettez-lui :\n• ${parts.join('\n• ')}`);
        }
      } else {
        // Nouveau compte : créer via Edge Function
        if (!u.password || u.password.length < 6) {
          alertLegacy('Mot de passe requis (6 caractères minimum).');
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
          alertLegacy(`Utilisateur ${u.prenom} ${u.nom} créé avec succès.\n\nTransmettez-lui :\n• Email : ${u.email}\n• Mot de passe : ${u.password}\n\nIl pourra se connecter immédiatement.`);
        } catch (err) {
          notifyLegacy('Compte non créé. ' + messageErreur(err, 'rôles'), 'error');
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
    if (u.role === 'consultant') { notifyLegacy('Impossible de supprimer un compte consultant.', 'error'); return; }
    if (!confirmLegacy(
      `Supprimer le compte de ${u.prenom} ${u.nom} ?\n\n` +
      'Le compte d\'authentification et toutes ses données seront supprimés définitivement.'
    )) return;

    if (legacySB) {
      try {
        const res = await legacySB.db.deleteUserViaEdge(u.id);
        setUtilisateurs(prev => prev.filter(x => x.id !== u.id));
        // Repli sans la fonction de suppression : seul le profil est parti.
        if (res?.method === 'db_fallback') notifyLegacy(res.message, 'warning');
      } catch (err) {
        notifyLegacy('Suppression impossible. ' + messageErreur(err, 'rôles'), 'error');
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
    <div style={ros.peopleCol}>
      <div>
        <input
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Chercher une personne…"
          aria-label="Chercher une personne"
          style={ros.fieldInput}
        />
      </div>
      {personnes.length === 0 && (
        <div style={{ padding: 16, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Aucune personne trouvée.</div>
      )}
      {personnes.map((u) => {
        const role = getRoleInfo(u.role);
        const ajustee = !!(ecartsParId && ecartsParId[u.id] && Object.keys(ecartsParId[u.id]).length);
        const active = affichee?.id === u.id;
        const etabsNoms = (demoData.etablissements || []).filter((e) => u.etablissementIds?.includes(e.id)).map((e) => e.nom).join(', ');
        // Modules ouverts : ceux dont l'accès est ouvert, rôle et écarts compris
        // (rien tant que les écarts ne sont pas lus).
        const ouverts = u.role === 'consultant' || ecartsParId === null ? null
          : MODULES.filter((m) => etatModule(rolePerms, u, ecartsParId[u.id] || {}, m.permKey).acces).length;
        return (
          <button
            key={u.id}
            type="button"
            onClick={() => setSelectedId(u.id)}
            aria-pressed={active}
            style={{ ...ros.personCard, ...(active ? ros.personActive : {}) }}
          >
            <div style={{ ...ros.userAvatar, width: 34, height: 34, fontSize: 'var(--t1)', background: role.couleur || '#888' }} data-no-translate>{u.avatar}</div>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <div style={ros.personNom} data-no-translate>
                {u.prenom} {u.nom}
              </div>
              {/* Rôle, modules ouverts, établissements : une seule ligne, la carte
                  garde la hauteur de l'ancienne ligne de liste (aucun défilement
                  de plus pour atteindre une personne). Le détail est à droite. */}
              <div style={ros.personLigne}>
                <span>{role.label}</span>
                {u.poste && <><span>, </span><span>{u.poste}</span></>}
                {u.role === 'consultant' ? <><span>, </span><span>tous les modules</span></>
                  : ouverts !== null && <><span>, </span><span>{ouverts}</span> <span>{ouverts > 1 ? 'modules ouverts' : 'module ouvert'}</span></>}
                {etabsNoms && <><span>, </span><span data-no-translate>{etabsNoms}</span></>}
              </div>
            </div>
            {u.actif === false && <span style={{ ...ros.permBadge, background: 'var(--selection)', color: 'var(--text2)' }}>Inactif</span>}
            {ajustee && <span style={{ ...ros.permBadge, background: 'var(--selection)', color: 'var(--text)' }}>Ajusté</span>}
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

    panneau = (
      <div style={ros.modulesCol}>
        {/* ── La personne ── */}
        <div style={{ ...ros.modulesHeader, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', gap: 12, minWidth: 0, flex: '1 1 260px' }}>
            <div style={{ ...ros.userAvatar, background: role.couleur || '#888' }}>{u.avatar}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)' }}>
                <span data-no-translate>{u.prenom} {u.nom}</span>
                {u.actif === false && <span style={{ ...ros.permBadge, background: 'var(--selection)', color: 'var(--text2)', marginLeft: 8 }}>Inactif</span>}
              </div>
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2, overflowWrap: 'anywhere' }}>
                <span data-no-translate>{u.email}</span>
                {phones[u.id] && (<>{', '}<PhoneLink tel={phones[u.id]} /></>)}
              </div>
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2 }}>
                {role.label}{u.poste ? `, ${u.poste}` : ''}
              </div>
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2 }}>
                {etabs.length ? <span data-no-translate>{etabs.map(e => e.nom).join(', ')}</span> : 'Aucun établissement'}
              </div>
            </div>
          </div>
          {canEdit && (
            <BoutonActions
              id={`roles-compte-${u.id}`}
              label="Gérer le compte"
              style={ros.smallGhost}
              titre={`${u.prenom} ${u.nom}`}
              sousTitre={u.email}
              sections={[
                {
                  items: [
                    { titre: 'Modifier le compte', detail: 'Nom, e-mail, rôle, poste et établissements.', onClick: () => openEditUser(u) },
                    u.actif === false
                      ? { titre: 'Activer', detail: "La personne retrouve son accès à l'app.", onClick: () => toggleUserActif(u) }
                      : { titre: 'Désactiver', detail: 'La personne ne peut plus se connecter. Son historique reste.', onClick: () => toggleUserActif(u) },
                    !estConsultant && u.actif !== false && peutInviterPin(u.id)
                      && { titre: 'Code PIN', detail: "Un code d'invitation pour entrer sur les tablettes partagées de la maison ouverte.", onClick: () => ouvrirCodePin(u) },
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
          <div style={{ padding: '16px 18px', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 }}>
            Accès complet : le rôle Consultant voit et gère tous les modules, il n'y a rien à régler.
          </div>
        ) : (
          <>
            <div style={{ padding: '10px 18px', fontSize: 'var(--t1)', color: 'var(--text2)', borderBottom: '1px solid var(--rule-soft)', background: 'var(--bg)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ flex: 1, minWidth: 200, lineHeight: 1.5 }}>
                Les droits partent de ceux du rôle <strong>{role.label}</strong>. Ce que vous changez ne concerne que {u.prenom}.
                {' '}L'interrupteur ouvre le module dans son menu. « Modifier » : il peut y créer, modifier et supprimer.
              </span>
              {canEdit && ajustee && (
                <button style={ros.smallGhost} onClick={() => revenirAuRole(u)} disabled={ecartsParId === null}>
                  Revenir aux droits du rôle
                </button>
              )}
            </div>
            {erreurEcarts && (
              <div style={{ padding: '10px 18px', fontSize: 'var(--t1)', color: 'var(--danger-text)', background: 'var(--danger-bg-soft)', borderBottom: '1px solid var(--danger-bd)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: 1 }}>
                  Les droits personnels n'ont pas pu être lus. Les cases sont bloquées pour ne pas écraser des réglages existants.
                </span>
                <button style={ros.smallGhost} onClick={() => reloadRef.current?.()}>Réessayer</button>
              </div>
            )}
            <div style={ros.moduleList}>
              {MODULES.map((m) => {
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
                    notes.push(`Consultation seule : la base réserve l’écriture aux rôles ${listeRoles(e.ecriture)}`);
                  }
                }
                // Sur la ligne du module, quand il est ouvert : « Modifier » et
                // ses droits d'action, chacun une case nommée, puis
                // l'interrupteur. Fermé, ils ne s'appliquent pas : rendus
                // (grisés) seulement s'ils portent un écart.
                const montrerGerer = (e.acces || aCle(ecarts, cleGerer(m.permKey))) && GERABLES.has(m.permKey);
                const droits = (DROITS_PAR_MODULE[m.permKey] || []).map((d) => {
                  const da = etatDroitAction(rolePerms, u, ecarts, d.id, e.acces);
                  // Droit qui demande aussi « Modifier » (fiches) : sans lui,
                  // la case est vide et inactive, la valeur stockée reste.
                  const sansGerer = d.requiertGerer && !e.gerer;
                  if (da.ajuste) notes.push(`${d.label} : ajusté pour ${u.prenom} (rôle : ${da.duRole ? 'autorisé' : 'non autorisé'})`);
                  return { d, da, sansGerer };
                }).filter(({ da }) => e.acces || da.ajuste);
                const note = notes.length ? notes.join('. ') : null;
                return (
                  <div key={m.permKey} style={{ ...ros.moduleBloc, opacity: e.accesVerrouille ? 0.6 : 1 }}>
                    <div style={ros.moduleRow}>
                      <div style={{ flex: '1 1 160px', minWidth: 0, padding: '8px 0' }}>
                        <div style={{ fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' }}>{label}</div>
                        {note && (
                          <div style={{ fontSize: 'var(--t1)', marginTop: 2, color: e.ajuste ? 'var(--accent)' : 'var(--text3)' }}>{note}</div>
                        )}
                      </div>
                      <div style={ros.moduleCommandes}>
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
                        <Interrupteur
                          checked={e.acces}
                          disabled={!casesActives || e.accesVerrouille}
                          label={`Accès à ${label} pour ${u.prenom}`}
                          onChange={() => basculer(u, m.permKey, e.duRole.acces, e.acces)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div style={ros.root}>
      <div style={ros.tabs} className="no-print">
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <div style={ros.titre}>Qui fait quoi</div>
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 2 }}>
            {utilisateurs.length} compte{utilisateurs.length > 1 ? 's' : ''}, les droits se règlent personne par personne
          </div>
        </div>
        {canEdit && <button style={ros.addBtn} onClick={openNewUser}>Ajouter une personne</button>}
      </div>

      {isMobile ? (
        affichee ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button style={{ ...ros.ghostBtn, alignSelf: 'flex-start', minHeight: 44 }} onClick={() => setSelectedId(null)}>Toute l'équipe</button>
            {panneau}
          </div>
        ) : listePersonnes
      ) : (
        <div style={ros.permLayout}>
          {listePersonnes}
          {panneau || (
            <div style={{ ...ros.modulesCol, padding: 24, fontSize: 'var(--t2)', color: 'var(--text3)' }}>Choisissez une personne.</div>
          )}
        </div>
      )}

      {showUserForm && editingUser && (
        <div className="modal-full-overlay" style={ros.overlay} onClick={() => setShowUserForm(false)}>
          <div className="modal-full" style={ros.modal} onClick={e => e.stopPropagation()}>
            <div style={ros.modalHeader}>
              <div style={{ fontWeight: 'var(--g3)', fontSize: 'var(--t3)', fontFamily: 'var(--font)' }}>{editingUser.id ? 'Modifier utilisateur' : 'Ajouter une personne'}</div>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={ros.closeBtn} onClick={() => setShowUserForm(false)}>×</button>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div><label style={ros.fieldLabel}>Prénom</label><input type="text" style={ros.fieldInput} value={editingUser.prenom} onChange={e => setEditingUser({ ...editingUser, prenom: e.target.value })} /></div>
                <div><label style={ros.fieldLabel}>Nom</label><input type="text" style={ros.fieldInput} value={editingUser.nom} onChange={e => setEditingUser({ ...editingUser, nom: e.target.value })} /></div>
              </div>
              {/* Poste à côté de l'e-mail : les tuiles de rôle prennent plus de
                  place que l'ancienne liste, la fenêtre garde sa hauteur. */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <div>
                  <label style={ros.fieldLabel}>E-mail</label>
                  <input type="email" style={ros.fieldInput} value={editingUser.email} onChange={e => setEditingUser({ ...editingUser, email: e.target.value })} />
                  {editingUser.id && (
                    <div style={{fontSize: 'var(--t1)', color:'var(--text2)', marginTop:4}}>Modifier l'e-mail change aussi l'identifiant de connexion de l'utilisateur.</div>
                  )}
                </div>
                <div><label style={ros.fieldLabel}>Poste / Fonction</label><input type="text" style={ros.fieldInput} value={editingUser.poste} placeholder="Ex: Cheffe de partie" onChange={e => setEditingUser({ ...editingUser, poste: e.target.value })} /></div>
              </div>
              <div>
                <label style={ros.fieldLabel}>{editingUser.id ? 'Nouveau mot de passe' : 'Mot de passe temporaire *'}</label>
                <div style={{display:'flex', gap:8}}>
                  <input type="text" style={{...ros.fieldInput, flex:1, fontFamily:'var(--font)'}} value={editingUser.password || ''} placeholder={editingUser.id ? 'Laisser vide pour ne pas changer' : 'Min. 6 caractères'}
                    onChange={e => setEditingUser({ ...editingUser, password: e.target.value })}/>
                  <button type="button" style={{...ros.smallGhost, whiteSpace:'nowrap'}} onClick={() => {
                    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
                    const pwd = Array.from({length:10}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
                    setEditingUser({ ...editingUser, password: pwd });
                  }}>Générer</button>
                </div>
                <div style={{fontSize: 'var(--t1)', color:'var(--text2)', marginTop:4}}>
                  {editingUser.id
                    ? 'Renseignez un mot de passe uniquement pour le réinitialiser, puis transmettez-le à l\'utilisateur.'
                    : 'Vous devrez transmettre ce mot de passe à l\'utilisateur. Il pourra le changer après sa première connexion.'}
                </div>
              </div>
              {/* Le rôle se choisit d'un toucher, une tuile par rôle (même
                  valeur écrite que l'ancienne liste déroulante). */}
              <div>
                <div id="roles-choix-role" style={ros.fieldLabel}>Rôle</div>
                <div role="radiogroup" aria-labelledby="roles-choix-role" style={ros.rolesGrille}>
                  {Object.entries(demoData.roles).map(([k, v]) => {
                    const choisi = editingUser.role === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={choisi}
                        data-role-choix={k}
                        onClick={() => setEditingUser({ ...editingUser, role: k })}
                        style={{ ...stFenetre.choix, ...ros.roleTuile, ...(choisi ? ros.roleTuileChoisie : null) }}
                      >
                        <span style={{ ...stFenetre.choixTitre, fontSize: 'var(--t2)', lineHeight: 1.25 }}>{v.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label style={ros.fieldLabel}>Établissements attribués</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 150px), 1fr))', gap: 6, marginTop: 4 }}>
                  {(demoData.etablissements || []).map(e => (
                    <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--r)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={editingUser.etablissementIds?.includes(e.id)} onChange={() => toggleEtabForUser(e.id)} style={{ accentColor: 'var(--accent)' }} />
                      <span style={{ fontSize: 'var(--t2)' }} data-no-translate>{e.nom}</span>
                      <span style={{ fontSize: 'var(--t1)', color: 'var(--text2)' }}>- {e.type}</span>
                    </label>
                  ))}
                </div>
              </div>
              {/* « Compte actif » sur la ligne des boutons : « Créer » reste à
                  l'écran du téléphone malgré les tuiles de rôle. */}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t2)', marginRight: 'auto', minHeight: 44 }}>
                  <input type="checkbox" checked={editingUser.actif !== false} onChange={e => setEditingUser({ ...editingUser, actif: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
                  Compte actif
                </label>
                <button style={ros.ghostBtn} onClick={() => setShowUserForm(false)}>Annuler</button>
                <button style={ros.addBtn} onClick={saveUser}>{editingUser.id ? 'Enregistrer' : 'Créer'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {codePin && (
        <FenetreCodePin
          personne={codePin.personne}
          etablissementId={etabCourantId}
          aPin={codePin.aPin}
          permis={codePin.permis}
          role={user?.role}
          onClose={() => setCodePin(null)}
        />
      )}
    </div>
  );
};

const ros = {
  root: { display: 'flex', flexDirection: 'column', gap: 14 },
  tabs: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  addBtn: { padding: '8px 18px', background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', borderRadius: 'var(--r-full)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', cursor: 'pointer', fontFamily: 'var(--font)', minHeight: 44 },
  ghostBtn: { padding: '8px 14px', background: 'var(--btn-fond)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', color: 'var(--btn-texte)', fontWeight: 'var(--g2)', borderRadius: 'var(--r-full)', fontSize: 'var(--t2)', cursor: 'pointer', fontFamily: 'var(--font)' },
  smallGhost: { padding: '6px 10px', minHeight: 36, background: 'var(--btn-fond)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)', color: 'var(--btn-texte)', fontWeight: 'var(--g2)', borderRadius: 'var(--r-full)', fontSize: 'var(--t1)', cursor: 'pointer', fontFamily: 'var(--font)' },
  titre: { fontSize: 'var(--t5)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', color: 'var(--text)', lineHeight: 1.2 },
  permLayout: { display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: 24, alignItems: 'start' },
  // Qui fait quoi : une carte blanche par personne (fond --zone, filet
  // --rule-soft, rayon --r-lg, ombre --sh), empilées au même pas qu'avant.
  peopleCol: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  personCard: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '7px 12px', minHeight: 50, boxSizing: 'border-box',
    background: 'var(--zone)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)',
    boxShadow: 'var(--sh)', cursor: 'pointer', fontFamily: 'var(--font)', textAlign: 'left',
  },
  personActive: { background: 'var(--selection)', borderColor: 'var(--onglet)' },
  personNom: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  personLigne: { fontSize: 'var(--t1)', color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.4 },
  // La personne choisie : une carte blanche, ses modules en lignes.
  modulesCol: { background: 'var(--zone)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh)', overflow: 'hidden', minWidth: 0 },
  modulesHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 18px', borderBottom: '1px solid var(--rule-soft)', background: 'var(--zone)', flexWrap: 'wrap', gap: 10 },
  moduleList: { display: 'flex', flexDirection: 'column' },
  // Un module : une seule ligne (nom, puis ses cases et son interrupteur).
  moduleBloc: { padding: '2px 12px 2px 18px', borderBottom: '1px solid var(--rule-soft)' },
  moduleRow: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  moduleCommandes: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, flexWrap: 'wrap', marginLeft: 'auto' },
  rolesGrille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 96px), 1fr))', gap: 6, marginTop: 2 },
  // 44 px : la cible au doigt, pas plus, la fenêtre garde sa hauteur sur téléphone.
  roleTuile: { minHeight: 44, padding: '6px 8px', justifyContent: 'center' },
  roleTuileChoisie: { borderColor: 'var(--onglet)', background: 'var(--selection)' },
  permBadge: { fontSize: 'var(--t1)', fontWeight: 'var(--g3)', padding: '3px 10px', borderRadius: 'var(--r-full)', whiteSpace: 'nowrap', flexShrink: 0 },
  userAvatar: { width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 'var(--g3)', fontSize: 'var(--t2)', flexShrink: 0 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
  modal: { background: 'var(--surface)', borderRadius: 'var(--r-xl)', width: 640, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: 'var(--sh-lg)' },
  modalHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--rule-soft)' },
  closeBtn: { background: 'none', border: 'none', fontSize: 'var(--t3)', cursor: 'pointer', color: 'var(--text2)' },
  fieldLabel: { display: 'block', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', marginBottom: 6 },
  fieldInput: { width: '100%', padding: '9px 12px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t2)', color: 'var(--text)', background: 'var(--surface)', fontFamily: 'var(--font)', boxSizing: 'border-box' },
};

export default Roles;
