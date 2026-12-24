import { useSyncExternalStore } from 'react';
import { getLanguage, subscribe } from '../../i18n/domTranslator.js';
import { petitMot } from '../../i18n/enClair.js';

/** La langue de l'écran, pour ce qui s'écrit directement dedans (i18n/enClair.js). */
export const useLangueAffichee = () => useSyncExternalStore(subscribe, getLanguage);

/** « du », « au », « à », « ou » : trop courts pour le traducteur. */
export default function PetitMot({ mot }) {
  return <span data-no-translate="">{petitMot(mot, useLangueAffichee())}</span>;
}
