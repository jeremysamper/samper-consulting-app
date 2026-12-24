import React from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Btn, GroupeListe, Rangee } from '../../../components/ui/index.jsx';
import { Fenetre } from '../../../components/ui/Fenetres.jsx';
import { getModuleIcon } from '../../moduleIcons.js';
import { FAMILLES, NOMS_TAILLES } from './catalogue.js';
import { REGISTRE } from './registre.js';
import { estVisible, raccourcisAffiches } from './dispositionLogique.js';

// ─────────────────────────────────────────────────────────────────────────────
// Galerie des widgets : rangés par famille, avec leur nom, une ligne de
// description, leurs tailles et « Ajouter ». Elle ne liste que ce que la garde
// permet ; un widget déjà posé le dit (un widget se pose une seule fois).
// Chaque geste est nommé par son verbe et par le widget, en deux nœuds : le
// traducteur prend l'un et l'autre dans le glossaire.
// ─────────────────────────────────────────────────────────────────────────────

const SOUS_TITRES = { gestion: 'Seule la direction peut consulter cette information.' };

export function Galerie({ ctx, poses, onAjouter, onClose }) {
  const familles = FAMILLES
    .map((f) => ({ ...f, widgets: REGISTRE.filter((w) => w.famille === f.id && estVisible(w.id, ctx)) }))
    .filter((f) => f.widgets.length);
  return (
    <Fenetre id="tdb-galerie" titre="Ajouter un widget" sousTitre="Les widgets que votre rôle et vos modules permettent." onClose={onClose} largeur={600}>
      <div data-tdb-galerie="" className="fenetre-bandes tdb-galerie">
        {familles.map((f) => (
          <GroupeListe
            key={f.id}
            titre={<span id={`tdb-galerie-${f.id}`}>{f.nom}</span>}
            outils={SOUS_TITRES[f.id] ? <span className="couleur-sous">{SOUS_TITRES[f.id]}</span> : null}
            aria-labelledby={`tdb-galerie-${f.id}`}
          >
            {f.widgets.map((w) => {
              const Picto = w.picto;
              return (
                <Rangee
                  key={w.id}
                  data-galerie-widget={w.id}
                  avant={Picto && <Picto size={20} strokeWidth={1.5} aria-hidden="true" className="tdb-galerie-picto" />}
                  titre={<span id={`tdb-gn-${w.id}`}>{w.nom}</span>}
                  detail={(
                    <>
                      <span>{w.description}</span>{' '}
                      <span className="tdb-galerie-tailles">
                        {w.tailles.map((t, i) => <React.Fragment key={t}>{i ? ', ' : ''}<span>{NOMS_TAILLES[t]}</span></React.Fragment>)}
                      </span>
                    </>
                  )}
                  geste={poses.has(w.id)
                    ? <span className="rangee-detail" style={{ flex: 'none' }}>Déjà posé</span>
                    : <Btn onClick={() => onAjouter(w.id)} aria-labelledby={`tdb-ga-${w.id} tdb-gn-${w.id}`}><span id={`tdb-ga-${w.id}`}>Ajouter</span></Btn>}
                />
              );
            })}
          </GroupeListe>
        ))}
      </div>
    </Fenetre>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Choix des raccourcis : parmi les modules que le menu de la personne montre,
// ceux du widget et leur ordre. Le choix entre dans le brouillon du mode
// « Personnaliser » : il n'est gardé qu'à « Terminé ».
// ─────────────────────────────────────────────────────────────────────────────

export function ChoixRaccourcis({ modules, choisis, onChange, onClose }) {
  const actuels = raccourcisAffiches(choisis, modules).map((m) => m.id);
  const parId = new Map(modules.map((m) => [m.id, m]));
  const autres = modules.filter((m) => !actuels.includes(m.id) && m.id !== 'dashboard' && m.id !== 'accueil');
  const poser = (ids) => onChange(ids);
  const bouger = (id, sens) => {
    const i = actuels.indexOf(id);
    const j = i + sens;
    if (i < 0 || j < 0 || j >= actuels.length) return;
    const l = [...actuels];
    [l[i], l[j]] = [l[j], l[i]];
    poser(l);
  };
  const picto = (m, verbe, Icone, onClick, props = {}) => (
    <button type="button" className="picto" onClick={onClick} aria-labelledby={`tdb-ra-${verbe}-${m.id} tdb-rn-${m.id}`} title={verbe} {...props}>
      <Icone size={18} strokeWidth={1.75} aria-hidden="true" />
      <span id={`tdb-ra-${verbe}-${m.id}`} style={srOnly}>{verbe}</span>
    </button>
  );
  const ligne = (m, enPlace, i) => {
    const Icone = getModuleIcon(m.id);
    return (
      <Rangee
        key={m.id}
        data-raccourci-choix={m.id}
        avant={<Icone size={20} strokeWidth={1.5} aria-hidden="true" className="tdb-galerie-picto" />}
        titre={<span id={`tdb-rn-${m.id}`}>{m.label}</span>}
        geste={enPlace ? (
          <span className="tdb-galerie-gestes">
            {picto(m, 'Monter', ArrowUp, () => bouger(m.id, -1), { disabled: i === 0 })}
            {picto(m, 'Descendre', ArrowDown, () => bouger(m.id, 1), { disabled: i === actuels.length - 1 })}
            {picto(m, 'Retirer', X, () => poser(actuels.filter((x) => x !== m.id)))}
          </span>
        ) : (
          <Btn onClick={() => poser([...actuels, m.id])} aria-labelledby={`tdb-ra-ajouter-${m.id} tdb-rn-${m.id}`}><span id={`tdb-ra-ajouter-${m.id}`}>Ajouter</span></Btn>
        )}
      />
    );
  };
  return (
    <Fenetre
      id="tdb-raccourcis"
      titre="Choisir les raccourcis"
      sousTitre="Choisissez des modules de votre menu, puis touchez « Terminé »."
      onClose={onClose}
      largeur={520}
    >
      <div className="fenetre-bandes tdb-galerie">
        <GroupeListe titre="Dans le widget">
          {actuels.length ? actuels.map((id, i) => parId.get(id) && ligne(parId.get(id), true, i)) : <p>Vous n’avez aucun raccourci.</p>}
        </GroupeListe>
        {autres.length > 0 && <GroupeListe titre="Autres modules">{autres.map((m) => ligne(m, false))}</GroupeListe>}
      </div>
    </Fenetre>
  );
}

const srOnly = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };
