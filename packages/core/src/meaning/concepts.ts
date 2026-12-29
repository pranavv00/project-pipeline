import type { Concept, TranscriptWord } from "../footage";
import { normalizeText } from "../text";
// kinoedits meaning.py. An equals sign restricts a stem to a whole word.
export const concepts: readonly [string, string, string][] = [
  [
    "money",
    "money",
    "money paisa paise rupee rupay rs ₹ $ dollar price cost kharch income earn kama profit revenue funding funded invest पैस रुपय डॉलर कमा",
  ],
  ["salary", "salary", "salary salar compensation package =ctc =pay =paid tankhwah सैलरी तनख"],
  [
    "time",
    "clock",
    "=time waqt samay minute =min =mins hour ghanta ghante =second =seconds deadline टाइम समय घंट गंट मिनट वक्त",
  ],
  [
    "calendar",
    "calendar",
    "=day =days =din week hafta month mahina mahine =year =years =saal daily =roz today =aaj =दिन महीन =साल हफ्त =आज",
  ],
  ["growth", "growth", "grow growth badh increase =rise boost =scale double improve बढ़ बढ"],
  ["decline", "decline", "=drop =fall =loss ghat decrease crash घट नुकसान"],
  ["data", "bar-chart", "=data =chart =graph percent % statistic average survey डेटा प्रतिशत"],
  [
    "ai",
    "ai",
    "=ai a.i chatgpt =gpt claude gemini =opus fable =llm =model =models =agi artificial एआई",
  ],
  [
    "code",
    "code",
    "=code coding program developer software engineer =app =apps website =कोड सॉफ्टवेयर इंजीनियर",
  ],
  ["tech", "laptop", "=tech computer laptop device gadget internet online =टेक कंप्यूटर इंटरनेट"],
  ["phone", "phone", "phone mobile smartphone iphone android फोन मोबाइल"],
  ["news", "news", "news khabar headline report article न्यूज खबर"],
  [
    "social",
    "chat",
    "instagram youtube =reel =reels =post follower subscriber viral content creator =वीडियो =रील",
  ],
  ["people", "people", "people =log =logon =logo public crowd everyone society =लोग =लोगों"],
  ["team", "team", "=team employee =staff colleague =hire hiring recruit =टीम =हायर"],
  ["person", "person", "=me myself =mujhe mereko =mera =meri =मुझे मेरेको =मेरा =मेरी"],
  [
    "work",
    "briefcase",
    "=job =jobs naukri =work =kaam career office =boss interview =जॉब =जोब नौकरी =काम",
  ],
  [
    "company",
    "company",
    "company companies startup business brand founder ceo corporate कंपनी स्टार्टअप बिजनेस",
  ],
  [
    "learn",
    "learn",
    "learn seekh study =padh =padho school college =course =skill =skills knowledge teach सीख पढ़",
  ],
  ["idea", "idea", "=idea =ideas strategy creative आइडिया"],
  ["success", "trophy", "success =win =wins jeet achieve =goal =goals =dream sapna सफल जीत"],
  ["fail", "cross", "fail =haar mistake galti =wrong =galat =गलत गलती =हार"],
  ["warning", "warning", "warning danger =risk khatra khatre careful scared =darr =fear =डर खतर"],
  ["health", "health", "health sehat =body sharir doctor =sleep neend stress mental हेल्थ सेहत"],
  ["fitness", "dumbbell", "=gym workout exercise fitness =running protein muscle =जिम"],
  [
    "food",
    "food",
    "food =khana =khaana =eat recipe cook =egg =eggs =anda =chai coffee breakfast lunch dinner =खाना omelette",
  ],
  ["travel", "plane", "travel =trip flight safar ghoom abroad यात्रा"],
  ["home", "home", "=home =ghar family parivar mummy =papa parents =घर परिवार"],
  ["speed", "speed", "=fast =faster quick jaldi =speed instant turant रफ्तार जल्दी तुरंत"],
  ["automation", "gear", "automatic automate machine robot workflow ऑटोमैटिक मशीन"],
  ["manual", "hand", "manual haath =hand =hands हाथ"],
  ["free", "free", "=free muft =फ्री मुफ्त"],
  ["limit", "limit", "limit limits restriction सीमा लिमिट"],
  ["love", "heart", "=love pyaar =heart =dil favourite favorite प्यार =दिल"],
  ["happy", "smile", "happy khush =fun enjoy mazaa =maza खुश मज़ा =मजा"],
  ["sad", "sad", "=sad dukh upset =cry =rona दुख"],
  ["india", "india", "india bharat =desi भारत इंडिया"],
  ["world", "globe", "world duniya global international दुनिया"],
  ["security", "lock", "=safe secure privacy password =lock सुरक्ष"],
  ["launch", "rocket", "launch =startup =shuru =begin =शुरू"],
  ["steps", "steps", "=step =steps process tarika tareeka method तरीक"],
  ["question", "question", "question sawal pooch =ask सवाल पूछ"],
  ["truth", "check", "truth =sach =fact =facts asal =सच असल"],
];

const rules = concepts.map(([name, icon, triggers]) => ({
  name,
  icon,
  triggers: normalizeText(triggers).split(" "),
}));

/** Keep the first occurrence of each concept across both transcript spellings. */
export function matchConcepts(words: TranscriptWord[], offset: number): Concept[] {
  const found = new Map<string, Concept>();
  words.forEach(({ roman, heard, corrected }, i) => {
    const forms = (corrected ? [roman] : [roman, heard]).map((token) =>
      normalizeText(token)
        .toLowerCase()
        .replace(/^[“‘"'([]+|[.,!?।…:;"'”’)[\]]+$/gu, ""),
    );
    if (forms.some((t) => t.endsWith("%"))) forms.push("%");
    if (forms.some((t) => /^[₹$]/.test(t))) forms.push("₹");
    for (const { name, icon, triggers } of rules) {
      if (found.has(name)) continue;
      if (
        triggers.some((t) =>
          forms.some((form) =>
            t.startsWith("=")
              ? form === t.slice(1)
              : form === t || ([...t].length >= 4 && form.startsWith(t)),
          ),
        )
      )
        found.set(name, { name, icon, word: i + offset });
    }
  });
  return [...found.values()];
}
