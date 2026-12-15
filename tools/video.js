// ── BLACK BRIEF: VIDEO LINKS (Dec 2026) ──
// Which links are videos the site can play in its own drawer, and how to look
// up a video's title, channel, length and still frame.
// Used by tools/build-share.js (lookups, share pages) and tools/build-rss.js.
// index.html has its own copy of videoOf(): the two MUST read links the same way.
//
// Sites: YouTube, Vimeo and Rumble. Any other link stays an article card.
// Nothing here needs a key or an account: every lookup reads what the site
// publishes openly for link previews.
'use strict';

const YT_HOSTS = /^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com)$/;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

// "754", "754s", "12m34s", "1h2m3s" → seconds (0 if none)
function seconds(v) {
  const s = String(v || '').trim();
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!m || !s) return 0;
  return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
}

// → { site, id, start, hash? } or null when the link is not a playable video
function videoOf(url) {
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split('/').filter(Boolean);
  const start = seconds(u.searchParams.get('t') || u.searchParams.get('start') || (u.hash.match(/t=([0-9hms]+)/i) || [])[1]);
  if (host === 'youtu.be') {
    return YT_ID.test(segs[0] || '') ? { site: 'youtube', id: segs[0], start } : null;
  }
  if (YT_HOSTS.test(host)) {
    let id = u.searchParams.get('v');
    if (!id && /^(live|shorts|embed|v)$/.test(segs[0] || '')) id = segs[1];
    return YT_ID.test(id || '') ? { site: 'youtube', id, start } : null;
  }
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    let i = -1;
    for (let k = segs.length - 1; k >= 0; k--) if (/^\d{5,}$/.test(segs[k])) { i = k; break; }
    if (i === -1) return null;
    const hash = u.searchParams.get('h') || (/^[0-9a-f]{6,}$/i.test(segs[i + 1] || '') ? segs[i + 1] : '');
    return { site: 'vimeo', id: segs[i], start, hash };
  }
  if (host === 'rumble.com' || host === 'www.rumble.com') {
    // a watch page (rumble.com/v6abcd-some-title.html) or a player link
    // (rumble.com/embed/v5xyz/). A watch page's player id is looked up.
    if (segs[0] === 'embed' && /^v[a-z0-9]+$/i.test(segs[1] || '')) return { site: 'rumble', id: segs[1], start, embed: segs[1] };
    if (/^v[a-z0-9]+-.+\.html$/i.test(segs[0] || '') && segs.length === 1) return { site: 'rumble', id: segs[0].split('-')[0], start };
    return null;
  }
  return null;
}

const SITE_NAME = { youtube: 'youtube', vimeo: 'vimeo', rumble: 'rumble' };

// "PT1H12M40S" → 4360
function isoSeconds(s) {
  const m = String(s || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  return Math.round((Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0));
}

// 4360 → "1 hr 12 min", 380 → "6 min", 45 → "45 sec"
function lengthText(sec) {
  sec = Math.round(Number(sec) || 0);
  if (sec <= 0) return '';
  if (sec < 60) return sec + ' sec';
  const all = Math.round(sec / 60), h = Math.floor(all / 60), m = all % 60;
  if (!h) return m + ' min';
  return h + ' hr' + (m ? ' ' + m + ' min' : '');
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
async function get(url, extra, ms) {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(ms || 8000),
      headers: Object.assign({ 'user-agent': UA, 'accept-language': 'en-US,en;q=0.8' }, extra || {})
    });
    return { status: r.status, text: r.ok ? (await r.text()).slice(0, 4000000) : '' };
  } catch (e) { return { status: 0, text: '' }; }
}
function json(t) { try { return JSON.parse(t); } catch (e) { return null; } }
function unescapeJson(s) { return json('"' + String(s) + '"') || ''; }
function decode(s) {
  return String(s || '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function meta(html, prop) {
  const m = html.match(new RegExp('<meta[^>]+(?:property|name|itemprop)=["\']' + prop + '["\'][^>]*content=["\']([^"\']*)["\']', 'i')) ||
    html.match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name|itemprop)=["\']' + prop + '["\']', 'i'));
  return m ? decode(m[1]).trim() : '';
}
// the first schema.org VideoObject on a page, if any
function videoObject(html) {
  const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const j = json(m[1].trim());
    const list = [].concat(j && j['@graph'] ? j['@graph'] : j || []);
    for (const o of list) if (o && /VideoObject/i.test(String(o['@type']))) return o;
  }
  return null;
}

// What the card needs: { title, author, dur, image, embed?, noembed? }.
// Returns null when no answer came (try again next run), { gone: true } when
// the video does not exist any more.
async function lookupVideo(v, url) {
  if (v.site === 'youtube') {
    const watch = 'https://www.youtube.com/watch?v=' + v.id;
    const o = await get('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(watch));
    if (o.status === 404 || o.status === 400) return { gone: true };
    const oj = json(o.text) || {};
    // the public watch page carries the length; the oEmbed answer does not.
    // YouTube sometimes answers GitHub's machines with a "confirm you're not
    // a bot" page instead: ask again a little later, then leave the length
    // for the next run (lengthLater).
    let html = '';
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise(r => setTimeout(r, 2500 * i));
      html = (await get(watch, { cookie: 'CONSENT=YES+1; SOCS=CAI' }, 15000)).text; // a big page: allow it time
      if (/"lengthSeconds":"\d+"/.test(html)) break;
    }
    // no length on the page at all (a bot check, a slow answer, an odd page):
    // look again on a later run. A live stream says "lengthSeconds":"0".
    const noLength = !/"lengthSeconds":"\d+"/.test(html);
    const out = {
      title: oj.title || meta(html, 'og:title'),
      author: oj.author_name || unescapeJson((html.match(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/) || [])[1]),
      dur: Number((html.match(/"lengthSeconds":"(\d+)"/) || [])[1]) || isoSeconds(meta(html, 'duration')) || 0,
      image: 'https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg'
    };
    // YouTube will not play these on other sites (the owner turned that off,
    // or the video is age-restricted): the drawer then offers YouTube instead
    if (o.status === 401 || o.status === 403 || /"playableInEmbed":false/.test(html) ||
      /"status":"(AGE_CHECK_REQUIRED|CONTENT_CHECK_REQUIRED)"/.test(html) ||
      /"reason":"[^"]*(confirm your age|age-restricted|inappropriate for some users)/i.test(html)) out.noembed = true;
    if (!out.title && !html) return null;
    if (!out.dur && noLength) out.lengthLater = true;
    return out;
  }
  if (v.site === 'vimeo') {
    const o = await get('https://vimeo.com/api/oembed.json?width=1280&url=' + encodeURIComponent(url));
    if (o.status === 404) return { gone: true };
    if (o.status === 403) return { title: '', author: '', dur: 0, image: '', noembed: true };
    const j = json(o.text);
    if (!j) return null;
    return { title: j.title || '', author: j.author_name || '', dur: Number(j.duration) || 0, image: j.thumbnail_url || '' };
  }
  if (v.site === 'rumble') {
    // Rumble's oEmbed service first, then the page itself (schema.org data)
    const o = await get('https://rumble.com/api/Media/oembed.json?url=' + encodeURIComponent(url));
    const j = json(o.text);
    const embed = (String(j && j.html || '').match(/rumble\.com\/embed\/(v[a-z0-9]+)/i) || [])[1] || v.embed || '';
    if (j && embed) {
      return { title: j.title || '', author: j.author_name || '', dur: Number(j.duration) || 0, image: j.thumbnail_url || '', embed };
    }
    const p = await get(url);
    if (p.status === 404 || p.status === 410) return { gone: true };
    const vo = videoObject(p.text);
    const e2 = (String(vo && vo.embedUrl || '').match(/embed\/(v[a-z0-9]+)/i) || [])[1] || embed;
    if (!e2) return null;
    const au = vo && vo.author;
    return {
      title: (vo && vo.name) || meta(p.text, 'og:title'),
      author: (au && (au.name || (au[0] && au[0].name))) || '',
      dur: isoSeconds(vo && vo.duration),
      image: [].concat((vo && vo.thumbnailUrl) || meta(p.text, 'og:image'))[0] || '',
      embed: e2
    };
  }
  return null;
}

module.exports = { videoOf, lookupVideo, lengthText, isoSeconds, seconds, SITE_NAME };
