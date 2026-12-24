// ─────────────────────────────────────────────────────────────────────────────
// Les quatre animaux de la carte, au trait : une étoile de mer, une vache, une
// chouette, un chien qui dort. Un seul poids de trait, l'encre du bandeau
// (currentColor), et la même encre très claire pour les oreilles, les ailes et
// les taches : ils suivent leur bandeau en clair comme en sombre. Dessins
// muets, le nom de la famille est écrit à côté.
// ─────────────────────────────────────────────────────────────────────────────

const plein = { fill: 'currentColor', stroke: 'none' };
const aplat = { fill: 'currentColor', fillOpacity: 0.12 };
const clair = { fill: 'var(--surface)', fillOpacity: 0.6 };

function Etoile() {
  return (
    <>
      <path style={aplat} d="M60 11 C66 11 69 17 72 27 C75 37 79 41 90 42 C102 43 110 45 111 51 C112 57 106 61 98 67 C89 74 87 79 90 89 C93 100 94 107 89 110 C84 113 78 109 71 103 C63 97 57 97 49 103 C42 109 36 113 31 110 C26 107 27 100 30 89 C33 79 31 74 22 67 C14 61 8 57 9 51 C10 45 18 43 30 42 C41 41 45 37 48 27 C51 17 54 11 60 11 Z" />
      <circle cx="50" cy="60" r="3.4" style={plein} />
      <circle cx="70" cy="60" r="3.4" style={plein} />
      <path d="M52 70 C55 75 65 75 68 70" />
      <path d="M60 23 V30 M97 52 L91 54 M23 52 L29 54 M84 98 L80 92 M36 98 L40 92" />
    </>
  );
}

function Vache() {
  return (
    <>
      <path d="M41.5 28.2 C33 26 29 19 32 10 C37 17 44 20 50 23.3" />
      <path d="M78.5 28.2 C87 26 91 19 88 10 C83 17 76 20 70 23.3" />
      <path style={aplat} d="M35 43.5 C25 35 12 35 7 44 C13 55 26 57 35.8 52.2" />
      <path style={aplat} d="M85 43.5 C95 35 108 35 113 44 C107 55 94 57 84.2 52.2" />
      <path d="M40 77 C40 63 35 56 35 44 C35 31 44 22 60 22 C76 22 85 31 85 44 C85 56 80 63 80 77" />
      <path style={aplat} d="M65 23 C78 24 85 32 85 44 C85 53 82 59 81 66 C71 68 62 60 62 47 C62 38 60 29 65 23 Z" />
      <circle cx="49" cy="51" r="3.4" style={plein} />
      <circle cx="72" cy="51" r="3.4" style={plein} />
      <path d="M60 73 C42 73 31 80 31 91 C31 103 43 109 60 109 C77 109 89 103 89 91 C89 80 78 73 60 73 Z" />
      <path d="M47 87 V92 M73 87 V92" />
      <path d="M51 100 C56 103 64 103 69 100" />
    </>
  );
}

function Chouette() {
  return (
    <>
      <path d="M29 10 C38 18 48 21 60 21 C72 21 82 18 91 10 C94 23 96 38 96 60 C96 90 81 108 60 108 C39 108 24 90 24 60 C24 38 26 23 29 10 Z" />
      <path style={aplat} d="M24 60 C34 66 41 82 38.3 99.7 C29.4 91.7 24 78 24 60 Z" />
      <path style={aplat} d="M96 60 C86 66 79 82 81.7 99.7 C90.6 91.7 96 78 96 60 Z" />
      <circle cx="44" cy="47" r="15" style={clair} />
      <circle cx="76" cy="47" r="15" style={clair} />
      <circle cx="46" cy="48" r="6" style={plein} />
      <circle cx="74" cy="48" r="6" style={plein} />
      <path style={plein} d="M60 56 C64 60 65 64 60 71 C55 64 56 60 60 56 Z" />
      <path d="M50 82 C52 86 56 86 58 82 M62 82 C64 86 68 86 70 82 M56 92 C58 96 62 96 64 92" />
    </>
  );
}

function Chien() {
  return (
    <>
      <path d="M60 25 C44 25 35 34 34 49 C33 62 37 69 39 81 C41 96 49 104 60 104 C71 104 79 96 81 81 C83 69 87 62 86 49 C85 34 76 25 60 25 Z" />
      <path style={aplat} d="M43 30 C31 24 18 30 14 46 C10 62 14 78 22 80 C31 82 33 66 35 52 C36 42 39 35 43 30 Z" />
      <path style={aplat} d="M77 30 C89 24 102 30 106 46 C110 62 106 78 98 80 C89 82 87 66 85 52 C84 42 81 35 77 30 Z" />
      <path d="M42 56 C45 61 51 61 54 56 M66 56 C69 61 75 61 78 56" />
      <path style={plein} d="M51 74 C51 69 69 69 69 74 C69 80 63 84 60 84 C57 84 51 80 51 74 Z" />
      <path d="M60 84 V89 C57 94 50 94 48 89 M60 89 C63 94 70 94 72 89" />
      <path d="M93 9 H102 L93 20 H102" />
    </>
  );
}

const DESSINS = { etoile: Etoile, vache: Vache, enigme: Chouette, chien: Chien };

export default function DessinAnimal({ id, className = 'animal-dessin' }) {
  const Dessin = DESSINS[id];
  if (!Dessin) return null;
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <Dessin />
    </svg>
  );
}
