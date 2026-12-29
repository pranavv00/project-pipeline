import {
  Brain,
  CalendarDays,
  ChartNoAxesColumn,
  Clapperboard,
  Mic,
  Palette,
  PlugZap,
  Radar,
  Scissors,
  ShieldCheck,
} from "lucide-react";

/** The console's screens, in rail order, with the key that jumps to each after G. */
export const SCREENS = [
  {
    key: "today",
    title: "Today",
    icon: CalendarDays,
    jump: "t",
    about: "What needs you now, and the rest of the day",
  },
  {
    key: "autopilot",
    title: "Autopilot",
    icon: Radar,
    jump: "a",
    about: "Research sources and every idea they found",
  },
  {
    key: "results",
    title: "Results",
    icon: ChartNoAxesColumn,
    jump: "r",
    about: "Views, views per hour and posting times by brand",
  },
  {
    key: "clip",
    title: "Your clip",
    icon: Clapperboard,
    jump: "y",
    about: "Turn a clip you filmed into a reel with captions and graphics",
  },
  {
    key: "shorts",
    title: "Shorts",
    icon: Scissors,
    jump: "h",
    about: "Turn one long recording of you into several finished shorts",
  },
  {
    key: "podcast",
    title: "Podcast",
    icon: Mic,
    jump: "p",
    about: "Turn one wide recording into an edit that shows whoever is talking",
  },
  {
    key: "brain",
    title: "Brain",
    icon: Brain,
    jump: "b",
    about: "The notes agents read, and what measuring taught them",
  },
  {
    key: "styles",
    title: "Styles",
    icon: Palette,
    jump: "s",
    about: "Video formats, their samples and results",
  },
  {
    key: "controller",
    title: "Controller",
    icon: ShieldCheck,
    jump: "c",
    about: "Is publishing healthy, and how much runs without you",
  },
  {
    key: "accounts",
    title: "Accounts",
    icon: PlugZap,
    jump: "o",
    about: "Connect, pause and check publishing accounts",
  },
] as const;
export type ScreenKey = (typeof SCREENS)[number]["key"];

/** The screen a pathname belongs to. */
export function screenOf(pathname: string): ScreenKey | "design" | undefined {
  const first = pathname.split("/")[1] || "today";
  if (first === "design") return "design";
  return SCREENS.find((s) => s.key === first)?.key;
}
