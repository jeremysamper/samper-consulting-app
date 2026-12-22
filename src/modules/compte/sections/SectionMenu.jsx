import React from 'react';
import NavOrganizer from '../../../components/nav/NavOrganizer.jsx';
import { notify } from '../../../components/toast/index.js';
import { useShell } from '../../../layouts/ShellContext.js';
import { useMenuConfig } from '../../../hooks/useMenuConfig.js';
import { applyNavOrder, useNavOrder } from '../../../hooks/useNavOrder.js';
import { isModuleActiveForEtab, navItems, regrouperEntreesHotel } from '../../moduleConfig.js';
import { basculeEspaces } from '../../../utils/espaces.js';
import { BasculeEspaces, MenuEspacesMaison, MenuEspacesPerso } from './SectionMenuEspaces.jsx';
import { aplatirMenu, configDepuisEdition, construireMenu, groupesDepuisMenu } from '../../../utils/menuConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Ranger le menu (02.12.2026), sur tous les appareils.
//
//   Mon menu (tout compte) : les modules que la personne voit, rangés pour
//   elle seule dans cet établissement (user_settings). Il l'emporte sur le
//   menu de l'établissement ; « Revenir au menu de l'établissement » l'efface.
//   Menu de l'établissement (consultant et patron, RLS de reglages_maison) :
//   tous les modules choisis pour la maison, rangés pour toute l'équipe. Un
//   module que l'éditeur ne voit pas ici (réservé au consultant, éteint dans
//   la maison) garde sa place.
//
// Le tableau de bord reste en tête du menu, hors catégorie.
// ─────────────────────────────────────────────────────────────────────────────

// Réservés au consultant (useVisibleNav) : le patron ne les range pas.
const CONSULTANT_SEUL = ['faq', 'consultant_tools'];

function useLibelles() {
  const shell = useShell();
  return shell?.getLabelForModule || ((id, label) => label);
}

// Les quatre espaces allumés ici : leur éditeur, sinon celui des catégories.
export function SectionMenuPerso(props) {
  const shell = useShell();
  if (props.etablissement?.id && shell?.espaces) return <MenuEspacesPerso {...props} />;
  return <MenuCategoriesPerso {...props} />;
}

export function SectionMenuMaison(props) {
  const { maisonBrut } = useMenuConfig({ etabId: props.etablissement?.id, userId: props.user?.id });
  if (!props.etablissement?.id) return null;
  return (
    <>
      <BasculeEspaces {...props} />
      {basculeEspaces(maisonBrut) ? <MenuEspacesMaison {...props} /> : <MenuCategoriesMaison {...props} />}
    </>
  );
}

function MenuCategoriesPerso({ user, etablissement }) {
  const shell = useShell();
  const getLabel = useLibelles();
  const { perso, enregistrerPerso } = useMenuConfig({ etabId: etablissement?.id, userId: user?.id });
  // Le menu affiché par la coque : celui de la personne, ou de la maison.
  const menu = shell?.menu;
  const depart = React.useMemo(() => (menu ? groupesDepuisMenu(menu) : []), [menu]);
  const items = React.useMemo(() => (menu ? aplatirMenu(menu) : []), [menu]);
  if (!etablissement?.id || !menu) return null;

  const enregistrer = async (groupes) => {
    const { error } = await enregistrerPerso(configDepuisEdition(groupes));
    if (error) { notify(error, 'error'); return false; }
    notify('Votre menu est enregistré.', 'success');
    return true;
  };
  const revenir = async () => {
    if (!window.confirm("Revenir au menu de l'établissement ? Votre rangement sera effacé.")) return false;
    const { error } = await enregistrerPerso(null);
    if (error) { notify(error, 'error'); return false; }
    notify("Vous suivez de nouveau le menu de l'établissement.", 'success');
    return true;
  };

  return (
    <NavOrganizer
      depart={depart}
      items={items}
      getLabel={getLabel}
      onEnregistrer={enregistrer}
      onRevenir={perso ? revenir : null}
      libelleRevenir="Revenir au menu de l'établissement"
      intro={(
        <p className="nav-organizer-intro">
          {perso
            ? "Votre propre menu, pour vous seul dans cet établissement. Il passe avant le menu de l'établissement."
            : "Vous suivez le menu de l'établissement. Rangez-le à votre façon : ce rangement ne vaudra que pour vous."}
          {' '}Le tableau de bord reste en tête.
        </p>
      )}
    />
  );
}

function MenuCategoriesMaison({ user, etablissement }) {
  const getLabel = useLibelles();
  const { maison, perso, enregistrerMaison } = useMenuConfig({ etabId: etablissement?.id, userId: user?.id });
  const { order: navOrder } = useNavOrder();
  const consultant = user?.role === 'consultant';

  // Tous les modules (menu complet d'avant, pour garder la place de ceux que
  // l'éditeur ne voit pas), puis ceux qu'il range ici.
  const tous = React.useMemo(() => applyNavOrder(navItems, navOrder), [navOrder]);
  // Entrée « Chambres et séjours » : une seule ligne à ranger pour ses quatre
  // pages, comme dans le menu ; les autres gardent leur place (menuAvant).
  const montrables = React.useMemo(() => regrouperEntreesHotel(tous.filter((item) => item.categorie
    && isModuleActiveForEtab(etablissement, item.permKey)
    && (consultant || !CONSULTANT_SEUL.includes(item.id)))).entrees, [tous, etablissement, consultant]);
  const menuAvant = React.useMemo(() => construireMenu(tous, maison), [tous, maison]);
  const depart = React.useMemo(() => groupesDepuisMenu(construireMenu(montrables, maison)), [montrables, maison]);
  if (!etablissement?.id) return null;

  const enregistrer = async (groupes, fusions) => {
    const montres = new Set(montrables.map((item) => item.id));
    const { error } = await enregistrerMaison(configDepuisEdition(groupes, { menuAvant, montres, fusions }));
    if (error) { notify(error, 'error'); return false; }
    notify("Le menu de l'établissement est enregistré pour toute l'équipe.", 'success');
    return true;
  };
  const revenir = async () => {
    if (!window.confirm("Revenir au menu par défaut pour toute l'équipe ? Les catégories créées seront effacées.")) return false;
    const { error } = await enregistrerMaison(null);
    if (error) { notify(error, 'error'); return false; }
    notify('Menu par défaut rétabli.', 'success');
    return true;
  };

  return (
    <NavOrganizer
      depart={depart}
      items={montrables}
      getLabel={getLabel}
      onEnregistrer={enregistrer}
      onRevenir={maison ? revenir : null}
      libelleRevenir="Revenir au menu par défaut"
      intro={(
        <p className="nav-organizer-intro">
          Le menu de toute l'équipe dans cet établissement. Chacun ne voit que les modules auxquels il a droit, et peut ranger son propre menu.
          {perso ? " Vous avez votre propre menu : il reste tel quel pour vous." : ''}
        </p>
      )}
    />
  );
}
