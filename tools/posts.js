// ── BLACK BRIEF: READING posts.txt ──
// The one set of rules every tool uses to turn a line of posts.txt into a
// post. index.html reads lines the same way in the browser (prep(), getTag(),
// videoOf() and bbCode() there), so a change here goes there too.
//
// A line looks like one of these:
//   https://x.com/someone/status/123?s=20 @2026-12-05T09:11:38-07:00
//   https://www.example.com/story | my own headline #urgent @2026-12-05T...
//   § an editorial, in the curator's own words #sus
// The @date is added by the Shortcut. "| words" replaces the headline,
// or an X post's wording.
// "#word" tags a post: #urgent, #sus, #headline, or a desk (#world...).
'use strict';
const vid = require('./video');

const TS_RE = /(?:^|\s)@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)(?=\s|$)/;
// a label starts at a # with a space before it and runs to the end of the
// line (or the next " #"), so "#uh oh" is one label; a # inside a link is not,
// nor is a title added after it ("#urgent | my title")
const TAGS_RE = /\s+#[^\s#].*$/;

// every non-empty line of posts.txt, oldest first
function lines(raw) {
  return String(raw).split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
}

function stripTags(l) { return l.replace(TAGS_RE, '').trim(); }
// the first tag, lowercased, with anything but letters and digits as spaces
function tagOf(l) {
  const m = String(l).match(TAGS_RE);
  if (!m) return '';
  return m[0].split(' | ')[0].split(/\s+#/).map(t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean)[0] || '';
} // as tagsOf() in assets/site.js
function safeUrl(r) {
  try {
    const u = new URL(r);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.href;
  } catch (e) { return null; }
}
// "link | my own title". Nothing after the bar means no title.
function splitLabel(line) {
  const i = line.search(/\s\|(\s|$)/);
  if (i === -1) return { urlPart: line, label: '' };
  return { urlPart: line.substring(0, i).trim(), label: line.substring(i + 2).replace(TAGS_RE, '').trim() };
}
function isTw(url) { return url.includes('twitter.com') || url.includes('x.com'); }
function domain(url) { try { return new URL(url).hostname.replace('www.', ''); } catch (e) { return ''; } }
function handleOf(url) {
  try { const seg = new URL(url).pathname.split('/')[1]; return seg && seg !== 'i' ? '@' + seg : ''; } catch (e) { return ''; }
}

// LEAD-INS: X accounts open posts with "BREAKING:", "#BREAKING:", "JUST IN -"
// and the like. That word is theirs, not the site's, so it is taken off the
// headline everywhere (page, share pages, pictures, RSS). The X post itself
// still shows it. title is "@Handle: the post's wording", as build-share.js saves it.
const LEAD = 'BREAKING NEWS|BREAKING|JUST IN|NEW|NOW|UPDATE|DEVELOPING|ALERT|LATEST|EXCLUSIVE|URGENT|HAPPENING NOW|WATCH|REMINDER';
const MARKS = '[^A-Za-z0-9"\'“‘@#$(\\[]{0,8}'; // a siren, a flag, spaces
const LEAD_RE = new RegExp('^' + MARKS + '(?:#(?:' + LEAD.replace(/ /g, '') + ')(?![A-Za-z0-9])[\\s:|–—-]*|(?:' + LEAD + ')(?:\\s*:\\s*|\\s+[-–—|]\\s+))', 'i');
function dropLeadIn(title) {
  const who = (String(title).match(/^@[A-Za-z0-9_]+:\s*/) || [''])[0];
  let t = String(title).slice(who.length);
  for (let m; (m = t.match(LEAD_RE));) {
    const rest = t.slice(m[0].length).trim();
    if (rest.length < 12) break; // nearly nothing left: leave the post as written
    t = rest;
  }
  return who + t;
}

// A post's short code, as in theblackbrief.com/p/<code>/ and /cards/<code>.png.
// Same as bbCode() in index.html: change one and every share link breaks.
function bbCode(id) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

// One line → a post, or null for a line the site ignores.
//   kind   'editorial' | 'tweet' | 'video' | 'article'
//   id     what the post is known by (its link, or an editorial's text)
//   ts     the Shortcut's date in milliseconds, or NaN when there is none
//   tag    the first #tag, or ''
//   label  the "| words" headline, or ''
function parse(raw) {
  if (raw.length <= 8) return null;
  const m = raw.match(TS_RE);
  const ts = m ? Date.parse(m[1]) : NaN;
  const text = m ? raw.replace(TS_RE, ' ').replace(/\s+/g, ' ').trim() : raw;
  const tag = tagOf(text);
  if (text.trimStart().charAt(0) === '§') {
    const id = stripTags(text);
    return { kind: 'editorial', id, text: id.replace(/^§\s*/, '').trim(), ts, tag };
  }
  const parts = splitLabel(text);
  const url = safeUrl(stripTags(parts.urlPart));
  if (!url) return null;
  const video = vid.videoOf(url);
  const kind = video ? 'video' : isTw(url) ? 'tweet' : 'article';
  return { kind, id: url, url, label: parts.label, ts, tag, video };
}

// Every line with its post and a usable date, oldest first. A line with no
// date takes the date of the dated post before it; with none before it, 0.
// Dates in the future count as now. A line the site ignores has post null.
function read(raw, now) {
  let lastTs = 0;
  return lines(raw).map(line => {
    const post = parse(line);
    if (!post) return { line, post: null, ts: 0 };
    let ts = post.ts;
    if (!isNaN(ts)) { ts = Math.min(ts, now); lastTs = ts; } else ts = lastTs;
    return { line, post, ts };
  });
}

module.exports = { TS_RE, lines, parse, read, bbCode, stripTags, tagOf, safeUrl, splitLabel, isTw, domain, handleOf, dropLeadIn };
