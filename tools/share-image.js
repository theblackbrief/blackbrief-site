// ── BLACK BRIEF: SHARE PICTURES (Dec 2026) ──
// Called by tools/build-share.js. Draws the picture a shared link shows in
// Messages, WhatsApp, Slack and the like: the post itself, set in the site's
// own look (black card, Source Serif wording, red kicker, desk colour), saved
// as /cards/<code>.png (1200 x 630, the size those apps expect).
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
// there while a link is being written (Dec 7, 2026), so the desk sits on
// the left after the handle.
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

// desk colours, dark mode (as in index.html)
const DESK_COLOUR = { world: '#d8f05a', politics: '#a58cff', money: '#79d4e6', tech: '#4fa8ff', anomaly: '#ff7ae0' };
const RED = '#cc2222', URGENT = '#ff3333', AMBER = '#ffaa00';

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
  const edge = tag === 'urgent' ? URGENT : tag === 'headline' ? RED
    : post.kind === 'editorial' ? AMBER : (tag && DESK_COLOUR[tag] === undefined) ? AMBER : '';
  if (post.kind === 'editorial') {
    const t = noEmoji(post.text);
    return t ? { top: 'blackbrief §', topColour: AMBER, desk: '', kicker: '', text: t, edge, centredTop: true } : null;
  }
  if (post.kind === 'tweet') {
    let t = String(entry.title || '');
    const pre = /^@[A-Za-z0-9_]+:\s*/;
    if (!pre.test(t)) return null; // no wording from X (lookup failed or deleted)
    t = noEmoji(t.replace(pre, ''));
    const w = kickSplit(t);
    if (!w.t) return null;
    return { top: handle, desk, kicker: w.k, text: w.t, edge };
  }
  if (post.kind === 'article') {
    const t = noEmoji(post.label || entry.title || '');
    return t ? { top: domain, desk, kicker: '', text: t, edge } : null;
  }
  if (post.kind === 'video') {
    // VIDEO PICTURES (Dec 2026): the still frame with a play button and the
    // length on the left, the kicker and title on the right. The still is
    // fetched by build-share.js and handed over as stillData just before
    // drawing; without a title there is nothing worth drawing.
    const t = noEmoji(post.label || entry.title || '');
    if (!t) return null;
    const v = post.video || {};
    const len = lengthText(entry.dur);
    return {
      top: noEmoji(entry.author || '') || domain, desk, text: t, edge,
      kicker: (entry.dur >= 20 * 60 ? 'long-form' : 'video') + (len ? ' // ' + len : ''),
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
  const deskCol = DESK_COLOUR[c.desk] || '#999';
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>
@font-face{font-family:'Zilla Slab';font-weight:400;src:url('${fontUrl('ZillaSlab-Regular.ttf')}')}
@font-face{font-family:'Zilla Slab';font-weight:700;src:url('${fontUrl('ZillaSlab-Bold.ttf')}')}
@font-face{font-family:'Source Serif 4';font-weight:300 900;src:url('${fontUrl('SourceSerif4.ttf')}')}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;background:#000;overflow:hidden}
body{position:relative} /* the card is placed within the page, never the window (headless Chrome's window can be shorter) */
.card{position:absolute;left:28px;top:28px;right:28px;bottom:28px;background:#070707;border:1.5px solid rgba(255,255,255,0.15);border-radius:6px;display:flex;flex-direction:column;padding:30px 48px 28px}
.card.edge{border-left:9px solid ${c.edge || 'transparent'}}
.top{display:flex;justify-content:flex-start;align-items:baseline;font-family:'Zilla Slab';font-weight:700;font-size:22px;letter-spacing:.2em;text-transform:uppercase;color:#bbb;white-space:nowrap}
.top.centred{justify-content:center;letter-spacing:.28em}
.top .who{overflow:hidden;text-overflow:ellipsis;min-width:0;color:${c.topColour || '#bbb'}}
.top .desk{color:${deskCol};letter-spacing:.14em;flex-shrink:0}
.top .sep{color:#555;margin:0 14px;flex-shrink:0}
.mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:0;padding:30px 0}
.kicker{font-family:'Zilla Slab';font-weight:700;font-size:22px;letter-spacing:.26em;text-transform:uppercase;color:${c.edge === URGENT ? URGENT : RED};margin-bottom:18px}
.text{font-family:'Source Serif 4';font-weight:600;color:#f2f2f2;text-align:center;line-height:1.3;overflow-wrap:anywhere;text-wrap:balance;max-width:100%}
.foot{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid rgba(255,255,255,0.08);padding-top:18px}
.brand{font-family:'Zilla Slab';font-weight:700;font-size:34px;color:#fff;letter-spacing:0}
.brand span{color:${RED}}
.site{font-family:'Zilla Slab';font-size:19px;letter-spacing:.2em;text-transform:uppercase;color:#888}
.vid{flex:1;display:flex;align-items:center;gap:40px;min-height:0;padding:26px 0}
.still{position:relative;flex:0 0 560px;height:315px;background:#111;border-radius:4px;overflow:hidden}
.still img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.75}
.still svg{position:absolute;left:50%;top:50%;width:96px;height:96px;margin:-48px 0 0 -48px}
.still .len{position:absolute;right:12px;bottom:12px;background:rgba(0,0,0,.82);color:#fff;font-family:'Zilla Slab';font-weight:700;font-size:22px;letter-spacing:.12em;padding:6px 10px;border-radius:3px}
.vid .mid{padding:0;align-items:flex-start;height:100%}
.vid .text{text-align:left}
</style></head><body>
<div class="card${c.edge ? ' edge' : ''}">
<div class="top${c.centredTop ? ' centred' : ''}"><span class="who">${esc(c.top)}</span>${c.desk ? `<span class="sep">//</span><span class="desk">/${esc(c.desk)}</span>` : ''}</div>
${c.video ? `<div class="vid"><div class="still">${c.stillData ? `<img src="${c.stillData}"/>` : ''}<svg viewBox="0 0 68 68"><circle cx="34" cy="34" r="32" fill="rgba(0,0,0,.55)" stroke="#fff" stroke-width="2"/><path d="M28 22 48 34 28 46Z" fill="#fff"/></svg>${c.clock ? `<span class="len">${esc(c.clock)}</span>` : ''}</div>` : ''}<div class="mid" id="mid">${c.kicker ? `<div class="kicker">${esc(c.kicker)}</div>` : ''}<div class="text" id="t">${esc(c.text)}</div></div>${c.video ? '</div>' : ''}
<div class="foot"><span class="brand">the <span>/</span> black brief</span><span class="site">theblackbrief.com</span></div>
</div>
<script>
// largest size (60px down to 30px) at which the wording fits; past that, cut with …
(document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
  var t = document.getElementById('t'), mid = document.getElementById('mid');
  var room = function () { return mid.clientHeight - 60 - (t.previousElementSibling ? t.previousElementSibling.offsetHeight + 18 : 0); };
  var s = ${c.video ? 46 : 60};
  t.style.fontSize = s + 'px';
  while (s > ${c.video ? 26 : 30} && t.scrollHeight > room()) { s -= 2; t.style.fontSize = s + 'px'; }
  if (t.scrollHeight > room()) {
    var words = t.textContent.split(' ');
    while (words.length > 1 && t.scrollHeight > room()) { words.pop(); t.textContent = words.join(' ') + ' …'; }
  }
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
