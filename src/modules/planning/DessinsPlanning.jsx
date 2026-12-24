import React from 'react';

// Petits dessins du planning : la semaine en miniature, et les cases que le geste
// remplit. Ils accompagnent toujours un nom ou une phrase et ne se lisent pas au
// lecteur d'écran. Couleurs des services de la grille (.pl-dessin, planning.css) :
// le midi, le soir, une case libre.
const MIDI = 'var(--midi)';
const SOIR = 'var(--soir)';
const LIBRE = 'var(--selection)';

const Dessin = ({ largeur, children }) => (
  <svg className="pl-dessin" width={largeur} height={34} viewBox={`0 0 ${largeur} 31`} aria-hidden="true">{children}</svg>
);

// Une semaine de trois lignes. `cases` : une chaîne par ligne, m pour un midi, s
// pour un soir, un point pour une case libre.
const Semaine = ({ cases, x = 0, pas = 11 }) => cases.flatMap((ligne, r) => [...ligne].map((c, i) => (
  <rect key={`${r}-${i}`} x={x + i * pas} y={r * 11} width={pas - 2} height={9} rx={2} fill={{ m: MIDI, s: SOIR }[c] || LIBRE} />
)));

const trait = { fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' };
const Fleche = ({ x }) => <path d={`M${x} 15.5h12m-4-4 4 4-4 4`} {...trait} />;

// Les quatre façons d'ajouter : une même largeur, leurs noms s'alignent dans la
// feuille du téléphone.
export const DessinUnHoraire = () => <Dessin largeur={98}><Semaine cases={['.......', '...m...', '.......']} /></Dessin>;
export const DessinPlusieurs = () => <Dessin largeur={98}><Semaine cases={['sssss..', 'sssss..', '.......']} /></Dessin>;
export const DessinModele = () => <Dessin largeur={98}><Semaine cases={['.m.m.m.', '.s.s.s.', '.......']} /></Dessin>;
export const DessinSemaine = () => {
  const cases = ['m.m.', '.s.s', 's.m.'];
  return <Dessin largeur={98}><Semaine cases={cases} pas={10} /><Fleche x={43} /><Semaine cases={cases} pas={10} x={60} /></Dessin>;
};

// Les gestes de la grille : une case libre en pointillés, un horaire plein.
const Vide = ({ x }) => <rect x={x + 0.75} y={3.75} width={24.5} height={23.5} rx={5} fill="none" stroke="var(--text3)" strokeWidth={1.5} strokeDasharray="3 3" />;
const Plein = ({ x, couleur }) => <rect x={x} y={3} width={26} height={25} rx={5} fill={couleur} />;

export const DessinCaseVide = () => <Dessin largeur={84}><Vide x={29} /><path d="M42 10v11m-5.5-5.5h11" {...trait} /></Dessin>;
export const DessinDeplacer = () => <Dessin largeur={84}><Vide x={2} /><Fleche x={35} /><Plein x={54} couleur={MIDI} /></Dessin>;
export const DessinCopier = () => <Dessin largeur={84}><Plein x={2} couleur={SOIR} /><Fleche x={35} /><Plein x={54} couleur={SOIR} /></Dessin>;
