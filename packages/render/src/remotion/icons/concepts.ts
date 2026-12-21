import type { IconName } from "./data";

// Assigned concepts from kit/scripts/meaning.py, in the kit's matching order.
export const CONCEPT_ICONS = {
  money: "money",
  salary: "salary",
  time: "clock",
  calendar: "calendar",
  growth: "growth",
  decline: "decline",
  data: "bar-chart",
  ai: "ai",
  code: "code",
  tech: "laptop",
  phone: "phone",
  news: "news",
  social: "chat",
  people: "people",
  team: "team",
  person: "person",
  work: "briefcase",
  company: "company",
  learn: "learn",
  idea: "idea",
  success: "trophy",
  fail: "cross",
  warning: "warning",
  health: "health",
  fitness: "dumbbell",
  food: "food",
  travel: "plane",
  home: "home",
  speed: "speed",
  automation: "gear",
  manual: "hand",
  free: "free",
  limit: "limit",
  love: "heart",
  happy: "smile",
  sad: "sad",
  india: "india",
  world: "globe",
  security: "lock",
  launch: "rocket",
  steps: "steps",
  question: "question",
  truth: "check",
} as const satisfies Record<string, IconName>;

export type IconConcept = keyof typeof CONCEPT_ICONS;

/** Look up the concept assigned to a spoken beat. Unknown concepts get no graphic. */
export function iconForConcept(concept: string): IconName | undefined {
  return Object.hasOwn(CONCEPT_ICONS, concept) ? CONCEPT_ICONS[concept as IconConcept] : undefined;
}
