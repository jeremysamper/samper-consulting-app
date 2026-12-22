import React from 'react';
import EditeurEspaces from '../../../components/nav/EditeurEspaces.jsx';
import { notify } from '../../../components/toast/index.js';
import { useShell } from '../../../layouts/ShellContext.js';
import { useMenuConfig } from '../../../hooks/useMenuConfig.js';
import { applyNavOrder, useNavOrder } from '../../../hooks/useNavOrder.js';
import { isModuleActiveForEtab, navItems } from '../../moduleConfig.js';
import {
  basculeEspaces, configEspacesDepuisEdition, construireEspaces, destinations, ESPACES, groupesEspaces, lireEspaces, MODULES_GLOBAUX, resoudreEspaces, VERSION_ESPACES,
} from '../../../utils/espaces.js';
import { ChoixPilules, Ligne, ui } from './reglagesUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Ranger les quatre espaces (22.12.2026), dans les établissements qui les ont
// allumés ; ailleurs, SectionMenu garde l'éditeur des catégories.
//
//   personne        ses modules à elle, rangés pour elle seule ici
//                   (user_settings espaces_perso:<établissement>) ;
//   établissement   les modules choisis pour la maison, rangés pour l'équipe
//                   (reglages_maison.menu.espaces). Ce que l'éditeur ne montre
//                   pas (réservé au consultant, éteint) garde sa place.
//
// La bascule est réversible : éteindre les espaces rend l'ancien menu, que rien
// ici ne modifie ; les rallumer retrouve le rangement.
// ─────────────────────────────────────────────────────────────────────────────

const CONSULTANT_SEUL = ['faq', 'consultant_tools'];
const DEPART_METIER = { id: '', label: 'Selon le métier' };

function useLibelles() {
  const shell = useShell();
  return shell?.getLabelForModule || ((id, label) => label);
}

// L'éditeur et ses boutons : un brouillon, repris du rangement enregistré tant
// que la personne n'a rien changé.
function Rangement({ depart, items, onEnregistrer, onRevenir, libelleRevenir }) {
  const getLabel = useLibelles();
  const cle = JSON.stringify(depart);
  const [brouillon, setBrouillon] = React.useState(null);
  const [enCours, setEnCours] = React.useState(false);
  const groupes = brouillon || depart;
  const modifie = Boolean(brouillon) && JSON.stringify(brouillon) !== cle;
  const passer = async (geste) => {
    if (enCours) return;
    setEnCours(true);
    try { if (await geste()) setBrouillon(null); } finally { setEnCours(false); }
  };
  return (
    <>
      <EditeurEspaces groupes={groupes} onGroupes={setBrouillon} items={items} getLabel={getLabel} />
      <div className="nav-organizer-actions" style={{ marginTop: 16 }}>
        <button type="button" className="nav-organizer-save" onClick={() => passer(() => onEnregistrer(groupes))} disabled={enCours || !modifie}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        <button type="button" className="nav-organizer-ghost" onClick={() => setBrouillon(null)} disabled={enCours || !modifie}>Annuler</button>
        {onRevenir ? <button type="button" className="nav-organizer-ghost" onClick={() => passer(onRevenir)} disabled={enCours}>{libelleRevenir}</button> : null}
      </div>
    </>
  );
}

const dire = ({ error }, message) => {
  notify(error || message, error ? 'error' : 'success');
  return !error;
};

export function MenuEspacesPerso({ user, etablissement }) {
  const { espaces } = useShell();
  const { maisonBrut, perso, persoEspaces, enregistrerEspacesPerso } = useMenuConfig({ etabId: etablissement.id, userId: user?.id });
  const { order: navOrder } = useNavOrder();
  const items = React.useMemo(() => destinations(espaces.menu).filter((i) => !MODULES_GLOBAUX.includes(i.id)), [espaces.menu]);
  const { config, source } = React.useMemo(() => resoudreEspaces({ maison: maisonBrut, perso: persoEspaces, persoV2: perso, ordreGlobal: navOrder }), [maisonBrut, persoEspaces, perso, navOrder]);
  const menu = React.useMemo(() => construireEspaces(items, config, { tous: true }), [items, config]);
  const depart = React.useMemo(() => groupesEspaces(menu), [menu]);
  const mienne = source === 'perso';
  const garde = lireEspaces(persoEspaces);

  const enregistrer = async (groupes) => dire(
    await enregistrerEspacesPerso({ ...configEspacesDepuisEdition(groupes, { menuAvant: menu, montres: new Set(items.map((i) => i.id)), configAvant: config }), depart: garde?.depart || null, actif: undefined }),
    'Votre menu est enregistré.',
  );
  // `suivre` : l'ancien menu personnel, gardé, ne s'applique plus aux espaces.
  const revenir = async () => {
    if (!window.confirm("Revenir au menu de l'établissement ? Votre rangement sera effacé.")) return false;
    return dire(await enregistrerEspacesPerso({ v: VERSION_ESPACES, liste: [], suivre: true, depart: garde?.depart || null }), "Vous suivez de nouveau le menu de l'établissement.");
  };
  const choisirDepart = async (id) => dire(await enregistrerEspacesPerso({ ...(garde || { v: VERSION_ESPACES, liste: [] }), depart: id || null }), 'Enregistré.');

  return (
    <div style={s.pile}>
      <p className="nav-organizer-intro">
        {mienne
          ? "Votre propre menu, pour vous seul dans cet établissement. Il passe avant le menu de l'établissement."
          : "Vous suivez le menu de l'établissement. Rangez-le à votre façon : ce rangement ne vaudra que pour vous."}
      </p>
      <Ligne colonne derniere titre="Espace ouvert au démarrage" aide="Pour vous, dans cet établissement.">
        <ChoixPilules label="Espace ouvert au démarrage" valeur={garde?.depart || ''} options={[DEPART_METIER, ...espaces.menu.espaces]} onChange={choisirDepart} />
      </Ligne>
      <Rangement depart={depart} items={items} onEnregistrer={enregistrer} onRevenir={mienne ? revenir : null} libelleRevenir="Revenir au menu de l'établissement" />
    </div>
  );
}

// Allumer ou éteindre les quatre espaces ici. Rendu en tête du menu de
// l'établissement, dans les deux états.
export function BasculeEspaces({ user, etablissement }) {
  const { maisonBrut, enregistrerEspacesMaison } = useMenuConfig({ etabId: etablissement.id, userId: user?.id });
  const actif = basculeEspaces(maisonBrut);
  const [enCours, setEnCours] = React.useState(false);
  const basculer = async (id) => {
    if (enCours) return;
    setEnCours(true);
    try {
      dire(await enregistrerEspacesMaison({ actif: id === 'espaces' }), id === 'espaces' ? 'Les quatre espaces sont allumés.' : 'Le menu par catégories est de retour.');
    } finally { setEnCours(false); }
  };
  return (
    <Ligne colonne derniere titre="Présentation de l'app" aide="Quatre espaces de travail : Cuisine, Salle, Chambres, Administratif. Vous pouvez revenir au menu par catégories à tout moment, rien n'est effacé.">
      <ChoixPilules label="Présentation de l'app" valeur={actif ? 'espaces' : 'categories'} options={[{ id: 'espaces', label: 'Quatre espaces' }, { id: 'categories', label: 'Menu par catégories' }]} onChange={basculer} />
    </Ligne>
  );
}

export function MenuEspacesMaison({ user, etablissement }) {
  const { maisonBrut, enregistrerEspacesMaison } = useMenuConfig({ etabId: etablissement.id, userId: user?.id });
  const { order: navOrder } = useNavOrder();
  const consultant = user?.role === 'consultant';
  const tous = React.useMemo(() => applyNavOrder(navItems, navOrder), [navOrder]);
  const items = React.useMemo(() => tous.filter((item) => !MODULES_GLOBAUX.includes(item.id)
    && isModuleActiveForEtab(etablissement, item.permKey)
    && (consultant || !CONSULTANT_SEUL.includes(item.id))), [tous, etablissement, consultant]);
  const { config } = React.useMemo(() => resoudreEspaces({ maison: maisonBrut, ordreGlobal: navOrder }), [maisonBrut, navOrder]);
  const depart = React.useMemo(() => groupesEspaces(construireEspaces(items, config, { tous: true })), [items, config]);
  const garde = lireEspaces(maisonBrut);

  const enregistrer = async (groupes) => {
    const { liste, horsMenu } = configEspacesDepuisEdition(groupes, { menuAvant: construireEspaces(tous, config, { tous: true }), montres: new Set(items.map((i) => i.id)), configAvant: config });
    return dire(await enregistrerEspacesMaison({ liste, horsMenu }), "Le menu de l'établissement est enregistré pour toute l'équipe.");
  };
  const revenir = async () => {
    if (!window.confirm("Revenir au menu par défaut pour toute l'équipe ? Le rangement des espaces sera effacé.")) return false;
    return dire(await enregistrerEspacesMaison({ liste: [], horsMenu: [] }), 'Menu par défaut rétabli.');
  };

  return (
    <div style={s.pile}>
      <p className="nav-organizer-intro">Le menu de toute l'équipe dans cet établissement. Chacun ne voit que les modules auxquels il a droit, et peut ranger son propre menu.</p>
      <Ligne colonne derniere titre="Espace ouvert au démarrage" aide="Pour la direction. Le reste de l'équipe arrive dans l'espace de son métier, et chacun peut choisir le sien.">
        <ChoixPilules label="Espace ouvert au démarrage" valeur={garde?.depart || ''} options={[DEPART_METIER, ...ESPACES]} onChange={async (id) => dire(await enregistrerEspacesMaison({ depart: id || null }), 'Enregistré.')} />
      </Ligne>
      <Rangement depart={depart} items={items} onEnregistrer={enregistrer} onRevenir={garde?.liste.length ? revenir : null} libelleRevenir="Revenir au menu par défaut" />
    </div>
  );
}

const s = { pile: { ...ui.liste, maxWidth: 'none', gap: 6 } };
