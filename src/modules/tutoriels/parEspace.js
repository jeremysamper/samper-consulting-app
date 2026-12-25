import { ESPACES, espacesDuModule } from '../../utils/espaces.js';

// Les tutoriels d'une personne, rangés par espace : seuls les modules que son
// menu montre (`visibleNav`, déjà filtré par ses droits et son établissement),
// chacun une seule fois, dans son premier espace.
export function tutorielsParEspace(visibleNav, pages, espaces = ESPACES) {
  const items = (visibleNav || []).filter((i) => pages.includes(i.id));
  return espaces
    .map((e) => ({ id: e.id, label: e.label, modules: pages.map((p) => items.find((i) => i.id === p)).filter((i) => i && espacesDuModule(i)[0] === e.id) }))
    .filter((e) => e.modules.length);
}

// La phrase à lire à cet instant de la vidéo.
export function phraseA(phrases, t) {
  let i = 0;
  while (i + 1 < phrases.length && t >= phrases[i + 1][0]) i += 1;
  return i;
}
