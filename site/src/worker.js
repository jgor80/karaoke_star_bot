// okenight.com: the intro page (/), the venue list (/api/venues), and for each venue in venues.js its phone
// page (/<slug>/), TV screen (/<slug>/tv), host page (/<slug>/host) and API (/<slug>/api/...): read-only stats
// JSON, song catalog search (catalog_api.js) and live emoji reactions.
// Old single-bar links (/tv, /host, /sunday.ics) redirect to the first venue, and /api/... without a venue
// still means the first venue, so pages already open on phones keep working.
// All SQL is fixed statements with bound values: visitors can't send queries. The only thing they can
// write is a reaction to the song on the mic, which is rate limited (see reactions_api.js), and crowd
// draft picks and seconds, also rate limited (see drafts_api.js).
// The host's phone can also send crowd noise levels for the applause meter (crowd_api.js, host key only).
// The host (with the host key) can also hide secret songs (see secrets_api.js and /host).
// Wireless buttons around the bar can send reactions too, each with its own secret link made on /host (buttons_api.js).
// Singers can add a photo for their name from the phone that added it, and the host can remove it (avatars_api.js).
// They can also get AI "rock-star looks" of that photo in a music era's style; the host OKs them for the TV (styled_api.js).
import { watchLine } from "./line_api.js";
import PAGE from "./index.html";
import HOME from "./home.html";
import { appPreflight, withAppCors } from "./origins.js"; // the phone app calls the API from its own origin
import { VENUES, DEFAULT_VENUE, venueBySlug, publicVenue, ensureVenueColumns, withNightsOff } from "./venues.js";
import { handleLead } from "./leads_api.js";
import { handleVisit } from "./visits_api.js";
import BINGO from "./bingo.js"; // imported as text, see [[rules]] in wrangler.toml
import FUN from "./fun.js";
import { scheduleStatus, localStampToUnix } from "./schedule.js";
import { withCacheControl } from "./net.js";
import AWARDS from "./awards.js";
import TV from "./tv.html";
import { handleReact, handleCounts, reactionTotals } from "./reactions_api.js";
import { handleHost, checkSecrets, publicSecrets } from "./secrets_api.js";
import HOST from "./host.html";
import SONGS from "./songs.js";
import { handleCatalog } from "./catalog_api.js";
import { handleArt, handleListen, warmArt } from "./art_api.js";
import ART from "./art.js";
import { maybeImportCatalog } from "./catalog_import.js";
import { updateDetails } from "./details_import.js";
import { updateVoices } from "./voice_import.js";
import { handleRequest } from "./requests_api.js";
import { handleFastPass, fastPassBoard } from "./fastpass_api.js";
import { handleCrowd, scoreCrowd, publicCrowd } from "./crowd_api.js";
import { erasedSingers, relabel, relabelRows, sweepErased, dailyCleanup } from "./privacy_api.js";
import PRIVACY from "./privacy.html";
import TERMS from "./terms.html";
import { handleDraft, draftBoard } from "./drafts_api.js";
import DRAFTS from "./drafts.js";
import { reminderLinks, sundayIcs, sendCrowdReminder } from "./reminders.js";
import { checkSyncAlerts } from "./health_api.js";
import { handleReport, sendReports } from "./report_api.js";
import REPORT from "./report.html";
import { SAMPLE_REPORT } from "./sample_report.js";
import { handleDuet, duetBoard } from "./duets_api.js";
import DUETS from "./duets.js";
import PICKER from "./picker.js";
import CAM from "./cam.js"; // "Film them" camera, runs only on the phone
import { DEMO_VENUE, handleDemoApi } from "./demo.js"; // okenight.com/demo/: an always-on sample night
import { handleLeague } from "./league_api.js";
import LEAGUE from "./league.html";
import { handleAvatar, avatarMap } from "./avatars_api.js";
import { handleStyled, styledMap } from "./styled_api.js";
import { handleButton } from "./buttons_api.js";
import { handlePush, pushLive } from "./push_api.js";
// Installable web app (pwa/): manifest, service worker, offline screen and icons. Text/Data per [[rules]].
import MANIFEST from "./pwa/manifest.webmanifest";
import SW from "./pwa/sw.js";
import OFFLINE from "./pwa/offline.html";
import ICON_192 from "./pwa/icon-192.png";
import ICON_512 from "./pwa/icon-512.png";
import ICON_MASK from "./pwa/icon-maskable-512.png";
import ICON_APPLE from "./pwa/apple-touch-icon.png";
import ICON_FAV from "./pwa/favicon-48.png";
import ICON_MARK from "./pwa/mark-96.png";
const ICONS = { "/icons/icon-192.png": ICON_192, "/icons/icon-512.png": ICON_512, "/icons/icon-maskable-512.png": ICON_MASK, "/apple-touch-icon.png": ICON_APPLE, "/icons/apple-touch-icon.png": ICON_APPLE,
  "/favicon.ico": ICON_FAV, "/favicon.png": ICON_FAV, "/icons/favicon-48.png": ICON_FAV, "/icons/mark-96.png": ICON_MARK };

const PLAYS_SQL =
  "SELECT uuid, night, played_at, singer, song_id, artist, title, release_year, length_s FROM plays WHERE venue = ?1 ORDER BY played_at";
// ?since=YYYY-MM-DD: only plays from that night on. Phones load the whole history once and then poll this,
// so a 10 s refresh during the night sends tonight's songs instead of every song ever sung.
const PLAYS_SINCE_SQL =
  "SELECT uuid, night, played_at, singer, song_id, artist, title, release_year, length_s FROM plays WHERE venue = ?1 AND night >= ?2 ORDER BY played_at";
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/;
const SYNC_SQL = "SELECT max(ran_at) AS last FROM sync_runs WHERE venue = ?1";
// The karaoke app's song queue, one row per venue replaced by that bar's laptop sync each time it changes
// (sync/karaoke_sync.py). items is a JSON list of {id: song id, singer, len: seconds or null}, the song on the
// mic first once it starts. The first venue's row is id 1 (written before venues existed).
const QUEUE_TABLE =
  "CREATE TABLE IF NOT EXISTS live_queue (id integer primary key, updated_at integer not null, items text not null)";
const QUEUE_SQL = "SELECT updated_at, items FROM live_queue WHERE venue = ?1 ORDER BY updated_at DESC LIMIT 1";
let queueReady = null; // one CREATE ... IF NOT EXISTS per Worker instance, so no manual migration is needed
async function liveQueue(env, venue) {
  try {
    if (!queueReady) queueReady = env.DB.prepare(QUEUE_TABLE).run().then(() => ensureVenueColumns(env, ["live_queue"])).catch((e) => { queueReady = null; throw e; });
    await queueReady;
    const row = await env.DB.prepare(QUEUE_SQL).bind(venue.slug).first();
    if (!row) return { queue: null };
    const items = JSON.parse(row.items);
    const erased = await erasedSingers(env, venue); // singers who asked to be taken off the site
    const list = (Array.isArray(items) ? items : []).map((x) => (x && x.singer && erased.length ? { ...x, singer: relabel(erased, x.singer) } : x));
    return { queue: { updated_at: row.updated_at, items: list } };
  } catch (e) {
    return { queue: null }; // the stats still load if the queue can't be read
  }
}

// Tables the laptop sync writes, made before venues existed: give them the venue column (default = first venue).
// plays (song_id): album covers look songs up by id when they aren't in the catalog (art_api.js findSong).
let songIdIndex = null;
const ensureCore = (env) => Promise.all([ensureVenueColumns(env, ["plays", "sync_runs"]),
  songIdIndex || (songIdIndex = env.DB.prepare("CREATE INDEX IF NOT EXISTS plays_song_id ON plays (song_id)").run().catch(() => { songIdIndex = null; }))]);

const html = (body, cache = "public, max-age=60", extra = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache, ...extra } });
const js = (body) => new Response(body, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=300" } });
const STATIC_JS = { "/bingo.js": BINGO, "/fun.js": FUN, "/songs.js": SONGS, "/drafts.js": DRAFTS, "/art.js": ART, "/awards.js": AWARDS, "/duets.js": DUETS, "/picker.js": PICKER, "/cam.js": CAM };

// Each venue page gets its venue as a global, so the page can say where it is before /api/plays loads.
const withVenue = (page, venue) =>
  page.replace("<head>", "<head>\n<script>window.OKE_VENUE = " + JSON.stringify(publicVenue(venue)).replace(/</g, "\\u003c") + ";</script>");

// The venue list for the intro page's picker and the app, with whether each one is on tonight.
function venueList(env) {
  const now = Math.floor(Date.now() / 1000);
  return Promise.all(VENUES.map(async (v0) => { const v = await withNightsOff(env, v0), s = scheduleStatus(now, v); return { ...publicVenue(v), status: s.status, next_start: s.next_start, next_label: s.next_label }; }));
}

// /<slug>/api/<name> and the old /api/<name> (= first venue).
async function handleApi(name, req, env, ctx, venue, url) {
  if (venue.demo) return handleDemoApi(name, req, url, () => handleApi(name, req, env, ctx, DEFAULT_VENUE, url));
  if (name === "react") {
    if (req.method !== "POST") return new Response("POST only", { status: 405 });
    await ensureCore(env);
    return handleReact(req, env, venue);
  }
  if (name === "button") { await ensureCore(env); return handleButton(req, env, venue); } // wireless bar buttons, see buttons_api.js
  if (name === "draft") {
    if (req.method !== "POST") return new Response("POST only", { status: 405 });
    await ensureCore(env);
    return handleDraft(req, env, venue);
  }
  if (name === "duet") { await ensureCore(env); return handleDuet(req, env, venue); } // duet finder, see duets_api.js
  if (name === "host") { await ensureCore(env); return handleHost(req, env, venue); }
  if (name === "crowd") { await ensureCore(env); return handleCrowd(req, env, venue); } // the /host phone's crowd meter (host key only)
  if (name === "visit") return handleVisit(req, env, venue, url); // anonymous "which sections get opened" counts, see visits_api.js
  if (name === "push") return handlePush(req, env, venue); // the phone app's push notifications, see push_api.js
  if (name === "request") return handleRequest(req, env, ctx, venue); // song requests for the host, see requests_api.js
  if (name === "fastpass") { await ensureCore(env); return handleFastPass(req, env, ctx, venue); } // tip-to-skip, host confirms, see fastpass_api.js
  if (name === "avatar") { await ensureCore(env); return handleAvatar(req, env, ctx, venue, url); } // singer photos, see avatars_api.js
  if (name === "styled") { await ensureCore(env); return handleStyled(req, env, ctx, venue, url); } // AI rock-star looks of a singer photo, see styled_api.js
  if (name === "art" && req.method === "POST") return handleArt(req, env, ctx); // a phone reports a cover it found (art.js)
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Read only", { status: 405 });
  if (name === "reactions") return handleCounts(req, env, ctx);
  if (name === "catalog") return handleCatalog(req, env, ctx, venue); // the venue picks its songbook (songbook_api.js)
  if (name === "art") return handleArt(req, env, ctx); // album covers, see art_api.js
  if (name === "listen") return handleListen(req, env); // tap a cover: the song at its source
  if (name === "report") { await ensureCore(env); return handleReport(req, env, venue, url, ctx); } // the bar owner's numbers, see report_api.js
  if (name === "plays") {
    // Cached briefly at the edge so a full bar refreshing costs a few D1 reads a minute.
    // During the scheduled session the cache is shorter so new songs show up fast.
    const now = Math.floor(Date.now() / 1000);
    const schedule = { ...scheduleStatus(now, venue), reminder: reminderLinks(now, venue) };
    // The whole history (no ?since) is loaded once per phone, then phones poll ?since=tonight, so it can be
    // cached longer: 60 s during the night instead of 5 s means far fewer full-history reads.
    const since = url.searchParams.get("since");
    const delta = since && NIGHT_RE.test(since) ? since : null;
    const maxAge = (schedule.status === "off" ? 15 : 5) * (delta ? 1 : 12);
    const cache = caches.default;
    const key = new Request(url.origin + "/" + venue.slug + "/api/plays" + (delta ? "?since=" + delta : ""));
    let res = await cache.match(key);
    if (res) res = withCacheControl(res, "public, max-age=" + maxAge);
    if (!res) {
      await ensureCore(env);
      await checkSecrets(env, venue).catch(() => {}); // a new song may have found a secret: mark it before reading
      const playsQ = delta ? env.DB.prepare(PLAYS_SINCE_SQL).bind(venue.slug, delta) : env.DB.prepare(PLAYS_SQL).bind(venue.slug);
      const [[plays, sync], reax, secrets, queue, drafts, crowd, duets, avatars, styled, erased, fast] = await Promise.all([
        env.DB.batch([playsQ, env.DB.prepare(SYNC_SQL).bind(venue.slug)]),
        reactionTotals(env, venue, delta), publicSecrets(env, venue), liveQueue(env, venue), draftBoard(env, venue), publicCrowd(env, venue), duetBoard(env, venue), avatarMap(env, venue), styledMap(env, venue),
        erasedSingers(env, venue).catch(() => []), fastPassBoard(env, venue)]);
      plays.results = relabelRows(erased, plays.results); // a removed singer's name never goes out, even before the sweep
      res = new Response(
        JSON.stringify({ venue: publicVenue(venue), ...(delta ? { since: delta } : {}), plays: plays.results, last_sync: sync.results[0]?.last || null, last_sync_ts: localStampToUnix(sync.results[0]?.last, venue), served_at: now, schedule, ...reax, ...secrets, ...queue, ...drafts, ...crowd, ...duets, ...avatars, ...styled, ...fast }),
        { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + maxAge } }
      );
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  }
  return new Response("Not found", { status: 404 });
}

// Pages and files under /<slug>/.
function handleVenue(rest, req, env, ctx, venue, url) {
  if (rest === "" || rest === "index.html") return html(withVenue(PAGE, venue));
  if (rest === "tv" || rest === "tv/") return html(withVenue(TV, venue));
  if (rest === "report" || rest === "report/") return html(withVenue(REPORT, venue), "public, max-age=300", { "x-robots-tag": "noindex" });
  if (venue.demo && /^(host|report)\/?$/.test(rest)) return Response.redirect(url.origin + "/demo/", 302); // nothing to run or report
  if (rest === "host" || rest === "host/") return html(withVenue(HOST, venue), "no-store", { "x-robots-tag": "noindex" });
  if (rest === "sunday.ics" || rest === "calendar.ics") {
    return new Response(sundayIcs(Math.floor(Date.now() / 1000), venue), {
      headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="oke-night-' + venue.slug + '.ics"', "cache-control": "public, max-age=3600" },
    });
  }
  if (rest.startsWith("api/")) return handleApi(rest.slice(4), req, env, ctx, venue, url);
  if (STATIC_JS["/" + rest]) return js(STATIC_JS["/" + rest]); // a script asked for relative to the venue page
  return new Response("Not found", { status: 404 });
}

const LEGACY = { "/tv": "tv", "/tv/": "tv", "/host": "host", "/host/": "host", "/index.html": "" };

// Every request: the app's CORS preflight and headers wrap the normal routes (origins.js).
async function route(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (path === "/") return html(billingLinks(HOME, env).replace("/*VENUES*/[]", JSON.stringify(await venueList(env)).replace(/</g, "\\u003c")), "public, max-age=300");
    if (path === "/api/venues") {
      return new Response(JSON.stringify({ venues: await venueList(env) }), {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" },
      });
    }
    if (path === "/manifest.webmanifest") return new Response(MANIFEST, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
    // The service worker itself: revalidated every load so a new version reaches phones quickly.
    if (path === "/sw.js") return new Response(SW, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "service-worker-allowed": "/" } });
    if (path === "/offline.html") return html(OFFLINE, "public, max-age=3600");
    if (ICONS[path]) return new Response(ICONS[path], { headers: { "content-type": "image/png", "cache-control": "public, max-age=604800" } });
    if (path === "/privacy" || path === "/privacy/") return html(PRIVACY, "public, max-age=3600");
    if (path === "/sample-report" || path === "/sample-report/") // the home page's sample: real numbers, no bar name or dates (sample_report.js)
      return html(REPORT.replace("<script>", "<script>window.OKE_SAMPLE = " + JSON.stringify(SAMPLE_REPORT) + ";</script>\n<script>"), "public, max-age=3600", { "x-robots-tag": "noindex" });
    if (path === "/terms" || path === "/terms/") return html(TERMS, "public, max-age=3600");
    if (path === "/league" || path === "/league/") return html(LEAGUE, "public, max-age=300");
    if (path === "/api/league") return handleLeague(req, env, ctx, url); // monthly table across every bar, see league_api.js
    if (path === "/api/lead") return handleLead(req, env, ctx); // "bring Oke Night to your bar" form on the intro page
    if (path.startsWith("/api/")) return handleApi(path.slice(5), req, env, ctx, await withNightsOff(env, DEFAULT_VENUE), url); // old links = first venue
    if (STATIC_JS[path]) return js(STATIC_JS[path]);
    // Calendar apps that subscribed to the old link poll it; serve it instead of redirecting.
    if (path === "/sunday.ics") return handleVenue("sunday.ics", req, env, ctx, DEFAULT_VENUE, url);
    if (path in LEGACY) return Response.redirect(url.origin + "/" + DEFAULT_VENUE.slug + "/" + LEGACY[path] + url.search + url.hash, 301);

    const m = /^\/([a-z0-9-]+)(\/(.*))?$/.exec(path);
    const venue = m && (venueBySlug(m[1]) || (m[1] === DEMO_VENUE.slug ? DEMO_VENUE : null));
    if (venue) {
      if (m[2] === undefined) return Response.redirect(url.origin + "/" + venue.slug + "/" + url.search, 301); // /wbl -> /wbl/
      return handleVenue(m[3], req, env, ctx, venue.demo ? venue : await withNightsOff(env, venue), url);
    }
    return new Response("Not found", { status: 404 });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    return appPreflight(req, url) || withAppCors(req, url, await route(req, env, ctx));
  },
  // Every minute, for every venue: catch secret songs even when no phone or TV is open, so the host still
  // gets the push; score the applause after songs that just ended; and send the "karaoke tonight" heads-up.
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      await ensureCore(env);
      const daily = await dailyCleanup(env, event.scheduledTime).catch(() => false); // drop old rate-limit IDs (privacy_api.js)
      for (const v0 of VENUES) {
        const v = await withNightsOff(env, v0); // nights the host turned off: no reminder, laptop alert or report
        await checkSecrets(env, v).catch(() => {});
        await scoreCrowd(env, v).catch(() => {}); // crowd meter
        await sendCrowdReminder(env, undefined, v).catch(() => {}); // heads-up to the venue's ntfy topic
        await sweepErased(env, v, daily).catch(() => {}); // new songs by singers who asked to be removed (all nights once a day)
        await checkSyncAlerts(env, v).catch(() => {}); // host alert if the laptop or karaoke app isn't ready (health_api.js)
        await watchLine(env, v).catch(() => {}); // host alert when the line runs past tonight's end, and last call (line_api.js)
        await sendReports(env, v).catch(() => {}); // the morning-after numbers for the host and bar owner (report_api.js)
        await pushLive(env, v).catch(() => {}); // "karaoke is live" to the app's phones at the first song (push_api.js)
      }
    })().catch(() => {}));
    // Weekly: refresh the Songbook's song list (no-op unless due, see catalog_import.js).
    ctx.waitUntil(maybeImportCatalog(env).catch(() => {}));
    // Songbook voice filters, then years, genres and languages: a few more MusicBrainz / Wikidata lookups
    // each minute (voice_import.js, details_import.js). One after the other, so MusicBrainz gets one request at a time.
    ctx.waitUntil(updateVoices(env).catch(() => {}).then(() => updateDetails(env)).catch(() => {}));
    // Album covers: look a few up ahead of phones, inside Apple's rate budget (see art_api.js).
    ctx.waitUntil(warmArt(env).catch(() => {}));
  },
};

// Fill the bar billing links on the home page from the STRIPE_CHECKOUT_URL / STRIPE_PORTAL_URL vars
// (wrangler.toml). Only Stripe https links are used; anything else leaves the placeholder, so the page hides the box.
function billingLinks(page, env) {
  const safe = (u) => (typeof u === "string" && /^https:\/\/(buy|billing)\.stripe\.com\/[A-Za-z0-9_\/-]+$/.test(u) ? u : null);
  const c = safe(env.STRIPE_CHECKOUT_URL), p = safe(env.STRIPE_PORTAL_URL);
  if (c) page = page.replace("__STRIPE_CHECKOUT_URL__", c);
  if (p) page = page.replace("__STRIPE_PORTAL_URL__", p);
  return page;
}
