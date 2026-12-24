import { CalendarClock, CalendarDays, LayoutGrid, ListTodo, Megaphone, MessageSquareQuote, Timer } from 'lucide-react';
import { getModuleIcon } from '../../moduleIcons.js';
import { CATALOGUE } from './catalogue.js';
import {
  WidgetAbsences, WidgetAFaire, WidgetAVenir, WidgetChiffre, WidgetEquipe, WidgetGroupes, WidgetHaussesPrix, WidgetHotel, WidgetMesHoraires, WidgetMesPoints, WidgetMessages,
  WidgetMot, WidgetPertesSemaines, WidgetPointage, WidgetQuiTravaille, WidgetRaccourcis, WidgetRegularite, WidgetReleves,
  WidgetBriefing, WidgetMiseEnRoute, WidgetRepere, WidgetReservations, WidgetSemaine, WidgetTempsGagne,
} from './Widgets.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Registre des widgets : le catalogue (catalogue.js : id, nom, famille,
// tailles, taille d'origine, garde) et, pour chacun, son picto et son
// composant. Tout widget passe par ce registre : TableauDeBord.jsx ne nomme
// aucune carte.
// ─────────────────────────────────────────────────────────────────────────────

const COMPOSANTS = {
  'repere-couverts': WidgetRepere,
  'repere-groupes': WidgetRepere,
  'repere-equipe': WidgetRepere,
  'pointage': WidgetPointage,
  'mes-horaires': WidgetMesHoraires,
  'a-faire': WidgetAFaire,
  'equipe': WidgetEquipe,
  'semaine': WidgetSemaine,
  'reservations': WidgetReservations,
  'qui-travaille': WidgetQuiTravaille,
  'hotel': WidgetHotel,
  'mot-consultant': WidgetMot,
  'a-venir': WidgetAVenir,
  'chiffre-couverts': WidgetChiffre,
  'chiffre-heures': WidgetChiffre,
  'chiffre-pertes': WidgetChiffre,
  'chiffre-stock': WidgetChiffre,
  'regularite': WidgetRegularite,
  'hausses-prix': WidgetHaussesPrix,
  'temps-gagne': WidgetTempsGagne,
  'mise-en-route': WidgetMiseEnRoute,
  'briefing': WidgetBriefing,
  'haccp-releves': WidgetReleves,
  'pertes-semaines': WidgetPertesSemaines,
  'groupes': WidgetGroupes,
  'absences': WidgetAbsences,
  'messages': WidgetMessages,
  'mes-points': WidgetMesPoints,
  'raccourcis': WidgetRaccourcis,
};

// Picto des widgets qui n'ouvrent pas un module (leurs lignes le font).
const PICTOS = { 'a-faire': ListTodo, 'mot-consultant': MessageSquareQuote, 'a-venir': CalendarDays, 'mes-horaires': CalendarClock, 'raccourcis': LayoutGrid, 'temps-gagne': Timer, 'briefing': Megaphone };

export const REGISTRE = CATALOGUE.map((w) => ({
  ...w,
  picto: PICTOS[w.id] || getModuleIcon(w.page),
  Composant: COMPOSANTS[w.id],
}));

export const REGISTRE_PAR_ID = new Map(REGISTRE.map((w) => [w.id, w]));
