import React from 'react';
import { Camera } from 'lucide-react';
import { Btn, Input } from '../../components/ui/index.jsx';
import { Fenetre, fen, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { dbService } from '../../services/dbService.js';
import {
  ACCEPTED_MIME, HEIC_EXTENSIONS, MAX_FILE_SIZE_MB, compresserVignette, convertHeicToJpeg, getExtension,
} from '../consultant-tools/photoProcessing.js';
import { nomCourtDefaut } from './boutons.js';
import { ChoixCouleur, ChoixPicto } from './ChoixHabillage.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Habillage d'un bouton produit (consultant, patron, resp_cuisine) : nom
// court, couleur de la palette caisse, picto. Fenêtre refermable par le geste
// retour et Échap ; un seul Enregistrer (l'habillage n'est pas un geste de
// service, pas besoin d'écritures immédiates). Tout vide = bouton redevenu
// neutre (la ligne d'habillage est retirée).
//
// Photo de la case (21.11.2026) : par défaut celle de la fiche du plat ; la
// maison peut en poser une autre (envoyée tout de suite, réduite en vignette,
// gardée à l'Enregistrer) ou choisir « Sans photo ». photo vaut null (fiche),
// '' (sans photo) ou l'adresse envoyée.
//
// Disponibilité (L2 du 22.11.2026, lot 12 du panel) : en tête de la fiche,
// l'état du produit et « Changer la disponibilité », qui ouvre la feuille de
// l'appui long (FeuilleDisponibilite) par-dessus la fiche. Écrit tout de suite
// (geste de service), sans attendre l'Enregistrer de l'habillage.
// ─────────────────────────────────────────────────────────────────────────────

export default function BoutonFiche({
  plat, bouton, etablissementId, onEnregistrer, onClose,
  disponibilite = null, onDisponibilite = null,
}) {
  const [nomCourt, setNomCourt] = React.useState(bouton?.nom_court || '');
  const [couleur, setCouleur] = React.useState(bouton?.couleur || null);
  const [picto, setPicto] = React.useState(bouton?.picto || null);
  const [photo, setPhoto] = React.useState(bouton?.photo_url ?? null);
  const [envoiPhoto, setEnvoiPhoto] = React.useState(false);
  const [enCours, setEnCours] = React.useState(false);
  const fichierRef = React.useRef(null);

  if (!plat) return null;

  const photoFiche = plat.photoUrl || null;
  const photoVue = photo === '' ? null : (photo || photoFiche);

  async function enregistrer() {
    if (enCours || envoiPhoto) return;
    setEnCours(true);
    try {
      // La photo n'est envoyée que si elle a changé : un habillage sans photo
      // touchée n'écrit pas la colonne.
      const photoChangee = photo !== (bouton?.photo_url ?? null);
      await onEnregistrer({
        nomCourt: nomCourt.trim().slice(0, 24), couleur, picto, ...(photoChangee ? { photoUrl: photo } : null),
      });
    } finally {
      setEnCours(false);
    }
  }

  // Photo choisie : mêmes formats que les photos des fiches (HEIC converti),
  // toujours réduite en vignette avant l'envoi.
  async function choisirPhoto(e) {
    const original = e.target.files?.[0];
    if (fichierRef.current) fichierRef.current.value = '';
    if (!original || envoiPhoto) return;
    const ext = getExtension(original.name);
    const heic = HEIC_EXTENSIONS.has(ext) || /^image\/(heic|heif)$/i.test(original.type);
    if (!heic && !ACCEPTED_MIME.has(original.type)) {
      notify('Choisissez une image JPG, PNG, WebP ou HEIC.', 'error');
      return;
    }
    if (original.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      notify(`Image trop lourde : ${MAX_FILE_SIZE_MB} Mo au plus.`, 'error');
      return;
    }
    const db = dbService.getDb();
    if (!db?.uploadRecettePhoto) { notify("Vous ne pouvez pas envoyer de photo pour le moment.", 'error'); return; }
    setEnvoiPhoto(true);
    try {
      let fichier = heic ? await convertHeicToJpeg(original) : original;
      try { fichier = await compresserVignette(fichier); } catch (err) { console.warn('[caisse] vignette', err); }
      const { url } = await db.uploadRecettePhoto({ etabId: etablissementId, type: 'caisse', id: plat.id, file: fichier });
      if (!url) throw new Error('adresse absente');
      setPhoto(url);
    } catch (err) {
      console.error('[caisse] photo de la case', err);
      notify("Nous n’avons pas pu envoyer la photo. Réessayez dans un instant.", 'error');
    } finally {
      setEnvoiPhoto(false);
    }
  }

  return (
    <Fenetre
      id="caisse-bouton-fiche"
      titre={plat.nom}
      brut
      largeur={640}
      onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours || envoiPhoto}>Enregistrer</Btn>
        </>
      )}
    >
      <div style={fen.colonne}>
        {onDisponibilite && disponibilite && (
          <div style={st.dispo} data-caisse-fiche-rupture={disponibilite.etat}>
            <p style={st.dispoTexte}>
              {disponibilite.etat === 'epuise' && 'Épuisé jusqu’à nouvel arrivage. La case reste grisée sur toutes les caisses.'}
              {disponibilite.etat === 'rupture' && 'En rupture jusqu’à demain matin. La case est grisée sur toutes les caisses.'}
              {disponibilite.etat === 'compte' && (
                <><span>Portions restantes aujourd’hui :</span> <span data-no-translate>{disponibilite.restant}</span></>
              )}
              {disponibilite.etat === 'en_vente' && 'En vente sur toutes les caisses.'}
            </p>
            <Btn onClick={onDisponibilite} style={{ marginInline: -8 }}>Changer la disponibilité</Btn>
          </div>
        )}

        <label style={fst.section}><span style={fst.label}>Nom court</span>
          <Input
            value={nomCourt}
            onChange={(e) => setNomCourt(e.target.value.slice(0, 24))}
            placeholder={nomCourtDefaut(plat.nom)}
            style={{ minHeight: 44, width: '100%' }}
          />
        </label>

        <div style={fst.section}>
          <span style={fst.label}>Photo</span>
          <div style={st.photoRang} data-caisse-photo-fiche="">
            {photoVue && <img src={photoVue} alt="" style={st.photo} />}
            <span style={st.photoGestes}>
              <Btn disabled={envoiPhoto} onClick={() => fichierRef.current?.click()} style={st.geste}>
                <Camera size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>{envoiPhoto ? 'Envoi en cours' : (photoVue ? 'Changer la photo' : 'Choisir une photo')}</span>
              </Btn>
              {photoVue && <Btn disabled={envoiPhoto} onClick={() => setPhoto('')} style={st.geste}>Sans photo</Btn>}
              {photoFiche && photo !== null && (
                <Btn disabled={envoiPhoto} onClick={() => setPhoto(null)} style={st.geste}>Photo de la fiche</Btn>
              )}
            </span>
            <input
              ref={fichierRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
              style={{ display: 'none' }}
              onChange={choisirPhoto}
            />
          </div>
          <span style={fst.remarque}>
            {photo === null && photoFiche && 'Vous voyez sur la touche la photo de la fiche du plat.'}
            {photo === null && !photoFiche && "Votre fiche n’a pas de photo. La touche conservera sa couleur et son icône."}
            {photo === '' && 'Sans photo, la touche conserve sa couleur et son icône.'}
            {photo && 'Photo propre à la caisse.'}
          </span>
        </div>

        <section>
          <h3 style={fen.rubrique}>Couleur</h3>
          <ChoixCouleur valeur={couleur} onChange={setCouleur} />
        </section>

        <section>
          <h3 style={fen.rubrique}>Pictogramme</h3>
          <ChoixPicto valeur={picto} onChange={setPicto} />
        </section>
      </div>
    </Fenetre>
  );
}
const st = {
  dispo: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0 16px', minWidth: 0 },
  dispoTexte: { flex: '1 1 240px', minWidth: 0, margin: 0, color: 'var(--text)', fontSize: 'var(--t2)', lineHeight: 1.45 },
  photoRang: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', minWidth: 0 },
  photo: { width: 96, height: 72, objectFit: 'cover', borderRadius: 'var(--r)', flexShrink: 0, background: 'var(--piste)' },
  photoGestes: { display: 'flex', flexWrap: 'wrap', gap: '0 10px', minWidth: 0, marginLeft: -8 },
  geste: { marginInline: 0 },
};
