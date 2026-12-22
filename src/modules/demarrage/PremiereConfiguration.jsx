import React from 'react';
import { Check, Pencil } from 'lucide-react';
import { Btn, Panneau } from '../../components/ui/index.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { notify } from '../../components/toast/index.js';
import EditeurEspaces from '../../components/nav/EditeurEspaces.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useLanguage } from '../../hooks/useLanguage.js';
import { useShell } from '../../layouts/ShellContext.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { construireEspaces, dernierAccesRetire, ESPACES, espaceDeDepart, idPageEspace, libelleEspace } from '../../utils/espaces.js';
import { modulesVisibles } from '../../utils/modulesVisibles.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import { defaultPermissions, isModuleActiveForEtab, navItems, roles, TYPES_ETABLISSEMENT } from '../moduleConfig.js';
import { getModuleIcon } from '../moduleIcons.js';
import {
  allerA, basculerEspace, dependancesManquantes, DEVISE_APP, DEVISES, espacesDe, ETAPES_PARCOURS, etapeValide, FUSEAU_APP, FUSEAUX, LANGUES, libellePays, libellePriorite,
  MODULES_A_RANGER, PAYS, poserPays, PRIORITES, questionsUtiles, stylesProposes, suggererPriorites,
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
const PENSIONS = [{ id: 'oui', label: 'Oui' }, { id: 'non', label: 'Non' }];
const CAISSES = [
  { id: 'jouanet', label: 'Utiliser la caisse de Jouanet' },
  { id: 'externe', label: 'Garder ma caisse actuelle' },
  { id: '', label: 'Je verrai plus tard' },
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

  if (!pret) return <Panneau style={s.attente}><span aria-live="polite">Chargement de la configuration…</span></Panneau>;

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
        <header className="pc-tete">
          <div>
            <h2 ref={teteRef} tabIndex={-1} className="pc-titre">{TITRES[etape].titre}</h2>
            <p className="pc-aide">{TITRES[etape].aide}</p>
          </div>
          <Btn onClick={onFermer}>Continuer plus tard</Btn>
        </header>
        <ol className="pc-etapes">
          {ETAPES_PARCOURS.map((e, i) => {
            const passee = b.vues.includes(e.id);
            return (
              <li key={e.id}>
                <button type="button" className="pc-etape" aria-current={e.id === etape ? 'step' : undefined} disabled={!passee || (i > index && !valide)} onClick={() => aller(e.id)}>
                  <span className="pc-etape-rang" data-no-translate>{passee && i < index ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
                  <span>{e.label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {etape === 'maison' && <EtapeMaison b={b} changer={changer} consultant={consultant} />}
        {etape === 'priorites' && <EtapePriorites b={b} vue={vue} changer={changer} etablissement={etablissement} />}
        {etape === 'modules' && <EtapeModules b={b} vue={vue} changer={changer} etablissement={etablissement} consultant={consultant} />}
        {etape === 'recapitulatif' && <EtapeRecap b={b} vue={vue} changer={changer} aller={aller} parcours={parcours} user={user} etablissement={etablissement} />}

        {etat.conflit && (
          <div className="pc-alerte" role="alert">
            <span>Ces réglages ont changé sur un autre poste depuis que vous avez commencé. Relisez les changements, puis confirmez.</span>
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
  maison: { titre: 'Votre établissement', aide: 'Vérifiez ces informations. Tout se change plus tard dans Réglages.' },
  priorites: { titre: 'Vos priorités', aide: 'Nous proposons trois priorités selon votre établissement. Gardez-les, changez-les, ou choisissez vos modules vous-même.' },
  modules: { titre: 'Vos modules', aide: 'Chaque module peut avoir un raccourci dans plusieurs espaces. Retirer un raccourci ne coupe rien et ne change aucun droit.' },
  recapitulatif: { titre: 'Récapitulatif', aide: 'Relisez, corrigez si besoin, puis confirmez une seule fois.' },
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
    <Panneau style={s.carte}>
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
      {(m.devise !== DEVISE_APP || m.fuseau !== FUSEAU_APP) && <p className="pc-aide">L'app affiche aujourd'hui les montants en francs suisses et l'heure de Zurich. Votre choix est gardé avec l'établissement.</p>}
      {!consultant && <p className="pc-aide">Le nom et le type affichés dans l'app sont modifiés par votre consultant. Vos corrections lui seront transmises.</p>}
    </Panneau>
  );
}

// ── 2. Priorités ────────────────────────────────────────────────────────────

function EtapePriorites({ b, vue, changer, etablissement }) {
  const questions = questionsUtiles({ type: b.maison.type, priorites: vue.priorites });
  const proposees = suggererPriorites(b.maison.type, b.maison.style);
  const basculer = (id) => changer({ priorites: vue.priorites.includes(id) ? vue.priorites.filter((x) => x !== id) : [...vue.priorites, id] });
  const reliee = ['caisse', 'kds'].some((id) => isModuleActiveForEtab(etablissement, id)) && b.caisse === 'externe';
  return (
    <>
      <Panneau style={s.carte}>
        <div className="pc-priorites" role="group" aria-label="Priorités">
          {PRIORITES.map((p) => {
            const choisie = vue.priorites.includes(p.id);
            return (
              <button key={p.id} type="button" className="pc-priorite" aria-pressed={choisie} onClick={() => basculer(p.id)}>
                <span className="pc-case" aria-hidden="true">{choisie && <Check size={14} />}</span>
                <span><span className="pc-ligne-titre">{p.label}</span>{proposees.includes(p.id) && <span className="pc-aide">Proposé pour vous</span>}</span>
              </button>
            );
          })}
        </div>
        <div className="pc-actions">
          <Btn small onClick={() => changer({ priorites: null })}>Reprendre les trois proposées</Btn>
          <Btn small onClick={() => changer({ priorites: [] })}>Choisir mes modules moi-même</Btn>
        </div>
      </Panneau>
      {(questions.pensions || questions.caisse) && (
        <Panneau style={s.carte}>
          {questions.pensions && (
            <div className="pc-champ"><span style={st.label}>Servez-vous des repas en pension ?</span>
              <ChoixPilules label="Repas en pension" valeur={b.pensions == null ? '' : b.pensions ? 'oui' : 'non'} options={PENSIONS} onChange={(v) => changer({ pensions: v === 'oui' })} />
            </div>
          )}
          {questions.caisse && (
            <div className="pc-champ"><span style={st.label}>Avez-vous déjà une caisse ?</span>
              <ChoixPilules label="Caisse" valeur={b.caisse} options={CAISSES} onChange={(caisse) => changer({ caisse })} />
              {b.caisse === 'externe' && <p className="pc-aide">Votre caisse reste en place. Ni la caisse ni l'écran de cuisine de Jouanet ne seront allumés. Pour relier votre caisse, passez ensuite par Réglages, puis Connexions.</p>}
              {reliee && <p className="pc-aide">La caisse ou l'écran de cuisine sont déjà en service ici : ils restent comme ils sont.</p>}
            </div>
          )}
        </Panneau>
      )}
    </>
  );
}

// ── 3. Modules ──────────────────────────────────────────────────────────────

const FILTRES = [{ id: 'proposes', label: 'Proposés' }, { id: 'retenus', label: 'Retenus' }, { id: 'tous', label: 'Tous' }];

function EtapeModules({ b, vue, changer, etablissement, consultant }) {
  const nom = useNoms();
  const [filtre, setFiltre] = React.useState('proposes');
  const [recherche, setRecherche] = React.useState('');
  const [ordreOuvert, setOrdreOuvert] = React.useState(false);
  const motifs = new Map(vue.recommandes.map((r) => [r.id, r]));
  const retenus = new Set(vue.retenus);
  const cherche = makeSearchMatcher(recherche);
  const manques = dependancesManquantes(vue.retenus, { caisse: b.caisse });
  const liste = MODULES_A_RANGER.filter((i) => (recherche ? cherche(`${nom(i.id)} ${i.label} ${motifs.get(i.id)?.motif || ''}`)
    : filtre === 'tous' || (filtre === 'retenus' ? retenus.has(i.id) : motifs.has(i.id) || retenus.has(i.id))));
  const retenir = (id, oui) => {
    const groupes = oui ? b.groupes : (b.groupes || null)?.map((g) => ({ ...g, ids: g.ids.filter((m) => m !== id) })) || null;
    changer({ choix: { ...b.choix, [id]: oui }, groupes });
  };
  const placer = (id, espace) => {
    const groupes = basculerEspace(vue.groupes, id, espace);
    // Plus aucun espace : le raccourci part, le module reste allumé.
    changer({ groupes, choix: { ...b.choix, [id]: espacesDe(groupes, id).length > 0 } });
  };
  const sortis = dernierAccesRetire([{ ids: MODULES_A_RANGER.filter((i) => isModuleActiveForEtab(etablissement, i.permKey)).map((i) => i.id) }], vue.groupes);

  return (
    <>
      <Panneau style={s.carte}>
        <div className="pc-barre">
          <ChoixPilules label="Modules affichés" valeur={filtre} options={FILTRES} onChange={setFiltre} />
          <SearchToggle value={recherche} onChange={setRecherche} placeholder="Rechercher un module" />
        </div>
        <ul className="pc-lignes">
          {liste.map((item) => {
            const id = item.id;
            const Icone = getModuleIcon(id);
            const pris = retenus.has(id);
            const r = motifs.get(id);
            const actif = isModuleActiveForEtab(etablissement, item.permKey);
            const besoins = manques.filter((m) => m.id === id).map((m) => m.besoin);
            const places = espacesDe(vue.groupes, id);
            return (
              <li key={id} className="pc-ligne pc-module" data-module={id}>
                <label className="pc-module-tete">
                  <input type="checkbox" className="pc-coche" checked={pris} onChange={(e) => retenir(id, e.target.checked)} />
                  <Icone size={18} aria-hidden="true" />
                  <span className="pc-ligne-texte">
                    <span className="pc-ligne-titre">{nom(id)}</span>
                    {r?.motif && <span className="pc-aide">{r.motif}</span>}
                    {!r?.motif && r?.pourModule && <span className="pc-aide"><span>Utile pour</span> <span>{nom(r.pourModule)}</span></span>}
                    {pris && !actif && <span className="pc-aide">{consultant ? 'Sera allumé à la confirmation' : 'À allumer par votre consultant'}</span>}
                    {b.choix[id] === false && r && <span className="pc-aide">Écarté par vous</span>}
                  </span>
                </label>
                {pris && (
                  <span className="pc-puces" role="group" aria-label="Espaces">
                    {ESPACES.map((e) => <button key={e.id} type="button" className="pc-puce pc-puce--petite" aria-pressed={places.includes(e.id)} onClick={() => placer(id, e.id)}>{e.label}</button>)}
                  </span>
                )}
                {besoins.length > 0 && (
                  <span className="pc-besoin"><span>S'appuie sur :</span> <Noms ids={besoins} nom={nom} />
                    <Btn small onClick={() => changer({ choix: { ...b.choix, ...Object.fromEntries(besoins.map((x) => [x, true])) } })}>Ajouter</Btn>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {!liste.length && <p className="pc-aide">Aucun module ne correspond. Affichez tous les modules.</p>}
        {sortis.length > 0 && <p className="pc-aide" role="status"><span>Sans raccourci dans les espaces, mais toujours allumés :</span> <Noms ids={sortis} nom={nom} />. <span>La recherche les ouvre.</span></p>}
      </Panneau>

      <Panneau style={s.carte}>
        <button type="button" className="pc-depli" aria-expanded={ordreOuvert} onClick={() => setOrdreOuvert((o) => !o)}><span>Changer l'ordre dans chaque espace</span></button>
        {ordreOuvert && (
          <EditeurEspaces
            groupes={vue.groupes} depart={vue.groupes} items={MODULES_A_RANGER.filter((i) => retenus.has(i.id))}
            getLabel={(id) => nom(id)}
            onGroupes={(groupes) => changer({ groupes, choix: { ...b.choix, ...Object.fromEntries(vue.retenus.map((id) => [id, espacesDe(groupes, id).length > 0])) } })}
          />
        )}
      </Panneau>
      <ApercuEquipe vue={vue} etablissement={etablissement} nom={nom} />
    </>
  );
}

// Ce que verra chaque métier : ses droits réels, sur les modules prévus.
function ApercuEquipe({ vue, etablissement, nom }) {
  const [role, setRole] = React.useState('cuisinier');
  const menu = React.useMemo(() => visiblesPour(role, vue, etablissement), [role, vue, etablissement]);
  return (
    <Panneau style={s.carte}>
      <h3 className="pc-sous-titre">Ce que verra votre équipe</h3>
      <ChoixPilules label="Métier" valeur={role} options={ROLES_APERCU.map((id) => ({ id, label: roles[id].label }))} onChange={setRole} />
      {menu.espaces.length ? (
        <ul className="pc-lignes">
          {menu.espaces.map((e) => (
            <li key={e.id} className="pc-ligne pc-ligne--haut"><span className="pc-ligne-titre">{e.label}</span><span className="pc-aide pc-valeur"><Noms ids={e.pages.map((i) => i.id)} nom={nom} /></span></li>
          ))}
        </ul>
      ) : <p className="pc-aide">Aucun espace pour ce métier : il garde ses messages et ses réglages.</p>}
      <p className="pc-aide">Les droits ne changent pas ici. Ils se règlent dans Rôles et accès.</p>
    </Panneau>
  );
}

// ── 4. Récapitulatif ────────────────────────────────────────────────────────

function Rubrique({ titre, onModifier, children }) {
  const id = React.useId();
  return (
    <section className="pc-rubrique" aria-labelledby={id}>
      <div className="pc-rubrique-tete">
        <h3 id={id} className="pc-sous-titre">{titre}</h3>
        {onModifier && <button type="button" className="pc-puce" onClick={onModifier} aria-labelledby={`${id}-m ${id}`}><Pencil size={16} aria-hidden="true" /> <span id={`${id}-m`}>Modifier</span></button>}
      </div>
      {children}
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
    <Panneau style={s.carte}>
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
      <Rubrique titre="Ce qui va changer">
        {!lignes.length && <p className="pc-aide">Rien ne change dans les menus.</p>}
        <ul className="pc-lignes">
          {lignes.map((l) => (
            <li key={`${l.type}-${l.id || ''}`} className="pc-ligne pc-ligne--haut">
              <span className="pc-ligne-titre">{{ espace: libelleEspace(l.id), activation: 'Modules allumés', demande: 'À allumer par votre consultant', presentation: 'Présentation' }[l.type]}</span>
              <span className="pc-aide pc-valeur">
                {l.type === 'presentation' && (l.actif ? 'Les quatre espaces remplacent le menu par catégories. Le retour reste possible.' : 'Le menu par catégories revient.')}
                {(l.type === 'activation' || l.type === 'demande') && l.modules.map((cle, i) => <React.Fragment key={cle}>{i ? ', ' : ''}<span>{nom(navItems.find((x) => x.permKey === cle)?.id)}</span></React.Fragment>)}
                {l.type === 'espace' && l.entres.length > 0 && <span className="pc-bloc"><span>Ajoutés :</span> <Noms ids={l.entres} nom={nom} /></span>}
                {l.type === 'espace' && l.sortis.length > 0 && <span className="pc-bloc"><span>Retirés :</span> <Noms ids={l.sortis} nom={nom} /></span>}
              </span>
            </li>
          ))}
        </ul>
        {perdus.length > 0 && <p className="pc-aide" role="status"><span>Ces modules n'auront plus de raccourci, mais restent allumés :</span> <Noms ids={perdus} nom={nom} />. <span>La recherche les ouvre.</span></p>}
      </Rubrique>
    </Panneau>
  );
}

const s = {
  carte: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  attente: { color: 'var(--text2)', fontSize: 'var(--t2)' },
};
