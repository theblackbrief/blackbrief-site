// ── BLACK BRIEF: SHARE PICTURES ──
// Called by tools/build-share.js. Draws the picture a shared link shows in
// Messages, WhatsApp, Slack and the like: the post itself, set in the site's
// own look, saved as /cards/<code>.png (1200 x 630, the size those apps expect).
//
// The look, as on the site: black page, a small mono label line (source,
// stamp, /desk), the headline in Source Serif, a hairline, the name.
// One accent colour at most: red for urgent and headline posts, amber for
// other stamps and editorials, the desk colour on the desk's slash.
//
// How: each picture is a small web page drawn by the Chrome that GitHub's
// machines already have, then saved as a screenshot. No extra installs. The
// typefaces are kept in tools/fonts so every picture looks the same.
// A picture is only redrawn when its wording, desk or tag changes; pictures of
// posts that have left the feed are deleted.
// If Chrome is missing or a picture fails, that post simply keeps the old
// shared Black Brief image. Nothing else is affected.
//
// The top-right corner is left empty on purpose: Messages puts its own ✕
// there while a link is being written, so the whole label line sits on the left.
//
// Same rules as the site: no pictures or avatars from X; emoji are left out
// (the machine has no emoji typeface, they would show as empty boxes).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const FONTS = path.join(__dirname, 'fonts');
const W = 1200, H = 630;

// colours, dark mode (as in assets/site.css)
const DESK_COLOUR = { world: '#d8f05a', politics: '#a58cff', money: '#79d4e6', tech: '#4fa8ff', anomaly: '#ff7ae0' };
const INK = '#f2f2f2', SUB = '#b4b4b4', MUTED = '#8c8c8c', LINE = '#262626';
const BRAND_RED = '#cc2222', RED = '#ff4040', AMBER = '#ffaa00';

// KICKER: same rule as wireSplit() in index.html
const KICK_RE = /^[^A-Za-z0-9"'“‘@#$(\[]{0,8}(BREAKING NEWS|BREAKING|JUST IN|NEW|UPDATE|DEVELOPING|ALERT|LATEST|EXCLUSIVE|URGENT|HAPPENING NOW|WATCH)(?:\s*:\s*|\s+[-–—|]\s+)/i;
function kickSplit(t) {
  const m = t.match(KICK_RE);
  if (!m) return { k: '', t };
  const rest = t.slice(m[0].length).trim();
  if (rest.length < 12) return { k: '', t };
  return { k: m[1].toLowerCase(), t: rest };
}

function noEmoji(s) {
  return String(s)
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')          // flags
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[‍︎️⃣]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fontUrl(f) { return 'file://' + path.join(FONTS, f).split(path.sep).join('/'); }

// What goes on the picture, or null when there is nothing worth drawing
// (that post keeps the shared Black Brief image).
//   post: as parse() in build-share.js; entry: its share-cache.json entry
function content(post, entry, handle, domain) {
  const desk = entry.desk || '';
  const tag = post.tag || '';
  // the stamp, as on the site's row: red for urgent and headline, amber for the rest
  const stamp = !tag || DESK_COLOUR[tag] ? null
    : { text: tag, colour: tag === 'urgent' || tag === 'headline' ? RED : AMBER };
  if (post.kind === 'editorial') {
    const t = noEmoji(post.text);
    return t ? { top: 'blackbrief §', topColour: AMBER, desk: '', stamp, kicker: '', text: t } : null;
  }
  if (post.kind === 'tweet') {
    let t = String(entry.title || '');
    const pre = /^@[A-Za-z0-9_]+:\s*/;
    if (!pre.test(t)) return null; // no wording from X (lookup failed or deleted)
    t = noEmoji(t.replace(pre, ''));
    const w = kickSplit(t);
    if (!w.t) return null;
    if (entry.media === 'video') {
      // an X post with a video is drawn like a video, with X's still frame
      // when there is one (the play button alone when there is none)
      const len = lengthText(entry.dur);
      return {
        top: handle, desk, stamp, text: w.t,
        kicker: w.k || 'video' + (len ? ' · ' + len : ''),
        video: true, clock: entry.dur ? clock(entry.dur) : '', still: String(entry.still || ''), still2: ''
      };
    }
    return { top: handle, desk, stamp, kicker: w.k, text: w.t };
  }
  if (post.kind === 'article') {
    const t = noEmoji(post.label || entry.title || '');
    return t ? { top: domain, desk, stamp, kicker: '', text: t } : null;
  }
  if (post.kind === 'video') {
    // VIDEO PICTURES: the still frame with a play button and the length on
    // the left, the kicker and title on the right. The still is fetched by
    // build-share.js and handed over as stillData just before drawing;
    // without a title there is nothing worth drawing.
    const t = noEmoji(post.label || entry.title || '');
    if (!t) return null;
    const v = post.video || {};
    const len = lengthText(entry.dur);
    return {
      top: noEmoji(entry.author || '') || domain, desk, stamp, text: t,
      kicker: (entry.dur >= 20 * 60 ? 'long-form' : 'video') + (len ? ' · ' + len : ''),
      video: true, clock: entry.dur ? clock(entry.dur) : '',
      still: v.site === 'youtube' ? 'https://i.ytimg.com/vi/' + v.id + '/maxresdefault.jpg' : String(entry.image || ''),
      still2: v.site === 'youtube' ? 'https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg' : ''
    };
  }
  return null;
}
function lengthText(sec) {
  sec = Math.round(Number(sec) || 0);
  if (sec <= 0) return '';
  if (sec < 60) return sec + ' sec';
  const all = Math.round(sec / 60), h = Math.floor(all / 60), m = all % 60;
  return h ? h + ' hr' + (m ? ' ' + m + ' min' : '') : m + ' min';
}
function clock(sec) {
  sec = Math.round(Number(sec) || 0);
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60;
  const p = n => (n < 10 ? '0' : '') + n;
  return h ? h + ':' + p(m) + ':' + p(x) : m + ':' + p(x);
}

function html(c) {
  const deskCol = DESK_COLOUR[c.desk] || MUTED;
  const accent = c.stamp ? c.stamp.colour : RED;
  const sep = '<i class="dot">·</i>';
  const labels = [`<span class="who">${esc(c.top)}</span>`];
  if (c.stamp) labels.push(`<span class="stamp">${esc(c.stamp.text)}</span>`);
  if (c.desk) labels.push(`<span class="desk"><b>/</b>${esc(c.desk)}</span>`);
  const still = !c.video ? '' : `<div class="still">${c.stillData ? `<img src="${c.stillData}"/>` : ''}`
    + '<svg viewBox="0 0 68 68"><circle cx="34" cy="34" r="32" fill="rgba(0,0,0,.55)" stroke="#fff" stroke-width="2"/><path d="M28 22 48 34 28 46Z" fill="#fff"/></svg>'
    + (c.clock ? `<span class="len">${esc(c.clock)}</span>` : '') + '</div>';
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>
@font-face{font-family:'Zilla Slab';font-weight:700;src:url('${fontUrl('ZillaSlab-Bold.ttf')}')}
@font-face{font-family:'Source Serif 4';font-weight:300 900;src:url('${fontUrl('SourceSerif4.ttf')}')}
@font-face{font-family:'IBM Plex Mono';font-weight:400;src:url('${fontUrl('IBMPlexMono-Regular.woff2')}')}
@font-face{font-family:'IBM Plex Mono';font-weight:600;src:url('${fontUrl('IBMPlexMono-SemiBold.woff2')}')}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;background:#000;overflow:hidden}
/* placed within the page, never the window (headless Chrome's window can be shorter) */
.page{position:absolute;inset:0;display:flex;flex-direction:column;padding:52px 64px 44px}
.mono{font-family:'IBM Plex Mono';font-size:22px;letter-spacing:.08em;text-transform:uppercase;color:${SUB};white-space:nowrap}
.top{display:flex;align-items:baseline;min-width:0}
.top .who{overflow:hidden;text-overflow:ellipsis;min-width:0;color:${c.topColour || SUB}}
.top .dot{font-style:normal;margin:0 16px;flex-shrink:0;color:${MUTED}}
.top .stamp{flex-shrink:0;font-weight:600;color:${accent}}
.top .desk{flex-shrink:0;color:${INK}}
.top .desk b{font-weight:400;color:${deskCol}}
.body{flex:1;display:flex;align-items:center;gap:44px;min-height:0;padding:28px 0}
.mid{flex:1;display:flex;flex-direction:column;justify-content:safe center;height:100%;min-width:0}
.kicker{color:${accent};font-weight:600;margin-bottom:16px}
.text{font-family:'Source Serif 4';font-weight:600;color:${INK};line-height:1.22;letter-spacing:-.005em;overflow-wrap:anywhere;text-wrap:balance}
.still{position:relative;flex:0 0 520px;height:293px;background:#111;overflow:hidden}
.still img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.8}
.still svg{position:absolute;left:50%;top:50%;width:88px;height:88px;margin:-44px 0 0 -44px}
.still .len{position:absolute;right:10px;bottom:10px;padding:4px 8px;background:rgba(0,0,0,.85);color:#fff;font-family:'IBM Plex Mono';font-size:18px;letter-spacing:.04em}
.foot{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid ${LINE};padding-top:20px}
.brand{font-family:'Zilla Slab';font-weight:700;font-size:34px;line-height:1;color:#fff}
.brand b{color:${BRAND_RED};margin:0 .12em}
.site{text-transform:none;letter-spacing:.04em;font-size:20px;color:${MUTED}}
</style></head><body><div class="page">
<div class="top mono">${labels.join(sep)}</div>
<div class="body">${still}<div class="mid" id="mid">${c.kicker ? `<div class="kicker mono">${esc(c.kicker)}</div>` : ''}<div class="text" id="t">${esc(c.text)}</div></div></div>
<div class="foot"><span class="brand">the<b>/</b>black brief</span><span class="site mono">theblackbrief.com</span></div>
</div>
<script>
// the largest size at which the wording fits; past the smallest, cut with …
(document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
  var t = document.getElementById('t'), mid = document.getElementById('mid');
  var fits = function () { return mid.scrollHeight <= mid.clientHeight; };
  var s = ${c.video ? 48 : 64}, least = ${c.video ? 28 : 32};
  t.style.fontSize = s + 'px';
  while (s > least && !fits()) { s -= 2; t.style.fontSize = s + 'px'; }
  var words = t.textContent.split(' ');
  while (words.length > 1 && !fits()) { words.pop(); t.textContent = words.join(' ') + ' …'; }
  document.body.setAttribute('data-ready', '1');
});
</script>
</body></html>`;
}

function findChrome() {
  const names = [process.env.CHROME, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean);
  for (const n of names) {
    if (n.includes('/')) { if (fs.existsSync(n)) return n; continue; }
    const r = spawnSync('which', [n], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

function render(chrome, page, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-card-'));
  const file = path.join(tmp, 'card.html');
  fs.writeFileSync(file, page);
  const shot = path.join(tmp, 'card.png');
  spawnSync(chrome, [
    '--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--allow-file-access-from-files', '--virtual-time-budget=4000', '--window-size=' + W + ',' + H,
    '--user-data-dir=' + path.join(tmp, 'profile'), '--screenshot=' + shot, 'file://' + file
  ], { timeout: 45000, stdio: 'ignore' });
  let ok = false;
  try { ok = fs.statSync(shot).size > 2000; } catch (e) {}
  if (ok) fs.copyFileSync(shot, out);
  fs.rmSync(tmp, { recursive: true, force: true });
  return ok;
}

module.exports = { content, html, findChrome, render, W, H };
