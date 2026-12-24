import {
  Armchair, Banknote, Bell, BellRing, BookOpen, CalendarCheck, CalendarDays, ChartColumn, CircleUser, Clock, CloudSun, Coins, ConciergeBell, CookingPot,
  Contrast, Copy, CreditCard, EyeOff, FileText, FlaskConical, Flower2, GraduationCap, Hand, Hotel, House, Image, KeyRound, Languages, LayoutGrid, LayoutList,
  Mail, Monitor, NotebookText, Palette, PanelLeft, Plug, QrCode, Percent, Receipt, RefreshCw, ReceiptSwissFranc, Rocket, Rows3, ShoppingBag, Sparkles, SunMoon, Table2, Tablet, Tags,
  Target, Timer, TrendingUp, Type, UserCog, UserX, Users, UtensilsCrossed, WifiOff,
} from 'lucide-react';
import { getModuleIcon } from '../moduleIcons.js';
import { SECTIONS } from './registreReglages.js';

// ─────────────────────────────────────────────────────────────────────────────
// Pictos de la navigation des réglages (03.12.2026, à la demande de Jérémy :
// « les petits pictos pour aiguiller », sans cercle, à la taille du texte,
// comme la maquette « Trouver un réglage par sujet ») : un picto au trait
// devant chaque sujet de l'index et devant chaque ligne (sujet, résultats,
// choix de la carte). Il aide à reconnaître, le libellé reste la
// seule information : le picto est caché au lecteur d'écran.
//
// Ordre de résolution d'une destination : son picto attitré ici, sinon celui
// du module de sa section (moduleIcons.js, les mêmes que le menu), sinon
// celui de son sujet.
// ─────────────────────────────────────────────────────────────────────────────

export const PICTOS_SUJETS = {
  qr: QrCode,
  apparence: Monitor,
  equipe: House,
  salle: UtensilsCrossed,
  cuisine: CookingPot,
  hotel: Hotel,
  finances: ChartColumn,
  connexions: Bell,
};

const PICTOS = {
  // QR codes et liens : ce que le client obtient en scannant.
  qr_imprimes: QrCode,
  qr_permanents: QrCode,
  qr_carte: BookOpen,
  qr_chevalet: Table2,
  qr_commande: ShoppingBag,
  qr_resa_table: CalendarCheck,
  qr_resa_spa: Flower2,
  qr_chambre: ConciergeBell,
  qr_facture_groupes: ReceiptSwissFranc,
  qr_facture_consultant: ReceiptSwissFranc,
  qr_connexion: KeyRound,
  // Apparence et navigation.
  apparence: SunMoon,
  apparence_theme: SunMoon,
  apparence_texte: Type,
  apparence_densite: Rows3,
  apparence_couleur: Palette,
  apparence_animations: Sparkles,
  apparence_contraste: Contrast,
  langue: Languages,
  demarrage_gestes: Hand,
  mise_a_jour: RefreshCw,
  menu_perso: PanelLeft,
  menu_maison: LayoutList,
  logo: Image,
  // Établissement et équipe.
  parametres: LayoutGrid,
  premiere_configuration: Rocket,
  taxes_maison: Percent,
  horaires_fermetures: Clock,
  reprendre_reglages: Copy,
  roles: UserCog,
  tablette_partagee: Tablet,
  planning_groupes: Users,
  planning_contrats: FileText,
  planning_pointage: Timer,
  renvoi_planning_masques: EyeOff,
  // Salle et caisse.
  caisse: Receipt,
  caisse_paiement: Banknote,
  caisse_pourboires: Coins,
  caisse_no_show: UserX,
  caisse_terminal: CreditCard,
  caisse_formation: GraduationCap,
  caisse_hors_ligne: WifiOff,
  renvoi_caisse_mode_test: FlaskConical,
  plan_salle: Armchair,
  previsions_couverts: CloudSun,
  renvoi_groupes_menus: NotebookText,
  // Hôtel et spa.
  spa_emails: Mail,
  // Finances et pilotage.
  achats_hausses: TrendingUp,
  achats_paiement: CalendarDays,
  achats_categories: Tags,
  groupes_facturation: ReceiptSwissFranc,
  factures_textes: FileText,
  factures_email: Mail,
  objectifs: Target,
  // Notifications et connexions.
  notifications: Bell,
  alertes: BellRing,
  connexions: Plug,
  // Mon compte.
  mon_compte: CircleUser,
  mon_compte_code: Timer,
};

const MODULE_DE = new Map(SECTIONS.map((s) => [s.id, s.module || null]));

// Le picto d'une destination de navigationVisible (ligne, résultat, sujet).
export function pictoDe(d) {
  if (!d) return LayoutGrid;
  if (d.type === 'sujet') return PICTOS_SUJETS[d.id] || LayoutGrid;
  if (PICTOS[d.id]) return PICTOS[d.id];
  const module = d.section ? MODULE_DE.get(d.section) : null;
  if (module) return getModuleIcon(module);
  return PICTOS_SUJETS[d.sujet] || LayoutGrid;
}

// Le picto d'une carte dans le choix de la carte (QR codes et liens).
export const PICTO_CARTE = BookOpen;
