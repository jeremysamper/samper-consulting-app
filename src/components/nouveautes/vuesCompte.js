import { dbService } from '../../services/dbService.js';
import { readJson, writeJson } from '../../utils/storage.js';
import { fusionnerVues, memesVues, normaliserVues } from './nouveautesLogique.js';

// Ce qu'une personne a déjà vu ({ v: 1, vues: { id: date } }) : une copie sur
// l'appareil, écrite d'abord, et une dans son compte (user_settings). Une
// écriture en échec garde la copie de l'appareil, qui repart au lancement
// suivant (`aRenvoyer`).
export function lireVues(cle, cleLocale) {
  const locale = normaliserVues(readJson(cleLocale, null));
  const db = dbService.getDb();
  if (!db?.isUserSettingsCacheReady?.()) return { vues: locale, aRenvoyer: false };
  const compte = normaliserVues(db.getUserSettingSync(cle, null));
  const vues = fusionnerVues(locale, compte);
  return { vues, aRenvoyer: !memesVues(vues, compte) };
}

export function garderVues(cle, cleLocale, vues) {
  writeJson(cleLocale, vues);
  const db = dbService.getDb();
  if (!db?.setUserSetting) return;
  Promise.resolve(db.setUserSetting(cle, vues)).catch((err) => {
    console.warn(`[${cle}] vues gardées sur ce poste seulement`, err?.message || err);
  });
}
