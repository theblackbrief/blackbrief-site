// CONTENT FINDER (Dec 2026): twice a day, gathers fresh stories on the topics
// in tools/finder-topics.txt, asks Claude which ones fit The Black Brief, and
// writes the picks to shortlist/data.json for the page theblackbrief.com/shortlist/.
// Nothing is ever posted: Ryan taps "post" on the page and his own Shortcut
// does the rest.
//
// Where stories come from:
//   1. a news search for every line in tools/finder-topics.txt (Bing News, last day)
//   2. the fixed feeds in FEEDS below (news sites, cyber news, Hacker News)
//   3. Polymarket markets whose odds moved sharply in the last day
// Stories already on the site, or already shown on the shortlist in the last
// week, are skipped (tools/finder-seen.json).
//
// Claude: needs the repo secret ANTHROPIC_API_KEY. Without it the run still
// gathers stories and prints what it found, but picks nothing (a dry run).
// Run by .github/workflows/find-content.yml. Node 20+, no other files needed
// apart from the @anthropic-ai/sdk package the workflow installs.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TOPICS = path.join(__dirname, 'finder-topics.txt');
const SEEN = path.join(__dirname, 'finder-seen.json');
const CACHE = path.join(__dirname, 'share-cache.json');
const POSTS = path.join(ROOT, 'posts.txt');
const OUT = path.join(ROOT, 'shortlist', 'data.json');

const MODEL = 'claude-haiku-5-5'; // cheap; 'claude-opus-5-5' judges better at ~$8/month
const PICKS = 15;                 // stories per run
const MAX_AGE_H = 36;             // ignore anything older
const MAX_CANDIDATES = 800;       // stories sent to Claude per run (about 40,000 words' worth of tokens)
const KEEP_RUNS = 6;              // runs kept on the page (3 days)
const SEEN_DAYS = 7;
const UA = 'Mozilla/5.0 (compatible; blackbrief-finder/1.0; +https://theblackbrief.com)';

const FEEDS = [
  ['BBC World', 'https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['BBC US', 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml'],
  ['Al Jazeera', 'https://www.aljazeera.com/xml/rss/all.xml'],
  ['NPR', 'https://feeds.npr.org/1001/rss.xml'],
  ['CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
  ['Fox News', 'https://moxie.foxnews.com/google-publisher/latest.xml'],
  ['New York Post', 'https://nypost.com/news/feed/'],
  ['Daily Mail', 'https://www.dailymail.co.uk/ushome/index.rss'],
  ['ZeroHedge', 'https://cms.zerohedge.com/fullrss2.xml'],
  ['The Hill', 'https://thehill.com/news/feed/'],
  ['The Record', 'https://therecord.media/feed'],
  ['BleepingComputer', 'https://www.bleepingcomputer.com/feed/'],
  ['Hacker News', 'https://hnrss.org/frontpage?points=150']
  // Reddit was tried (Dec 7, 2026) but refuses GitHub's servers (HTTP 429).
];
const PER_FEED = 30; // so one busy site (the Daily Mail lists 130) can't crowd out the rest

// ---------- small helpers ----------

function unescape(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

// feeds often escape twice ("&amp;quot;"), so unescape twice, then drop tags
function decode(s) {
  return unescape(unescape(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? m[1] : '';
}

// one parser for RSS <item> and Atom <entry> (Reddit is Atom)
function parseFeed(xml) {
  const out = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    let link = decode(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); if (m) link = decode(m[1]); }
    const raw = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content');
    // Reddit: a link post carries the outside article as [link]
    const ext = unescape(unescape(raw)).match(/href="([^"]+)"\s*>\s*\[link\]/i);
    if (ext && !/reddit\.com|redd\.it/.test(ext[1])) link = ext[1];
    out.push({
      title: decode(tag(b, 'title')),
      link,
      desc: decode(raw).replace(/submitted by \S+|\[link\]|\[comments\]/g, '').trim().slice(0, 220),
      date: decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date')),
      source: decode(tag(b, 'News:Source') || tag(b, 'source'))
    });
  }
  return out;
}

async function get(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

// Bing wraps every link in a click-tracker; the real address is its url=
function unwrap(link) {
  try {
    const u = new URL(link);
    if (/bing\.com$/.test(u.hostname) && u.searchParams.get('url')) return u.searchParams.get('url');
  } catch (e) {}
  return link;
}

// the same story under a different tracking code still counts as the same
// drop tracking codes from a link before it is shown (and maybe posted)
function cleanLink(link) {
  try {
    const u = new URL(link);
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ns_|at_|ito$|cmpid$|ocid$|fbclid$|gclid$|smid$|taid$|mc_)/i.test(k)) u.searchParams.delete(k);
    }
    return u.toString();
  } catch (e) { return link; }
}

function normUrl(link) {
  try {
    const u = new URL(link);
    const host = u.hostname.replace(/^www\.|^m\.|^mobile\./, '').replace(/^twitter\.com$/, 'x.com');
    const keep = /(^|\.)youtube\.com$/.test(host) && u.searchParams.get('v') ? '?v=' + u.searchParams.get('v') : '';
    return (host + u.pathname.replace(/\/$/, '') + keep).toLowerCase();
  } catch (e) { return String(link).toLowerCase(); }
}

function normTitle(t) {
  return t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 70);
}

function hostOf(link) {
  try { return new URL(link).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}

// ---------- gathering ----------

function readTopics() {
  const lines = fs.readFileSync(TOPICS, 'utf8').split('\n');
  const out = [];
  let desk = '';
  for (let l of lines) {
    l = l.trim();
    if (!l || l.startsWith('#')) continue;
    if (l.startsWith('/')) { desk = l.slice(1).trim(); continue; }
    out.push({ q: l, desk });
  }
  return out;
}

async function fromSearches(topics, report) {
  const all = [];
  // a few at a time, to be polite
  for (let i = 0; i < topics.length; i += 4) {
    const batch = topics.slice(i, i + 4);
    const res = await Promise.all(batch.map(async t => {
      const url = 'https://www.bing.com/news/search?format=rss&qft=interval%3d%227%22&q=' + encodeURIComponent(t.q);
      try {
        const items = parseFeed(await get(url));
        report.push(['search: ' + t.q, items.length]);
        return items.map(it => ({ ...it, link: unwrap(it.link), via: 'search', hint: t.desk }));
      } catch (e) {
        report.push(['search: ' + t.q, 'failed (' + e.message + ')']);
        return [];
      }
    }));
    res.forEach(r => all.push(...r));
  }
  return all;
}

async function fromFeeds(report) {
  const res = await Promise.all(FEEDS.map(async ([name, url]) => {
    try {
      const items = parseFeed(await get(url));
      report.push([name, items.length]);
      return items.slice(0, PER_FEED).map(it => ({ ...it, source: it.source || name, via: name }));
    } catch (e) {
      report.push([name, 'failed (' + e.message + ')']);
      return [];
    }
  }));
  return res.flat();
}

const POLY_SKIP = /\bvs\.?\b|\bO\/U\b|spread|tweets|win on \d{4}|rental price|up or down|\bpoints?\b|\bgoals?\b|\bseason\b|\bmatch\b|\bgame \d|\bmap \d|\bset \d/i;

// Polymarket: markets with real money behind them whose odds jumped today
async function fromPolymarket(report) {
  try {
    const url = 'https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=200';
    const list = JSON.parse(await get(url));
    const out = [];
    for (const m of list) {
      const move = Number(m.oneDayPriceChange);
      const vol = Number(m.volume24hr);
      if (!isFinite(move) || Math.abs(move) < 0.15 || !(vol > 100000)) continue;
      // skip games, tweet-count bets and the like, which swing every day
      if (POLY_SKIP.test(m.question || '')) continue;
      let now = NaN;
      try { now = Number(JSON.parse(m.outcomePrices)[0]); } catch (e) {}
      // a market at 0% or 100% has just been settled, which is not news by itself
      if (!isFinite(now) || now <= 0.02 || now >= 0.98) continue;
      const was = now - move;
      const slug = (m.events && m.events[0] && m.events[0].slug) || m.slug;
      out.push({
        title: `Odds swing: "${m.question}" now ${Math.round(now * 100)}% (was ${Math.round(was * 100)}% a day ago)`,
        link: 'https://polymarket.com/event/' + slug,
        desc: `$${Math.round(vol).toLocaleString('en-US')} traded in 24h`,
        date: new Date().toUTCString(),
        source: 'Polymarket',
        via: 'Polymarket'
      });
    }
    report.push(['Polymarket swings', out.length]);
    return out;
  } catch (e) {
    report.push(['Polymarket swings', 'failed (' + e.message + ')']);
    return [];
  }
}

// ---------- what Ryan has already posted ----------

function postedUrls() {
  const set = new Set();
  for (const f of [POSTS, path.join(ROOT, 'old-posts.txt')]) {
    if (!fs.existsSync(f)) continue;
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/https?:\/\/\S+/g)) set.add(normUrl(m[0]));
  }
  return set;
}

function postedTitles() {
  try {
    const cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    return Object.values(cache).map(v => (v.title || '').replace(/\s+/g, ' ').slice(0, 200)).filter(Boolean);
  } catch (e) { return []; }
}

// ---------- Claude ----------

const SYSTEM = `You pick stories for The Black Brief, a one-person news feed run by Ryan.
Its tagline: "a newsfeed of things we don't wanna see in a world that isn't supposed to be."

What Ryan posts:
- Breaking, unsettling or "wait, what?" news, ideally before it is everywhere.
- Hard numbers that say something uncomfortable (jobs, welfare, home sales, deportations, debt).
- Systems failing: cyberattacks, outages, flights grounded, boil-water orders, blackouts, emergencies.
- Cover-ups, declassified files, official statements that sound off, UFO/UAP news.
- War, military moves and countries telling people to prepare for the worst.
- Strange, absurd or darkly funny stories (he tags these #lol, #wtf, #huh, #sus).
What he skips: routine politics and horse-race coverage, celebrity, sports, lifestyle,
opinion columns, product reviews, explainers, and anything weeks old.

Desks: world (war, foreign affairs), politics (US government, courts, immigration),
money (markets, economy, housing, cost of living), tech (cyber, AI, outages, space),
anomaly (disasters, emergencies, outbreaks, UFOs, the bizarre).

Pick the ${PICKS} stories from the list that Ryan would most likely post. Prefer stories
that are new, specific and surprising. Never pick two stories about the same event:
choose the best version of it. Skip anything that repeats one of his recent posts.
For each pick give: its number, the desk, a suggested tag (headline for a big story,
urgent for breaking danger, lol / wtf / huh / sus for the odd ones, or none), a score
from 1 to 10 for how well it fits, and a reason of at most 12 words.`;

const SCHEMA = {
  type: 'object',
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          n: { type: 'integer' },
          desk: { type: 'string', enum: ['world', 'politics', 'money', 'tech', 'anomaly'] },
          tag: { type: 'string', enum: ['headline', 'urgent', 'lol', 'wtf', 'huh', 'sus', 'none'] },
          score: { type: 'integer' },
          why: { type: 'string' }
        },
        required: ['n', 'desk', 'tag', 'score', 'why'],
        additionalProperties: false
      }
    }
  },
  required: ['picks'],
  additionalProperties: false
};

async function rank(cands, recent) {
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic();
  const list = cands.map((c, i) =>
    `${i + 1}. [${c.source || hostOf(c.link)}] ${c.title}${c.desc && c.desc !== c.title ? ' — ' + c.desc.slice(0, 140) : ''}`
  ).join('\n');
  const user = `Ryan's recent posts (for his taste, and to avoid repeats):\n` +
    recent.map(t => '- ' + t).join('\n') +
    `\n\nToday's stories:\n${list}`;
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
    output_config: { format: { type: 'json_schema', schema: SCHEMA } }
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this batch');
  if (res.stop_reason === 'max_tokens') throw new Error('Claude ran out of room');
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const picks = JSON.parse(text).picks || [];
  console.log(`claude: ${res.usage.input_tokens} in, ${res.usage.output_tokens} out`);
  return picks;
}

// ---------- main ----------

async function main() {
  const report = [];
  const topics = readTopics();
  const [a, b, c] = await Promise.all([fromSearches(topics, report), fromFeeds(report), fromPolymarket(report)]);
  const raw = [...a, ...b, ...c];

  const seen = fs.existsSync(SEEN) ? JSON.parse(fs.readFileSync(SEEN, 'utf8')) : {};
  const now = Date.now();
  for (const k of Object.keys(seen)) if (now - seen[k] > SEEN_DAYS * 864e5) delete seen[k];
  const posted = postedUrls();

  const byUrl = new Set(), byTitle = new Set();
  const cands = [];
  let old = 0, dup = 0, done = 0;
  for (const it of raw) {
    if (!it.title || !/^https?:\/\//.test(it.link)) continue;
    const t = Date.parse(it.date);
    if (isFinite(t) && now - t > MAX_AGE_H * 36e5) { old++; continue; }
    const u = normUrl(it.link), ti = normTitle(it.title);
    if (posted.has(u) || seen[u]) { done++; continue; }
    if (byUrl.has(u) || byTitle.has(ti)) { dup++; continue; }
    byUrl.add(u); byTitle.add(ti);
    it.time = isFinite(t) ? new Date(t).toISOString() : '';
    cands.push(it);
  }
  // newest first, then cap
  cands.sort((x, y) => (y.time || '').localeCompare(x.time || ''));
  const pool = cands.slice(0, MAX_CANDIDATES);

  console.log('SOURCES');
  for (const [k, v] of report) console.log('  ' + k + ': ' + v);
  console.log(`found ${raw.length}; ${old} too old, ${done} already posted or shown, ${dup} duplicates; ${pool.length} sent to Claude`);

  if (!process.env.ANTHROPIC_API_KEY) {
    console.log('DRY RUN: no ANTHROPIC_API_KEY, so nothing is picked. Newest 20 found:');
    pool.slice(0, 20).forEach(c => console.log('  - [' + (c.source || hostOf(c.link)) + '] ' + c.title + '  ' + c.link));
    return;
  }
  if (!pool.length) { console.log('nothing new to pick from'); return; }

  const picks = await rank(pool, postedTitles());
  const items = [];
  const used = new Set();
  for (const p of picks.sort((x, y) => y.score - x.score)) {
    const c = pool[p.n - 1];
    if (!c || used.has(p.n)) continue;
    used.add(p.n);
    seen[normUrl(c.link)] = now;
    items.push({
      title: c.title, link: cleanLink(c.link), source: c.source || hostOf(c.link), time: c.time,
      desk: p.desk, tag: p.tag === 'none' ? '' : p.tag, score: p.score, why: p.why
    });
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const data = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { runs: [] };
  data.runs.unshift({ at: new Date(now).toISOString(), looked_at: pool.length, items });
  data.runs = data.runs.slice(0, KEEP_RUNS);
  fs.writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n');
  fs.writeFileSync(SEEN, JSON.stringify(seen) + '\n');
  console.log(`picked ${items.length}`);
}

main().catch(e => { console.error(e); process.exit(1); });
