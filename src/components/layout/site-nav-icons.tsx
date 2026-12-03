import type { LucideIcon } from 'lucide-react';
import {
  Atom,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bookmark,
  Bot,
  Brain,
  Calendar,
  Camera,
  Clock,
  Cloud,
  Code2,
  Compass,
  Cpu,
  Crown,
  Database,
  Dice5,
  Download,
  ExternalLink,
  FileText,
  Flag,
  Flame,
  Folder,
  Gamepad2,
  Gem,
  Gift,
  Globe,
  Grid2x2,
  Headphones,
  Heart,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Info,
  KeyRound,
  Laptop,
  Layers,
  LayoutGrid,
  Library,
  Lightbulb,
  Link as LinkIcon,
  List,
  Lock,
  Mail,
  Map as MapIcon,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Music,
  Newspaper,
  Orbit,
  Package,
  Palette,
  PenTool,
  Puzzle,
  Radar,
  Rocket,
  Search,
  Send,
  Server,
  Settings,
  Share2,
  Shield,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Sword,
  Tablet,
  Tag,
  Terminal,
  Trophy,
  UploadCloud,
  Users,
  Video,
  Wallet,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';

export function AntigravityIcon({
  size = 16,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="ag-nav-delta-grad" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="36%" stopColor="#EA4335" />
          <stop offset="68%" stopColor="#FBBC05" />
          <stop offset="100%" stopColor="#34A853" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.75C12.72 2.75 13.38 3.16 13.7 3.81L20.1 16.82C20.57 17.78 19.88 18.9 18.81 18.9C18.23 18.9 17.7 18.56 17.46 18.03L14.52 11.6C13.94 10.33 12.06 10.33 11.48 11.6L8.54 18.03C8.3 18.56 7.77 18.9 7.19 18.9C6.12 18.9 5.43 17.78 5.9 16.82L12.3 3.81C12.34 3.72 12.39 3.64 12.45 3.57"
        stroke="url(#ag-nav-delta-grad)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="18.2" r="2.1" fill="#4285F4" />
      <circle cx="18.6" cy="5.6" r="1.45" fill="#FBBC05" />
    </svg>
  );
}

export const SITE_NAV_ICON_MAP: Record<string, LucideIcon> = {
  home: Home,
  compass: Compass,
  menu: Menu,
  'layout-grid': LayoutGrid,
  'grid-2x2': Grid2x2,
  list: List,
  layers: Layers,
  folder: Folder,
  search: Search,
  globe: Globe,
  map: MapIcon,
  'gamepad-2': Gamepad2,
  library: Library,
  'bar-chart-3': BarChart3,
  trophy: Trophy,
  flame: Flame,
  crown: Crown,
  award: Award,
  star: Star,
  zap: Zap,
  rocket: Rocket,
  sword: Sword,
  shield: Shield,
  puzzle: Puzzle,
  'dice-5': Dice5,
  users: Users,
  'message-square': MessageSquare,
  'message-circle': MessageCircle,
  newspaper: Newspaper,
  'book-open': BookOpen,
  'file-text': FileText,
  megaphone: Megaphone,
  heart: Heart,
  bookmark: Bookmark,
  flag: Flag,
  tag: Tag,
  calendar: Calendar,
  clock: Clock,
  bell: Bell,
  'share-2': Share2,
  sparkles: Sparkles,
  bot: Bot,
  brain: Brain,
  cpu: Cpu,
  orbit: Orbit,
  atom: Atom,
  'wand-2': Wand2,
  radar: Radar,
  'code-2': Code2,
  terminal: Terminal,
  database: Database,
  server: Server,
  cloud: Cloud,
  lightbulb: Lightbulb,
  download: Download,
  'upload-cloud': UploadCloud,
  package: Package,
  smartphone: Smartphone,
  tablet: Tablet,
  laptop: Laptop,
  wrench: Wrench,
  settings: Settings,
  'sliders-horizontal': SlidersHorizontal,
  'key-round': KeyRound,
  lock: Lock,
  link: LinkIcon,
  'external-link': ExternalLink,
  send: Send,
  gift: Gift,
  gem: Gem,
  store: Store,
  'shopping-bag': ShoppingBag,
  wallet: Wallet,
  palette: Palette,
  'pen-tool': PenTool,
  image: ImageIcon,
  video: Video,
  music: Music,
  headphones: Headphones,
  camera: Camera,
  info: Info,
  'help-circle': HelpCircle,
  mail: Mail,
};

export function SiteNavIcon({
  name,
  size = 16,
  className,
}: {
  name?: string;
  size?: number;
  className?: string;
}) {
  const normalized = String(name || '')
    .trim()
    .replace(/^lucide:/i, '')
    .toLowerCase();
  if (!normalized) return null;
  if (normalized === 'antigravity') {
    return <AntigravityIcon size={size} className={className} />;
  }
  const Icon = SITE_NAV_ICON_MAP[normalized];
  if (!Icon) return null;
  return <Icon size={size} className={className} aria-hidden="true" />;
}
