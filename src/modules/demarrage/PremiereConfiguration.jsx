import React from 'react';
import {
  BedDouble, Calculator, CalendarHeart, ChartLine, Check, ChefHat, ChevronDown, ConciergeBell, Flower2, ListChecks, Pencil, Plus, RotateCcw,
  ShoppingCart, Store, Users, UtensilsCrossed,
} from 'lucide-react';
import { Btn, Coche } from '../../components/ui/index.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { notify } from '../../components/toast/index.js';
import EditeurEspaces from '../../components/nav/EditeurEspaces.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useLanguage } from '../../hooks/useLanguage.js';
import { useShell } from '../../layouts/ShellContext.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { construireEspaces, espaceDeDepart, idPageEspace, libelleEspace } from '../../utils/espaces.js';
import { modulesVisibles } from '../../utils/modulesVisibles.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import { getModuleIcon } from '../moduleIcons.js';
import { defaultPermissions, isModuleActiveForEtab, navItems, roles, TYPES_ETABLISSEMENT } from '../moduleConfig.js';
import {
  allerA, dependancesManquantes, DESCRIPTION_MODULE, DEVISE_APP, DEVISES, espacesDe, ETAPES_PARCOURS, etapeValide, FUSEAU_APP, FUSEAUX, LANGUES, libellePays, libellePriorite,
  modulesParEspace, MODULES_A_RANGER, PAYS, poserPays, PRIORITES_PAR_ESPACE, questionsUtiles, stylesProposes, suggererPriorites,
} from './configuration.js';
import { lignesTaux, STATUTS_TVA, volet } from './fiscalite.js';
import { usePremiereConfiguration } from './configurationService.js';
import TaxesEditeur from './TaxesEditeur.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import './premiereConfiguration.css';

// ─────────────────────────────────────────────────────────────────────────────
// Première configuration (22.12.2026) : quatre étapes, moins de cinq minutes.
// Chaque choix est proposé, aucun n'est imposé ; rien ne s'enregistre pour
// l'établissement avant la confirmation du récapitulatif. Le brouillon suit la
// personne (configurationService.js) : on ferme, on revient, on reprend.
// ─────────────────────────────────────────────────────────────────────────────

const itemParId = new Map(navItems.map((i) => [i.id, i]));
const ROLES_APERCU = ['patron', 'resp_cuisine', 'cuisinier', 'serveur', 'hote', 'receptionniste', 'gouvernante', 'technicien', 'praticien_spa'];
const ICONES_PRIORITES = {
  cuisine: ChefHat, cout_matiere: Calculator, diner: UtensilsCrossed, table: ConciergeBell, comptoir: Store, evenements: CalendarHeart,
  sejours: BedDouble, spa: Flower2, equipes: Users, achats: ShoppingCart, gestion: ChartLine,
};
const PENSIONS = [{ id: 'oui', label: 'Oui' }, { id: 'non', label: 'Non' }];
const CAISSES = [
  { id: 'jouanet', label: 'Utiliser la caisse de Jouanet' },
  { id: 'externe', label: 'Garder ma caisse actuelle' },
  { id: '', label: 'Plus tard' },
];

function useNoms() {
  const shell = useShell();
  const nom = shell?.getLabelForModule || ((id, label) => label);
  return React.useCallback((id) => { const i = itemParId.get(id); return i ? nom(i.id, i.label) : id; }, [nom]);
}
// Des noms séparés par des virgules, chacun dans son nœud : ils se traduisent
// un par un.
const Noms = ({ ids, nom }) => ids.map((id, i) => <React.Fragment key={id}>{i ? ', ' : ''}<span>{nom(id)}</span></React.Fragment>);

export default function PremiereConfiguration({ user, etablissement, neuf, onFermer, onFini }) {
  const parcours = usePremiereConfiguration({ user, etablissement, neuf });
  const { setLang } = useLanguage(etablissement?.id);
  const { pret, brouillon: b, vue, changer, etat, consultant } = parcours;
  const teteRef = React.useRef(null);
  const etape = b?.etape;
  const index = ETAPES_PARCOURS.findIndex((e) => e.id === etape);
  const aller = React.useCallback((id, options) => {
    changer((prec) => allerA(prec, id, options));
    requestAnimationFrame(() => { teteRef.current?.focus({ preventScroll: true }); teteRef.current?.scrollIntoView({ block: 'start' }); });
  }, [changer]);
  // Le retour de l'appareil recule d'une étape, puis ferme le parcours.
  const reculer = () => (index > 0 ? aller(ETAPES_PARCOURS[index - 1].id) : onFermer());
  useBackLayer(pret, reculer, `premiere-config-${etape}`);

  if (!pret) return <div className="pc-page"><p className="pc-aide" aria-live="polite">Chargement de la configuration…</p></div>;

  const valide = etapeValide(b, etape);
  const suivante = ETAPES_PARCOURS[index + 1]?.id;
  const versRecap = b.retour === 'recapitulatif';
  const confirmer = async (options) => {
    const r = await parcours.confirmer(options);
    if (!r) return;
    if (b.maison.langue) setLang(b.maison.langue);
    notify(r.enAttente.length ? 'La configuration est enregistrée. Les modules à allumer attendent votre consultant.' : 'La configuration est enregistrée.', 'success');
    onFini(vue.actif ? idPageEspace(departDe(b, vue, user, etablissement)) : 'dashboard');
  };

  return (
    <div className="pc-page">
      <div className="pc-grille">
        <header className="pc-bande">
          <div className="pc-tete">
            <h2 ref={teteRef} tabIndex={-1} className="pc-titre">{TITRES[etape].titre}</h2>
            <button type="button" className="pc-lien" onClick={onFermer}>Continuer plus tard</button>
            <p className="pc-aide">{TITRES[etape].aide}</p>
          </div>
          <ol className="pc-etapes">
            {ETAPES_PARCOURS.map((e, i) => {
              const passee = b.vues.includes(e.id);
              return (
                <li key={e.id}>
                  <button type="button" className="pc-etape" data-faite={(passee && i < index) || undefined} aria-current={e.id === etape ? 'step' : undefined} disabled={!passee || (i > index && !valide)} onClick={() => aller(e.id)}>
                    <span className="pc-etape-rang" data-no-translate>{passee && i < index ? <Check size={16} aria-hidden="true" /> : i + 1}</span>
                    <span>{e.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </header>

        {etape === 'maison' && <EtapeMaison b={b} changer={changer} consultant={consultant} />}
        {etape === 'priorites' && <EtapePriorites b={b} vue={vue} changer={changer} etablissement={etablissement} />}
        {etape === 'modules' && <EtapeModules b={b} vue={vue} changer={changer} etablissement={etablissement} consultant={consultant} />}
        {etape === 'recapitulatif' && <EtapeRecap b={b} vue={vue} changer={changer} aller={aller} parcours={parcours} user={user} etablissement={etablissement} />}

        {etat.conflit && (
          <div className="pc-alerte" role="alert">
            <span>Ces réglages ont changé sur un autre poste. Relisez-les, puis confirmez.</span>
            <Btn small onClick={parcours.relire}>Relire les changements</Btn>
          </div>
        )}
        {etat.erreur && <div className="pc-alerte" role="alert">{etat.erreur}</div>}

        <footer className="pc-pied">
          {index > 0 && !versRecap && <Btn onClick={reculer} disabled={etat.enCours}>Retour</Btn>}
          {versRecap && <Btn variant="primary" disabled={!valide} onClick={() => aller('recapitulatif')}>Revenir au récapitulatif</Btn>}
          {!versRecap && suivante && <Btn variant="primary" disabled={!valide} onClick={() => aller(suivante)}>Continuer</Btn>}
          {etape === 'recapitulatif' && <Btn variant="primary" disabled={etat.enCours || etat.conflit} onClick={() => confirmer()}>{etat.enCours ? 'Enregistrement…' : 'Confirmer et ouvrir'}</Btn>}
        </footer>
      </div>
    </div>
  );
}

const TITRES = {
  maison: { titre: 'Établissement', aide: 'Vérifiez ces informations. Elles restent modifiables dans Réglages.' },
  priorites: { titre: 'Priorités', aide: 'Trois priorités proposées selon votre établissement. Changez-les si besoin.' },
  modules: { titre: 'Modules', aide: "Cochez les modules utiles à votre équipe. Décocher retire le raccourci, sans rien effacer." },
  recapitulatif: { titre: 'Récapitulatif', aide: 'Relisez, puis confirmez.' },
};

function visiblesPour(role, vue, etablissement) {
  const prevu = { ...etablissement, modulesActifs: vue.activation.valeur };
  return construireEspaces(modulesVisibles({ role, perms: getPermissionsForRole(role) || {}, defauts: defaultPermissions[role] || {}, etablissement: prevu, voitPoints: role === 'patron' || role === 'consultant' }), vue.config);
}
const departDe = (b, vue, user, etablissement) => espaceDeDepart(visiblesPour(user.role, vue, etablissement), { maison: b.depart, role: user.role }) || 'cuisine';

// ── 1. Établissement ────────────────────────────────────────────────────────

function EtapeMaison({ b, changer, consultant }) {
  const m = b.maison;
  const poser = (changement) => changer({ maison: { ...m, ...changement } });
  // Un champ proposé par le pays, puis changé à la main, ne bouge plus.
  const choisir = (cle) => (e) => poser({ [cle]: e.target.value, touches: [...new Set([...(m.touches || []), cle])] });
  return (
    <section className="pc-section pc-section--aeree">
      <div className="pc-champs">
        <label className="pc-champ pc-champ--large"><span style={st.label}>Nom de l'établissement</span>
          <input style={st.champ} value={m.nom} onChange={(e) => poser({ nom: e.target.value })} autoComplete="organization" required />
        </label>
        <label className="pc-champ"><span style={st.label}>Type</span>
          <select style={st.champ} value={m.type} onChange={(e) => poser({ type: e.target.value, style: stylesProposes(m.type).includes(m.style) ? '' : m.style })}>
            <option value="">Choisir</option>
            {[...new Set([...TYPES_ETABLISSEMENT, ...(m.type ? [m.type] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="pc-champ"><span style={st.label}>Pays</span>
          <select style={st.champ} value={m.pays} onChange={(e) => changer({ maison: poserPays(m, e.target.value) })}>
            {PAYS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
      </div>
      <div className="pc-champ">
        <span id="pc-style" style={st.label}>Style</span>
        <div className="pc-puces" role="group" aria-labelledby="pc-style">
          {stylesProposes(m.type).map((x) => <button key={x} type="button" className="pc-puce" aria-pressed={m.style === x} onClick={() => poser({ style: m.style === x ? '' : x })}>{x}</button>)}
        </div>
        <input style={st.champ} value={m.style} onChange={(e) => poser({ style: e.target.value })} aria-labelledby="pc-style" placeholder="Ou écrivez le vôtre" />
      </div>
      <div className="pc-champs">
        <label className="pc-champ"><span style={st.label}>Langue de l'app sur ce poste</span>
          <select style={st.champ} value={m.langue} onChange={choisir('langue')} data-no-translate>{LANGUES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
        </label>
        <label className="pc-champ"><span style={st.label}>Devise</span>
          <select style={st.champ} value={m.devise} onChange={choisir('devise')} data-no-translate>{DEVISES.map((d) => <option key={d}>{d}</option>)}</select>
        </label>
        <label className="pc-champ"><span style={st.label}>Fuseau horaire</span>
          <select style={st.champ} value={m.fuseau} onChange={choisir('fuseau')} data-no-translate>{FUSEAUX.map((f) => <option key={f}>{f}</option>)}</select>
        </label>
      </div>
      {(m.devise !== DEVISE_APP || m.fuseau !== FUSEAU_APP) && <p className="pc-aide">Pour l&apos;instant, l&apos;app affiche les francs suisses et l&apos;heure de Zurich. Votre choix est enregistré.</p>}
      {!consultant && <p className="pc-aide">Votre consultant modifie le nom et le type. Vos corrections lui sont transmises.</p>}
    </section>
  );
}

// Une ligne à cocher et sa phrase : la même pour les priorités et les modules,
// sans cadre ni rond. Le titre nomme la case, la phrase la décrit. La coche se
// trace sous le doigt, jamais à l'ouverture de la page.
function Tuile({ Icone, titre, description, marque, cochee, onClick }) {
  const id = React.useId();
  const [touchee, setTouchee] = React.useState(false);
  return (
    <button type="button" role="checkbox" className="pc-tuile" aria-checked={cochee} aria-labelledby={`${id}-t`} aria-describedby={marque ? `${id}-m ${id}-d` : `${id}-d`} onClick={() => { setTouchee(true); onClick(); }}>
      <Icone size={22} strokeWidth={1.6} aria-hidden="true" className="pc-tuile-picto" />
      <span className="pc-ligne-texte">
        <span className="pc-tuile-tete">
          <span id={`${id}-t`} className="pc-ligne-titre">{titre}</span>
          {marque && <span id={`${id}-m`} className="pc-marque">{marque}</span>}
        </span>
        <span id={`${id}-d`} className="pc-aide">{description}</span>
      </span>
      <span className="pc-tuile-etat" aria-hidden="true">
        {!cochee && <Plus size={20} strokeWidth={1.6} />}
        {cochee && (touchee ? <Coche taille={23} epaisseur={2.1} /> : <Check size={20} strokeWidth={2.4} />)}
      </span>
    </button>
  );
}

// Une catégorie : son nom en grand d'un côté, ses lignes de l'autre.
function Categorie({ id, label, choisis, total, children }) {
  return (
    <section className="pc-groupe" aria-labelledby={`pc-groupe-${id}`}>
      <div className="pc-groupe-tete">
        <h3 id={`pc-groupe-${id}`} className="pc-groupe-nom">{label}</h3>
        {total > 0 && <p className="pc-compte"><span data-no-translate>{choisis}</span> <span>sur</span> <span data-no-translate>{total}</span></p>}
      </div>
      <ul className="pc-tuiles">{children}</ul>
    </section>
  );
}

function Bilan({ nombre, un, plusieurs }) {
  return <p className="pc-bilan" role="status"><span className="pc-bilan-nombre" data-no-translate>{nombre}</span> <span>{nombre > 1 ? plusieurs : un}</span></p>;
}

// ── 2. Priorités ────────────────────────────────────────────────────────────

function EtapePriorites({ b, vue, changer, etablissement }) {
  const questions = questionsUtiles({ type: b.maison.type, priorites: vue.priorites });
  const proposees = suggererPriorites(b.maison.type, b.maison.style);
  const basculer = (id) => changer({ priorites: vue.priorites.includes(id) ? vue.priorites.filter((x) => x !== id) : [...vue.priorites, id] });
  const reliee = ['caisse', 'kds'].some((id) => isModuleActiveForEtab(etablissement, id)) && b.caisse === 'externe';
  return (
    <>
      <section className="pc-section">
        <div className="pc-barre">
          <Bilan nombre={vue.priorites.length} un="priorité choisie" plusieurs="priorités choisies" />
          <div className="pc-liens">
            <button type="button" className="pc-lien" onClick={() => changer({ priorites: null })}><RotateCcw size={16} aria-hidden="true" /> <span>Reprendre les trois proposées</span></button>
            <button type="button" className="pc-lien" onClick={() => changer({ priorites: [] })}><ListChecks size={16} aria-hidden="true" /> <span>Choisir les modules un par un</span></button>
          </div>
        </div>
        {PRIORITES_PAR_ESPACE.map((espace) => (
          <Categorie key={espace.id} id={espace.id} label={espace.label}>
            {espace.priorites.map((p) => (
              <li key={p.id}>
                <Tuile Icone={ICONES_PRIORITES[p.id]} titre={p.label} description={p.description} marque={proposees.includes(p.id) ? 'Proposé pour vous' : null} cochee={vue.priorites.includes(p.id)} onClick={() => basculer(p.id)} />
              </li>
            ))}
          </Categorie>
        ))}
      </section>
      {(questions.pensions || questions.caisse) && (
        <section className="pc-section">
          {questions.pensions && (
            <div className="pc-question"><h3 className="pc-sous-titre">Repas en pension</h3>
              <ChoixPilules label="Repas en pension" valeur={b.pensions == null ? '' : b.pensions ? 'oui' : 'non'} options={PENSIONS} onChange={(v) => changer({ pensions: v === 'oui' })} />
            </div>
          )}
          {questions.caisse && (
            <div className="pc-question"><h3 className="pc-sous-titre">Caisse</h3>
              <ChoixPilules label="Caisse" valeur={b.caisse} options={CAISSES} onChange={(caisse) => changer({ caisse })} />
              {b.caisse === 'externe' && <p className="pc-aide">Vous gardez votre caisse. Reliez-la ensuite dans Réglages, Connexions.</p>}
              {reliee && <p className="pc-aide">La caisse ou l&apos;écran de cuisine est déjà en service, sans changement.</p>}
            </div>
          )}
        </section>
      )}
    </>
  );
}

// ── 3. Modules ──────────────────────────────────────────────────────────────

function EtapeModules({ b, vue, changer, etablissement, consultant }) {
  const nom = useNoms();
  const [tous, setTous] = React.useState(false);
  const [recherche, setRecherche] = React.useState('');
  const motifs = new Map(vue.recommandes.map((r) => [r.id, r.motif]));
  const retenus = new Set(vue.retenus);
  const description = (id) => motifs.get(id) || DESCRIPTION_MODULE[id];
  const cherche = makeSearchMatcher(recherche);
  // En vue : ce qui est proposé, ce qui est coché, et ce que la personne vient
  // de décocher. Le reste attend derrière « Autres modules ».
  const enVue = (i) => motifs.has(i.id) || retenus.has(i.id) || i.id in b.choix;
  const autres = MODULES_A_RANGER.filter((i) => !enVue(i)).length;
  const liste = MODULES_A_RANGER.filter((i) => (recherche ? cherche(`${nom(i.id)} ${i.label} ${description(i.id)}`) : tous || enVue(i)));
  const comptes = new Map(modulesParEspace(MODULES_A_RANGER, vue.groupes).map((e) => [e.id, { choisis: e.modules.filter((i) => retenus.has(i.id)).length, total: e.modules.length }]));
  const manques = dependancesManquantes(vue.retenus, { caisse: b.caisse });
  const allume = (id) => isModuleActiveForEtab(etablissement, itemParId.get(id)?.permKey);
  const aAllumer = vue.retenus.filter((id) => !allume(id));
  const decoches = MODULES_A_RANGER.map((i) => i.id).filter((id) => b.choix[id] === false && allume(id));
  const retenir = (id, oui) => {
    const groupes = oui ? b.groupes : (b.groupes || null)?.map((g) => ({ ...g, ids: g.ids.filter((m) => m !== id) })) || null;
    changer({ choix: { ...b.choix, [id]: oui }, groupes });
  };

  return (
    <>
      <section className="pc-section">
        <div className="pc-barre">
          <Bilan nombre={vue.retenus.length} un="module choisi" plusieurs="modules choisis" />
          <SearchToggle value={recherche} onChange={setRecherche} placeholder="Rechercher un module" />
        </div>
        {modulesParEspace(liste, vue.groupes).map((espace) => (
          <Categorie key={espace.id} id={espace.id} label={espace.label} {...comptes.get(espace.id)}>
            {espace.modules.map(({ id }) => {
              const besoins = manques.filter((m) => m.id === id).map((m) => m.besoin);
              return (
                <li key={id} data-module={id}>
                  <Tuile Icone={getModuleIcon(id)} titre={nom(id)} description={description(id)} cochee={retenus.has(id)} onClick={() => retenir(id, !retenus.has(id))} />
                  {besoins.length > 0 && (
                    <span className="pc-besoin"><span>S'appuie sur :</span> <Noms ids={besoins} nom={nom} />
                      <button type="button" className="pc-lien" onClick={() => changer({ choix: { ...b.choix, ...Object.fromEntries(besoins.map((x) => [x, true])) } })}>Ajouter</button>
                    </span>
                  )}
                </li>
              );
            })}
          </Categorie>
        ))}
        {!liste.length && <p className="pc-aide pc-note">Aucun module ne correspond à votre recherche.</p>}
        {!recherche && autres > 0 && (
          <div className="pc-note"><button type="button" className="pc-lien" aria-expanded={tous} onClick={() => setTous((t) => !t)}><ChevronDown size={16} aria-hidden="true" /> {tous ? <span>Moins de modules</span> : <><span>Autres modules</span> <span data-no-translate>({autres})</span></>}</button></div>
        )}
        {aAllumer.length > 0 && <p className="pc-aide pc-note"><span>{consultant ? 'Seront allumés à la confirmation :' : 'À activer par le consultant :'}</span> <Noms ids={aAllumer} nom={nom} />.</p>}
        {decoches.length > 0 && <p className="pc-aide pc-note" role="status"><span>Sans raccourci, mais toujours activés :</span> <Noms ids={decoches} nom={nom} />. <span>La recherche les ouvre.</span></p>}
      </section>

      <section className="pc-section">
        <Depli titre="Ranger les modules dans les espaces" aide="Déjà rangés. Un module peut figurer dans plusieurs espaces.">
          <EditeurEspaces
            groupes={vue.groupes} depart={vue.groupes} items={MODULES_A_RANGER.filter((i) => retenus.has(i.id))}
            getLabel={(id) => nom(id)}
            onGroupes={(groupes) => changer({ groupes, choix: { ...b.choix, ...Object.fromEntries(vue.retenus.map((id) => [id, espacesDe(groupes, id).length > 0])) } })}
          />
        </Depli>
        <Depli titre="Aperçu par métier" aide="Choisissez un métier pour voir ses espaces et ses modules.">
          <ApercuEquipe vue={vue} etablissement={etablissement} nom={nom} />
        </Depli>
      </section>
    </>
  );
}

function Depli({ titre, aide, children }) {
  const [ouvert, setOuvert] = React.useState(false);
  return (
    <section className="pc-depli">
      <button type="button" className="pc-depli-tete" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <span className="pc-ligne-texte"><span className="pc-ligne-titre">{titre}</span><span className="pc-aide">{aide}</span></span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {ouvert && <div className="pc-depli-corps">{children}</div>}
    </section>
  );
}

// Ce que verra chaque métier : ses droits réels, sur les modules prévus.
function ApercuEquipe({ vue, etablissement, nom }) {
  const [role, setRole] = React.useState('cuisinier');
  const menu = React.useMemo(() => visiblesPour(role, vue, etablissement), [role, vue, etablissement]);
  return (
    <>
      <ChoixPilules label="Métier" valeur={role} options={ROLES_APERCU.map((id) => ({ id, label: roles[id].label }))} onChange={setRole} />
      {menu.espaces.length ? (
        <ul className="pc-lignes">
          {menu.espaces.map((e) => (
            <li key={e.id} className="pc-ligne pc-ligne--haut"><span className="pc-ligne-titre">{e.label}</span><span className="pc-aide pc-valeur"><Noms ids={e.pages.map((i) => i.id)} nom={nom} /></span></li>
          ))}
        </ul>
      ) : <p className="pc-aide">Aucun espace pour ce métier. Messages et réglages restent accessibles.</p>}
      <p className="pc-aide">Les droits se règlent dans Rôles et accès.</p>
    </>
  );
}

// ── 4. Récapitulatif ────────────────────────────────────────────────────────

function Rubrique({ titre, onModifier, children }) {
  const id = React.useId();
  return (
    <section className="pc-groupe" aria-labelledby={id}>
      <div className="pc-groupe-tete">
        <h3 id={id} className="pc-groupe-nom">{titre}</h3>
        {onModifier && <button type="button" className="pc-lien" onClick={onModifier} aria-labelledby={`${id}-m ${id}`}><Pencil size={16} aria-hidden="true" /> <span id={`${id}-m`}>Modifier</span></button>}
      </div>
      <div className="pc-rubrique">{children}</div>
    </section>
  );
}

function EtapeRecap({ b, vue, changer, aller, parcours, user, etablissement }) {
  const nom = useNoms();
  const [taxesOuvertes, setTaxesOuvertes] = React.useState(false);
  const m = b.maison;
  const corriger = (etape) => () => aller(etape, { depuisRecap: true });
  const monMenu = React.useMemo(() => visiblesPour(user.role, vue, etablissement), [user.role, vue, etablissement]);
  const { lignes, perdus } = vue.changements;
  const v = volet(b.fiscalite, m.pays);
  const inconnus = lignesTaux(b.fiscalite, m.pays, parcours.taux.liste, zurichToday()).filter((l) => l.etat !== 'verifie').length;
  const hotel = vue.retenus.includes('hebergement');
  return (
    <section className="pc-section">
      <Rubrique titre="Établissement" onModifier={corriger('maison')}>
        <p className="pc-aide"><span data-no-translate>{m.nom}</span>, <span>{m.type}</span>{m.style ? <>, <span>{m.style}</span></> : null}, <span>{libellePays(m.pays)}</span>, <span data-no-translate>{m.devise}, {m.fuseau}</span></p>
      </Rubrique>
      <Rubrique titre="Priorités" onModifier={corriger('priorites')}>
        <p className="pc-aide">{vue.priorites.length ? vue.priorites.map((p, i) => <React.Fragment key={p}>{i ? ', ' : ''}<span>{libellePriorite(p)}</span></React.Fragment>) : 'Modules choisis à la main'}</p>
      </Rubrique>
      <Rubrique titre="Modules" onModifier={corriger('modules')}>
        <ul className="pc-lignes">
          {vue.groupes.filter((g) => g.ids.length).map((g) => <li key={g.id} className="pc-ligne pc-ligne--haut"><span className="pc-ligne-titre">{g.label}</span><span className="pc-aide pc-valeur"><Noms ids={g.ids} nom={nom} /></span></li>)}
        </ul>
      </Rubrique>
      <Rubrique titre="TVA et taxes">
        <p className="pc-aide">
          <span>Statut de TVA</span>{' : '}<span>{STATUTS_TVA.find((x) => x.id === v.statut)?.label}</span>{'. '}
          {v.statut !== 'non_assujetti' && inconnus > 0 && <><span>Des taux restent à vérifier.</span>{' '}</>}
          <span>Vous pouvez y revenir plus tard dans Réglages.</span>
        </p>
        <div><button type="button" className="pc-puce" aria-expanded={taxesOuvertes} onClick={() => setTaxesOuvertes((o) => !o)}>{taxesOuvertes ? 'Fermer' : 'Régler maintenant'}</button></div>
        {taxesOuvertes && <TaxesEditeur fiscalite={b.fiscalite} pays={m.pays} taux={parcours.taux} hotel={hotel} onChange={(fiscalite) => changer({ fiscalite })} />}
      </Rubrique>
      <Rubrique titre="Présentation de l'app">
        <ChoixPilules label="Présentation de l'app" valeur={vue.actif ? 'espaces' : 'categories'} options={[{ id: 'espaces', label: 'Quatre espaces' }, { id: 'categories', label: 'Menu par catégories' }]} onChange={(presentation) => changer({ presentation })} />
        {vue.actif && monMenu.espaces.length > 0 && (
          <div className="pc-champ"><span style={st.label}>Espace ouvert au démarrage pour la direction</span>
            <ChoixPilules label="Espace ouvert au démarrage" valeur={espaceDeDepart(monMenu, { maison: b.depart, role: user.role })} options={monMenu.espaces} onChange={(depart) => changer({ depart })} />
            <p className="pc-aide">L'équipe arrive directement dans l'espace de son métier.</p>
          </div>
        )}
      </Rubrique>
      <Rubrique titre="Changements">
        {!lignes.length && <p className="pc-aide">Rien ne change dans les menus.</p>}
        <ul className="pc-lignes">
          {lignes.map((l) => (
            <li key={`${l.type}-${l.id || ''}`} className="pc-ligne pc-ligne--haut">
              <span className="pc-ligne-titre">{{ espace: libelleEspace(l.id), activation: 'Modules activés', demande: 'À activer par le consultant', presentation: 'Présentation' }[l.type]}</span>
              <span className="pc-aide pc-valeur">
                {l.type === 'presentation' && (l.actif ? 'Les quatre espaces remplacent le menu par catégories. Le retour reste possible.' : 'Le menu par catégories revient.')}
                {(l.type === 'activation' || l.type === 'demande') && l.modules.map((cle, i) => <React.Fragment key={cle}>{i ? ', ' : ''}<span>{nom(navItems.find((x) => x.permKey === cle)?.id)}</span></React.Fragment>)}
                {l.type === 'espace' && l.entres.length > 0 && <span className="pc-bloc"><span>Ajoutés :</span> <Noms ids={l.entres} nom={nom} /></span>}
                {l.type === 'espace' && l.sortis.length > 0 && <span className="pc-bloc"><span>Retirés :</span> <Noms ids={l.sortis} nom={nom} /></span>}
              </span>
            </li>
          ))}
        </ul>
        {perdus.length > 0 && <p className="pc-aide" role="status"><span>Sans raccourci, mais toujours activés :</span> <Noms ids={perdus} nom={nom} />. <span>La recherche les ouvre.</span></p>}
      </Rubrique>
    </section>
  );
}
