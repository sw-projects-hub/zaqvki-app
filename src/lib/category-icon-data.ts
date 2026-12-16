// Custom line icons for product categories (24x24, stroke style matching lucide).
// Each value is the inner SVG markup; the wrapper adds viewBox/stroke settings.
// Categories are user-defined rows, so the icon is chosen by keywords in the
// category name (first matching rule wins — specific rules go before general ones).

const P = (d: string) => `<path d="${d}"/>`;

const TSHIRT =
  "M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z";
// Long-sleeve body shared by shirt / hoodie / jacket / sweatshirt.
const LONGSLEEVE = "M9 3 4.5 5 2.5 19.5h3.2L6.5 11V21h11V11l.8 8.5h3.2L19.5 5 15 3a3 3 0 0 1-6 0z";
const PANTS = "M6.5 3h11l1 18h-5L12 9.5 10.5 21h-5z";

export const CATEGORY_ICONS: Record<string, string> = {
  // Baseball cap: dome, button and a brim sticking out to the right.
  cap: P("M5 15.5a7 7 0 0 1 14 0z") + P("M12 8.5v7") + P("M19 15.5c1.8.1 3 .7 3 1.5-2.5 1.2-6 1.5-10 1.5") + P("M12 8.5V7"),
  // Bucket hat: tapered crown with a drooping brim.
  bucket:
    P("M7.5 6.5h9L18 14H6z") +
    P("M6 14c-2 .6-3 1.4-3 2.5C3 18.4 7 20 12 20s9-1.6 9-3.5c0-1.1-1-1.9-3-2.5"),
  // Beanie: dome, folded cuff and a pom-pom.
  beanie:
    P("M5 14a7 7 0 0 1 14 0") +
    `<rect x="4" y="14" width="16" height="5" rx="1.5"/>` +
    `<circle cx="12" cy="4.5" r="1.5"/>` +
    P("M8 14v5M12 14v5M16 14v5"),
  // Generic hat: crown, band and a wide brim.
  hat:
    P("M8 13V9a4 4 0 0 1 8 0v4") +
    P("M8 11.5h8") +
    P("M3 15c0-1.5 4-2.5 9-2.5s9 1 9 2.5-4 3-9 3-9-1.5-9-3z"),
  tshirt: P(TSHIRT),
  polo: P(TSHIRT) + P("M12 2v7") + P("M10.5 4.5h.01M10.5 7h.01"),
  tank: P("M8 3v4c0 2.5-2 3.5-2 6.5V20a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-6.5c0-3-2-4-2-6.5V3") + P("M8 3c0 3.5 8 3.5 8 0"),
  longsleeve: P(LONGSLEEVE) + P("M3.2 16.5h2.5M18.3 16.5h2.5"),
  shirt: P(LONGSLEEVE) + P("M9 3l3 3.5L15 3") + P("M12 6.5V21") + P("M12 10h.01M12 13.5h.01M12 17h.01"),
  hoodie:
    P(LONGSLEEVE) +
    P("M8.5 3.5C8.5 1 15.5 1 15.5 3.5c0 2-1.5 4-3.5 4S8.5 5.5 8.5 3.5z") +
    P("M10.5 8v3M13.5 8v3") +
    P("M8.5 15.5h7"),
  jacket:
    P(LONGSLEEVE) +
    P("M9 3l3 3.5L15 3") +
    P("M12 6.5V21") +
    P("M7.5 16h2.5M14 16h2.5"),
  denimjacket:
    P(LONGSLEEVE) +
    P("M9 3l3 3.5L15 3") +
    P("M12 6.5V21") +
    P("M7.5 11h2v2h-2zM14.5 11h2v2h-2z") +
    P("M7.5 17h2.5M14 17h2.5"),
  jeans: P(PANTS) + P("M6.2 7h11.6") + P("M8 7.5c1 .8 1.7 1.8 2 3M16 7.5c-1 .8-1.7 1.8-2 3"),
  cargo: P(PANTS) + P("M6.2 7h11.6") + `<rect x="6.8" y="11.5" width="3.2" height="3.5" rx=".5"/>` + `<rect x="14" y="11.5" width="3.2" height="3.5" rx=".5"/>`,
  shorts: P("M6 4h12l2 14h-6l-2-8-2 8H4z") + P("M6.3 7h11.4"),
  boxers: P("M5.5 6h13") + P("M5.5 6 5 14.5l4.5 3 2.5-4 2.5 4 4.5-3L18.5 6"),
  // Sock: tall leg and a foot pointing right, with a cuff line.
  socks: P("M8 3h8v9l4 3.5a2.8 2.8 0 0 1-3.8 4L8.5 15A3 3 0 0 1 8 13.5z") + P("M8 6.5h8"),
  // Sneaker: collar, laces, toe cap and sole.
  shoe:
    P("M2 18.5V8h4.5l1.5 3.5h3.5l3 2 5 1.5c1.8.6 2.5 1.5 2.5 3.5z") +
    P("M2 15h4M6 12h.01") +
    P("M10 14.5l1.5-1.5M13 15.5l1-1.2"),
  belt:
    `<rect x="2" y="9" width="20" height="6" rx="1"/>` +
    `<rect x="8" y="6.5" width="6" height="11" rx="1.5"/>` +
    P("M17 12h.01M19.5 12h.01"),
  wallet:
    P("M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1") +
    P("M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"),
  // Zip pouch / clutch.
  pouch: P("M3 9h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z") + P("M3 9l2-3.5h14L21 9") + P("M9 14h6"),
  handbag:
    P("M2.048 18.566A2 2 0 0 0 4 21h16a2 2 0 0 0 1.952-2.434l-2-9A2 2 0 0 0 18 8H6a2 2 0 0 0-1.952 1.566z") +
    P("M8 11V6a4 4 0 0 1 8 0v5"),
  // Crossbody bag: small bag with a long strap.
  crossbody: P("M6 11.5h12v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19.5z") + P("M6 15h12") + P("M8 11.5C8 2 16 2 16 11.5") + P("M12 15v1.5"),
  briefcase:
    P("M12 12h.01") +
    P("M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2") +
    P("M22 13a18.15 18.15 0 0 1-20 0") +
    `<rect width="20" height="14" x="2" y="6" rx="2"/>`,
  backpack:
    P("M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z") +
    P("M8 10h8") +
    P("M8 18h8") +
    P("M8 22v-6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6") +
    P("M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"),
  duffle:
    P("M3 12a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z") +
    P("M8 10C8 4 16 4 16 10") +
    P("M3 14h18") +
    P("M10 14v1.5h4V14"),
  kids:
    P("M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5") +
    P("M15 12h.01") +
    P("M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1") +
    P("M9 12h.01"),
  // Set = small t-shirt plus small trousers.
  set:
    `<g transform="translate(-1 -1) scale(.62)">${P(TSHIRT)}</g>` +
    `<g transform="translate(9.5 8.5) scale(.58)">${P(PANTS)}</g>`,
  tag:
    P("M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z") +
    P("M7.5 7.5h.01"),
};

const RULES: Array<[RegExp, string]> = [
  [/козирк/i, "cap"],
  [/идиотк/i, "bucket"],
  [/зимни шапк|шапки.*зим/i, "beanie"],
  [/шапк/i, "hat"],
  [/дънкови яке/i, "denimjacket"],
  [/яке|якета/i, "jacket"],
  [/худи/i, "hoodie"],
  [/дънки/i, "jeans"],
  [/панталон|карго/i, "cargo"],
  [/шорти|бански/i, "shorts"],
  [/боксерк|бельо/i, "boxers"],
  [/чорап/i, "socks"],
  [/обувк|маратонк|сандал/i, "shoe"],
  [/потни[кц]/i, "tank"],
  [/поло/i, "polo"],
  [/тениск/i, "tshirt"],
  [/риз/i, "shirt"],
  [/блуз|суитч|суичър|дълъг ръкав/i, "longsleeve"],
  [/комплект/i, "set"],
  [/детск/i, "kids"],
  [/раниц/i, "backpack"],
  [/бизнес/i, "briefcase"],
  [/сак/i, "duffle"],
  [/клъч|несесер/i, "pouch"],
  [/портмоне|кардхолдър/i, "wallet"],
  [/през рамо|мъжки чантичк/i, "crossbody"],
  [/чант/i, "handbag"],
  [/колан/i, "belt"],
];

export function categoryIconKey(name: string): string {
  for (const [re, key] of RULES) {
    if (re.test(name)) return key;
  }
  return "tag";
}
