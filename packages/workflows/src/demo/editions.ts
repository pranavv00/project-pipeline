import type { Script, ScenePlan } from "@studio/core";

// These are simulated observations in the recordings, never live benchmarks.
const figures: Record<string, { labels: string[]; values: number[]; unit: string; title: string }> =
  {
    eval: {
      labels: ["Cold", "Warm"],
      values: [480, 210],
      unit: "ms",
      title: "Time to first token",
    },
    orbit: {
      labels: ["Dusk", "Night"],
      values: [12, 28],
      unit: "stars",
      title: "Visible stars in one field",
    },
  };

/** Supply the same measurements to the recorded source and independent fact check. */
export function evidence(slug: string) {
  const chart = figures[slug];
  return chart
    ? chart.title +
        " — " +
        chart.labels.map((label, i) => label + " " + chart.values[i] + " " + chart.unit).join(", ")
    : "";
}

const copy: Record<string, string[]> = {
  samjho: [
    "Phone share karte ho? Yeh screen pehle dekho.",
    "App kholne se pehle account ka naam padho.",
    "Kya yeh request aapne khud shuru ki thi?",
    "Ab permission ka label dhyan se dekho.",
    "Kaunsi details share hongi, list mein dekho.",
    "Agar doubt hai toh abhi back jao.",
    "Help ke liye official app hi kholo.",
    "Kaam khatam? Profile menu phir se dekho.",
    "Shared phone par sign out yaad rakho.",
  ],
  eval: [
    "What does the first request actually cost?",
    "Start the timer before sending the same prompt.",
    "Keep the model and the input fixed.",
    "In this simulation, compare the first token timings.",
    "The cold request took 480 milliseconds.",
    "The warm request took 210 milliseconds.",
    "Repeat the run with a different prompt.",
    "Would that gap survive a busy queue?",
    "Report both timings alongside your workload.",
  ],
  raasta: [
    "यहाँ से अगली सवारी कहाँ मिलेगी?",
    "पहले नक्शे पर अपना स्टेशन ढूँढिए।",
    "अब सड़क के दोनों तरफ देखिए।",
    "आपका पड़ाव किस तरफ दिखाई देता है?",
    "निकास का नाम बोर्ड से मिलाइए।",
    "सामान साथ है तो लिफ्ट का रास्ता देखिए।",
    "पैदल चलने का समय भी जोड़िए।",
    "आखिरी बस का समय फिर से जाँचिए।",
    "निकलने से पहले यह नक्शा रख लीजिए।",
  ],
  socket: [
    "Scooter charge karna hai? Route se shuru karo.",
    "Parking se charging point tak kitna chaloge?",
    "Pehle socket aur plug ka label milao.",
    "Ab station ki opening hours check karo.",
    "Ghar aur bahar ka wait alag likho.",
    "Queue mein kitna time gaya, note karo.",
    "Return trip ke liye backup stop dekho.",
    "Raat ko gate khula rahega kya?",
    "Agli ride se pehle route save karo.",
  ],
  orbit: [
    "What changes as the sky grows darker?",
    "Choose one patch of sky above the horizon.",
    "Keep your telescope pointed at the same field.",
    "Compare the star counts in our simulated images.",
    "At dusk we counted 12 stars.",
    "After dark we counted 28 stars.",
    "Look for faint points near the edges.",
    "Could cloud cover have changed the count?",
    "Sketch the field for your next observing night.",
  ],
};

/** Keep the writer's source and native beat structure, with desk-specific narration. */
export function edition(script: Script, slug: string) {
  const lines = copy[slug];
  if (!lines) return script;
  const source = script.sources[0]!;
  const subject = source.title.split(" · ").at(-1)!.split(" ").slice(0, 2).join(" ");
  script.lines = [subject + " — " + lines[0], ...lines.slice(1)].map((text, i) => ({
    id: "L" + (i + 1),
    text,
    beat: i === 0 ? "hook" : i === lines.length - 1 ? "close" : "walkthrough",
    claims: [],
  }));
  const chart = figures[slug];
  if (chart)
    chart.labels.forEach((label, i) => {
      const value = chart.values[i]!;
      script.lines[i + 4]!.claims.push({
        sourceUrl: source.url,
        text: chart.title + " " + label + " " + value,
        figure: { label, value, unit: chart.unit },
      });
    });
  return script;
}

/** Use each brand's signature component to illustrate its walkthrough. */
export function illustrate(plan: ScenePlan, slug: string, script: Script) {
  const scene = plan.scenes[4];
  if (!scene) return;
  const source = script.sources[0]!;
  const chart = figures[slug];
  if (slug === "eval" && chart) {
    scene.component = "bar_chart";
    scene.props = {
      title: chart.title,
      unit: chart.unit,
      bars: chart.labels.map((label, i) => ({ label, value: chart.values[i] })),
      source: source.publisher,
    };
  } else if (slug === "orbit" && chart) {
    scene.component = "line_chart";
    scene.props = {
      title: chart.title,
      unit: chart.unit,
      xLabels: chart.labels,
      series: [{ name: "Star count", values: chart.values }],
      source: source.publisher,
    };
  } else if (slug === "samjho") {
    scene.component = "device_mockup";
    scene.props = {
      device: "phone",
      title: "Permission request",
      lines: ["Profile name", "Contact details", "Review access"],
    };
  } else if (slug === "raasta") {
    scene.component = "map_callout";
    scene.props = {
      region: "india",
      place: source.title.split(" · ")[0],
      note: "निकास का नाम जाँचिए",
    };
  } else if (slug === "socket") {
    scene.component = "comparison";
    scene.props = {
      left: { heading: "Ghar", points: ["Parking access", "Socket type"] },
      right: { heading: "Station", points: ["Opening hours", "Queue time"] },
    };
  }
}
