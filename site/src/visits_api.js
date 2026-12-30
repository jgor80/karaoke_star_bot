// Anonymous visit counts: how many phones opened a bar's page each night, and which sections they opened.
// POST /<slug>/api/visit {dev, tab, app} -> {ok}. The singer page sends one the first time each section is
// opened per page load (index.html, track()).
//
// Privacy: the phone's random ID is never stored. Each row keeps a scrambled code of it that changes every
// night (SHA-256 of salt + bar + night + ID), so a phone can't be followed across nights or matched to its
// reactions, and nothing here names anyone. The scrambled network code (only there to cap fake visits) is
// blanked after RETAIN_DAYS (privacy_api.js); the counts stay.
import { okOrigin } from "./origins.js";
import { networkHash } from "./net.js";

// The sections a page may report: the five tabs and the views inside them.
export const VISIT_TABS = new Set(["tonight", "songs", "play", "awards", "singers",
  "sg-find", "sg-mine", "pl-bingo", "pl-draft", "pl-dares", "pl-duets", "aw-night", "aw-season", "rec-fame", "rec-badges", "line", "tips", "camera"]);
const PHONES_PER_NET_DAY = 150; // a whole bar can share one Wi-Fi network

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS visits (
    venue text not null, night text not null, vid text not null, tab text not null,
    app integer not null default 0, hits integer not null default 1, net text,
    first_at integer not null, last_at integer not null,
    PRIMARY KEY (venue, night, vid, tab)) WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS visits_net ON visits (net, night)",
];
let ready = null;
function ensure(env) {
  if (!ready) ready = env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { ready = null; throw e; });
  return ready;
}
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// The karaoke night a moment belongs to: the bar's local date, with the day turning over at 6am (same as plays.night).
export function nightOf(ts, venue) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: venue.tz || "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date((ts - 6 * 3600) * 1000));
  return p.slice(0, 10);
}

async function visitorId(env, venue, night, dev) {
  const d = new TextEncoder().encode(((env && env.IP_SALT) || "oke-night") + "|visit|" + venue.slug + "|" + night + "|" + dev);
  const h = await crypto.subtle.digest("SHA-256", d);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 20);
}

export async function handleVisit(req, env, venue, url) {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!okOrigin(req, url)) return json({ error: "Wrong site" }, 403);
  let b;
  try { b = JSON.parse((await req.text()).slice(0, 500)); } catch (e) { return json({ error: "Bad JSON" }, 400); }
  const dev = String(b.dev || ""), tab = String(b.tab || "");
  if (!/^[a-f0-9]{32}$/.test(dev) || !VISIT_TABS.has(tab)) return json({ error: "Bad visit" }, 400);
  await ensure(env);
  const now = Math.floor(Date.now() / 1000), night = nightOf(now, venue);
  const [vid, net] = await Promise.all([visitorId(env, venue, night, dev), networkHash(env, req, "visit", night)]);
  // A new phone only counts while its network is under the nightly cap, so a script can't invent a crowd.
  await env.DB.prepare(`INSERT INTO visits (venue, night, vid, tab, app, net, first_at, last_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7
      WHERE ?6 IS NULL OR EXISTS (SELECT 1 FROM visits WHERE venue = ?1 AND night = ?2 AND vid = ?3)
         OR (SELECT count(DISTINCT vid) FROM visits WHERE net = ?6 AND night = ?2) < ?8
      ON CONFLICT (venue, night, vid, tab) DO UPDATE SET hits = hits + 1, last_at = excluded.last_at`)
    .bind(venue.slug, night, vid, tab, b.app ? 1 : 0, net, now, PHONES_PER_NET_DAY).run();
  return json({ ok: true });
}

// For /api/host: phones on the page for the last few nights, and how many opened each section on the latest one.
export async function hostVisits(env, venue) {
  try {
    await ensure(env);
    const { results: nights } = await env.DB.prepare(
      "SELECT night, count(DISTINCT vid) phones, count(DISTINCT CASE WHEN app = 1 THEN vid END) app_phones FROM visits WHERE venue = ? GROUP BY night ORDER BY night DESC LIMIT 8").bind(venue.slug).all();
    let tabs = [];
    if (nights.length) {
      ({ results: tabs } = await env.DB.prepare(
        "SELECT tab, count(DISTINCT vid) phones, sum(hits) opens FROM visits WHERE venue = ? AND night = ? GROUP BY tab ORDER BY phones DESC, opens DESC").bind(venue.slug, nights[0].night).all());
    }
    return { visits: { tonight: nightOf(Math.floor(Date.now() / 1000), venue), nights, tabs } };
  } catch (e) {
    return { visits: { tonight: null, nights: [], tabs: [] } };
  }
}
