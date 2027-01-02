// ── BLACK BRIEF: SHARE PAGE BUILDER ──
// GitHub runs this by itself every time posts.txt changes (see
// .github/workflows/update-site.yml). For each post it writes a tiny page at
//   /p/<code>/index.html
// holding that post's own preview title and description, which then sends the
// visitor on to the post on the main site. Nothing here changes index.html.
//
// It also keeps tools/share-cache.json, which the main site reads to draw its
// cards: each post's wording or headline ("title"), whether an X post carries
// a video or an image ("media"), a video's channel, length and still frame,
// and the subject desk the post is filed under ("desk"; see DESKS below).
// The /cards/<code>.png share pictures are drawn by tools/share-image.js.
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./posts');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'p');
const CACHE_FILE = path.join(__dirname, 'share-cache.json');
const DESK_REPORT = path.join(__dirname, 'desk-report.json');
const SITE = 'https://theblackbrief.com';
const NAME = 'the / black brief';
const TAGLINE = "a newsfeed of things we don't wanna see in a world that isn't supposed to be";
const IMAGE = SITE + '/BB_Share_Image.png';
const MAX_TRIES = 3; // per post, across runs, before giving up on a lookup
const shot = require('./share-image');
const vid = require('./video');
const ai = require('./ai-summary');
const CARDS = path.join(ROOT, 'cards');
// CARD_LOOK: raise it after changing the share picture's design, so every
// picture is redrawn on the next run.
const CARD_LOOK = 3;
const MAX_DRAW = 80; // pictures drawn per run at most; the rest wait for the next run
// VIDEO_LOOK: raise it after changing what a video lookup finds, so every
// video is looked up again on the next run.
const VIDEO_LOOK = 2;
// ARTICLE_LOOK: the same, for what an article's page says about itself (see
// ABOUT AN ARTICLE). At most MAX_ARTICLES are asked per run; the rest wait.
const ARTICLE_LOOK = 1;
const MAX_ARTICLES = 80;
// AI_LOOK: raise it after changing how AI summaries are written (tools/ai-summary.js),
// so every article gets a new one on the next run.
const AI_LOOK = 1;

// ── DESKS ──
// Every post is filed under ONE subject desk, shown in the ticker as
// [ 12 /money ] and on the card, and tappable to filter the feed.
// Filing is redone on every run, so a change below refiles the whole feed
// within a minute or two.
//   0. YOUR WORD WINS: tag a post with a desk name (#world, #politics...) and
//      it goes to that desk. The site shows no stamp for a desk tag. The
//      bb/edit tag Shortcut does this: custom → "world".
//   1. The source account decides (X posts only), UNLESS the wording clearly
//      points to another desk: at least one full word for it, and at least
//      twice the account desk's own score (HormuzLetter posting about a
//      cyberattack goes to /tech, not /world). General news-wire accounts
//      (Polymarket, Kalshi, WatcherGuru...) have no desk: their wording decides.
//      Handles are written lowercase, without the @.
//   2. Otherwise the wording decides. Each word in DESK_WORDS counts 1, each
//      word in DESK_WEAK counts half; the desk with the highest score wins, a
//      tie going to the desk listed first.
//   3. Otherwise the post stays unfiled and shows under no desk.
// Editorials are never filed: they are the curator's own voice.
// tools/desk-report.json shows the counts, the newest posts with their desk,
// and the X accounts that have no desk of their own.
const DESKS = ['politics', 'world', 'money', 'tech', 'anomaly'];
const DESK_ACCOUNTS = {
  politics: ['whitehouse', 'presssec', 'libsoftiktok', 'anncoulter', 'theblaze', 'emeraldrobinson',
    'nataliegwinters', 'moreperfectus', 'swamp__watch', 'amoneyresists', 'owenshroyer1776',
    'theintercept', 'imbreckworsham', 'keithwoodsyt', 'juliecbarrett'],
  world: ['warmonitor3', 'shaykhsulaiman', 'hormuzletter', 'visegrad24', 'bricsinfo', 'warsurv', 'geopolitics_emp',
    'az_intel_', 'persianserene1', 'doctor_rahmeh', 'generalmcnews', 'rt_com', 'bbcworld', 'bedouinreport'],
  money: ['kobeissiletter', 'zerohedge', 'unusual_whales', 'barchart',
    'wallstreetmav', 'charliebilello', 'firstsquawk', 'cryptorover', 'bulltheoryio',
    'greybtc', 'financelancelot', 'geiger_capital', 'stealthqe4', 'mrbankstips', 'hedgeye', 'famexbt',
    'gemini', 'jameslavish', 'nolimitgains'],
  tech: ['xfreeze', 'trungtphan'],
  anomaly: ['cdcgov', 'weathernation', 'myradarwx']
};
const DESK_WORDS = {
  politics: ['white house', 'congress', 'congressional', 'senate', 'senator', 'house speaker', 'speaker johnson',
    'democrat', 'democrats', 'democratic', 'republican', 'republicans', 'gop', 'maga', 'election', 'elections',
    'midterm', 'midterms', 'primary', 'ballot', 'vote', 'voters', 'voting', 'supreme court', 'scotus', 'doj', 'fbi',
    'attorney general', 'governor', 'mayor', 'administration', 'impeach', 'impeachment', 'epstein',
    'immigration', 'immigrant', 'immigrants', 'migrants', 'ice', 'deport', 'deportation', 'deportations',
    'deported', 'border patrol', 'shutdown', 'executive order', 'lawmaker', 'lawmakers', 'politicians',
    'bill', 'legislation', 'press secretary', 'grift', 'corruption', 'indicted', 'indictment', 'judge',
    'federal judge', 'lawsuit', 'sued', 'pardon', 'pardoned', 'cabinet', 'secret service', 'oval office',
    'campaign', 'diwali', 'church', 'christian', 'christians', 'prayer', 'religious liberty', 'second amendment',
    'abortion', 'transgender', 'woke', 'dei', 'censorship', 'free speech', 'protest', 'protesters', 'riot'],
  world: ['war', 'wars', 'warfare', 'conflict', 'military', 'military operation', 'troops', 'soldier', 'soldiers',
    'air force', 'marines', 'pentagon', 'centcom', 'central command', 'missile', 'missiles',
    'ballistic', 'drone', 'drones', 'airstrike', 'airstrikes', 'strike', 'strikes', 'bombs', 'bombing',
    'bomber', 'bombers', 'invasion', 'invade', 'ceasefire', 'nato', 'nuclear', 'idf', 'hamas', 'hezbollah',
    'houthi', 'houthis', 'ansarallah', 'irgc', 'hormuz', 'strait', 'tanker', 'tankers', 'warship', 'warships',
    'aircraft carrier', 'weapons', 'hostage', 'hostages', 'sanctions', 'embassy', 'ambassador', 'diplomat',
    'diplomatic', 'foreign minister', 'prime minister', 'parliament', 'regime', 'coup', 'terror', 'terrorist',
    'terrorism', 'un', 'united nations', 'state department'],
  money: ['market', 'markets', 'stock', 'stocks', 's&p', 'nasdaq', 'dow', 'wall street', 'fed',
    'federal reserve', 'rate cut', 'rate cuts', 'interest rate', 'interest rates', 'inflation', 'cpi',
    'consumer prices', 'jobs report', 'unemployment', 'recession', 'gdp', 'economy', 'economic', 'treasury',
    'yield', 'yields', 'bond', 'bonds', 'oil', 'diesel', 'gasoline', 'gas prices', 'jet fuel', 'refinery', 'gold',
    'silver', 'bitcoin', 'btc', 'crypto', 'ethereum', 'dollar', 'tariff', 'tariffs', 'exports', 'earnings', 'bank',
    'banks', 'debt', 'polymarket', 'kalshi', 'odds', 'chance', 'prediction market', 'billion', 'trillion', 'price',
    'prices', 'housing', 'home prices', 'home sales', 'asset manager', 'rent', 'affordable', 'affordability', 'foreclosure', 'foreclosures',
    'mortgage', 'property tax', 'property taxes', 'taxes', 'medicare', 'social security', 'paycheck', 'wages',
    'wealth', 'wealthy', 'poorer', 'richer', 'capitalism', 'ipo', 'shares', 'layoffs', 'bankrupt', 'bankruptcy',
    'ceo', 'revenue', 'profit', 'profits', 'shoppers', 'retail', 'credit card', 'savings', 'income',
    'salary', 'salaries', 'middle class', 'lower-middle class', 'cost of living', 'groceries', 'a year'],
  tech: ['ai', 'a.i.', 'artificial intelligence', 'openai', 'chatgpt', 'anthropic', 'claude', 'nvidia', 'apple',
    'iphone', 'google', 'meta', 'microsoft', 'amazon', 'tesla', 'spacex', 'starlink', 'xai', 'grok', 'robot',
    'robots', 'robotics', 'humanoid', 'chip', 'chips', 'semiconductor', 'semiconductors', 'data center',
    'data centers', 'hack', 'hacked', 'hacker', 'hackers', 'cyber', 'cyberattack', 'surveillance',
    'facial recognition', 'data breach', 'deepfake', 'cyberattacks', 'cyber attack', 'cyber attacks', 'cybersecurity',
    'cyber security', 'cybercriminals', 'ransomware', 'malware', 'breach', 'outages', 'offline', 'nsa',
    'cyber command', 'quantum', 'algorithm', 'smartphone', 'software', 'app',
    'internet', 'outage', 'rocket', 'launch', 'nasa', 'satellite', 'space', 'moon', 'mars', 'scientists',
    'study finds', 'researchers', 'self-driving', 'tiktok'],
  anomaly: ['ufo', 'ufos', 'uap', 'uaps', 'alien', 'aliens', 'extraterrestrial', 'earthquake', 'earthquakes',
    'quake', 'quakes', 'magnitude', 'volcano', 'eruption', 'tsunami', 'flood', 'floods', 'flooding', 'hurricane',
    'tornado', 'storm', 'blizzard', 'heat wave', 'wildfire', 'wildfires', 'landslide', 'sinkhole', 'outbreak',
    'virus', 'covid', 'covid-19', 'coronavirus', 'pandemic', 'epidemic', 'plague', 'pneumonic', 'pneumonia', 'quarantine', 'quarantines', 'pathogen',
    'measles', 'bird flu', 'h5n1', 'cdc', 'infection', 'infections', 'disease', 'vaccine', 'vaccines', 'cancer',
    'mysterious', 'mystery', 'unexplained', 'unknown', 'missing', 'meteor', 'asteroid', 'solar flare', 'strange',
    'bizarre', 'anomaly', 'fireball', 'sighting', 'disappeared', 'weather modification', 'weather-modification',
    'geoengineering', 'cloud seeding', 'declassified', 'emergency', 'evacuate', 'evacuation', 'blackout',
    'power outage', 'power outages', 'derailment', 'crash', 'explosion', 'shooting', 'dead', 'killed', 'bomb',
    'bomb threat', 'explosives', 'detonate', 'evacuations', 'evacuation order', 'state of emergency',
    'active shooter', 'shot', 'shelter in place', 'gunman', 'boil', 'underwater', 'stockpile', 'flights',
    'grounded', 'faa', 'airport']
};
// half-weight words: names and words that turn up in every kind of story
const DESK_WEAK = {
  politics: ['trump', 'biden', 'harris', 'obama', 'vance', 'rubio', 'newsom', 'leavitt', 'hegseth', 'president',
    'democrats', 'federal', 'government', 'officials', 'police', 'muslim', 'muslims'],
  money: ['powell', 'musk', 'company', 'deal'],
  // places and foreign leaders: a story set abroad leans /world, but a bank,
  // a hack or an outbreak abroad still goes to its own desk
  world: ['army', 'navy', 'foreign', 'global', 'international',
    'iran', 'iranian', 'tehran', 'israel', 'israeli', 'gaza', 'lebanon', 'syria', 'yemen', 'ukraine',
    'ukrainian', 'kyiv', 'kiev', 'russia', 'russian', 'kremlin', 'putin', 'zelensky', 'zelenskyy', 'taiwan',
    'north korea', 'middle east', 'china', 'chinese', 'beijing', 'xi jinping', 'venezuela', 'maduro', 'cuba',
    'mexico', 'mexican', 'canada', 'canadian', 'uk', 'britain', 'british', 'bbc', 'london', 'europe',
    'european', 'eu', 'germany', 'france', 'french', 'india', 'pakistan', 'saudi', 'qatar', 'turkey', 'egypt',
    'africa', 'japan', 'japanese', 'korea', 'netanyahu', 'starmer', 'macron', 'modi', 'erdogan', 'khamenei',
    'kim jong un', 'vatican', 'pope'],
  anomaly: ['breaking']
};

const { parse, bbCode, domain, handleOf } = P;

// ── small helpers ──
function clip(s, n) { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function decode(s) {
  return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&mdash;/g, '—').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function tweetText(html) {
  const m = String(html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!m) return '';
  return decode(m[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s*pic\.twitter\.com\/\S+/g, '').replace(/\s*https?:\/\/t\.co\/\S+/g, '')
    .replace(/\s+/g, ' ').trim();
}

// ── DESK FILING ──
const deskAccount = {};
for (const d of DESKS) for (const h of DESK_ACCOUNTS[d] || []) deskAccount[h.toLowerCase()] = d;
function wordRe(w) { return new RegExp('(?<![a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9])'); }
const deskRes = DESKS.map(d => ({ d, res: (DESK_WORDS[d] || []).map(w => [wordRe(w), 1])
  .concat((DESK_WEAK[d] || []).map(w => [wordRe(w), 0.5])) }));
// the words a post is filed by (and shown by in the report)
function deskText(post, entry) {
  if (post.kind === 'editorial') return '';
  let t = post.label || (entry && entry.title) || '';
  if (post.kind === 'tweet' && !post.label) { const i = t.indexOf(': '); if (t.charAt(0) === '@' && i !== -1) t = t.slice(i + 2); }
  return t;
}
// → { desk: 'money' | '', by: 'you' | 'account' | 'words' | 'over_account' | '' }
function deskOf(post, entry) {
  if (post.kind === 'editorial') return { desk: '', by: '' };
  if (DESKS.indexOf(post.tag) !== -1) return { desk: post.tag, by: 'you' };
  const acct = post.kind === 'tweet' ? deskAccount[handleOf(post.url).slice(1).toLowerCase()] || '' : '';
  const text = String(deskText(post, entry)).toLowerCase();
  const score = {};
  let best = '', top = 0;
  for (const { d, res } of deskRes) {
    let n = 0;
    for (const [re, w] of res) if (re.test(text)) n += w;
    score[d] = n;
    if (n > top) { top = n; best = d; }
  }
  if (acct) {
    // the wording overrules the account only when it clearly points elsewhere
    if (best && best !== acct && top >= 1 && top >= 2 * (score[acct] || 0)) return { desk: best, by: 'over_account' };
    return { desk: acct, by: 'account' };
  }
  return top >= 0.5 ? { desk: best, by: 'words' } : { desk: '', by: '' };
}

// ── lookups (each post is looked up once, then remembered in share-cache.json) ──
const strikes = {}; // if a service fails 4 times in a row, stop asking it this run
async function getJson(host, url) {
  if ((strikes[host] || 0) >= 4) return undefined; // skipped, not attempted
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; blackbrief-share/1.0; +' + SITE + ')' }
    });
    if (r.status === 429) { strikes[host] = 4; return undefined; } // over its limit: stop asking this run
    if (r.status === 404 || r.status === 403) { strikes[host] = 0; return { gone: true }; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    strikes[host] = 0;
    return j;
  } catch (e) {
    strikes[host] = (strikes[host] || 0) + 1;
    return null;
  }
}

// BOT-CHECK PAGES: some sites (The Sun, for one) answer a robot with a
// "Verifying Device" / "Just a moment..." page instead of the article, and its
// title is not the story's. Such a title is never used: the page itself is
// tried instead, then the headline in the address (slugTitle below). A cached title like this is thrown away
// on the next run so the post is looked up again.
// whole title (any " | Cloudflare"-style tail is ignored)
const JUNK_WHOLE = /^(verifying device|verifying|just a moment|one moment,? please|please wait|access denied|attention required!?|are you a robot\??|are you a human\??|robot or human\??|security check|bot verification|human verification|captcha|pardon our interruption|request blocked|request rejected|blocked|forbidden|403 forbidden|403|404|404 not found|not found|page not found|error|ddos-guard|cloudflare|the sun|thesun\.co\.uk|no ?cookies|cookies?|cookie (consent|policy|settings|notice)|privacy (settings|consent|preferences)|consent)$/i;
// start of a title: wording only a bot-check or error page uses
const JUNK_START = /^(verifying (device|you are human|your browser)|just a moment\.\.\.|checking your browser|checking if the site connection|access to this page has been denied|please verify you are (a )?human|verify you are (a )?human|attention required! \| cloudflare|pardon our interruption)/i;
// FILE-NAME TITLES: a lookup sometimes hands back a web address
// or a page's file name ("Mom-killed-horror-murder-suicide-Orange-County-gym.html",
// from a different Daily Mail story) instead of a headline. A real headline
// has spaces, so one long word made of dashes, or ending in .html, is thrown away.
const JUNK_FILE = /^(https?:\/\/\S+|\S+\.(s?html?|php|aspx?|jsp)|\S*[a-z0-9][-_]\S*[-_]\S*[-_]\S*|[^\s?]*\?[^\s=]*=\S*)$/i;
function isJunkTitle(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  const head = s.split(/\s+[|–—-]\s+/)[0].replace(/[.…!\s]+$/, '');
  return !s || JUNK_START.test(s) || JUNK_WHOLE.test(head) || JUNK_WHOLE.test(s.replace(/[.…!\s]+$/, '')) || JUNK_FILE.test(s);
}

// SITE NAME AFTER A HEADLINE: many pages title themselves "Headline | Daily
// Mail Online" or "Headline - CNN Business". A short tail after | or a dash,
// up to 4 words that each start with a capital (a name, not more of the
// headline), is taken off. Mirrored by cleanTitle in assets/site.js.
function cleanTitle(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i++) {
    const m = s.match(/^(.{20,}?)\s+[|–—-]\s+([^|–—:"'“‘]{1,30})$/);
    if (!m) break;
    const words = m[2].trim().split(' ');
    if (words.length > 4 || !words.every(w => /^[A-Z0-9&.]/.test(w))) break;
    s = m[1].trim();
  }
  return s;
}

// HEADLINE FROM THE ADDRESS: the last resort for an article whose
// title no lookup could find. Most news addresses end in the headline
// ("/a-housing-recession-is-taking-hold-hurting-both-buyers-and-sellers/"),
// so that part is turned back into words. Trailing ids, dates and ".html"
// are dropped; a part with fewer than four words is not taken for a headline.
// Mirrored by slugTitle in index.html.
function slugTitle(url) {
  let parts;
  try { parts = new URL(url).pathname.split('/').filter(Boolean).reverse(); } catch (e) { return ''; }
  for (let s of parts) {
    try { s = decodeURIComponent(s); } catch (e) {}
    const w = s.replace(/\.(s?html?|php|aspx?|jsp)$/i, '').split(/[-_+\s]+/).filter(Boolean);
    while (w.length && /^(\d+|(?=\D*\d)[a-z0-9]{5,}|amp|index|story|article)$/i.test(w[w.length - 1])) w.pop();
    while (w.length && /^\d+$/.test(w[0])) w.shift();
    if (w.length < 4 || w.filter(x => /^[a-z']+$/i.test(x)).length < w.length * 0.8) continue;
    const t = w.join(' ').toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  return '';
}

// STILL FRAME for a video picture, as a data address: the large one first,
// then the small one (YouTube has no large still for some older videos).
// Empty when neither comes, and the picture shows the play button alone.
async function stillOf(c) {
  for (const url of [c.still, c.still2]) {
    if (!/^https:\/\//.test(url || '')) continue;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 2000 || buf.length > 3e6) continue; // too small is a placeholder
      return 'data:' + type + ';base64,' + buf.toString('base64');
    } catch (e) { /* try the next one */ }
  }
  return '';
}

// The article page itself, as a browser would ask for it, fetched once per run
// → { ok, html } or null when the site did not answer
const pages = {};
function getPage(url) {
  return pages[url] || (pages[url] = fetchPage(url));
}
async function fetchPage(url) {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' }
    });
    return { ok: r.ok, html: r.ok ? (await r.text()).slice(0, 3000000) : '' };
  } catch (e) { return null; }
}
// one <meta> value, by its name or property ("og:title")
function meta(html, name) {
  for (const tag of html.match(/<meta\s[^>]*>/gi) || []) {
    const at = {};
    for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) at[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
    if ((at.property || at.name || '').toLowerCase() === name && at.content) return plain(at.content);
  }
  return '';
}
function plain(s) { return decode(String(s || '').replace(/&apos;/g, "'")).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }

async function pageTitle(url) {
  const p = await getPage(url);
  if (!p || !p.ok) return '';
  const t = meta(p.html, 'og:title') || plain((p.html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1]);
  return isJunkTitle(t) ? '' : t;
}

// ── ABOUT AN ARTICLE ──
// What the main site's panel shows when an article is tapped:
//   sum  the publisher's own short summary, the line it writes for link
//        previews. Left out when it is missing or says next to nothing.
//   pub  the publisher's name, for the credit under the summary.
//   ai   our own summary, written by Claude (tools/ai-summary.js). Shown in
//        place of sum when there is one.
// The page itself is asked first, then microlink for whatever is missing.
const SUM_MIN = 60, SUM_MAX = 300;
function microlink(url) {
  return mlSeen[url] || (mlSeen[url] = getJson('ml', 'https://api.microlink.io?url=' + encodeURIComponent(url)));
}
const mlSeen = {};

function cleanSummary(s, title) {
  const t = plain(s);
  const same = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (t.length < SUM_MIN || isJunkTitle(t) || same(t) === same(title)) return '';
  // a line about the site itself, not the story ("US News is a recognized leader in...")
  if (/recognized leader|(latest|breaking) news (and|from|on|in)\b|\bfind news\b|news, (sports?|weather|videos?)\b/i.test(t)) return '';
  if (/enable (javascript|cookies)|verify(ing)? you are|unusual traffic|(accept|use of) cookies/i.test(t)) return '';
  if (t.length <= SUM_MAX) return t;
  // too long: stop after the last whole sentence that fits, or at a word
  const cut = t.slice(0, SUM_MAX), end = cut.match(/^[\s\S]{60,}[.!?]["'”’]?(?=\s)/);
  return end ? end[0] : cut.replace(/\s+\S*$/, '') + '…';
}

// → { sum, pub }, with later: true when it's worth asking again next run
async function aboutArticle(url, title) {
  const out = {};
  const p = await getPage(url);
  // no headline on it: not the article but a bot check
  let read = !!p && p.ok && !isJunkTitle(meta(p.html, 'og:title'));
  if (read) {
    out.sum = cleanSummary(meta(p.html, 'og:description') || meta(p.html, 'description'), title);
    out.pub = meta(p.html, 'og:site_name');
  }
  if (!out.sum || !out.pub) {
    const j = await microlink(url);
    if (!j) read = false; // busy or over its limit
    if (j && j.status === 'success' && j.data && !isJunkTitle(j.data.title)) {
      read = true;
      if (!out.sum) out.sum = cleanSummary(j.data.description, title);
      if (!out.pub) out.pub = plain(j.data.publisher);
    }
  }
  if (out.pub && (out.pub.length > 40 || isJunkTitle(out.pub))) out.pub = '';
  out.later = !out.sum && !read;
  return out;
}

// AI SUMMARIES: each article once, a few at a time. One whose page can't be
// read, or that Claude couldn't be asked about, is tried again on later runs.
async function aiSummaries(posts, entries) {
  if (!ai.ready()) return 0;
  const todo = posts.filter(({ code, post }) => post.kind === 'article' &&
    entries[code].aiv !== AI_LOOK && (entries[code].aitries || 0) < MAX_TRIES);
  let wrote = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let p = todo.shift(); p; p = todo.shift()) {
      const entry = entries[p.code], url = p.post.url, title = p.post.label || entry.title;
      const page = await getPage(url);
      if (!page || !page.ok) { entry.aitries = (entry.aitries || 0) + 1; continue; }
      const text = title ? ai.articleText(page.html, plain) : '';
      const date = meta(page.html, 'article:published_time') || (p.post.ts ? 'around ' + new Date(p.post.ts).toISOString() : '');
      const s = text ? await ai.summarise(title, text, date) : '';
      if (s === null) continue; // Claude couldn't be asked: next run
      if (s) { entry.ai = s; wrote++; } else delete entry.ai;
      entry.aiv = AI_LOOK;
      delete entry.aitries;
    }
  }));
  return wrote;
}

function oembedUrl(post) {
  const clean = post.url.replace('x.com', 'twitter.com').split('?')[0];
  return 'https://publish.twitter.com/oembed?omit_script=true&dnt=true&url=' + encodeURIComponent(clean);
}

async function lookup(post) {
  if (post.kind === 'tweet') {
    const j = await getJson('x', oembedUrl(post));
    if (!j || j.gone) return j;
    const text = tweetText(j.html);
    const h = j.author_url ? '@' + String(j.author_url).split('/').pop() : handleOf(post.url);
    return { title: text ? P.dropLeadIn((h ? h + ': ' : '') + text) : '' };
  }
  if (post.kind === 'video') {
    // title, channel, length and still frame, read from the video site's own
    // public pages (tools/video.js). No key or account is needed.
    if ((strikes[post.video.site] || 0) >= 4) return undefined;
    const f = await vid.lookupVideo(post.video, post.url);
    strikes[post.video.site] = f ? 0 : (strikes[post.video.site] || 0) + 1;
    return f;
  }
  if (post.kind === 'article' && !post.label) {
    // ARTICLE TITLES: microlink first; some sites (CNBC, for one) refuse it,
    // so the article page itself (its og:title or <title>) comes next.
    const j = await microlink(post.url);
    const t = j && !j.gone && j.status === 'success' && j.data && j.data.title;
    if (t && !isJunkTitle(t)) return { title: cleanTitle(t) };
    const other = await pageTitle(post.url);
    if (other) return { title: cleanTitle(other) };
    return j; // null (try again next run), { gone } or an empty answer
  }
  return { title: '' };
}

// ── MEDIA MARKS ──
// Does an X post carry a video or an image? The card on the main site then
// reads "view video »" or "view image »" instead of "view post »".
// Two lookups, in this order:
//   1. X's embed data service. It says exactly what a post holds, but it is
//      not an official service and X could change or close it at any time.
//   2. X's official oEmbed service (the one used for the wording above). It
//      can only say that a post has "some media", not which kind.
// → 'video' | 'image' | 'media' (kind unknown) | '' (none), null if neither
//   service gave an answer, undefined if both were skipped this run.
async function mediaOf(post) {
  const sid = (post.url.match(/status\/(\d+)/) || [])[1];
  if (sid) {
    const token = ((Number(sid) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
    const j = await getJson('embed', 'https://cdn.syndication.twimg.com/tweet-result?id=' + sid + '&token=' + token + '&lang=en');
    if (j && !j.gone && j.id_str && (!j.__typename || j.__typename === 'Tweet')) {
      const kinds = (Array.isArray(j.mediaDetails) ? j.mediaDetails : []).map(d => d && d.type);
      if (j.video || kinds.includes('video') || kinds.includes('animated_gif')) return 'video';
      if (kinds.includes('photo') || (Array.isArray(j.photos) && j.photos.length)) return 'image';
      return '';
    }
  }
  const o = await getJson('x', oembedUrl(post));
  if (o === undefined || o === null) return o;
  if (o.gone) return ''; // deleted or private: nothing to mark
  return /pic\.twitter\.com\//.test(String(o.html || '')) ? 'media' : '';
}

function card(post, found) {
  const f = found || {};
  if (post.kind === 'editorial') return { title: clip(post.text, 160), desc: 'blackbrief § editorial', image: IMAGE };
  const d = domain(post.url);
  if (post.kind === 'tweet') {
    return { title: clip(post.label || f.title || ((handleOf(post.url) || 'a post') + ' on X'), 200), desc: 'via ' + NAME + ' — ' + TAGLINE, image: IMAGE };
  }
  if (post.kind === 'video') {
    const site = vid.SITE_NAME[post.video.site] || d;
    const len = vid.lengthText(f.dur);
    return {
      title: clip(f.title || 'video // ' + site, 160),
      desc: ['video', f.author || site, len].filter(Boolean).join(' // ') + ' // via ' + NAME,
      image: f.image || IMAGE
    };
  }
  return { title: clip(post.label || f.title || d, 160), desc: d + ' // via ' + NAME, image: IMAGE };
}

// The short line under a shared link's picture: who posted it and its desk,
// such as "@AFpost /world", "Moon on YouTube /tech" or "cnn.com /money".
// The site's name is left out: the phone already shows theblackbrief.com.
const VIDEO_SITE = { youtube: 'YouTube', vimeo: 'Vimeo', rumble: 'Rumble' };
function picTitle(post, entry) {
  const m = post.kind === 'tweet' && String(entry.title || '').match(/^(@[A-Za-z0-9_]+):/); // X's own spelling of the handle
  const who = post.kind === 'editorial' ? 'blackbrief §'
    : post.kind === 'tweet' ? (m ? m[1] : handleOf(post.url))
    : post.kind === 'video' && entry.author ? entry.author + ' on ' + (VIDEO_SITE[post.video.site] || domain(post.url))
    : domain(post.url);
  return (who || NAME) + (entry.desk ? ' /' + entry.desk : '');
}

function page(code, post, c) {
  const dest = '/?post=' + encodeURIComponent(post.id);
  const self = SITE + '/p/' + code + '/';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(c.title)} // ${NAME}</title>
<meta name="description" content="${esc(c.desc)}"/>
<meta name="robots" content="noindex"/>
<link rel="icon" type="image/png" href="/BB_Icon.png"/>
<meta property="og:type" content="article"/>
<meta property="og:site_name" content="${NAME}"/>
<meta property="og:url" content="${self}"/>
<meta property="og:title" content="${esc(c.title)}"/>
<meta property="og:description" content="${esc(c.desc)}"/>
<meta property="og:image" content="${esc(c.image)}"/>${c.image.includes('/cards/') ? `
<meta property="og:image:width" content="1200"/>
<meta property="og:image:height" content="630"/>` : ''}
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${esc(c.title)}"/>
<meta name="twitter:description" content="${esc(c.desc)}"/>
<meta name="twitter:image" content="${esc(c.image)}"/>
<script>location.replace(${JSON.stringify(dest)}+(/[?&]from=rss\\b/.test(location.search)?'&from=rss':''));</script>
<style>html,body{background:#000;color:#888;font-family:serif;text-align:center;padding:40px 20px}a{color:#cc2222}</style>
</head>
<body>
<p>${esc(c.title)}</p>
<p><a href="${esc(dest)}">open on ${NAME} »</a></p>
</body>
</html>
`;
}

(async function main() {
  const raw = fs.readFileSync(path.join(ROOT, 'posts.txt'), 'utf8');
  const lines = P.lines(raw).reverse(); // newest first
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) {}

  const seen = {}, posts = [];
  for (const l of lines) {
    const p = parse(l);
    if (!p || !p.id) continue;
    const code = bbCode(p.id);
    if (seen[code]) { if (seen[code] !== p.id) console.log('code clash, kept the newer post:', code); continue; }
    seen[code] = p.id;
    posts.push({ code, post: p });
  }

  let looked = 0, got = 0, marked = 0, asked = 0;
  const next = {};
  for (const { code, post } of posts) {
    let entry = cache[code] || { tries: 0, done: false };
    if (post.kind === 'article' && !post.label && entry.title && isJunkTitle(entry.title)) {
      console.log('bot-check title thrown away, looking again:', post.url);
      entry = Object.assign({}, entry, { title: '', done: false, tries: 0 });
    }
    if (post.kind === 'article' && !post.label && entry.title) entry.title = cleanTitle(entry.title);
    if (post.kind === 'tweet' && entry.title) entry.title = P.dropLeadIn(entry.title);
    if (post.kind === 'video' && entry.done && entry.vv !== VIDEO_LOOK) {
      // looked up before videos had a channel and length: look again once
      entry = Object.assign({}, entry, { done: false, tries: 0 });
    }
    const needs = post.kind === 'tweet' || post.kind === 'video' || (post.kind === 'article' && !post.label);
    if (needs && !entry.done && entry.tries < MAX_TRIES) {
      const f = await lookup(post);
      if (f !== undefined) { // undefined = service skipped this run; try again next time
        looked++;
        const keep = {};
        for (const k of ['media', 'mtries', 'about', 'atries', 'sum', 'pub', 'ai', 'aiv', 'aitries']) if (entry[k] !== undefined) keep[k] = entry[k];
        if (f && f.gone) { entry = { tries: entry.tries + 1, done: true }; if (post.kind === 'video') entry.vv = VIDEO_LOOK; }
        else if (f) {
          entry = { tries: entry.tries + 1, done: true, title: f.title || '', image: f.image || '' };
          if (post.kind === 'video') {
            entry.vv = VIDEO_LOOK;
            if (f.author) entry.author = f.author;
            if (f.dur) entry.dur = f.dur;
            if (f.embed) entry.embed = f.embed;
            if (f.noembed) entry.noembed = true;
            // the length could not be read this time: keep what was found
            // and look again on the next run (at most MAX_TRIES runs in all)
            if (f.lengthLater && entry.tries < MAX_TRIES) entry.done = false;
          }
          if (f.title) got++;
        }
        else entry = { tries: entry.tries + 1, done: false };
        Object.assign(entry, keep);
        await new Promise(r => setTimeout(r, 120));
      }
    }
    // every lookup has failed (Seattle Times refuses both microlink and a
    // plain page fetch): the headline is read from the address itself, so
    // the card is never left with only the site's name. Marked as a guess
    // so the main site still asks microlink first.
    if (post.kind === 'article' && !post.label && !entry.title && (entry.done || entry.tries >= MAX_TRIES)) {
      const t = slugTitle(post.url);
      if (t) { entry.title = t; entry.guess = true; entry.done = true; got++; }
    }
    delete entry.frame; // no longer used: every article gets the summary card
    if (entry.sum && !cleanSummary(entry.sum, post.label || entry.title)) delete entry.sum;
    if (post.kind === 'article' && entry.about !== ARTICLE_LOOK && (entry.atries || 0) < MAX_TRIES && asked < MAX_ARTICLES) {
      const a = await aboutArticle(post.url, post.label || entry.title);
      asked++;
      for (const k of ['sum', 'pub']) { if (a[k]) entry[k] = a[k]; else delete entry[k]; }
      if (a.later) entry.atries = (entry.atries || 0) + 1;
      else { entry.about = ARTICLE_LOOK; delete entry.atries; }
    }
    if (post.kind === 'tweet' && entry.media === undefined && (entry.mtries || 0) < MAX_TRIES) {
      const m = await mediaOf(post);
      if (m === null) entry.mtries = (entry.mtries || 0) + 1;
      else if (m !== undefined) { entry.media = m; delete entry.mtries; marked++; }
      await new Promise(r => setTimeout(r, 120));
    }
    next[code] = entry;
  }

  const wrote = await aiSummaries(posts, next);
  // a headline guessed from the address gets its capitals and punctuation back
  for (const { post, code } of posts) {
    const entry = next[code];
    if (!entry.guess || entry.tidy || post.label) continue;
    const t = await ai.headline(entry.title);
    if (t === null) continue; // Claude couldn't be asked: next run
    if (t) entry.title = t;
    entry.tidy = true;
  }

  // DESKS: file every post, every run (no lookups, so this is quick)
  const counts = { unfiled: 0 }, by = {}, unfiled = {}, recent = [];
  for (const d of DESKS) counts[d] = 0;
  for (const { code, post } of posts) {
    const entry = next[code];
    const f = deskOf(post, entry);
    if (f.desk) { entry.desk = f.desk; counts[f.desk]++; }
    else { delete entry.desk; if (post.kind !== 'editorial') counts.unfiled++; }
    if (f.by) by[f.by] = (by[f.by] || 0) + 1;
    if (post.kind === 'tweet') {
      const h = handleOf(post.url).toLowerCase();
      if (h && !deskAccount[h.slice(1)]) {
        const u = unfiled[h] || (unfiled[h] = { posts: 0, filed_by_words: [] });
        u.posts++;
        if (f.desk && u.filed_by_words.indexOf(f.desk) === -1) u.filed_by_words.push(f.desk);
      }
    }
    if (post.kind !== 'editorial' && recent.length < 25) {
      recent.push((f.desk ? '/' + f.desk : 'unfiled') + ' (' + (f.by || '-') + ')  ' + clip((post.kind === 'tweet' ? handleOf(post.url) + ': ' : '') + (deskText(post, entry) || post.url), 110));
    }
  }
  const accounts = Object.keys(unfiled).sort((a, b) => unfiled[b].posts - unfiled[a].posts || (a < b ? -1 : 1))
    .map(h => ({ handle: h, posts: unfiled[h].posts, filed_by_words: unfiled[h].filed_by_words }));

  // SHARE PICTURES: draw any that are new or changed, delete those of posts
  // that have left the feed. A post with no picture keeps the shared image.
  const chrome = shot.findChrome();
  let drawn = 0, failed = 0;
  const pics = {};
  fs.mkdirSync(CARDS, { recursive: true });
  for (const { code, post } of posts) {
    const entry = next[code];
    const c = shot.content(post, entry, post.kind === 'tweet' ? handleOf(post.url) : '', post.url ? domain(post.url) : '');
    const file = path.join(CARDS, code + '.png');
    if (!c) { delete entry.img; continue; }
    const sig = bbCode(CARD_LOOK + '|' + JSON.stringify(c));
    if (entry.img === sig && fs.existsSync(file)) { pics[code] = sig; continue; }
    if (chrome && drawn + failed < MAX_DRAW) {
      // a video's still frame is fetched now and put inside the page, so
      // the drawing never waits on the network (the signature leaves it out)
      const d = c.video ? Object.assign({}, c, { stillData: await stillOf(c) }) : c;
      if (shot.render(chrome, shot.html(d), file)) { entry.img = sig; pics[code] = sig; drawn++; }
      else { failed++; delete entry.img; fs.rmSync(file, { force: true }); }
    } else if (entry.img && fs.existsSync(file)) pics[code] = entry.img; // keep the old one until it can be redrawn
  }
  for (const f of fs.readdirSync(CARDS)) {
    if (!pics[f.replace(/\.png$/, '')]) fs.rmSync(path.join(CARDS, f), { force: true });
  }

  fs.rmSync(OUT, { recursive: true, force: true });
  for (const { code, post } of posts) {
    const dir = path.join(OUT, code);
    fs.mkdirSync(dir, { recursive: true });
    const c = card(post, next[code]);
    if (pics[code]) {
      c.image = SITE + '/cards/' + code + '.png?v=' + pics[code];
      // the picture already shows the wording, so the line under it in
      // Messages is short: "@AFpost /world · the black brief"
      c.title = picTitle(post, next[code]);
    }
    fs.writeFileSync(path.join(dir, 'index.html'), page(code, post, c));
  }
  fs.writeFileSync(CACHE_FILE, JSON.stringify(next, null, 1) + '\n');
  fs.writeFileSync(DESK_REPORT, JSON.stringify({
    note: 'Written by tools/build-share.js. A desk tag such as #world wins; otherwise the source account and the wording decide (see DESKS in build-share.js). X accounts below have no desk of their own yet.',
    desks: counts,
    filed_by: { you: by.you || 0, account: by.account || 0, words: by.words || 0, words_over_account: by.over_account || 0 },
    newest: recent,
    accounts_without_a_desk: accounts
  }, null, 1) + '\n');
  console.log(posts.length + ' share pages written; ' + looked + ' lookups this run, ' + got + ' returned a title; ' + marked + ' X posts given a media mark; ' + asked + ' articles asked about themselves');
  console.log('ai summaries: ' + wrote + ' written, ' + ai.report());
  console.log('share pictures: ' + Object.keys(pics).length + ' in use, ' + drawn + ' drawn this run' + (failed ? ', ' + failed + ' failed' : '') + (chrome ? '' : ' (Chrome not found; using the shared image)'));
  console.log('desks: ' + DESKS.map(d => d + ' ' + counts[d]).join(', ') + ', unfiled ' + counts.unfiled);
  for (const h of Object.keys(strikes)) if (strikes[h] >= 4) console.log('note: lookups for "' + h + '" were failing, so the rest were skipped this run');
})().catch(e => { console.error(e); process.exit(1); });
