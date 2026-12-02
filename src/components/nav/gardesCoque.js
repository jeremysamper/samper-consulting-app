// Réglage porté par la coque (AppLayout) : le logo de l'établissement. Le
// consultant seul (RLS d'etablissements), et à l'ordinateur : c'est là que
// vivent la barre latérale et son logo. Rangé à part d'AppLayout pour que la
// page des réglages lise la même garde.
// L'ordre du menu se range dans les réglages depuis le 02.12.2026 (sections
// menu_perso et menu_maison, utils/menuConfig.js), sur tous les appareils.
export const regleLaCoque = (role) => role === 'consultant';
export const peutChangerLogo = (role, shellMode) => regleLaCoque(role) && shellMode === 'ordinateur';
