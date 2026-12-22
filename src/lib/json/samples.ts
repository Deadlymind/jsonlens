export interface Sample {
  id: string;
  label: string;
  description: string;
  text: string;
}

const order = {
  id: "ord_8f3a21",
  status: "shipped",
  placedAt: "2026-03-14T09:26:53Z",
  customer: {
    id: 48211,
    name: "Ada Okafor",
    email: "ada@example.com",
    vip: true,
    address: { line1: "12 Harbour Street", city: "Lisbon", postcode: "1100-148", country: "PT", geo: { lat: 38.7139, lng: -9.1334 } },
  },
  items: [
    { sku: "KB-75-ALU", name: "75% aluminium keyboard", qty: 1, price: 149.0, tags: ["hardware", "desk"] },
    { sku: "SW-LIN-90", name: "Linear switches (90 pack)", qty: 2, price: 32.5, tags: ["hardware"] },
    { sku: "CBL-USBC", name: "Coiled USB-C cable", qty: 1, price: 24.99, tags: [] },
  ],
  totals: { subtotal: 238.99, shipping: 0, tax: 54.97, grand: 293.96, currency: "EUR" },
  notes: null,
  tracking: { carrier: "CTT", code: "RR123456785PT", history: [{ at: "2026-03-14T16:02:00Z", event: "picked_up" }, { at: "2026-03-15T07:45:00Z", event: "in_transit" }] },
};

const users = [
  { id: 1, name: "Mina Hartono", email: "mina@example.com", role: "admin", active: true, profile: { team: "Platform", location: "Jakarta" }, logins: 412 },
  { id: 2, name: "Tomás Rivera", email: "tomas@example.com", role: "editor", active: true, profile: { team: "Docs", location: "Bogotá" }, logins: 87 },
  { id: 3, name: "Yuki Tanaka", email: "yuki@example.com", role: "viewer", active: false, profile: { team: "Design", location: "Osaka" }, logins: 5 },
  { id: 4, name: "Leila Haddad", email: "leila@example.com", role: "editor", active: true, profile: { team: "Platform", location: "Tunis" }, logins: 230 },
  { id: 5, name: "Jonas Berg", email: "jonas@example.com", role: "viewer", active: true, profile: { team: "Support", location: "Oslo" }, logins: 64 },
];

const geo = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "Lighthouse", kind: "landmark", height_m: 31 }, geometry: { type: "Point", coordinates: [-9.2156, 38.6916] } },
    { type: "Feature", properties: { name: "Ferry route", kind: "route" }, geometry: { type: "LineString", coordinates: [[-9.1466, 38.7059], [-9.1512, 38.6883], [-9.1561, 38.6789]] } },
    {
      type: "Feature",
      properties: { name: "Old town", kind: "area" },
      geometry: { type: "Polygon", coordinates: [[[-9.1352, 38.7108], [-9.1277, 38.7111], [-9.1269, 38.7153], [-9.1341, 38.7159], [-9.1352, 38.7108]]] },
    },
  ],
};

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

export const samples: Sample[] = [
  { id: "order", label: "Order", description: "A nested e-commerce order", text: JSON.stringify(order, null, 2) },
  { id: "users", label: "User list", description: "An array of objects, good for CSV", text: JSON.stringify(users, null, 2) },
  { id: "geojson", label: "GeoJSON", description: "Points, lines and polygons", text: JSON.stringify(geo, null, 2) },
  { id: "minified", label: "Minified", description: "The order on a single line", text: JSON.stringify(order) },
  { id: "broken", label: "Broken JSON", description: "Comments, single quotes, trailing commas", text: broken },
];

export const diffSample = {
  left: JSON.stringify(order, null, 2),
  right: JSON.stringify(
    {
      totals: { currency: "EUR", grand: 318.95, tax: 59.65, shipping: 0, subtotal: 259.3 },
      id: "ord_8f3a21",
      status: "delivered",
      placedAt: "2026-03-14T09:26:53Z",
      deliveredAt: "2026-03-17T11:20:00Z",
      customer: { ...order.customer, vip: true, address: { ...order.customer.address, line1: "14 Harbour Street" } },
      items: [order.items[0], { ...order.items[1], qty: 3 }, order.items[2], { sku: "KC-PBT-01", name: "PBT keycap set", qty: 1, price: 44.9, tags: ["hardware"] }],
      tracking: { ...order.tracking, history: [...order.tracking.history, { at: "2026-03-17T11:20:00Z", event: "delivered" }] },
    },
    null,
    2,
  ),
};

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

/** Deterministic pseudo-random numbers so the generated sample is the same every time. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Ada", "Mina", "Tomás", "Yuki", "Leila", "Jonas", "Priya", "Chen", "Amara", "Luca", "Sofia", "Omar", "Ines", "Noah", "Zofia", "Kofi"];
const LAST = ["Okafor", "Hartono", "Rivera", "Tanaka", "Haddad", "Berg", "Nair", "Wei", "Diallo", "Bianchi", "Costa", "Farouk", "Moreau", "Larsen", "Nowak", "Mensah"];
const CITY = ["Lisbon", "Jakarta", "Bogotá", "Osaka", "Tunis", "Oslo", "Pune", "Chengdu", "Dakar", "Turin", "Porto", "Cairo", "Lyon", "Aarhus", "Gdańsk", "Accra"];
const EVENT = ["page_view", "add_to_cart", "checkout", "refund", "login", "search", "share", "signup"];
const TAG = ["mobile", "desktop", "beta", "returning", "organic", "paid", "eu", "apac", "latam", "newsletter"];

/** Generate a synthetic event log of roughly `megabytes` MB, formatted with two spaces. */
export function largeSample(megabytes: number): string {
  const rand = mulberry32(20260314);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const target = megabytes * 1024 * 1024;
  const parts: string[] = [];
  let size = 0;
  let id = 100000;
  while (size < target) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const record = {
      id: id++,
      event: pick(EVENT),
      at: new Date(1767225600000 + Math.floor(rand() * 31536000000)).toISOString(),
      user: { id: Math.floor(rand() * 90000) + 1000, name: `${first} ${last}`, email: `${first}.${last}@example.com`.toLowerCase(), city: pick(CITY) },
      session: { duration_s: Math.floor(rand() * 3600), pages: Math.floor(rand() * 40) + 1, bounced: rand() < 0.2 },
      amount: rand() < 0.4 ? Math.round(rand() * 50000) / 100 : null,
      tags: Array.from({ length: Math.floor(rand() * 4) }, () => pick(TAG)),
    };
    const text = JSON.stringify(record, null, 2).replace(/\n/g, "\n    ");
    parts.push(text);
    size += text.length + 6;
  }
  return `{\n  "generated": "JSONLens sample event log",\n  "count": ${parts.length},\n  "events": [\n    ${parts.join(",\n    ")}\n  ]\n}`;
}
