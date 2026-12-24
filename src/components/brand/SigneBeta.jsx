/**
 * Le mot « beta » posé à côté du logo Jouanet : menu, connexion, mode Service.
 * Un mot, pas une étiquette ; il ne se traduit pas. Le jour où l'app sort de sa
 * version beta, ce composant rend `null` et le signe disparaît partout.
 */
export default function SigneBeta() {
  return <span className="sc-signe-beta" data-no-translate="">beta</span>;
}
