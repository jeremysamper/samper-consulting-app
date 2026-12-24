import { personnesPinMaison } from '../../services/postePartage.js';
import { profileService } from '../../services/supabase.js';

export function nomPersonne(p) {
  return [p?.prenom, p?.nom].filter(Boolean).join(' ') || p?.email || '';
}

// L'équipe d'un établissement et l'état du code PIN de chacun (pin : la ligne de
// pin_personnes_maison, ou null). Le consultant n'entre jamais par code.
export async function lireEquipePin(etablissementId) {
  const id = String(etablissementId);
  const [pins, profils] = await Promise.all([personnesPinMaison(id), profileService.listProfiles()]);
  return (profils || [])
    .filter((p) => p && p.actif !== false && p.role !== 'consultant' && (p.etablissementIds || []).map(String).includes(id))
    .map((p) => ({ ...p, pin: pins.find((x) => String(x.user_id) === String(p.id)) || null }))
    .sort((a, b) => nomPersonne(a).localeCompare(nomPersonne(b), 'fr'));
}
