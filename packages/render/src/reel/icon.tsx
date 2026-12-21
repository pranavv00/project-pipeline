import {
  Activity,
  AlarmClock,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BatteryCharging,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Code2,
  Coins,
  Cpu,
  CreditCard,
  Flame,
  Gift,
  Globe,
  Heart,
  Hourglass,
  IndianRupee,
  Landmark,
  Lightbulb,
  Lock,
  MessageSquare,
  PieChart,
  Rocket,
  Scale,
  Search,
  Shield,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  User,
  Users,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * Single-point icon seam for the reel renderer.
 *
 * The brief assigns the kit's line icons to `packages/render/src/remotion/icons/`
 * (brief `docs/briefs/k4i-icons.md`), which is not yet present in this worktree.
 * Until that unit merges, this adapter delegates to `lucide-react` (ISC, already
 * bundled in `@studio/render`, used by `flow-chain.tsx` and `document-highlight.tsx`)
 * without re-porting `kit/scripts/icons.py`. Swapping to `k4i-icons` is a one-file
 * edit here once it lands.
 */
const LUCIDE_FALLBACK: Record<string, LucideIcon> = {
  alarm: AlarmClock,
  alert: AlertTriangle,
  arrow: ArrowRight,
  award: Award,
  bank: Landmark,
  "bar-chart": BarChart3,
  battery: BatteryCharging,
  bell: Bell,
  book: BookOpen,
  briefcase: Briefcase,
  building: Building2,
  bulb: Lightbulb,
  calendar: Calendar,
  card: CreditCard,
  cart: ShoppingCart,
  chart: Activity,
  check: Check,
  "check-circle": CheckCircle2,
  chip: Cpu,
  clock: Clock,
  cloud: Cloud,
  code: Code2,
  coin: Coins,
  compare: Scale,
  decline: TrendingDown,
  fire: Flame,
  free: Tag,
  gift: Gift,
  globe: Globe,
  growth: TrendingUp,
  heart: Heart,
  hourglass: Hourglass,
  idea: Lightbulb,
  job: Briefcase,
  lightning: Zap,
  lock: Lock,
  medal: Award,
  message: MessageSquare,
  money: Coins,
  person: User,
  phone: Smartphone,
  pie: PieChart,
  "price-tag": Tag,
  rocket: Rocket,
  rupee: IndianRupee,
  salary: Wallet,
  scale: Scale,
  search: Search,
  shield: Shield,
  sparkle: Sparkles,
  star: Star,
  target: Target,
  time: Clock,
  trophy: Trophy,
  user: User,
  users: Users,
  wallet: Wallet,
  warning: AlertTriangle,
  x: X,
};

export interface ReelIconProps {
  /** Icon slug from `Beat.concepts[].icon`. */
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Frame-driven draw-on progress in [0, 1]. */
  drawProgress?: number;
}

/** Draws a concept line icon by slug with an optional frame-driven stroke draw-on. */
export function ReelIcon({
  name,
  size = 120,
  color = "#ffffff",
  strokeWidth = 2,
  drawProgress = 1,
}: ReelIconProps) {
  const Icon = LUCIDE_FALLBACK[name] ?? Star;
  const clamped = Math.max(0, Math.min(1, drawProgress));
  return (
    <span
      data-reel-icon={name}
      style={{
        display: "inline-flex",
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        opacity: clamped > 0 ? Math.min(1, clamped * 1.6) : 0,
        transform: `scale(${0.86 + 0.14 * clamped})`,
      }}
    >
      <Icon
        size={size}
        color={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={
          clamped < 1
            ? {
                clipPath: `inset(0 ${Math.round((1 - clamped) * 100)}% 0 0)`,
              }
            : undefined
        }
      />
    </span>
  );
}
