import React from 'react';
import { alertLegacy } from '../../legacy/legacyApi.js';
import {
  defaultEtabModuleKeys, etabToggleableModules, optInModuleKeys, fonctionsActivables,
  TYPES_ETABLISSEMENT, estTypeSpa, estTypeHotel, modulesParDefautDuType,
} from '../moduleConfig.js';
import { fen, st } from '../../components/ui/Fenetres.jsx';
import Portail from '../../components/ui/Portail.jsx';
import { Btn, encadreStyle } from '../../components/ui/index.jsx';
import { jouer } from '../../utils/mouvement.js';
import { ibanValide, formaterIban, nettoyerIban } from '../../services/qrFacture.js';
import { normaliserNumeroTva } from '../../utils/numeroTva.js';
import { GROUPES_MODULES, modulesAllumes } from './rangementEtablissements.js';
import { SEMAINES, formulaireDe, messageIban, messageTva } from './ficheEtablissement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fenêtre d'un établissement : le créer (consultant), ou modifier sa fiche.
// Le patron y change les coordonnées, l'identité de facturation et la semaine de
// travail. Le nom, le type, la couleur et les notes restent au consultant : la
// base refuse les autres (etablissement_fiche_enregistrer).
// ─────────────────────────────────────────────────────────────────────────────

const COULEURS = ['#003042', '#1a5276', '#1e6b40', '#6c3483', '#2e7ab8', '#c0392b', '#16a085', '#7f8c8d'];

// Exactement les modules standard = null : les modules ajoutés plus tard à
// l'app apparaîtront d'office pour cet établissement, comme avant le réglage.
// Les fonctions à activer (lot RH-R1) sont gardées avec les modules.
const CLES_GARDEES = [...etabToggleableModules.map((item) => item.permKey), ...fonctionsActivables.map((f) => f.permKey)];
export const normaliserModules = (keys) => {
  const next = CLES_GARDEES.filter((key) => keys.includes(key));
  const standard = next.length === defaultEtabModuleKeys.length
    && defaultEtabModuleKeys.every((key) => next.includes(key));
  return standard ? null : next;
};

// Le choix des modules à la création ; ensuite, ils se règlent dans la fiche.
function EtabModulesPicker({ value, onChange, getLabel, sansTableauDeBord = false }) {
  // null = tous les modules standard : tout coché sauf les modules « à
  // activer » (spa), qui ne s'affichent que cochés explicitement.
  const selected = modulesAllumes(value);
  const set = (keys) => onChange(normaliserModules(keys));
  // « Tout cocher » = tous les modules standard ; un module à activer déjà
  // coché le reste, mais n'est jamais coché en masse.
  const toutCocher = () => set([...defaultEtabModuleKeys, ...selected.filter((key) => optInModuleKeys.includes(key))]);
  const toggle = (key) => set(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  const caseModule = (item, nom) => (
    <label key={item.id}>
      <input type="checkbox" checked={selected.includes(item.permKey)} onChange={() => toggle(item.permKey)} />
      <span>{nom}{optInModuleKeys.includes(item.permKey) && <span className="cases-aide">à activer</span>}</span>
    </label>
  );

  return (
    <div>
      <div className="pm-tete">
        <h3 style={{ ...fen.rubrique, margin: 0 }}>Modules du menu</h3>
        <span className="rangee-gestes">
          <Btn onClick={toutCocher}>Tout cocher</Btn>
          <Btn onClick={() => set([])}>Tout décocher</Btn>
        </span>
      </div>
      <p className="phrase" style={{ paddingTop: 0 }}>
        Chacun voit les modules cochés, selon ses droits.
        {sansTableauDeBord ? ' Vos outils de consultant restent visibles.' : ' Le tableau de bord et vos outils de consultant restent visibles.'}
      </p>
      {GROUPES_MODULES.map((groupe) => (
        <div key={groupe.id} style={{ marginBottom: 14 }}>
          <h4 className="pm-sous-titre">{groupe.label}</h4>
          <div className="cases">
            {groupe.modules.map((item) => caseModule(item, groupe.id !== 'fonctions' && getLabel ? getLabel(item.id, item.label) : item.label))}
          </div>
        </div>
      ))}
    </div>
  );
}

// Rue et numéro sur une ligne, NPA et localité sur la suivante.
function Adresse({ prefixe, valeur, onChange, avecPays = false }) {
  const champ = (cle, libelle, props) => (
    <div className={`pm-${cle}`}>
      <label style={st.label} htmlFor={`${prefixe}-${cle}`}>{libelle}</label>
      <input id={`${prefixe}-${cle}`} type="text" style={st.champ} value={valeur[cle] || ''} onChange={(e) => onChange({ ...valeur, [cle]: e.target.value })} {...props} />
    </div>
  );
  return (
    <div className="pm-adresse">
      {champ('rue', 'Rue', { maxLength: 70 })}
      {champ('numero', 'Numéro', { maxLength: 16 })}
      {champ('npa', 'NPA', { inputMode: 'numeric', maxLength: 16 })}
      {champ('localite', 'Localité', { maxLength: 35 })}
      {avecPays && champ('pays', 'Pays', {
        maxLength: 2, placeholder: 'CH', title: 'Code à deux lettres',
        onChange: (e) => onChange({ ...valeur, pays: e.target.value.toUpperCase() }),
      })}
    </div>
  );
}

export default function FenetreEtablissement({ etab = null, fiche = null, consultant, modulesReady, getLabel, onEnregistrer, onFermer }) {
  const creation = !etab?.id;
  const [f, setF] = React.useState(() => formulaireDe(etab, fiche));
  const [enCours, setEnCours] = React.useState(false);
  // Un numéro à moitié tapé n'est pas une faute : le contrôle parle une fois le
  // champ quitté.
  const [quittes, setQuittes] = React.useState({});
  const corpsRef = React.useRef(null);
  const poser = (partiel) => setF((prec) => ({ ...prec, ...partiel }));

  // Un type ancien ou saisi ailleurs reste proposé tel quel.
  const TYPES = TYPES_ETABLISSEMENT.includes(f.type) || !f.type ? TYPES_ETABLISSEMENT : [f.type, ...TYPES_ETABLISSEMENT];
  // Choisir « Spa » coche d'office Spa & clients + Planning & Pointage ; un type
  // hôtel coche les modules standard plus Hébergement et Étages ; quitter l'un
  // de ces types rend les modules standard.
  const typeAvecDefauts = (type) => estTypeSpa(type) || estTypeHotel(type);
  const changerType = (type) => setF((prec) => {
    if (typeAvecDefauts(type)) return { ...prec, type, modulesActifs: modulesParDefautDuType(type) };
    if (typeAvecDefauts(prec.type)) return { ...prec, type, modulesActifs: null };
    return { ...prec, type };
  });
  const modulesChanges = !creation && JSON.stringify(f.modulesActifs ?? null) !== JSON.stringify(etab.modulesActifs ?? null);
  const semaines = SEMAINES.some((s) => s.heures === f.heures) ? SEMAINES
    : [{ heures: f.heures, libelle: `${String(f.heures).replace('.', ',')} heures` }, ...SEMAINES];

  const refus = { numeroTva: messageTva(f.numeroTva), iban: messageIban(f.iban) };

  async function enregistrer() {
    if (!f.nom.trim()) { alertLegacy('Indiquez le nom pour continuer.'); return; }
    const fautif = Object.keys(refus).find((cle) => refus[cle]);
    if (fautif) {
      setQuittes({ numeroTva: true, iban: true });
      const champFautif = corpsRef.current?.querySelector(`#etab-${fautif}`);
      champFautif?.focus();
      if (champFautif) jouer(champFautif, 'secousse');
      return;
    }
    setEnCours(true);
    await onEnregistrer(f);
    setEnCours(false);
  }

  const champ = (cle, libelle, props = {}) => (
    <div>
      <label style={st.label} htmlFor={`etab-${cle}`}>{libelle}</label>
      <input id={`etab-${cle}`} type="text" style={st.champ} value={f[cle] || ''} onChange={(e) => poser({ [cle]: e.target.value })} {...props} />
      {quittes[cle] && refus[cle] && <p className="phrase" data-ton="danger" role="alert" style={{ padding: 0 }}>{refus[cle]}</p>}
    </div>
  );
  const quitter = (cle, miseEnForme) => (e) => {
    setQuittes((q) => ({ ...q, [cle]: true }));
    const propre = miseEnForme(e.target.value);
    if (propre) poser({ [cle]: propre });
  };

  // La page est un conteneur de requêtes : une fenêtre fixe s'y calerait sur la
  // page, pas sur l'écran. Elle se rend au bout du document.
  return (
    <Portail><div className="modal-full-overlay" style={ps.overlay} onClick={onFermer}>
      <div className="modal-full" style={ps.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="etab-fenetre-titre">
        <div style={fen.enteteColle}>
          <div id="etab-fenetre-titre" style={fen.titre} data-no-translate={creation ? undefined : ''}>{creation ? 'Ajouter un établissement' : etab.nom}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={onFermer}>×</button>
        </div>
        <div ref={corpsRef} style={{ ...fen.corpsSuivi, display: 'flex', flexDirection: 'column', gap: 26 }}>
          {consultant && (
            <div className="pm-champs">
              {champ('nom', 'Nom de l’établissement', { placeholder: 'Hôtel Panorama', maxLength: 120, 'data-no-translate': '' })}
              <div>
                <label style={st.label} htmlFor="etab-type">Type</label>
                <select id="etab-type" style={st.champ} value={f.type} onChange={(e) => changerType(e.target.value)}>
                  {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <span id="etab-couleur" style={st.label}>Couleur</span>
                <div role="radiogroup" aria-labelledby="etab-couleur" className="pm-couleurs">
                  {COULEURS.map((c, i) => (
                    <button key={c} type="button" role="radio" aria-checked={f.couleur === c} aria-label={`Couleur ${i + 1}`} onClick={() => poser({ couleur: c })}>
                      <span aria-hidden="true" data-couleur-maison="" style={{ background: c }} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <section aria-labelledby="etab-coordonnees">
            <h3 id="etab-coordonnees" style={ps.rubrique}>Coordonnées</h3>
            <Adresse prefixe="etab-ici" valeur={f.ici} onChange={(ici) => poser({ ici })} />
            <div className="pm-champs" style={{ marginTop: 14 }}>
              {champ('tel', 'Téléphone', { type: 'tel', placeholder: '+41', maxLength: 40 })}
              {champ('email', 'E-mail', { type: 'email', placeholder: 'contact@exemple.ch', maxLength: 160 })}
            </div>
          </section>

          <section aria-labelledby="etab-identite">
            <h3 id="etab-identite" style={ps.rubrique}>Identité de facturation</h3>
            <p className="phrase" style={ps.aide}>Ces informations figurent sur vos quittances, vos devis et vos factures.</p>
            <div className="pm-champs">
              {champ('raisonSociale', 'Raison sociale', { maxLength: 120, placeholder: 'Hôtel Panorama SA', 'data-no-translate': '' })}
              {champ('numeroTva', 'Numéro de TVA', { maxLength: 24, placeholder: 'CHE-123.456.788 TVA', 'data-no-translate': '', onBlur: quitter('numeroTva', normaliserNumeroTva) })}
              {champ('iban', 'IBAN du compte qui reçoit les paiements', { maxLength: 40, placeholder: 'CH00 0000 0000 0000 0000 0', 'data-no-translate': '', onBlur: quitter('iban', (v) => (ibanValide(nettoyerIban(v)) ? formaterIban(v) : null)) })}
            </div>
            <div className="cases cases--une" style={{ marginTop: 6 }}>
              <label>
                <input type="checkbox" checked={f.autre} onChange={(e) => poser({ autre: e.target.checked })} />
                <span>La société a une autre adresse</span>
              </label>
            </div>
            {f.autre && <Adresse prefixe="etab-societe" valeur={f.societe} onChange={(societe) => poser({ societe })} avecPays />}
          </section>

          <section aria-labelledby="etab-semaine-titre">
            <h3 id="etab-semaine-titre" style={ps.rubrique}>Semaine de travail</h3>
            <p className="phrase" style={ps.aide}>Le planning vous prévient quand une personne dépasse cette durée. Nous la proposons aussi dans chaque nouveau contrat.</p>
            <select style={{ ...st.champ, maxWidth: 380 }} aria-labelledby="etab-semaine-titre" value={f.heures} onChange={(e) => poser({ heures: Number(e.target.value) })}>
              {semaines.map((s) => <option key={s.heures} value={s.heures}>{s.libelle}</option>)}
            </select>
          </section>

          {consultant && (
            <div>
              <label style={{ ...st.label, display: 'block', marginBottom: 6 }} htmlFor="etab-notes">Notes internes, pour vous seul</label>
              <textarea id="etab-notes" maxLength={4000} style={{ ...st.champ, resize: 'vertical', minHeight: 72 }} placeholder="Suivi, contexte de la mission" value={f.notes} onChange={(e) => poser({ notes: e.target.value })} />
            </div>
          )}
          {creation && estTypeSpa(f.type) && (
            <p style={{ ...encadreStyle('info'), margin: 0 }}>
              Utilisez « Spa & clients » et « Planning & Pointage ». À l’ouverture, vous arrivez dans le spa.
            </p>
          )}
          {creation && modulesReady && (
            <EtabModulesPicker
              value={f.modulesActifs ?? null}
              onChange={(modulesActifs) => poser({ modulesActifs })}
              getLabel={getLabel}
              sansTableauDeBord={estTypeSpa(f.type)}
            />
          )}
          {modulesChanges && (
            <p style={{ ...encadreStyle('info'), margin: 0 }}>Ce type change les modules ouverts. Vérifiez-les ensuite dans la fiche de l’établissement.</p>
          )}
          <div style={ps.pied}>
            <Btn onClick={onFermer}>Annuler</Btn>
            <Btn variant="primary" disabled={enCours} onClick={enregistrer}>{creation ? 'Créer l’établissement' : 'Enregistrer'}</Btn>
          </div>
        </div>
      </div>
    </div></Portail>
  );
}

const ps = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
  modal: { ...fen.cadreDefilant, width: 640 },
  pied: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px 18px', marginTop: 4 },
  rubrique: { ...fen.rubrique, margin: '0 0 8px' },
  aide: { padding: '0 0 12px' },
};
