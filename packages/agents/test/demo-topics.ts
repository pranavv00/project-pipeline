/**
 * The four topics `pnpm studio research --brand demo` approves, with what the
 * offline writer is given for each. The packager and reviewer recordings in
 * `fixtures/agents/` were written for the scripts these inputs produce.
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
    workingTitle: "India’s rules for app — Would this change how you work tomorrow?",
    title: "India's app store rules: test the change before you ship",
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
    workingTitle: "Testing Hindi support in — Would this change how you work tomorrow?",
    title: "Testing Hindi in open speech models: a fair setup",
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
    workingTitle: "India’s satellite internet launch — Would this change how you work tomorrow?",
    title: "Satellite internet in India: test it before you switch",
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
    workingTitle: "TypeScript’s Content Mapper and — Would this change how you work tomorrow?",
    title: "TypeScript Content Mapper: test it on your own code",
  },
] as const;
