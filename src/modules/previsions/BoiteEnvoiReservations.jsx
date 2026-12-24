import { useCallback, useEffect, useRef, useState } from 'react';
import BoiteEnvoi from '../spa/BoiteEnvoi.jsx';
import { appelerMailer } from '../spa/spaData.js';
import PasserelleSms from './PasserelleSms.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Boîte d'envoi du restaurant, dans les réglages du module Réservations.
//
// C'est la même boîte que celle du Spa (une par établissement, spa-mailer) :
// les confirmations de réservation et leur récapitulatif en partent. Le
// composant vient du module Spa. Juste en dessous, le téléphone du restaurant
// qui envoie les mêmes confirmations par SMS (même réponse « etat »).
// ─────────────────────────────────────────────────────────────────────────────

export default function BoiteEnvoiReservations({ etablissementId, consultant = false, onEtat = null }) {
  const [etat, setEtat] = useState(null); // réponse de spa-mailer « etat », null = inconnu
  const [erreurService, setErreurService] = useState(null);
  const demande = useRef(0);
  // La page dit elle-même quand aucun e-mail ne part encore.
  const prevenir = useRef(onEtat);
  prevenir.current = onEtat;

  // Relue aussi après une connexion ou une déconnexion.
  const chargerEtat = useCallback(() => {
    if (!etablissementId) return;
    const n = ++demande.current;
    appelerMailer('etat', { etablissementId }).then(({ data, error }) => {
      if (n !== demande.current) return;
      setErreurService(error || null);
      if (error) return;
      setEtat(data);
      prevenir.current?.(data);
    });
  }, [etablissementId]);

  useEffect(() => {
    setEtat(null);
    chargerEtat();
    return () => { demande.current += 1; };
  }, [chargerEtat]);

  return (
    <div className="spa-liaisons">
      <BoiteEnvoi
        etablissementId={etablissementId}
        etat={etat}
        erreurService={erreurService}
        onRecharger={chargerEtat}
        consultant={consultant}
        contexte="restaurant"
      />
      {/* Clé « sms » absente : spa-mailer en ligne trop ancien pour les SMS. */}
      {etat && !erreurService && 'sms' in etat && (
        <PasserelleSms etablissementId={etablissementId} sms={etat.sms || null} onRecharger={chargerEtat} consultant={consultant} />
      )}
    </div>
  );
}
