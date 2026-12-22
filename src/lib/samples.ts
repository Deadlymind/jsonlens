import { t } from "../i18n";
import { scan } from "./json/scan";
import { format } from "./json/write";

export interface Sample {
  id: string;
  label: string;
  description: string;
  text: () => string;
}

/** Short lists and objects on one line, so that a document reads like a page and not like a ladder. */
const laidOut = (raw: string) => format(scan(raw), "fit");

// ---- the ferry company ----

const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path fill="#bfe6ee" d="M0 0h96v96H0z"/><circle cx="76" cy="20" r="9" fill="#ffd36b"/>' +
  '<path fill="#1b2747" d="M27 82C22 52 29 28 46 26c20-2 29 26 23 56z"/><path fill="#fff" d="M35 82c-4-18 1-30 13-31s18 14 13 31z"/>' +
  '<circle cx="47" cy="30" r="15" fill="#1b2747"/><ellipse cx="50" cy="31" rx="10" ry="9.5" fill="#fff"/><path fill="#ff7a2f" d="M57 23c9-1 17 4 19 9-5 5-13 7-19 6z"/>' +
  '<path fill="none" stroke="#ffd36b" stroke-width="2.6" d="M62 23.500l1 14.500"/><path fill="#1b2747" d="M48 27l6 3-6 3z"/><circle cx="51" cy="30" r="1.300" fill="#fff"/>' +
  '<path fill="#3e7fa6" d="M0 80q12-7 24 0t24 0 24 0 24 0v16H0z"/><path fill="none" stroke="#bfe6ee" stroke-width="2" d="M6 90q6-4 12 0t12 0M52 89q6-4 12 0t12 0"/></svg>';

const DEPTHS = [
  "54 54 50 46 43 40 34 29 26 18 8 5 3 0 0 0 0 0",
  "46 44 45 46 43 34 31 30 24 17 12 6 0 0 0 0 0 0",
  "33 36 40 39 38 39 33 25 21 20 14 5 0 0 0 0 0 0",
  "29 28 26 29 35 35 33 28 24 17 13 12 7 0 0 0 0 0",
  "24 19 19 22 23 26 32 34 13 13 17 14 9 8 6 0 0 2",
  "16 17 16 12 14 20 24 11 7 8 12 14 15 15 11 9 11 9",
  "10 9 7 9 11 10 14 9 3 4 10 25 20 15 17 20 18 16",
  "0 0 2 5 4 6 12 10 6 7 11 31 26 25 24 22 24 28",
  "0 0 0 0 0 6 8 10 12 12 28 36 38 34 29 29 32 32",
  "0 0 0 0 0 0 6 14 16 18 26 35 41 41 41 40 35 36",
  "0 0 0 0 0 0 6 11 16 23 27 30 37 47 49 46 46 47",
  "0 0 0 0 0 0 1 9 20 25 27 33 39 43 49 56 57 54",
];
const TIDES = {
  hal: "1.99 2.48 2.43 2.26 1.99 1.29 0.62 0.36 0.16 0.11 0.63 1.28 1.69 2.20 2.60 2.40 1.99 1.63 0.98 0.32 0.17 0.23 0.34 0.91",
  mir: "1.96 1.81 1.22 0.75 0.50 0.14 0.08 0.40 0.77 1.09 1.65 2.02 1.92 1.78 1.58 0.98 0.45 0.30 0.14 0.11 0.58 1.09 1.38 1.80",
  stokk: "1.78 1.10 0.32 0.08 0.34 0.71 1.36 2.33 2.97 3.16 3.24 2.90 2.02 1.25 0.71 0.15 0.08 0.57 1.18 1.83 2.71 3.26 3.20 2.98",
};
const row = (numbers: string) => `[${numbers.replaceAll(" ", ",")}]`;

/** One sailing. The days run from Monday to Sunday. */
const sailing = (from: string, to: string, leaves: string, minutes: number, boat: string, days: string) =>
  `{"from":"${from}","to":"${to}","leaves":"${leaves}","minutes":${minutes},"boat":"${boat}","days":[${[...days].map((day) => day === "x").join(",")}]}`;

const ferryRaw = () => `{
"line":"Puffin Line",
"motto":"Nearly on time since 1962",
"season":2026,
"running":true,
"logo":"data:image/svg+xml;base64,${btoa(LOGO)}",
"islands":[
{"id":"hal","name":"Hal","people":1204,"puffins":310,"harbour":{"lat":62.0107,"lon":-6.7719},"shop":"Open until the bread is gone."},
{"id":"mir","name":"Mir","people":287,"puffins":9400,"harbour":{"lat":62.0484,"lon":-6.8052},"shop":"Knock on the blue door."},
{"id":"stokk","name":"Stokk","people":41,"puffins":22100,"harbour":{"lat":62.1120,"lon":-6.9001},"shop":"One shelf. Candles, fish hooks and a harmonica."},
{"id":"ness","name":"Little Ness","people":6,"puffins":3800,"harbour":{"lat":62.0890,"lon":-6.7003},"shop":null},
{"id":"lone","name":"Lone","people":1,"puffins":51000,"harbour":{"lat":62.1977,"lon":-7.0140},"shop":null}],
"boats":[
{"name":"Stubborn Gull","built":1978,"seats":48,"sheep":12,"knots":11.5,"afloat":true,"note":"Reverses better than it goes forward."},
{"name":"Second Try","built":1991,"seats":120,"sheep":30,"knots":14.0,"afloat":true,"note":"The first Try is a reef now. It is marked on the chart."},
{"name":"Aunt Ingrid","built":2009,"seats":64,"sheep":0,"knots":18.25,"afloat":true,"note":"No sheep since the wedding."},
{"name":"Maybe","built":1969,"seats":18,"sheep":6,"knots":7.5,"afloat":false,"note":"On the slipway, waiting for a part, for paint and for better weather."}],
"sailings":[
${[
  sailing("hal", "mir", "07:40", 25, "Stubborn Gull", "xxxxxx-"),
  sailing("mir", "hal", "08:20", 25, "Stubborn Gull", "xxxxxx-"),
  sailing("hal", "stokk", "09:15", 70, "Second Try", "x-x-x-x"),
  sailing("stokk", "hal", "11:00", 75, "Second Try", "x-x-x-x"),
  sailing("mir", "ness", "12:30", 15, "Aunt Ingrid", "-x---x-"),
  sailing("ness", "mir", "12:55", 15, "Aunt Ingrid", "-x---x-"),
  sailing("hal", "lone", "14:00", 110, "Aunt Ingrid", "---x---"),
  sailing("lone", "hal", "16:30", 110, "Aunt Ingrid", "---x---"),
  sailing("hal", "mir", "17:45", 25, "Stubborn Gull", "xxxxxxx"),
].join(",\n")}],
"depths":[
${DEPTHS.map(row).join(",\n")}],
"tides":{"hal":${row(TIDES.hal)},"mir":${row(TIDES.mir)},"stokk":${row(TIDES.stokk)}},
"fares":{"adult":9.50,"child":4.75,"bicycle":2.00,"dog":0,"sheep":3.00,"piano":42.00},
"lostProperty":[
{"found":"2026-05-02","item":"One left boot, size 43","boat":"Second Try","collected":false},
{"found":"2026-05-19","item":"An accordion","boat":"Stubborn Gull","collected":false,"note":"We will pay you to collect it."},
{"found":"2026-06-07","item":"A sheep called Kevin","boat":"Stubborn Gull","collected":true},
{"found":"2026-06-21","item":"One right boot, size 38","boat":"Maybe","collected":null}],
"notices":[
"Boats wait for fog, for tides and for the school on Mir. They do not wait for people who are looking for their keys.",
"The 07:40 from Hal leaves at 07:40. It has done so twice this year.",
"Please do not feed the captain."],
"website":null}`;

let ferryText = "";
/** A made-up ferry company with a bit of everything: the document the map opens with. */
export const ferry = (): string => (ferryText ||= laidOut(ferryRaw()));

/** The same document after a bad day: six slips of the kinds people make by hand. */
export function brokenFerry(): string {
  const slip = (text: string, from: string, to: string) => {
    if (!text.includes(from)) throw new Error(`The sample has no ${from}`);
    return text.replace(from, () => to);
  };
  let text = ferry();
  text = slip(text, '"afloat": false,', '"afloat": False,');
  text = slip(text, '"boat": "Aunt Ingrid",\n      "days": [false, true, false, false, false, true, false]\n', '"boat": \'Aunt Ingrid\',\n      "days": [false, true, false, false, false, true, false],\n');
  text = slip(text, '"dog": 0,', '"dog": 0');
  text = slip(text, '"collected": true', "collected: true");
  text = slip(text, '  "website": null', "  // ask Per about the website\n  \"website\": null");
  return text.slice(0, text.lastIndexOf("}"));
}

/** What the radio operator wrote down, one JSON object per line. */
export const radioLog = (): string =>
  [
    '{"at":"2026-06-07T07:52:10Z","boat":"Stubborn Gull","says":"We have left Hal."}',
    '{"at":"2026-06-07T07:52:44Z","boat":"Stubborn Gull","says":"Correction. We are still tied to Hal."}',
    '{"at":"2026-06-07T08:03:20Z","boat":"Stubborn Gull","says":"Now we have left Hal."}',
    '{"at":"2026-06-07T08:19:05Z","boat":"Second Try","says":"Who owns the sheep on deck?","sheep":1}',
    '{"at":"2026-06-07T08:19:31Z","boat":"Aunt Ingrid","says":"Not us."}',
    '{"at":"2026-06-07T08:20:02Z","boat":"Stubborn Gull","says":"His name is Kevin.","sheep":0}',
  ].join("\n") + "\n";

// ---- everyday documents ----

const orderRaw = `{
"id":"ord_8f3a21","status":"shipped","placedAt":"2026-03-14T09:26:53Z",
"customer":{"id":48211,"name":"Ada Okafor","email":"ada@example.com","vip":true,"address":{"line1":"12 Harbour Street","city":"Lisbon","postcode":"1100-148","country":"PT","geo":{"lat":38.7139,"lng":-9.1334}}},
"items":[
{"sku":"KB-75-ALU","name":"75% aluminium keyboard","qty":1,"price":149,"tags":["hardware","desk"]},
{"sku":"SW-LIN-90","name":"Linear switches (90 pack)","qty":2,"price":32.5,"tags":["hardware"]},
{"sku":"CBL-USBC","name":"Coiled USB-C cable","qty":1,"price":24.99,"tags":[]}],
"totals":{"subtotal":238.99,"shipping":0,"tax":54.97,"grand":293.96,"currency":"EUR"},
"notes":null,
"tracking":{"carrier":"CTT","code":"RR123456785PT","history":[{"at":"2026-03-14T16:02:00Z","event":"picked_up"},{"at":"2026-03-15T07:45:00Z","event":"in_transit"}]}}`;

const usersRaw = `[
{"id":1,"name":"Mina Hartono","email":"mina@example.com","role":"admin","active":true,"profile":{"team":"Platform","location":"Jakarta"},"logins":412},
{"id":2,"name":"Tomás Rivera","email":"tomas@example.com","role":"editor","active":true,"profile":{"team":"Docs","location":"Bogotá"},"logins":87},
{"id":3,"name":"Yuki Tanaka","email":"yuki@example.com","role":"viewer","active":false,"profile":{"team":"Design","location":"Osaka"},"logins":5},
{"id":4,"name":"Leila Haddad","email":"leila@example.com","role":"editor","active":true,"profile":{"team":"Platform","location":"Tunis"},"logins":230},
{"id":5,"name":"Jonas Berg","email":"jonas@example.com","role":"viewer","active":true,"profile":{"team":"Support","location":"Oslo"},"logins":64}]`;

const geoRaw = `{"type":"FeatureCollection","features":[
{"type":"Feature","properties":{"name":"Lighthouse","kind":"landmark","height_m":31},"geometry":{"type":"Point","coordinates":[-9.2156,38.6916]}},
{"type":"Feature","properties":{"name":"Ferry route","kind":"route"},"geometry":{"type":"LineString","coordinates":[[-9.1466,38.7059],[-9.1512,38.6883],[-9.1561,38.6789]]}},
{"type":"Feature","properties":{"name":"Old town","kind":"area"},"geometry":{"type":"Polygon","coordinates":[[[-9.1352,38.7108],[-9.1277,38.7111],[-9.1269,38.7153],[-9.1341,38.7159],[-9.1352,38.7108]]]}}]}`;

const broken = `{
  // settings exported from the dashboard
  name: 'checkout-service',
  "version": "2.4.1",
  "replicas": 3,
  "features": ['retries', 'tracing', ],
  "limits": { "cpu": "500m", "memory": "512Mi", },
  "debug": False,
  "owner": None
}`;

/** Documents that the home page can hand over. They are not in the list of samples. */
export const LARGE = "large";
export const WRECK = "ferry-broken";

export const samples: Sample[] = [
  { id: "ferry", label: "Ferry company", description: "Islands, boats, tides and lost property", text: ferry },
  { id: "order", label: "Order", description: "A nested e-commerce order", text: () => format(scan(orderRaw), "2") },
  { id: "users", label: "User list", description: "An array of objects, good for CSV", text: () => format(scan(usersRaw), "2") },
  { id: "geojson", label: "GeoJSON", description: "Points, lines and polygons", text: () => format(scan(geoRaw), "2") },
  { id: "minified", label: "Minified", description: "The order on a single line", text: () => format(scan(orderRaw), "min") },
  { id: "log", label: "JSON Lines", description: "A radio log, one object per line", text: radioLog },
  { id: "broken", label: "Broken JSON", description: "Comments, single quotes, trailing commas", text: () => broken },
];

/** Ending of the file a sample would be. */
export const sampleName = (id: string) => (id === "log" ? "radio-log.jsonl" : `${id}.json`);

/** Two states of the same order, a few days apart. The names are in another order on purpose. */
export const orderBefore = () => format(scan(orderRaw), "2");
export const orderAfter = () =>
  format(
    scan(`{
"totals":{"currency":"EUR","grand":318.95,"tax":59.65,"shipping":0,"subtotal":259.3},
"id":"ord_8f3a21","status":"delivered","placedAt":"2026-03-14T09:26:53Z","deliveredAt":"2026-03-17T11:20:00Z",
"customer":{"id":48211,"name":"Ada Okafor","email":"ada@example.com","vip":true,"address":{"line1":"14 Harbour Street","city":"Lisbon","postcode":"1100-148","country":"PT","geo":{"lat":38.7139,"lng":-9.1334}}},
"items":[
{"sku":"KB-75-ALU","name":"75% aluminium keyboard","qty":1,"price":149,"tags":["hardware","desk"]},
{"sku":"SW-LIN-90","name":"Linear switches (90 pack)","qty":3,"price":32.5,"tags":["hardware"]},
{"sku":"CBL-USBC","name":"Coiled USB-C cable","qty":1,"price":24.99,"tags":[]},
{"sku":"KC-PBT-01","name":"PBT keycap set","qty":1,"price":44.9,"tags":["hardware"]}],
"tracking":{"carrier":"CTT","code":"RR123456785PT","history":[{"at":"2026-03-14T16:02:00Z","event":"picked_up"},{"at":"2026-03-15T07:45:00Z","event":"in_transit"},{"at":"2026-03-17T11:20:00Z","event":"delivered"}]}}`),
    "2",
  );

export const yamlSample = `# Deployment settings
service: checkout
version: 2.4.1
replicas: 3
features:
  - retries
  - tracing
limits:
  cpu: 500m
  memory: 512Mi
env:
  - name: REGION
    value: eu-west-1
  - name: LOG_LEVEL
    value: info
`;

export const csvSample = `id,name,email,role,active,profile.team,profile.location,logins
1,Mina Hartono,mina@example.com,admin,true,Platform,Jakarta,412
2,Tomás Rivera,tomas@example.com,editor,true,Docs,Bogotá,87
3,Yuki Tanaka,yuki@example.com,viewer,false,Design,Osaka,5
`;

// ---- a document of any length ----

/** Deterministic pseudo-random numbers, so that the made-up log is the same every time. */
function numbersFrom(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let mixed = Math.imul(a ^ (a >>> 15), 1 | a);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Ada", "Mina", "Tomás", "Yuki", "Leila", "Jonas", "Priya", "Chen", "Amara", "Luca", "Sofia", "Omar", "Ines", "Noah", "Zofia", "Kofi"];
const LAST = ["Okafor", "Hartono", "Rivera", "Tanaka", "Haddad", "Berg", "Nair", "Wei", "Diallo", "Bianchi", "Costa", "Farouk", "Moreau", "Larsen", "Nowak", "Mensah"];
const CITY = ["Lisbon", "Jakarta", "Bogotá", "Osaka", "Tunis", "Oslo", "Pune", "Chengdu", "Dakar", "Turin", "Porto", "Cairo", "Lyon", "Aarhus", "Gdańsk", "Accra"];
const EVENT = ["page_view", "add_to_cart", "checkout", "refund", "login", "search", "share", "signup"];
const TAG = ["mobile", "desktop", "beta", "returning", "organic", "paid", "eu", "apac", "latam", "newsletter"];

/** A made-up event log of about so many megabytes, formatted with two spaces. */
export function eventLog(megabytes: number): string {
  const next = numbersFrom(20260314);
  const pick = (list: string[]) => list[Math.floor(next() * list.length)];
  const target = megabytes * 1_000_000;
  const parts: string[] = [];
  let size = 0;
  let id = 100000;
  while (size < target) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const record = {
      id: id++,
      event: pick(EVENT),
      at: new Date(1767225600000 + Math.floor(next() * 31536000000)).toISOString(),
      user: { id: Math.floor(next() * 90000) + 1000, name: `${first} ${last}`, email: `${first}.${last}@example.com`.toLowerCase(), city: pick(CITY) },
      session: { duration_s: Math.floor(next() * 3600), pages: Math.floor(next() * 40) + 1, bounced: next() < 0.2 },
      amount: next() < 0.4 ? Math.round(next() * 50000) / 100 : null,
      tags: Array.from({ length: Math.floor(next() * 4) }, () => pick(TAG)),
    };
    const text = JSON.stringify(record, null, 2).replace(/\n/g, "\n    ");
    parts.push(text);
    size += text.length + 6;
  }
  return `{\n  "generated": "JSONLens sample event log",\n  "count": ${parts.length},\n  "events": [\n    ${parts.join(",\n    ")}\n  ]\n}`;
}

// ---- in other languages ----

const WORDS = new Set([
  "75% aluminium keyboard", "Linear switches (90 pack)", "Coiled USB-C cable", "PBT keycap set",
  "Platform", "Docs", "Design", "Support", "Lighthouse", "Ferry route", "Old town",
]);

/** A sample in the language of the page. Only a few names are words; everything else is data and stays. */
export function inLanguage(text: string): string {
  if (text === yamlSample) return text.replace("Deployment settings", () => t("Deployment settings"));
  if (text === csvSample) {
    return text.replace(/,(Platform|Docs|Design),/g, (_, team: string) => {
      const word = t(team);
      return /[",\r\n]/.test(word) ? `,"${word.replaceAll('"', '""')}",` : `,${word},`;
    });
  }
  return text
    .replace("settings exported from the dashboard", () => t("settings exported from the dashboard"))
    .replace(/"([^"\\\n]*)"/g, (quoted, words: string) => (WORDS.has(words) ? JSON.stringify(t(words)) : quoted));
}
