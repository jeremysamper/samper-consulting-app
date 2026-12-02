// Isolation réseau des scripts Node du lot P0-A, chargée par
// « node --import ./devenv/scripts/reseau-local.mjs ».
//
// Toute connexion TCP ou TLS vers un hôte hors de la liste blanche locale est
// refusée avant la moindre résolution DNS, et consignée. Les tests lisent
// globalThis.__tentativesReseau pour prouver qu'aucun appel n'est sorti.
import net from 'node:net';
import { estHoteLocal } from './garde-local.mjs';

const tentatives = [];
globalThis.__tentativesReseau = tentatives;

export class AppelExterneBloque extends Error {
  constructor(hote) {
    super(`Isolation réseau : appel vers ${hote} bloqué (seuls les hôtes locaux sont permis).`);
    this.name = 'AppelExterneBloque';
    this.code = 'E_APPEL_EXTERNE_BLOQUE';
  }
}

function hoteDe(args) {
  const a = args[0];
  if (Array.isArray(a)) return hoteDe(a);
  if (a && typeof a === 'object') return a.path ? null : (a.host ?? a.hostname ?? 'localhost');
  if (typeof a === 'number') return typeof args[1] === 'string' ? args[1] : 'localhost';
  if (typeof a === 'string' && !/^\d+$/.test(a)) return null; // chemin de socket ou de tube nommé
  return 'localhost';
}

const connecterOrigine = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connecterGarde(...args) {
  const hote = hoteDe(args);
  if (hote !== null && !estHoteLocal(hote)) {
    tentatives.push({ hote, quand: new Date().toISOString() });
    const err = new AppelExterneBloque(hote);
    process.nextTick(() => this.destroy(err));
    return this;
  }
  return connecterOrigine.apply(this, args);
};

const fetchOrigine = globalThis.fetch;
if (fetchOrigine) {
  globalThis.fetch = async function fetchGarde(entree, init) {
    const adresse = typeof entree === 'string' ? entree : entree instanceof URL ? entree.href : entree?.url;
    let hote = null;
    try { hote = new URL(adresse).hostname; } catch { /* adresse relative : laissée à fetch */ }
    if (hote && !estHoteLocal(hote)) {
      tentatives.push({ hote, quand: new Date().toISOString() });
      throw new AppelExterneBloque(hote);
    }
    return fetchOrigine(entree, init);
  };
}
