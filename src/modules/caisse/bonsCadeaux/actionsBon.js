// Gestes autour d'un bon : l'imprimer (PDF dans un onglet, ou QR seul sur
// l'imprimante d'étiquettes), le partager (feuille
// de partage de l'appareil : Messages, WhatsApp, e-mail, AirDrop), l'envoyer
// par SMS avec son code.
import { notify } from '../../../components/toast/index.js';
import { construireBonCadeau, nomFichierBon } from './documentBon.js';
import { lienSms, texteSms } from './codeBon.js';
import {
  ETIQUETTE_BON_MEDIA, construireEtiquetteBonSync, etiquetteBonPrete, nomFichierEtiquette, prechargerEtiquetteBon,
} from './etiquetteBon.js';
import { estAppareilAndroid, lancerImpressionPage, preparerImpressionPage } from '../../../services/impressionPage.js';

// La fenêtre s'ouvre avant le calcul : un bloqueur de fenêtres la refuserait
// après un await.
export async function imprimerBon(bon, maison) {
  let fenetre = null;
  try { fenetre = window.open('', '_blank'); } catch { fenetre = null; }
  try {
    const doc = await construireBonCadeau({ bon, maison });
    if (fenetre) fenetre.location.href = doc.output('bloburl');
    else doc.save(nomFichierBon(bon));
  } catch (e) {
    console.error('[bons cadeaux] pdf', e);
    fenetre?.close();
    notify("Nous n’avons pas pu créer le bon. Réessayez dans un instant.", 'error');
  }
}

// Le QR du bon, seul, pour l'imprimante d'étiquettes (Brother QL, rouleau
// prédécoupé 23 x 23 mm). Sur un appareil tactile, la feuille de partage
// s'ouvre sur le PDF : Imprimer, puis l'imprimante d'étiquettes au format
// annoncé par DETAIL_ETIQUETTE. Elle n'est permise que dans la tâche du geste :
// aucun await avant elle, l'étiquette est construite sur place (préchargée à
// l'ouverture de la fiche). Ailleurs, ou si rien n'est prêt, le PDF s'ouvre
// dans un onglet ouvert avant le calcul, avec la demande d'impression.
// Sur Android, ni la feuille de partage ni l'onglet ne mènent à l'imprimante
// (cf. services/impressionPage.js) : le dialogue d'impression du système
// s'ouvre directement sur l'étiquette, au format du rouleau.
export const DETAIL_ETIQUETTE = `QR seul, rouleau ${ETIQUETTE_BON_MEDIA.ref}, format ${ETIQUETTE_BON_MEDIA.formatAirPrint}`;

const auDoigt = () => {
  try { return !!window.matchMedia?.('(pointer: coarse)').matches; } catch { return false; }
};

// Vrai le temps de préparer l'étiquette sur Android : un second toucher
// pendant ce temps ouvrirait un second dialogue d'impression.
let etiquetteEnPreparation = false;

export function imprimerEtiquetteBon(bon) {
  // Aucune contrainte de geste sur Android : window.print() reste permis
  // après un await.
  if (estAppareilAndroid()) {
    if (etiquetteEnPreparation) return;
    etiquetteEnPreparation = true;
    (async () => {
      try {
        if (!etiquetteBonPrete(bon.code)) await prechargerEtiquetteBon(bon.code);
        const doc = construireEtiquetteBonSync({ bon });
        if (!doc) throw new Error('étiquette non construite');
        const { jeton } = await preparerImpressionPage(doc.output('blob'));
        lancerImpressionPage(jeton);
      } catch (e) {
        console.error('[bons cadeaux] étiquette, impression Android', e);
        notify("Nous n’avons pas pu créer l’étiquette. Réessayez dans un instant.", 'error');
      } finally {
        etiquetteEnPreparation = false;
      }
    })();
    return;
  }
  if (auDoigt() && typeof navigator.share === 'function') {
    const doc = construireEtiquetteBonSync({ bon });
    if (doc) {
      try {
        const fichier = new File([doc.output('blob')], nomFichierEtiquette(bon), { type: 'application/pdf' });
        if (navigator.canShare?.({ files: [fichier] })) {
          navigator.share({ files: [fichier], title: `Bon cadeau ${bon.code}` }).catch((e) => {
            if (e?.name === 'AbortError') return; // feuille refermée par la personne
            console.warn('[bons cadeaux] étiquette, partage', e);
            notify("Nous n’avons pas pu ouvrir l’étiquette. Réessayez dans un instant.", 'error');
          });
          return;
        }
      } catch (e) {
        console.warn('[bons cadeaux] étiquette, partage', e);
      }
    }
  }
  let fenetre = null;
  try { fenetre = window.open('', '_blank'); } catch { fenetre = null; }
  (async () => {
    try {
      if (!etiquetteBonPrete(bon.code)) await prechargerEtiquetteBon(bon.code);
      const doc = construireEtiquetteBonSync({ bon });
      if (!doc) throw new Error('étiquette non construite');
      // Avant output() : la demande d'impression est écrite dans le fichier.
      doc.autoPrint();
      if (fenetre) fenetre.location.href = doc.output('bloburl');
      else doc.save(nomFichierEtiquette(bon));
    } catch (e) {
      console.error('[bons cadeaux] étiquette', e);
      fenetre?.close();
      notify("Nous n’avons pas pu créer l’étiquette. Réessayez dans un instant.", 'error');
    }
  })();
}

export function peutPartagerFichier() {
  try {
    const essai = new File([new Blob(['x'], { type: 'application/pdf' })], 'essai.pdf', { type: 'application/pdf' });
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function' && navigator.canShare({ files: [essai] });
  } catch {
    return false;
  }
}

export async function partagerBon(bon, maison) {
  try {
    const doc = await construireBonCadeau({ bon, maison });
    const fichier = new File([doc.output('blob')], nomFichierBon(bon), { type: 'application/pdf' });
    if (peutPartagerFichier()) {
      await navigator.share({ files: [fichier], title: `Bon cadeau ${bon.code}`, text: texteSms({ bon, maison: maison?.nom }) });
      return;
    }
    doc.save(nomFichierBon(bon));
  } catch (e) {
    if (e?.name === 'AbortError') return; // partage refermé par la personne
    console.error('[bons cadeaux] partage', e);
    notify("Nous n’avons pas pu partager le bon. Imprimez-le ou envoyez son code par SMS.", 'error');
  }
}

export function envoyerSms(bon, maison) {
  window.location.href = lienSms(bon.telephone, texteSms({ bon, maison: maison?.nom }));
}
