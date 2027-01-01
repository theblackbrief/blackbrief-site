// ── BLACK BRIEF: TODAY'S BRIEF ──
// Picks the five to seven stories that open the page and writes them to
// brief.json, which assets/site.js draws above the feed (drawBrief there).
// Runs after tools/build-share.js, which finds every post's headline and desk.
//
// How a brief is made:
//   1. the posts of the last 24 hours; on a slow day, older ones (up to 48
//      hours) fill it to five
//   2. a big story is one story: its lead post, with the newest others as short
//      links under it
//   3. the same news never shows twice
//   4. order: the newest #headline, big stories, up to two #urgent, one post
//      from each desk, then the newest. A light one (#lol, #wtf...) comes last
//   5. when the day's big news is a tragedy, the light ones are left out
//
// Claude reads the headlines to answer what belongs together, what repeats and
// what is a tragedy (groupStories in tools/ai-summary.js), once per set of
// posts. When it can't be asked, the word rules below stand in.
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./posts');
const ai = require('./ai-summary');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'brief.json');
const HOUR = 3600000;
const MOST = 7, FEWEST = 5;      // stories in a brief
const LINKS = 3;                 // short links under a big story
const BIG = 3, BIG_BY_WORDS = 4; // posts that make a story big; words alone need one more, they are easier to fool
const LIGHT = ['lol', 'wtf', 'huh', 'whoa'];

// ── WORD RULES (the stand-in) ──
const SKIP = new Set(('the a an of in on to for and or is are as at by with from that this its it be was were has have had after over into per than will now new says say said found finds find just breaking report reports amid out up down more most their his her they he she you who what how when not no all one two first last can could may ' +
  'trump american america americans united states state president year years million billion people live today adult percent time high rate record since month week day take get make set history home under use help big near nearly number').split(' '));
const GRIM = /\b(killed|kills|dead|deaths?|dies|died|massacre|mass shooting|casualties|victims|fatal)\b/i;
function stem(w) { return w.length > 5 ? w.replace(/(ations?|ating|ated|ions?|ing|ed|es|s)$/, '') : w; }
function wordsOf(title) {
  const t = title.replace(/^@\w+:\s*|https?:\/\/\S+/g, '').replace(/['’]s\b/g, '');
  return new Set((t.match(/[A-Za-z][A-Za-z.-]*[A-Za-z]/g) || []).map(w => w.toLowerCase())
    .filter(w => w.length > 2 && w !== 'u.s' && !SKIP.has(w)).map(stem));
}
const shared = (a, b) => [...a].filter(w => b.has(w)).length;
function sameNews(a, b) {
  const n = shared(a.words, b.words);
  return n >= 4 || (n >= 3 && n / Math.max(1, Math.min(a.words.size, b.words.size)) >= 0.4);
}
// → { stories, repeats, tragedy }: lists of post codes, as Claude answers them
function byWords(posts, everyTitle) {
  // a story is known by a name (a place, person or company): a word that is
  // never written in lowercase anywhere in the feed
  const plain = new Set(everyTitle.flatMap(t => t.match(/(?<![\w'’.@/-])[a-z][a-z.-]+/g) || []).map(stem));
  const byName = {};
  for (const p of posts) for (const w of p.words) if (!plain.has(w)) (byName[w] = byName[w] || []).push(p);
  const taken = new Set(), stories = [];
  for (const list of Object.values(byName).sort((a, b) => b.length - a.length)) {
    const free = list.filter(p => !taken.has(p));
    if (free.length < BIG_BY_WORDS) continue;
    free.forEach(p => taken.add(p));
    stories.push(free.map(p => p.code));
  }
  const repeats = [];
  posts.forEach((p, i) => { if (posts.slice(0, i).some(q => sameNews(p, q))) repeats.push(p.code); });
  return { stories, repeats, tragedy: posts.filter(p => GRIM.test(p.title)).map(p => p.code) };
}

// ── THE PICK ──
// posts: newest first, { code, ts, tag, desk, title, words }
// → [{ id, more: [ids] }], codes as in theblackbrief.com/p/<code>/
function pick(posts, read, now) {
  const young = posts.filter(p => now - p.ts < 24 * HOUR), old = posts.filter(p => !young.includes(p));
  const headline = young.find(p => p.tag === 'headline');
  const rank = p => p === headline ? 0 : p.tag === 'headline' ? 1 : p.tag === 'urgent' ? 2 : 3;
  const repeat = new Set(read.repeats);

  // big stories: the lead, its links, and everything else about it put aside
  const big = [], aside = new Set();
  for (const codes of read.stories) {
    const all = young.filter(p => codes.includes(p.code) && !aside.has(p) && !big.some(s => s.lead === p));
    const told = all.filter(p => !repeat.has(p.code) || p === headline);
    if (told.length < BIG) continue;
    const lead = told.slice().sort((a, b) => rank(a) - rank(b) || b.ts - a.ts)[0];
    all.forEach(p => { if (p !== lead) aside.add(p); });
    big.push({ lead, more: told.filter(p => p !== lead).slice(0, LINKS) });
  }
  const leads = big.map(s => s.lead);
  const sad = [headline, ...leads, ...big.flatMap(s => s.more), ...young.filter(p => p.tag === 'urgent')]
    .some(p => p && read.tragedy.includes(p.code));

  const light = p => LIGHT.includes(p.tag);
  const may = p => !aside.has(p) && (leads.includes(p) || p === headline || !repeat.has(p.code)) && !(sad && light(p));
  const out = [];
  const add = (list, most) => { for (const p of list) if (out.length < most && may(p) && !out.includes(p)) out.push(p); };
  const last = young.find(p => light(p) && may(p) && !leads.includes(p));
  const room = MOST - (last ? 1 : 0), rest = young.filter(p => p !== last);
  if (headline) add([headline], 1);
  add(leads, room);
  add(rest.filter(p => p.tag === 'urgent').slice(0, 2), room);
  for (const p of rest) if (!out.some(q => q.desk === p.desk)) add([p], room);
  add(rest, room);
  add(old.filter(p => !light(p)), FEWEST - (last ? 1 : 0));
  if (last) out.push(last);
  return out.map(p => {
    const s = big.find(b => b.lead === p);
    return s ? { id: p.code, more: s.more.map(q => q.code) } : { id: p.code };
  });
}

// every post of the last 48 hours that has a headline to show, newest first
function candidates(raw, cache, now) {
  return P.read(raw, now).filter(l => l.post && l.ts && now - l.ts < 48 * HOUR).reverse().map(({ post, ts }) => {
    const code = P.bbCode(post.id), e = cache[code] || {};
    const title = post.text || post.label || e.title || '';
    return { code, ts, tag: post.tag, desk: e.desk || '', title, about: e.ai || e.sum || '', words: wordsOf(title) };
  }).filter((p, i, all) => p.title && all.findIndex(q => q.code === p.code) === i);
}

async function main() {
  const now = Date.now();
  const cache = JSON.parse(fs.readFileSync(path.join(__dirname, 'share-cache.json'), 'utf8'));
  let before = {};
  try { before = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* the first run */ }
  const posts = candidates(fs.readFileSync(path.join(ROOT, 'posts.txt'), 'utf8'), cache, now);

  // ask Claude only when there is a post it has not read
  let read = before.read;
  if (!read || posts.some(p => !read.posts.includes(p.code))) {
    const answer = posts.length ? await ai.groupStories(posts) : null;
    read = answer && Object.assign({ posts: posts.map(p => p.code) }, answer);
  }
  const titles = Object.values(cache).map(e => String(e.title || ''));
  const stories = pick(posts, read || byWords(posts, titles), now);
  fs.writeFileSync(OUT, JSON.stringify(Object.assign({
    note: "Today's brief. Written by tools/build-brief.js, don't edit. Posts are named by their share code.",
    stories
  }, read ? { read } : {}), null, 1) + '\n');
  console.log("today's brief: " + stories.length + ' stories, ' + stories.filter(s => s.more).length + ' of them big, sorted by ' + (read ? 'Claude' : 'the word rules') + ' (' + ai.report() + ')');
}

module.exports = { pick, byWords, candidates, wordsOf };
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
