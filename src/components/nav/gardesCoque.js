// Réglage porté par la coque (AppLayout) : le logo de l'établissement. Le
// consultant seul (RLS d'etablissements), et à l'ordinateur : c'est là que
// vivent la barre latérale et son logo. Rangé à part d'AppLayout pour que la
// page des réglages lise la même garde.
export const peutChangerLogo = (role, shellMode) => role === 'consultant' && shellMode === 'ordinateur';
