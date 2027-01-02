// ── BLACK BRIEF: RSS FEED BUILDER ──
// GitHub runs this by itself (see .github/workflows/update-site.yml) right
// after housekeeping and the share pages, so it always sees the trimmed
// posts.txt and the newest wording in tools/share-cache.json.
// It writes rss.xml at the top of the repo:  theblackbrief.com/rss.xml
//
// Each post becomes one item. The item's link is the post's short share link
// (theblackbrief.com/p/<code>/), so readers land on the site, with the post
// highlighted, not on X. The original source is linked inside the item.
// Those links end in ?from=rss, so the visit counter can tell a feed reader
// from a shared link. The guid never carries it: a changed guid would make
// every post look new to subscribers.
// An article carries the same short summary and credit as its card on the site.
// Nothing here changes index.html, posts.txt or share-cache.json.
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./posts');
const vid = require('./video');

const ROOT = path.join(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'rss.xml');
const CACHE_FILE = path.join(__dirname, 'share-cache.json');
const SITE = 'https://theblackbrief.com';
const NAME = 'the / black brief';
const TAGLINE = "a newsfeed of things we don't wanna see in a world that isn't supposed to be";
const MAX_ITEMS = 100; // housekeeping keeps 50 to 100 posts, so this is all of them

const { read, bbCode, domain, handleOf } = P;

// ── small helpers ──
function clip(s, n) { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }
// XML-safe text: escape, and drop characters XML does not allow
function x(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// an article's summary and its credit, worded as on the site's card
// (openDrawer in assets/site.js): ours, written by AI, or the publisher's own
function summary(f, d) {
  const by = f.pub || d;
  if (f.ai) return { text: f.ai, by: 'AI summary of ' + by + '’s article' };
  if (f.sum) return { text: f.sum, by: 'summary by ' + by };
  return null;
}

// what each item says
function describe(post, c) {
  const f = c || {};
  if (post.kind === 'editorial') {
    return { title: clip(post.text, 160), body: post.text, source: '', sourceName: '' };
  }
  if (post.kind === 'tweet') {
    const h = handleOf(post.url);
    const full = f.title || ''; // "@Handle: the post's wording", from build-share.js
    return {
      title: clip(post.label || full || ((h || 'a post') + ' on X'), 160),
      body: full,
      source: post.url,
      sourceName: 'view post on x'
    };
  }
  if (post.kind === 'video') {
    const site = vid.SITE_NAME[post.video.site] || domain(post.url);
    const about = [f.author, vid.lengthText(f.dur)].filter(Boolean).join(' // ');
    return {
      title: clip(f.title || 'video // ' + site, 160),
      body: (f.title || '') + (about ? (f.title ? ' — ' : '') + about : ''),
      source: post.url,
      sourceName: 'watch on ' + site
    };
  }
  const d = domain(post.url);
  const t = post.label || f.title || d;
  const title = clip(t, 160), sum = summary(f, d);
  // with a summary, the headline is only repeated when the title had to cut it
  return { title, body: sum && title === t ? '' : t, sum, source: post.url, sourceName: 'read on ' + d };
}

function itemXml(p) {
  const { post, code, ts, cache } = p;
  const guid = SITE + '/p/' + code + '/';
  const link = guid + '?from=rss';
  const d = describe(post, cache);
  const desk = cache && cache.desk ? String(cache.desk).replace(/^\//, '') : '';
  const tag = post.tag && post.tag !== 'headline' && post.tag !== desk ? post.tag : ''; // a desk tag (#world) is already the desk

  // the item's text (shown by feed readers): wording, summary, then the links
  let html = '';
  if (d.body) html += '<p>' + x(d.body) + '</p>';
  if (d.sum) html += '<p>' + x(d.sum.text) + '</p><p><small>' + x(d.sum.by) + '</small></p>';
  if (post.kind === 'video' && cache && cache.image) html += '<p><img src="' + x(cache.image) + '" alt=""/></p>';
  const bits = [];
  if (desk) bits.push('/' + x(desk));
  if (tag) bits.push('#' + x(tag));
  const links = [];
  if (d.source) links.push('<a href="' + x(d.source) + '">' + x(d.sourceName) + ' »</a>');
  links.push('<a href="' + x(link) + '">open on ' + x(NAME) + ' »</a>');
  html += '<p>' + (bits.length ? bits.join(' // ') + ' // ' : '') + links.join(' &#160; ') + '</p>';

  let out = '  <item>\n';
  out += '   <title>' + x(d.title) + '</title>\n';
  out += '   <link>' + x(link) + '</link>\n';
  out += '   <guid isPermaLink="true">' + x(guid) + '</guid>\n';
  if (ts) out += '   <pubDate>' + new Date(ts).toUTCString() + '</pubDate>\n';
  if (desk) out += '   <category>' + x(desk) + '</category>\n';
  if (tag) out += '   <category>' + x(tag) + '</category>\n';
  out += '   <description>' + x(html) + '</description>\n';
  out += '  </item>\n';
  return out;
}

(function main() {
  const now = Date.now();
  const raw = fs.readFileSync(path.join(ROOT, 'posts.txt'), 'utf8');
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) || {}; } catch (e) {}

  const rows = read(raw, now).filter(r => r.post);
  rows.reverse(); // newest first

  const seen = {}, items = [];
  for (const r of rows) {
    const code = bbCode(r.post.id);
    if (seen[code]) continue; // same post twice: keep the newer one
    seen[code] = true;
    items.push({ post: r.post, code, ts: r.ts, cache: cache[code] });
    if (items.length >= MAX_ITEMS) break;
  }

  // "last updated" = the newest post, so the file only changes when the feed does
  const newest = items.reduce((m, i) => Math.max(m, i.ts || 0), 0);

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n';
  xml += ' <channel>\n';
  xml += '  <title>' + x(NAME) + '</title>\n';
  xml += '  <link>' + SITE + '/</link>\n';
  xml += '  <description>' + x(TAGLINE) + '</description>\n';
  xml += '  <language>en</language>\n';
  xml += '  <atom:link href="' + SITE + '/rss.xml" rel="self" type="application/rss+xml"/>\n';
  if (newest) xml += '  <lastBuildDate>' + new Date(newest).toUTCString() + '</lastBuildDate>\n';
  xml += '  <ttl>15</ttl>\n';
  xml += '  <image>\n   <url>' + SITE + '/BB_Icon.png</url>\n   <title>' + x(NAME) + '</title>\n   <link>' + SITE + '/</link>\n  </image>\n';
  for (const i of items) xml += itemXml(i);
  xml += ' </channel>\n</rss>\n';

  let old = '';
  try { old = fs.readFileSync(OUT_FILE, 'utf8'); } catch (e) {}
  if (old === xml) { console.log('rss.xml unchanged (' + items.length + ' items)'); return; }
  fs.writeFileSync(OUT_FILE, xml);
  const worded = items.filter(i => i.post.kind !== 'tweet' || (i.cache && i.cache.title)).length;
  console.log('rss.xml written: ' + items.length + ' items, ' + worded + ' with full wording, ' + items.filter(i => i.cache && i.cache.ai).length + ' with an AI summary');
})();
