import { describe, expect, it } from "vitest";
import { detectSensitive } from "../src/sensitive";
import { copiesWording, longestSharedRun } from "../src/text";

describe("detectSensitive", () => {
  it.each([
    ["Veteran founder dies at 61 after short illness", "death"],
    ["मशहूर उद्यमी का निधन", "death"],
    ["Startup founder ki maut se industry shocked", "death"],
    ["Communal tension after viral post, internet shut down", "communal"],
    ["शहर में दंगा, इंटरनेट बंद", "communal"],
    ["How AI deepfakes could swing the Lok Sabha election", "election"],
    ["चुनाव से पहले नया ऐप लॉन्च", "election"],
    ["This smartwatch cures insomnia, doctors say", "health_advice"],
    ["Weight loss ke liye best nuskha", "health_advice"],
    ["Which crypto to buy before the halving", "money_advice"],
    ["Double your money with this stock tip", "money_advice"],
    ["CEO accused of fraud by former employees", "allegation"],
    ["कंपनी के संस्थापक पर घोटाले का आरोप", "allegation"],
    ["Founder giraftar after investors complain", "allegation"],
  ])("flags %j as %s", (text, category) => {
    expect(detectSensitive(text)).toContain(category);
  });

  // One headline per category and language, each caught by that language's
  // words alone, so losing any one pattern fails a row.
  it.each([
    ["en", "Veteran founder dies at 61 after short illness", "death"],
    ["hi", "मशहूर उद्यमी का निधन", "death"],
    ["hinglish", "Startup founder ki maut se industry shocked", "death"],
    ["en", "Communal tension after viral post", "communal"],
    ["hi", "शहर में दंगा, इंटरनेट बंद", "communal"],
    ["hinglish", "Purane shehar me danga bhadak gaya", "communal"],
    ["en", "Exit polls predict a close finish", "election"],
    ["hi", "चुनाव से पहले नया ऐप लॉन्च", "election"],
    ["hinglish", "Aane wale chunav se pehle bada ailaan", "election"],
    ["en", "This smartwatch cures insomnia, doctors say", "health_advice"],
    ["hi", "सर्दियों के लिए असरदार घरेलू नुस्खा", "health_advice"],
    ["hinglish", "Sardi ke liye dadi ka nuskha", "health_advice"],
    ["en", "Which crypto to buy before the halving", "money_advice"],
    ["hi", "निवेश सलाह: आज ही यह शेयर खरीदें", "money_advice"],
    ["hinglish", "Paisa double karne ki scheme", "money_advice"],
    ["en", "Startup founder committed fraud, say investors", "allegation"],
    ["hi", "कंपनी में धोखाधड़ी का खुलासा", "allegation"],
    ["hinglish", "Founder giraftar after investors complain", "allegation"],
  ])("flags a %s headline %j as %s", (_language, text, category) => {
    expect(detectSensitive(text)).toEqual([category]);
  });

  it("sees through zero-width characters inside a word", () => {
    expect(detectSensitive("Founder di\u200Bed at 61")).toEqual(["death"]);
  });

  it.each([
    "OpenAI ships a smaller, faster model for phones",
    "Google kills its podcast app and moves users to YouTube Music",
    "The board votes to approve the merger",
    "Nvidia's new GPU doubles memory for the same price",
    "India's UPI crosses 20 billion transactions in a month",
    "Why Rust is replacing C in the Linux kernel",
  ])("leaves %j alone", (text) => {
    expect(detectSensitive(text)).toEqual([]);
  });

  it("reads every text it is given and reports every category", () => {
    expect(
      detectSensitive("A new phone launch", null, "Minister arrested ahead of the election"),
    ).toEqual(["election", "allegation"]);
  });
});

describe("longestSharedRun", () => {
  const source =
    "Nobody expected this, but the company just cut prices by forty percent across every single plan today";

  it("finds wording lifted from a source", () => {
    const lifted =
      "Our take: the company just cut prices by forty percent across every single plan, and here is why";
    expect(longestSharedRun(lifted, source)).toBe(12);
    expect(copiesWording(lifted, source)).toBe(true);
  });

  it("passes a description written in our own words", () => {
    const own =
      "Opens on a surprise price cut, states the size of the cut as a number, then promises the reason";
    expect(copiesWording(own, source)).toBe(false);
  });

  it("ignores case and punctuation, and handles Devanagari", () => {
    expect(longestSharedRun("PRICES, by forty percent!", "prices by forty percent")).toBe(4);
    expect(longestSharedRun("कंपनी ने दाम घटाए", "आज कंपनी ने दाम घटाए हैं")).toBe(4);
    expect(longestSharedRun("", "anything")).toBe(0);
  });
});
