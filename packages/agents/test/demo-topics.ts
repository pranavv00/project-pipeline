/**
 * The four topics `pnpm studio research --brand demo` approves, with what the
 * writer is given for each, the working title of its recorded script and the
 * title its recorded package wins with.
 */
export const DEMO_TOPICS = [
  {
    topic: "India’s rules for app stores explained",
    angle:
      "Walk a team shipping on Friday through one requirement, from the effective date to the checkbox on its release checklist.",
    styleSlug: "news-in-24-hours",
    lengthSec: 57,
    lead: {
      url: "https://www.reddit.com/r/technology/comments/demo0/",
      title: "New rules for app stores in India",
    },
    workingTitle: "India's new app store rule and your Friday build",
    title: "India's app store rule: does your Friday build count?",
  },
  {
    topic: "Testing Hindi support in open speech models",
    angle:
      "Compare Hindi and mixed Hindi-English voice notes, scoring the six-digit PIN separately from the sentence.",
    styleSlug: "explainer-with-charts",
    lengthSec: 112,
    lead: {
      url: "https://www.reddit.com/r/artificial/comments/demo1/",
      title: "Open speech models add Hindi support",
    },
    workingTitle: "Hindi voice notes and the PIN code that lost a digit",
    title: "Hindi dictation and the PIN code that lost a digit",
  },
  {
    topic: "India’s satellite internet launch and network coverage",
    angle:
      "Try one PIN code outside a fibre footprint and show what a household can book today, including any upfront kit price in rupees.",
    styleSlug: "news-in-24-hours",
    lengthSec: 60,
    lead: {
      url: "https://www.youtube.com/watch?v=fixture0000",
      title: "India launches a satellite internet network",
    },
    workingTitle: "Can you book satellite internet at PIN 341001 yet?",
    title: "Satellite internet at PIN 341001: book it or wait?",
  },
  {
    topic: "TypeScript’s Content Mapper and the misplaced error underline",
    angle:
      "Follow a single type error from generated code back to the template a developer can edit.",
    styleSlug: "news-in-24-hours",
    lengthSec: 54,
    lead: {
      url: "https://colinhacks.com/essays/typescript-content-mappers",
      title: "TypeScript's new Content Mapper API is a big deal",
    },
    workingTitle: "TypeScript's Content Mapper sends the underline home",
    title: "TypeScript's Content Mapper: the underline goes home",
  },
] as const;
