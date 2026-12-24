import { supabase } from './supabase.js';

// ─────────────────────────────────────────────────────────────────────────────
// Export et effacement des données d'une personne (lot SI3).
//
// Deux RPC en base (migration 20261104_export_effacement_personne) :
//   export_personne(p_type, p_client_id)  : toutes les données du client en JSON ;
//   effacer_personne(p_type, p_client_id) : anonymise (le nom devient
//     « Client effacé », contact, notes et données de santé vidés), les lignes
//     et les statistiques restent.
// p_type : 'spa' (spa_clients) ou 'resa' (resa_clients).
// La base refuse tout appelant qui n'est pas consultant ou patron actif de
// l'établissement du client ; l'écran ne montre les boutons qu'à ces rôles.
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGES = {
  ACCES_REFUSE: 'Seuls le consultant et le patron de votre établissement peuvent effectuer cette action.',
  CLIENT_INTROUVABLE: 'Nous n’avons retrouvé cette fiche dans aucun de vos établissements.',
  TYPE_INCONNU: 'Nous n’avons pas reconnu ce type de fiche.',
  EFFACEMENT_INCOMPLET: 'L’effacement n’a pas abouti : la fiche n’a pas été modifiée.',
};

function messageRpc(error) {
  if (!error) return null;
  console.error('[personne] erreur RPC', error);
  const brut = String(error.message || '');
  const code = Object.keys(MESSAGES).find((c) => brut.includes(c));
  return code ? MESSAGES[code] : 'Nous avons rencontré un problème technique. Vous pouvez réessayer ou contacter le support.';
}

async function appelerRpc(nom, type, clientId) {
  const { data, error } = await supabase.rpc(nom, { p_type: type, p_client_id: clientId });
  return { data: error ? null : data, error: messageRpc(error) };
}

export const exporterPersonne = (type, clientId) => appelerRpc('export_personne', type, clientId);
export const effacerPersonne = (type, clientId) => appelerRpc('effacer_personne', type, clientId);

// Dépose l'export en fichier JSON. Nom de fichier neutre (date, pas de nom de
// personne) : il atterrit dans les téléchargements, souvent synchronisés.
export function telechargerExport(data, type) {
  const jour = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `export-client-${type}-${jour}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Texte de confirmation commun aux deux fiches : le geste ne se défait pas.
export function confirmationEffacement(nom) {
  return `Effacer définitivement les données de ${nom} à sa demande ?\n\n`
    + 'Le nom deviendra « Client effacé ». Coordonnées, notes et données de santé disparaîtront '
    + 'de la fiche et des éléments liés. Cela inclut rendez-vous, séances, bons, réservations et séjours. '
    + 'Les tickets restent en comptabilité sans le nom. '
    + 'Les lignes et statistiques sont conservées.\n\n'
    + 'Cette action est irréversible.';
}
