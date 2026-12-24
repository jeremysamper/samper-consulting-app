import { SERVICE_META, SERVICES_AFFICHES } from './statutsReservation.js';

// Les noms des colonnes, les mêmes au-dessus de la semaine et au-dessus de la
// prévision des couverts : posés sur la page, un point à la couleur du
// service. Ils restent en vue au défilement (.sem-noms).
export default function TeteColonnes() {
  return (
    <div className="q-tete sem-noms">
      <div>Jour</div>
      {SERVICES_AFFICHES.map((svc) => (
        <div key={svc}>
          <span aria-hidden="true" className="q-point" style={{ color: SERVICE_META[svc].couleur }} />
          {SERVICE_META[svc].label}
        </div>
      ))}
    </div>
  );
}
