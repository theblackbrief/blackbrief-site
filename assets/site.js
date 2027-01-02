(function(){
'use strict';
var aLimit=24; // posts shown at first, and how many more each "show more" adds
var POLL_MS=180000; // how often to check for new posts while the page is visible
var GH='https'+'://raw.githubusercontent.com/theblackbrief/blackbrief-site/main/posts.txt';
var TW='https'+'://platform.twitter.com/widgets.js';
var ML='https'+'://api.microlink.io?url=';
var KNOWN_TAGS=['urgent','sus'];
var EXPIRE_MS=24*60*60*1000; // #headline and #urgent fall back to a plain card after this
// optional timestamp the Shortcut adds to a line, e.g.  @2026-10-09T14:30:00-07:00
var TS_RE=/(?:^|\s)@(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)(?=\s|$)/;
// X's embeds are drawn in whichever look the page has (see DISPLAY in <head>)
function xTheme(){return document.documentElement.classList.contains('bb-light')?'light':'dark';}
var feed=document.getElementById('black-brief-feed');
var hs=document.getElementById('bb-headline-slot');
var bh=document.getElementById('bb-brief-head');
var bl=document.getElementById('bb-brief-list');
var be=document.getElementById('bb-brief-end');
var aw=document.getElementById('bb-archive-wrap');
var af=document.getElementById('bb-archive-feed');
var btn=document.getElementById('bb-archive-btn');
var pill=document.getElementById('bb-new-pill');
var shell=document.getElementById('bb-sticky-shell');
var fb=document.getElementById('bb-filter-bar');
var activeFilter=null; // set by tapping a ticker item: 'today','urgent','sus' or a desk ('desk:money')

// ── STATE ──
var allLines=[];        // every post line, newest first
var pendingLines=null;  // newer copy of the feed waiting behind the pill
var archCount=0;  // older posts beyond the first aLimit
var shownOlder=0; // how many of them "show more" has revealed
var totalCount=0;
var bbSyncTime=0;
var postParam=new URLSearchParams(window.location.search).get('post');
// SHORT SHARE LINKS: theblackbrief.com/p/<code>/ is a small preview
// page built by GitHub (tools/build-share.js) that forwards here with ?post=.
// If that page is not built yet, 404.html forwards here with ?p=<code> instead.
var postCode=new URLSearchParams(window.location.search).get('p');
// MUST stay identical to bbCode() in tools/build-share.js
function bbCode(id){
var h=0x811c9dc5;
for(var i=0;i<id.length;i++){h^=id.charCodeAt(i);h=Math.imul(h,0x01000193);}
return (h>>>0).toString(36);
}
// A link from the RSS feed also carries from=rss (tools/build-rss.js). It is
// counted once, then taken out of the address bar.
var fromRss=new URLSearchParams(window.location.search).get('from')==='rss';
if(fromRss){
bbCount('arrived-from-rss');
dropParams(['from']);
}
var permalinkDone=false;
var lastSig='';
var inPlace=null; // the card whose video is playing in the page

function clearEl(el){while(el.firstChild)el.removeChild(el.firstChild);}

// SHOW MORE: the older posts are all built (so a shared link or the ticker
// can reach any of them) but only the first shownOlder are on show.
function showOlder(){
var cs=af.children,n=0,i,next=false;
for(i=0;i<cs.length;i++)if(cs[i].__bbKey)cs[i].hidden=n++>=shownOlder;
// a day line hides with the post below it
for(i=cs.length-1;i>=0;i--){if(cs[i].__bbKey)next=cs[i].hidden;else cs[i].hidden=next;}
var left=archCount-shownOlder;
btn.hidden=left<=0;
btn.textContent='show more // '+left+' older transmission'+(left===1?'':'s');
}
// reveal enough older posts to include el (no-op for posts already on show)
function revealOlder(el){
var c=el.closest('#bb-archive-feed>*');
if(!c||!c.hidden)return;
var cs=af.children,n=0;
for(var i=0;i<cs.length&&cs[i]!==c;i++)if(cs[i].__bbKey)n++;
shownOlder=Math.ceil((n+1)/aLimit)*aLimit;
showOlder();
}

btn.addEventListener('click',function(){
if(!shownOlder)bbCount('archives'); // same name as before, so the counts stay comparable
shownOlder+=aLimit;
showOlder();
});

// TAGS: a label starts at a # with a space before it and runs to the end of
// the line (or the next " #"), so "#uh oh" is one label. A # inside a link
// ("...#section") is not a tag. A title added after a label ("#urgent | my
// title") is not part of it. Same rules as tools/posts.js.
var TAG_ZONE=/\s+#[^\s#].*$/;
function tagsOf(l){
var m=String(l).match(TAG_ZONE);
if(!m)return[];
return m[0].split(' | ')[0].split(/\s+#/).map(function(t){return t.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}).filter(Boolean);
}
function getTag(l){
var tags=tagsOf(l);
if(tags.indexOf('headline')!==-1)return'headline';
if(tags.indexOf('urgent')!==-1)return'urgent';
if(tags.indexOf('sus')!==-1)return'sus';
return tags.length?tags[0]:null;
}

function stampClass(t){
if(t==='urgent')return'stamp-urgent';
if(t==='sus')return'stamp-sus';
return'stamp-custom';
}

// 'urgent' | 'sus' | 'custom' | 'none'
function borderTagOf(tag){
if(!tag||tag==='headline')return'none';
return KNOWN_TAGS.indexOf(tag)!==-1?tag:'custom';
}

// Split a raw posts.txt line into its text, timestamp and the tag that is
// still in force. #headline and #urgent need a timestamp under 24h old;
// without one (older posts) they show as plain cards.
function prep(raw){
var m=raw.match(TS_RE);
var ts=m?Date.parse(m[1]):NaN;
var text=m?raw.replace(TS_RE,' ').replace(/\s+/g,' ').trim():raw;
var tag=getTag(text);
// a desk tag (#world, #politics...) only tells GitHub which desk to file the
// post under; it never shows as a stamp
if(tag&&DESKS&&DESKS.indexOf(tag)!==-1)tag=null;
if(tag==='headline'||tag==='urgent'){
var fresh=!isNaN(ts)&&(Date.now()-ts)<EXPIRE_MS;
if(!fresh)tag=null;
}
return{text:text,tag:tag,ts:ts};
}

// which timed tags are in force right now; changes when one expires
function timedSig(){
return allLines.map(prep).filter(function(p){return p.tag==='headline'||p.tag==='urgent';})
.map(function(p){return p.tag+p.text;}).join('\n');
}

function stripTags(l){return l.replace(TAG_ZONE,'').trim();}

function safeUrl(r){
try{
var u=new URL(r);
if(u.protocol!=='https:'&&u.protocol!=='http:')return null;
return u.href;
}catch(e){return null;}
}

// ── VIDEOS ──
// YouTube, Vimeo and Rumble links play in the site's own drawer.
// MUST read links the same way as videoOf() in tools/video.js.
// → {site,id,start,hash?,embed?} or null
var YT_HOSTS=/^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com)$/,YT_ID=/^[A-Za-z0-9_-]{11}$/;
function vidSeconds(v){
var s=String(v||'').trim();
if(/^\d+$/.test(s))return Number(s);
var m=s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
if(!m||!s)return 0;
return(Number(m[1])||0)*3600+(Number(m[2])||0)*60+(Number(m[3])||0);
}
function videoOf(url){
var u;
try{u=new URL(url);}catch(e){return null;}
var host=u.hostname.toLowerCase();
var segs=u.pathname.split('/').filter(Boolean);
var start=vidSeconds(u.searchParams.get('t')||u.searchParams.get('start')||(u.hash.match(/t=([0-9hms]+)/i)||[])[1]);
var id;
if(host==='youtu.be')return YT_ID.test(segs[0]||'')?{site:'youtube',id:segs[0],start:start}:null;
if(YT_HOSTS.test(host)){
id=u.searchParams.get('v');
if(!id&&/^(live|shorts|embed|v)$/.test(segs[0]||''))id=segs[1];
return YT_ID.test(id||'')?{site:'youtube',id:id,start:start}:null;
}
if(host==='vimeo.com'||host==='www.vimeo.com'||host==='player.vimeo.com'){
var i=-1;
for(var k=segs.length-1;k>=0;k--)if(/^\d{5,}$/.test(segs[k])){i=k;break;}
if(i===-1)return null;
var hash=u.searchParams.get('h')||(/^[0-9a-f]{6,}$/i.test(segs[i+1]||'')?segs[i+1]:'');
return{site:'vimeo',id:segs[i],start:start,hash:hash};
}
if(host==='rumble.com'||host==='www.rumble.com'){
if(segs[0]==='embed'&&/^v[a-z0-9]+$/i.test(segs[1]||''))return{site:'rumble',id:segs[1],start:start,embed:segs[1]};
if(segs.length===1&&/^v[a-z0-9]+-.+\.html$/i.test(segs[0]))return{site:'rumble',id:segs[0].split('-')[0],start:start};
}
return null;
}
// 4360 → "1 hr 13 min"
function vidLength(sec){
sec=Math.round(Number(sec)||0);
if(sec<=0)return'';
if(sec<60)return sec+' sec';
var all=Math.round(sec/60),h=Math.floor(all/60),m=all%60;
return h?h+' hr'+(m?' '+m+' min':''):m+' min';
}
// 4360 → "1:12:40", 845 → "14:05"
function vidClock(sec){
sec=Math.round(Number(sec)||0);
var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
var p=function(n){return(n<10?'0':'')+n;};
return h?h+':'+p(m)+':'+p(s):m+':'+p(s);
}

function isTw(url){return url.includes('twitter.com')||url.includes('x.com');}

function domain(url){
try{return new URL(url).hostname.replace('www.','');}catch(e){return'';}
}

function mkEl(tag,cls){
var e=document.createElement(tag);
if(cls)e.className=cls;
return e;
}

// VISIT COUNTER: an anonymous tick for a tap, e.g. bbCount('share'). Only
// the name is sent: no post, no person. Does nothing unless GoatCounter is
// switched on in index.html.
function bbCount(name){
try{
var g=window.goatcounter;
if(g&&g.count)g.count({path:'tap/'+name,title:name,event:true});
else(window.__bbCountQ=window.__bbCountQ||[]).push(name);
}catch(e){}
}
// ticks from before the counter's script arrived
setTimeout(function(){
var q=window.__bbCountQ||[];
window.__bbCountQ=[];
if(window.goatcounter&&window.goatcounter.count)q.forEach(bbCount);
},6000);

// TAPPABLE STAMPS: tapping a stamp shows every post with that tag
function mkStamp(t){
var e=mkEl('button','stamp '+stampClass(t));
e.type='button';
e.setAttribute('data-tag',t);
e.setAttribute('aria-label','show all '+t+' posts');
e.textContent=t.toUpperCase();
return e;
}

function mkShareBtn(id){
var b=mkEl('button','bb-share-btn');
b.textContent='§ share';
b.addEventListener('click',function(e){
e.stopPropagation();
bbCount('share');
var url='https'+'://theblackbrief.com/p/'+bbCode(id)+'/';
// SHARE SHEET: phones and tablets open the system share sheet;
// everything else copies the link, as before.
if(navigator.share&&window.matchMedia&&window.matchMedia('(pointer:coarse)').matches){
navigator.share({title:'the / black brief',url:url}).catch(function(err){
if(!err||err.name!=='AbortError')bbCopyLink(url,b);
});
return;
}
bbCopyLink(url,b);
});
return b;
}

function bbCopyLink(url,b){
if(navigator.clipboard&&navigator.clipboard.writeText){
navigator.clipboard.writeText(url).then(function(){
b.textContent='copied.';b.classList.add('bb-copied');
setTimeout(function(){b.textContent='§ share';b.classList.remove('bb-copied');},1500);
}).catch(function(){bbFallbackCopy(url,b);});
}else{bbFallbackCopy(url,b);}
}

function bbFallbackCopy(text,btn){
var ta=document.createElement('textarea');
ta.value=text;ta.style.cssText='position:fixed;top:-9999px;left:-9999px;opacity:0';
document.body.appendChild(ta);ta.focus();ta.select();
try{
document.execCommand('copy');
btn.textContent='copied.';btn.classList.add('bb-copied');
setTimeout(function(){btn.textContent='§ share';btn.classList.remove('bb-copied');},1500);
}catch(ex){btn.textContent='!';setTimeout(function(){btn.textContent='§ share';},1500);}
document.body.removeChild(ta);
}

// Staggered microlink fetch — small delay between calls to avoid mobile overload.
// Results are cached per URL so a live refresh never refetches.
var fetchQueue=0;
var titleCache={};
// The title GitHub already found (share-cache.json) comes first;
// microlink is only asked when there is none. Some sites (CNBC) refuse it.
// a bot-check page's title ("Verifying Device", "Just a moment...") is never
// shown; see isJunkTitle in tools/build-share.js, which this mirrors
var JUNK_WHOLE=/^(verifying device|verifying|just a moment|one moment,? please|please wait|access denied|attention required!?|are you a robot\??|are you a human\??|robot or human\??|security check|bot verification|human verification|captcha|pardon our interruption|request blocked|request rejected|blocked|forbidden|403 forbidden|403|404|404 not found|not found|page not found|error|ddos-guard|cloudflare|the sun|thesun\.co\.uk|no ?cookies|cookies?|cookie (consent|policy|settings|notice)|privacy (settings|consent|preferences)|consent)$/i;
var JUNK_START=/^(verifying (device|you are human|your browser)|just a moment\.\.\.|checking your browser|checking if the site connection|access to this page has been denied|please verify you are (a )?human|verify you are (a )?human|attention required! \| cloudflare|pardon our interruption)/i;
// a web address, file name ("Some-story-slug.html") or bare query ("nocookies?a=x") is not a headline either
var JUNK_FILE=/^(https?:\/\/\S+|\S+\.(s?html?|php|aspx?|jsp)|\S*[a-z0-9][-_]\S*[-_]\S*[-_]\S*|[^\s?]*\?[^\s=]*=\S*)$/i;
function isJunkTitle(t){
var s=String(t||'').replace(/\s+/g,' ').trim();
var head=s.split(/\s+[|–—-]\s+/)[0].replace(/[.…!\s]+$/,'');
return !s||JUNK_START.test(s)||JUNK_WHOLE.test(head)||JUNK_WHOLE.test(s.replace(/[.…!\s]+$/,''))||JUNK_FILE.test(s);
}
// a site name after the headline ("... | Daily Mail Online") is taken off;
// mirrors cleanTitle in tools/build-share.js
function cleanTitle(t){
var s=String(t||'').replace(/\s+/g,' ').trim();
for(var i=0;i<2;i++){
var m=s.match(/^(.{20,}?)\s+[|–—-]\s+([^|–—:"'“‘]{1,30})$/);
if(!m)break;
var w=m[2].trim().split(' ');
if(w.length>4||!w.every(function(x){return /^[A-Z0-9&.]/.test(x);}))break;
s=m[1].trim();
}
return s;
}
// a title GitHub only guessed from the address (guess: true) is used after
// microlink, not before it
function cachedTitle(url,real){var e=wire[bbCode(url)];if(real&&e&&e.guess)return '';var t=e&&e.title?String(e.title):'';return isJunkTitle(t)?'':t;}
// HEADLINE FROM THE ADDRESS: the last resort when no title can be
// found (Seattle Times refuses microlink). Mirrors slugTitle in tools/build-share.js.
function slugTitle(url){
var parts;
try{parts=new URL(url).pathname.split('/').filter(Boolean).reverse();}catch(e){return '';}
for(var i=0;i<parts.length;i++){
var s=parts[i];
try{s=decodeURIComponent(s);}catch(e){}
var w=s.replace(/\.(s?html?|php|aspx?|jsp)$/i,'').split(/[-_+\s]+/).filter(Boolean);
while(w.length&&/^(\d+|(?=\D*\d)[a-z0-9]{5,}|amp|index|story|article)$/i.test(w[w.length-1]))w.pop();
while(w.length&&/^\d+$/.test(w[0]))w.shift();
if(w.length<4||w.filter(function(x){return /^[a-z']+$/i.test(x);}).length<w.length*0.8)continue;
var t=w.join(' ').toLowerCase();
return t.charAt(0).toUpperCase()+t.slice(1);
}
return '';
}
function fetchTitle(url){
var known=cachedTitle(url,true);
if(known)return Promise.resolve(known);
if(titleCache[url])return titleCache[url];
var delay=fetchQueue*300;
fetchQueue++;
titleCache[url]=new Promise(function(resolve){
setTimeout(function(){
var opts={};
if(window.AbortSignal&&AbortSignal.timeout)opts.signal=AbortSignal.timeout(5000);
fetch(ML+encodeURIComponent(url),opts)
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
fetchQueue=Math.max(0,fetchQueue-1);
if(d&&d.status==='success'&&d.data&&d.data.title&&!isJunkTitle(d.data.title))resolve(cleanTitle(d.data.title));
else resolve(cachedTitle(url)||slugTitle(url)||null);
})
.catch(function(){fetchQueue=Math.max(0,fetchQueue-1);resolve(cachedTitle(url)||slugTitle(url)||null);});
},delay);
});
return titleCache[url];
}

function buildRichCard(url,tag,label){
var rp=mkEl('div','rich-preview tag-'+borderTagOf(tag));
rp.setAttribute('data-url',url);
var top=mkEl('div','rich-preview-top');
var rd=mkEl('div','rich-preview-domain');
rd.textContent=domain(url);
var rt=mkEl('div','rich-preview-title');
rt.textContent='';
top.appendChild(rd);
top.appendChild(rt);
rp.appendChild(top);
var ra=mkEl('div','rich-preview-action');
ra.textContent='external source';
rp.appendChild(ra);
if(label){
rt.textContent=label;
rt.classList.add('loaded');
}else{
fetchTitle(url).then(function(title){
rt.textContent=title||domain(url);
rt.classList.add('loaded');
});
}
return rp;
}

function buildEditorialCard(line,tag){
var borderTag=borderTagOf(tag);
var text=stripTags(line).replace(/^§\s*/,'').trim();
var ec=mkEl('div','editorial-card'+(borderTag!=='none'?' tag-'+borderTag:''));
var top=mkEl('div','editorial-top');
var sig=mkEl('div','editorial-sigil');
sig.textContent='blackbrief §';
var et=mkEl('div','editorial-text');
et.textContent=text;
top.appendChild(sig);
top.appendChild(et);
ec.appendChild(top);
var ef=mkEl('div','editorial-footer');
ef.textContent='§ editorial';
ec.appendChild(ef);
return ec;
}

// ── SCREENING CARDS ──
// A video link (YouTube, Vimeo, Rumble) is drawn as a row like any other:
// channel and age on top, the title, then "watch video", which plays it in
// the row (see PLAY IN PLACE). No player loads until then. As the top post
// it shows the player itself, ready to play. Tapping the title opens the
// panel, where its still frame shows if it can't play here.
// Title, channel, length and still frame come from tools/share-cache.json
// (tools/build-share.js looks them up). Until then the card shows what the
// link itself says.
var LONG_FORM_S=20*60; // "long-form" from 20 minutes up (the drawer's label)
function vidInfo(url){return wire[bbCode(url)]||{};}
function vidSite(v){return v?v.site:'';}
function vidStill(v,e){
if(e.image)return String(e.image);
if(v&&v.site==='youtube')return'https'+'://i.ytimg.com/vi/'+v.id+'/hqdefault.jpg';
return'';
}
// WATCH VIDEO: a video shows no picture in the feed, just one button under
// its headline, the same for every site: "▶ watch video · 4 min" (and
// "· from 1:23" when the link starts part-way in). While the video plays
// it reads "✕ close video". X often says a post has "media" but not which
// kind; that button says "+ view media", since it may be a picture.
function watchBtn(){
var b=mkEl('button','bb-watch');
b.type='button';
b.appendChild(mkEl('span','bb-watch-icon'));
b.appendChild(mkEl('span'));
labelWatch(b,'');
return b;
}
function watchText(dur,start){
var lt=vidLength(dur);
return'watch video'+(lt?' \u00b7 '+lt:'')+(start?' \u00b7 from '+vidClock(start):'');
}
function labelWatch(b,text){
if(text)b.__label=text;
var open=!!inPlace&&inPlace.contains(b);
var l=b.__label||'watch video';
b.setAttribute('aria-expanded',String(open));
b.firstChild.textContent=open?'\u2715':l==='view media'?'+':'\u25B6\uFE0E';
b.lastChild.textContent=open?'close '+l.split(' ')[1]:l;
}
function buildScreenCard(url,tag,ts,top){
var v=videoOf(url);
var borderTag=borderTagOf(tag);
var sc=mkEl('div','video-card screen-card'+(borderTag!=='none'?' tag-'+borderTag:''));
sc.setAttribute('data-video',url);
sc.__top=!!top;
var sh=mkEl('div','video-card-header');
sh.appendChild(mkEl('span','wire-who'));
var age=mkEl('span','wire-age');
setAge(age,'',ts);
sh.appendChild(age);
var db=mkEl('button','bb-desk-btn');
db.type='button';
db.hidden=true;
sh.appendChild(db);
sc.appendChild(sh);
sc.appendChild(wireBody());
sc.appendChild(watchBtn());
setScreen(sc);
return sc;
}
// fill in (or refresh) a screening card from share-cache.json
function setScreen(sc){
var url=sc.getAttribute('data-video'),v=videoOf(url),e=vidInfo(url);
var site=vidSite(v)||domain(url);
var t=e.title&&!isJunkTitle(e.title)?String(e.title):'';
var sig=[t,e.author,e.dur,e.embed,e.noembed].join('|');
if(sc.__screen===sig)return;
sc.__screen=sig;
sc.querySelector('.wire-who').textContent=e.author?String(e.author):site;
labelWatch(sc.querySelector('.bb-watch'),watchText(e.dur,v&&v.start));
if(sc.__top)topPlayer(sc,e.noembed?'':playerUrl(v,e),t);
var body=sc.querySelector('.wire-text');
body.className='wire-text '+(t?(t.length<=110?'wire-s':'wire-m'):'wire-none');
body.querySelector('span').textContent=t||'video // '+site;
}

// ── POST AGE ──
// The handle and age at the top of an X card ("@ap // 2h ago"), and the age
// on the top post. The age only shows on posts whose posts.txt line carries
// an @timestamp.
function twHandle(url){
try{
var seg=new URL(url).pathname.split('/')[1];
return seg&&seg!=='i'?'@'+seg.toLowerCase():'x.com';
}catch(e){return'x.com';}
}

function ago(ts){
if(!ts||isNaN(ts))return'';
var m=Math.round((Date.now()-ts)/60000);
if(m<0)return'';
if(m<1)return'just now';
if(m<60)return m+'m ago';
var h=Math.round(m/60);
if(h<24)return h+'h ago';
var d=Math.round(h/24);
return d<=30?d+'d ago':'';
}

// writes "label" or "label // 2h ago" and remembers both so the age can tick over
function setAge(el,label,ts){
el.setAttribute('data-bb-label',label);
if(ts&&!isNaN(ts))el.setAttribute('data-bb-ts',String(ts));
var a=ago(ts);
el.textContent=label+(a?' // '+a:'');
}

function refreshAges(){
var els=document.querySelectorAll('[data-bb-ts]');
for(var i=0;i<els.length;i++){
var a=ago(Number(els[i].getAttribute('data-bb-ts')));
els[i].textContent=els[i].getAttribute('data-bb-label')+(a?' // '+a:'');
}
var ws=document.querySelectorAll('[data-bb-when]');
for(var j=0;j<ws.length;j++)ws[j].textContent=whenText(Number(ws[j].getAttribute('data-bb-when')));
}
// TIMES: a post from today shows its age ("37m ago"), an older one
// the time it was posted ("4:31 pm"), in the reader's own time zone
function whenText(ts){
if(!ts||isNaN(ts))return'';
if(dayKey(ts)===dayKey(Date.now()))return ago(ts);
var d=new Date(ts),h=d.getHours(),m=d.getMinutes();
return (h%12||12)+':'+(m<10?'0':'')+m+(h<12?' am':' pm');
}
setInterval(refreshAges,60000);

// ── WIRE CARDS ──
// Every X post is drawn as our own card: handle and age, the curator's own
// title or else the post's wording (tools/posts.js takes a "BREAKING:" and the like off the front), and a bottom line saying what a tap shows. Tapping opens
// the real X post in the drawer.
// The wording and the media mark come from tools/share-cache.json, which
// tools/build-share.js keeps up to date each time posts.txt changes.
// A post added in the last minute or two is not in it yet: it shows
// "new transmission" until GitHub has looked it up (up to an hour). X's own
// embed is only the backup for when something really went wrong: the lookup
// failed, X no longer has the post, or the file itself could not be read.
var wire={},wireOk=false;
var WIRE_WAIT_MS=60*60*1000;
function wireJson(u){
return fetch(u+'?t='+Date.now(),{cache:'no-store'})
.then(function(r){return r.ok?r.json():null;})
.catch(function(){return null;});
}
function loadWire(){
return wireJson('/tools/share-cache.json').then(function(j){if(j){wire=j;wireOk=true;}});
}
// X's own wording, as GitHub looked it up (a title of the curator's own is
// kept on the card instead, in data-title)
function wireText(id){
var e=wire[bbCode(id)];
var t=e&&e.title?String(e.title):'';
var i=t.indexOf(': ');
if(t.charAt(0)==='@'&&i!==-1)t=t.slice(i+2);
return t.trim();
}
// DESKS: the subject desk GitHub filed a post under, or '' if none
var DESKS=['politics','world','money','tech','anomaly']; // same list as DESKS in tools/build-share.js
var DESK_MIN=3; // a desk with fewer posts than this stays out of the ticker
function wireDesk(id){
var e=id?wire[bbCode(id)]:null;
var d=e&&e.desk;
return DESKS.indexOf(d)!==-1?d:'';
}
function postDesk(p){return wireDesk(postId(p));}
// 'video' | 'image' | 'media' (has one, kind unknown) | ''
function wireMedia(id){
var e=wire[bbCode(id)];
var m=e&&e.media;
return m==='video'||m==='image'||m==='media'?m:'';
}
// the middle of a card: the wording
function wireBody(){
var body=mkEl('div','wire-text');
body.appendChild(mkEl('span'));
return body;
}
// fill in (or refresh) a card's wording and its "view ..." line
function setWire(tc){
var id=tc.getAttribute('data-wire-id');
var t=tc.getAttribute('data-title')||wireText(id),m=wireMedia(id);
var ts=Number(tc.getAttribute('data-wire-ts'))||0;
var pending=!t&&wireOk&&!wire[bbCode(id)]&&ts>0&&Date.now()-ts<WIRE_WAIT_MS; // not looked up yet
var dk=wireDesk(id);
var sig=t+'|'+m+'|'+(pending?1:0)+'|'+dk;
if(tc.__wire===sig)return;
tc.__wire=sig;
var body=tc.querySelector('.wire-text');
wireEmbed(tc,body,!t&&!pending);
body.className='wire-text '+(t?(t.length<=110?'wire-s':'wire-m'):pending?'wire-none wire-pending':'wire-none');
var sp=body.querySelector('span');
clearEl(sp);
if(pending)sp.appendChild(mkEl('i','bb-tick-dot'));
sp.appendChild(document.createTextNode(t||(pending?'new transmission':'')));
var cue=tc.querySelector('.wire-cue');
cue.classList.toggle('has-media',!!m);
// "watch video" or "view media", under the headline
var play=!t?'':m==='video'?'watch video':m==='media'?'view media':'';
var wl=tc.querySelector('.bb-watch');
if(!play&&wl){stopInPlace(tc);wl.parentNode.removeChild(wl);}
if(play){
if(!wl){wl=watchBtn();body.parentNode.appendChild(wl);}
labelWatch(wl,play);
}
if(tc.classList.contains('headline-card')){cue.textContent=play?'':'view '+(m||'post')+' »';return;}
cue.textContent=play?'':m; // a row's top line says "image"; the others have their button
// DESKS ON CARDS: "/money" on the top line (tap to see the whole desk).
var db=tc.querySelector('.bb-desk-btn');
if(db){
clearEl(db);
db.hidden=!dk;
db.setAttribute('data-desk',dk);
if(dk){deskMark(db,dk);db.setAttribute('aria-label','show the '+dk+' desk');}
}
}
// SAFETY NET: show X's own embed in place of the wording (lazily, like before)
function wireEmbed(tc,body,on){
var wrap=tc.querySelector('.tweet-wrap');
tc.classList.toggle('wire-embed',on);
if(on&&!wrap){
wrap=mkEl('div','tweet-wrap');
var u=tc.getAttribute('data-tweet');
if(tweetObserver){
wrap.setAttribute('data-tweet-url',u);
tweetObserver.observe(wrap);
}else{
var bq=mkEl('blockquote','twitter-tweet');
bq.setAttribute('data-theme',xTheme());
bq.setAttribute('data-align','center'); // CENTRED BACKUP EMBED
var a=mkEl('a');
a.href=u;
bq.appendChild(a);
wrap.appendChild(bq);
}
body.parentNode.insertBefore(wrap,body);
}else if(!on&&wrap){
if(tweetObserver)tweetObserver.unobserve(wrap);
wrap.parentNode.removeChild(wrap);
}
}
// LIVE: a post under an hour old is "fresh" and gets the green dot
function wireAge(tc){
var ts=Number(tc.getAttribute('data-wire-ts'))||0;
var age=ts?Date.now()-ts:Infinity;
tc.classList.toggle('wire-fresh',age>=0&&age<3600000);
}
function fillWire(){
var cs=document.querySelectorAll('.wire-card');
for(var i=0;i<cs.length;i++){setWire(cs[i]);wireAge(cs[i]);}
var vs=document.querySelectorAll('.screen-card');
for(var j=0;j<vs.length;j++)setScreen(vs[j]);
var ds=document.querySelectorAll('[data-desk-id]');
for(var k=0;k<ds.length;k++)setDesk(ds[k]);
}
// DESKS ON ARTICLE AND VIDEO CARDS: the same "/money" on the top line
// as an X card.
function setDesk(el){
var dk=wireDesk(el.getAttribute('data-desk-id'));
if(el.__bbDesk===dk)return;
el.__bbDesk=dk;
var vid=el.classList.contains('video-card');
var host=vid?el.querySelector('.video-card-header'):el;
if(!host)return;
var db=null;
for(var i=0;i<host.children.length;i++)if(host.children[i].classList.contains('bb-desk-btn'))db=host.children[i];
if(!db){
if(vid){ // the header's text goes in its own span so it can sit on the left
var lab=mkEl('span','wire-who');
while(host.firstChild)lab.appendChild(host.firstChild);
host.appendChild(lab);
}
db=mkEl('button','bb-desk-btn');
db.type='button';
host.appendChild(db);
}
clearEl(db);
db.hidden=!dk;
db.setAttribute('data-desk',dk);
if(dk){deskMark(db,dk);db.setAttribute('aria-label','show the '+dk+' desk');}
}
// SHARE INSIDE THE CARD: "§ share" joins the card's bottom line
// instead of floating in the gap underneath it.
function footShare(card,id){
var b=mkShareBtn(id);
var f=card.querySelector('.video-card-footer,.rich-preview-action,.editorial-footer');
if(!f){card.appendChild(b);return;}
var lab=mkEl('span');
while(f.firstChild)lab.appendChild(f.firstChild);
f.appendChild(lab);
f.appendChild(b);
}
function buildWireCard(url,tag,ts,label){
var borderTag=borderTagOf(tag);
var tc=mkEl('div','video-card tweet-card wire-card'+(borderTag!=='none'?' tag-'+borderTag:''));
tc.setAttribute('data-wire-id',url);
if(label)tc.setAttribute('data-title',label);
tc.setAttribute('data-wire-ts',isNaN(ts)?'':String(ts));
tc.setAttribute('data-tweet',url.replace('x.com','twitter.com').split('?')[0]);
var th=mkEl('div','video-card-header');
// the handle can shorten with "…" on a narrow card; the age never does
var who=mkEl('span','wire-who');
who.textContent=twHandle(url);
th.appendChild(who);
var age=mkEl('span','wire-age');
setAge(age,'',ts);
th.appendChild(age);
var db=mkEl('button','bb-desk-btn');
db.type='button';
db.hidden=true;
th.appendChild(db);
tc.appendChild(th);
tc.appendChild(wireBody());
var tf=mkEl('div','video-card-footer');
tf.appendChild(mkEl('span','wire-cue'));
tc.appendChild(tf);
setWire(tc);
wireAge(tc);
return tc;
}

// RHYTHM + DAY MARKERS. Runs after every redraw.
//  - the newest post in the feed runs full width in larger type
//  - a thin labelled line marks where each day starts: "today // sun oct 11"
// A post with no timestamp counts as the same day as the next dated post
// below it (the same rule housekeeping uses); with none below, "earlier".
var DOW=['sun','mon','tue','wed','thu','fri','sat'];
var MON=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function dayKey(ts){
if(!ts||isNaN(ts))return'';
var d=new Date(ts);
return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();
}
function dayMarker(ts){
var m=mkEl('div','bb-day');
var sp=mkEl('span');
if(!ts){sp.textContent='earlier';}
else{
var d=new Date(ts);
var label=DOW[d.getDay()]+' '+MON[d.getMonth()]+' '+d.getDate();
if(dayKey(ts)===dayKey(Date.now())){
var b=mkEl('b');
b.textContent='today';
sp.appendChild(b);
sp.appendChild(document.createTextNode(' // '+label));
}else sp.textContent=label;
}
m.appendChild(sp);
return m;
}
function dressFeed(){
var i;
var old=document.querySelectorAll('.bb-day');
for(i=0;i<old.length;i++)old[i].parentNode.removeChild(old[i]);
var cs=Array.prototype.slice.call(feed.querySelectorAll('.post-container')).concat(Array.prototype.slice.call(af.querySelectorAll('.post-container')));
// the day each card belongs to, worked out from the bottom up
var days=[],carry=0;
for(i=cs.length-1;i>=0;i--){
var ts=cs[i].__bbTs;
if(ts&&!isNaN(ts))carry=ts;
days[i]=carry;
}
var prev=null;
for(i=0;i<cs.length;i++){
var k=dayKey(days[i]);
if(k!==prev){cs[i].parentNode.insertBefore(dayMarker(days[i]),cs[i]);prev=k;}
}
showOlder();
placeTapHint();
}
// ONE-TIME HINT: a reader who has never opened a card sees
// "tap a card to open the post »" above the first card in the feed. It goes
// away for good (on that device) the first time they open one.
var TAP_KEY='bb-tapped';
var tapHint=true;
try{tapHint=!localStorage.getItem(TAP_KEY);}catch(e){}
function placeTapHint(){
var old=document.querySelectorAll('.bb-tap-hint');
for(var i=0;i<old.length;i++)old[i].parentNode.removeChild(old[i]);
if(!tapHint||activeFilter)return;
var first=bl.querySelector('.post-container')||feed.querySelector('.post-container');
if(!first)return;
var h=mkEl('div','bb-tap-hint');
h.appendChild(document.createTextNode('tap a card to open the post '));
var b=mkEl('b');
b.textContent='»';
h.appendChild(b);
first.parentNode.insertBefore(h,first);
}
function tapDone(){
if(!tapHint)return;
tapHint=false;
try{localStorage.setItem(TAP_KEY,'1');}catch(e){}
placeTapHint();
}

// the same link "§ share" gives, for the share button inside the drawer
function shareFrom(id,b){
bbCount('share');
var url='https'+'://theblackbrief.com/p/'+bbCode(id)+'/';
if(navigator.share&&window.matchMedia&&window.matchMedia('(pointer:coarse)').matches){
navigator.share({title:'the / black brief',url:url}).catch(function(err){
if(!err||err.name!=='AbortError')bbCopyLink(url,b);
});
return;
}
bbCopyLink(url,b);
}

// ── NEW SINCE LAST VISIT ──
// The browser remembers the newest posts it has shown (nothing leaves the device).
// Any post that turns up above them gets a small "new" tab, whether it arrives
// on a fresh load or through the "new transmissions" pill.
// A visit ends after 10 minutes away: a reload sooner than that keeps the same
// markers, and coming back to an open tab later than that starts a new visit.
var SEEN_KEY='bb-seen-v1',SEEN_HOLD_MS=10*60*1000;
var seenBaseline=null,seenReady=false,seenT=0,hiddenAt=0;

function postId(p){
var line=p.text;
if(line.trimStart().charAt(0)==='§')return line.replace(TAG_ZONE,'').trim();
return safeUrl(stripTags(splitLabel(line).urlPart));
}

function topIds(ids){return ids.filter(Boolean).slice(0,8);}

function saveSeen(ids){
try{
localStorage.setItem(SEEN_KEY,JSON.stringify({ids:topIds(ids),t:seenT,prev:seenBaseline}));
}catch(e){}
}

// runs on every render: the first call works out where the last visit ended
function trackSeen(ids){
if(!seenReady){
seenReady=true;
var s=null;
try{s=JSON.parse(localStorage.getItem(SEEN_KEY)||'null');}catch(e){}
if(!s||!Array.isArray(s.ids)||!s.ids.length)s=null;
if(s&&Date.now()-s.t>=SEEN_HOLD_MS)bbCount('returning'); // a visitor who has been here before (known only to their own device)
if(s&&Date.now()-s.t<SEEN_HOLD_MS){
seenT=s.t;
seenBaseline=Array.isArray(s.prev)&&s.prev.length?s.prev:s.ids;
}else{
seenT=Date.now();
seenBaseline=s?s.ids:topIds(ids);
}
}
saveSeen(ids);
}

function clearNewTags(){
var old=document.querySelectorAll('.bb-new-tag,.bb-since');
for(var i=0;i<old.length;i++)old[i].parentNode.removeChild(old[i]);
}

// back on an open tab after 10+ minutes away: that is a new visit
document.addEventListener('visibilitychange',function(){
if(document.hidden){hiddenAt=Date.now();return;}
var away=hiddenAt?Date.now()-hiddenAt:0;
hiddenAt=0;
if(!seenReady||away<SEEN_HOLD_MS)return;
var ids=allLines.map(prep).map(postId);
if(!topIds(ids).length)return;
seenT=Date.now();
seenBaseline=topIds(ids);
saveSeen(ids);
clearNewTags();
playMotion(); // a new visit: the top post is traced again
});

function markNew(ids){
clearNewTags(); // cards are kept between redraws, so start from a clean slate
if(!seenBaseline)return;
var cut=-1;
for(var i=0;i<seenBaseline.length&&cut===-1;i++)cut=ids.indexOf(seenBaseline[i]);
if(cut<1)return;
var fresh={};
for(var j=0;j<cut;j++)if(ids[j])fresh[ids[j]]=true;
var cs=document.querySelectorAll('.post-container[data-post-id]');
for(var k=0;k<cs.length;k++){
if(fresh[cs[k].getAttribute('data-post-id')]===true){
var t=mkEl('span','bb-new-tag');
t.textContent='new';
// "new" goes at the start of the post's top line
var row=cs[k].querySelector(cs[k].classList.contains('headline-card')?'.headline-sigil':'.rich-preview,.video-card,.editorial-card');
if(row)row.insertBefore(t,row.firstChild);else cs[k].appendChild(t);
}
}
// the short links under a big story get one too
var ms=document.querySelectorAll('.bb-more-row');
for(var w=0;w<ms.length;w++){
if(fresh[ms[w].getAttribute('data-id')]!==true)continue;
var mt=mkEl('span','bb-new-tag');
mt.textContent='new';
ms[w].insertBefore(mt,ms[w].firstChild);
}
// a line where the last visit left off, under the newest posts
if(activeFilter)return;
var seen=null;
for(var q=0;q<feed.children.length&&!seen;q++){
var el=feed.children[q];
if(el.classList.contains('post-container')&&el.hasAttribute('data-post-id')&&fresh[el.getAttribute('data-post-id')]!==true)seen=el;
}
if(!seen)return;
var prevEl=seen.previousElementSibling;
if(briefOn&&seen===feed.querySelector('.post-container'))return; // everything new is in the brief
var at=prevEl&&prevEl.classList.contains('bb-day')?prevEl:seen;
var ln=mkEl('div','bb-since');
ln.textContent='\u2191 new since your last visit';
feed.insertBefore(ln,at);
}

// MOTION, ONCE PER VISIT: two small moves, then everything rests (and
// nothing moves for visitors who turn motion off; see site.css).
//  - the top post is traced with the zap line when a visit starts, and
//    again when a new top post arrives while the page is open;
//  - a stamp lands the first time it comes into view, on posts from the
//    last 24 hours.
// What has played this visit is kept on the device, so a reload in the same
// visit stays still.
var MOTION_KEY='bb-motion-v1';
function motionLog(){
var m=null;
try{m=JSON.parse(localStorage.getItem(MOTION_KEY)||'null');}catch(e){}
return m&&m.v===seenT&&Array.isArray(m.stamps)?m:{v:seenT,top:'',stamps:[]};
}
function motionSave(m){try{localStorage.setItem(MOTION_KEY,JSON.stringify(m));}catch(e){}}
var stampWatch='IntersectionObserver' in window?new IntersectionObserver(function(entries){
entries.forEach(function(en){
if(!en.isIntersecting)return;
var st=en.target;
stampWatch.unobserve(st);
var id=(st.closest('[data-post-id]')||st).getAttribute('data-post-id');
var m=motionLog();
if(m.stamps.indexOf(id)!==-1)return;
m.stamps.push(id);
motionSave(m);
st.classList.add('bb-land');
});
},{threshold:1,rootMargin:'-12% 0px -8% 0px'}):null; // fully in view, clear of the header
function playMotion(){
var hc=hs.querySelector('.headline-card');
var m=motionLog();
if(hc&&m.top!==hc.getAttribute('data-post-id')){
m.top=hc.getAttribute('data-post-id');
motionSave(m);
zap(hc);
}
if(!stampWatch)return;
var ss=document.querySelectorAll('.bb-row .stamp');
for(var i=0;i<ss.length;i++){
if(ss[i].__watched)continue;
var w=ss[i].parentNode.querySelector('.bb-when');
var ts=w?Number(w.getAttribute('data-bb-when')):NaN;
if(isNaN(ts)||Date.now()-ts>EXPIRE_MS)continue;
ss[i].__watched=true;
stampWatch.observe(ss[i]);
}
}
// ZAP LINE: a red line traces the outline of a box once, then settles
function zap(el){
var old=el.querySelector('.bb-zap');
if(old)el.removeChild(old);
el.insertAdjacentHTML('beforeend','<svg class="bb-zap" aria-hidden="true"><rect pathLength="100"/></svg>');
}

// Lazy tweet loading via IntersectionObserver.
// A tweet starts loading when it is within 600px of the screen, so a quick
// scroll meets fewer empty frames.
var tweetObserver=null;
if('IntersectionObserver' in window){
tweetObserver=new IntersectionObserver(function(entries){
entries.forEach(function(entry){
if(entry.isIntersecting){
var wrap=entry.target;
var url=wrap.getAttribute('data-tweet-url');
if(url){
var bq=mkEl('blockquote','twitter-tweet');
bq.setAttribute('data-theme',xTheme());
bq.setAttribute('data-align','center'); // CENTRED BACKUP EMBED
var a=mkEl('a');
a.href=url;
bq.appendChild(a);
wrap.appendChild(bq);
wrap.removeAttribute('data-tweet-url');
if(window.twttr&&window.twttr.widgets)window.twttr.widgets.load(wrap);
tweetObserver.unobserve(wrap);
}
}
});
},{rootMargin:'600px'});
}

// "link | my own title". Nothing after the bar means no title.
function splitLabel(line){
var pipeIdx=line.search(/\s\|(\s|$)/);
if(pipeIdx===-1)return{urlPart:line,label:''};
return{
urlPart:line.substring(0,pipeIdx).trim(),
label:line.substring(pipeIdx+2).replace(TAG_ZONE,'').trim()
};
}

function buildCard(p,delay){
var line=p.text,tag=p.tag;
var hasStamp=borderTagOf(tag)!=='none';
var isEditorial=line.trimStart().charAt(0)==='§';
var card;
if(isEditorial){
var editId=line.replace(TAG_ZONE,'').trim();
card=mkEl('div','post-container bb-row');
card.style.animationDelay=delay+'ms';
card.setAttribute('data-post-id',editId);
if(hasStamp)card.appendChild(mkStamp(tag));
card.appendChild(buildEditorialCard(line,tag));
footShare(card,editId);
newRow(card,p);
return card;
}
var parts=splitLabel(line);
var url=safeUrl(stripTags(parts.urlPart));
if(!url)return null;
card=mkEl('div','post-container bb-row');
card.style.animationDelay=delay+'ms';
card.setAttribute('data-post-id',url);
if(hasStamp)card.appendChild(mkStamp(tag));
if(videoOf(url)){
card.appendChild(buildScreenCard(url,tag,p.ts));
}else if(isTw(url)){
card.appendChild(buildWireCard(url,tag,p.ts,parts.label));
}else{
card.appendChild(buildRichCard(url,tag,parts.label));
}
// DESKS ON ARTICLE AND VIDEO CARDS
var dc=card.querySelector('.rich-preview,.video-card:not(.wire-card)');
if(dc){dc.setAttribute('data-desk-id',url);setDesk(dc);}
footShare(card,url);
newRow(card,p);
return card;
}
// ROW: the card's own pieces are kept (the code that updates them
// still finds them) and three are added to its top line: the time, the stamp
// (moved in from the corner) and "§ share" (moved up from the bottom line).
// site.css lays them all out as one line above the headline.
function newRow(card,p){
var c=card.querySelector('.rich-preview,.video-card,.editorial-card');
if(!c)return;
var w=mkEl('span','bb-when');
if(!isNaN(p.ts)){w.setAttribute('data-bb-when',String(p.ts));w.textContent=whenText(p.ts);}
c.insertBefore(w,c.firstChild);
var st=card.querySelector(':scope>.stamp');
if(st)c.appendChild(st);
// a #headline post that is not the top post: a small red "headline" mark
if(p.tag==='headline'){
var hm=mkEl('span','bb-hl-mark');
hm.textContent='headline';
c.appendChild(hm);
}
var sb=card.querySelector('.bb-share-btn');
if(sb)c.appendChild(sb);
}

function buildHeadline(p){
var line=p.text;
// EDITORIAL HEADLINE: a fresh § line tagged #headline (only when the
// curator tags it so) takes the top slot as text. It used to show nowhere.
if(line.trimStart().charAt(0)==='§'){
var editId=line.replace(TAG_ZONE,'').trim();
var ehc=mkEl('div','post-container headline-card headline-editorial');
ehc.style.animationDelay='0ms';
ehc.setAttribute('data-post-id',editId);
var esig=mkEl('div','headline-sigil');
esig.textContent='top post // blackbrief §';
ehc.appendChild(esig);
var ehi=mkEl('div','headline-inner');
var etl=mkEl('div','headline-title loaded');
etl.textContent=stripTags(line).replace(/^§\s*/,'').trim();
ehi.appendChild(etl);
ehc.appendChild(ehi);
var eft=mkEl('div','headline-footer');
setAge(eft,'priority',p.ts);
ehc.appendChild(eft);
ehc.appendChild(mkShareBtn(editId));
hs.appendChild(ehc);
return;
}
var parts=splitLabel(line);
var customLabel=parts.label;
var url=safeUrl(stripTags(parts.urlPart));
if(!url)return;
var hc=mkEl('div','post-container headline-card');
hc.style.animationDelay='0ms';
hc.setAttribute('data-post-id',url);
var sig=mkEl('div','headline-sigil');
sig.textContent='top post';
hc.appendChild(sig);
var hi=mkEl('div','headline-inner');
if(videoOf(url)){
hi.appendChild(buildScreenCard(url,null,NaN,true));
}else if(isTw(url)){
// WIRE CARDS: the top post is one of our cards as well
hc.className+=' wire-card';
hc.setAttribute('data-wire-id',url);
if(customLabel)hc.setAttribute('data-title',customLabel);
hc.setAttribute('data-wire-ts',isNaN(p.ts)?'':String(p.ts));
hc.setAttribute('data-tweet',url.replace('x.com','twitter.com').split('?')[0]);
hi.appendChild(wireBody());
hi.appendChild(mkEl('div','wire-cue headline-cue'));
sig.textContent='top post // '+twHandle(url);
}else{
var hdom=mkEl('div','headline-domain');
hdom.textContent=domain(url);
hi.appendChild(hdom);
var htitle=mkEl('div','headline-title');
if(customLabel){
htitle.textContent=customLabel;
htitle.classList.add('loaded');
}else{
fetchTitle(url).then(function(t){
htitle.textContent=t||domain(url);
htitle.classList.add('loaded');
});
}
hi.appendChild(htitle);
hc.setAttribute('data-url',url);
hc.style.cursor='pointer';
}
hc.appendChild(hi);
var hft=mkEl('div','headline-footer');
setAge(hft,'priority',p.ts);
hc.appendChild(hft);
hc.appendChild(mkShareBtn(url));
hs.appendChild(hc);
if(hc.classList.contains('wire-card'))setWire(hc);
}

function loadTw(){
if(window.twttr&&window.twttr.widgets){
window.twttr.widgets.load();
}else if(!document.querySelector('script[src*="widgets.js"]')){
var s=mkEl('script');
s.src=TW;
s.async=true;
document.head.appendChild(s);
}
}

function notice(msg){
var n=mkEl('div','bb-notice');
n.textContent=msg;
clearEl(feed);
feed.appendChild(n);
}

// ── KEEP LOADED CARDS ──
// A redraw used to throw every card away and build the feed again, so every
// tweet on screen went blank and reloaded from X. Now a card that is already
// on the page stays exactly where it is: new posts are slotted in, posts that
// are gone are taken out, and nothing else is touched. (A card is never moved,
// because moving an embed makes the browser reload it.)
// A card counts as "the same" only if its line, tag in force and timestamp
// are all unchanged; anything else is built fresh.
function cardKey(p){return(p.tag||'')+'\n'+(isNaN(p.ts)?'':p.ts)+'\n'+p.text;}

function dropCard(el){
if(tweetObserver&&el.querySelectorAll){
var w=el.querySelectorAll('.tweet-wrap[data-tweet-url]');
for(var i=0;i<w.length;i++)tweetObserver.unobserve(w[i]);
}
el.parentNode.removeChild(el);
}

// make box (the feed or the archive) show exactly the posts in list, in order
function syncCards(box,list,step){
var keys=list.map(cardKey);
var kids=Array.prototype.slice.call(box.children),j=0,i,k;
// 1. take out anything that no longer belongs here (skeletons and notices too)
for(i=0;i<kids.length;i++){
k=kids[i].__bbKey?keys.indexOf(kids[i].__bbKey,j):-1;
if(k===-1)dropCard(kids[i]);else j=k+1;
}
// 2. walk the wanted list, slotting new cards in around the ones that stayed
var cur=box.firstElementChild,fresh=0;
for(i=0;i<list.length;i++){
if(cur&&cur.__bbKey===keys[i]){cur=cur.nextElementSibling;continue;}
var c=buildCard(list[i],Math.min(fresh,6)*step); // fade-in is staggered for the first few only
if(!c)continue;
fresh++;
c.__bbKey=keys[i];
c.__bbTs=list[i].ts;
box.insertBefore(c,cur);
}
}

// ── TODAY'S BRIEF ──
// The stories that open the page, above the feed. GitHub picks them
// (tools/build-brief.js) and lists them in brief.json by share code, best
// first; a big story carries a few more posts as short links under it. A post
// in the brief is left out of the feed below, so nothing shows twice.
// With no brief (a quiet spell, a filter, or the file could not be read) the
// page is simply the feed.
var brief=null,briefOn=false,briefSig='';
var BRIEF_MS=48*60*60*1000; // the oldest post a brief may hold
var BRIEF_MIN=3; // fewer stories than this is no brief
function loadBrief(){
return wireJson('/brief.json').then(function(j){if(j&&Array.isArray(j.stories))brief=j.stories;});
}
function postTitle(p){
if(p.text.trimStart().charAt(0)==='§')return stripTags(p.text).replace(/^§\s*/,'').trim();
var url=postId(p);
return url?splitLabel(p.text).label||(isTw(url)?wireText(url):cachedTitle(url)):'';
}
// lines: the posts without the top one (hp) → the posts left for the feed
function drawBrief(lines,hp){
briefSig=JSON.stringify(brief);
var by={},used=[],picks=[],more=[];
if(brief&&!activeFilter){
(hp?[hp]:[]).concat(lines).forEach(function(p){
var id=postId(p);
if(id&&!isNaN(p.ts)&&Date.now()-p.ts<BRIEF_MS&&!by[bbCode(id)])by[bbCode(id)]=p;
});
brief.forEach(function(s){
var all=[s.id].concat(s.more||[]).map(function(c){return by[c];}).filter(function(p){return p&&used.indexOf(p)===-1;});
if(!all.length)return;
// a new top post that is already one of this story's links takes its lead
if(hp&&all.indexOf(hp)>0)all.splice(0,0,all.splice(all.indexOf(hp),1)[0]);
var links=all.slice(1).filter(postTitle);
used.push(all[0]);
used.push.apply(used,links);
if(all[0]!==hp)picks.push(all[0]);
if(links.length)more.push({lead:all[0],links:links});
});
}
var count=picks.length+(hp?1:0);
briefOn=count>=BRIEF_MIN;
bh.hidden=be.hidden=!briefOn;
if(!briefOn){picks=more=used=[];}
else bh.lastElementChild.textContent=count+' stories // about a minute';
syncCards(bl,picks,55);
drawMore(more);
return lines.filter(function(p){return used.indexOf(p)===-1;});
}
// the short links under a big story. They open like any other post.
function drawMore(more){
var old=document.querySelectorAll('.bb-more');
for(var i=0;i<old.length;i++)old[i].parentNode.removeChild(old[i]);
more.forEach(function(m){
var key=cardKey(m.lead);
var card=[hs.firstElementChild].concat(Array.prototype.slice.call(bl.children)).filter(function(c){return c&&c.__bbKey===key;})[0];
if(!card)return;
var box=mkEl('div','bb-more');
m.links.forEach(function(p){
var id=postId(p),ed=p.text.trimStart().charAt(0)==='§';
var a=mkEl(ed?'div':'a','bb-more-row');
a.setAttribute('data-id',id);
var t=mkEl('span','bb-more-title');
t.textContent=postTitle(p);
a.appendChild(t);
if(!ed){
a.href=id;
if(videoOf(id))a.setAttribute('data-video',id);
else if(isTw(id)){
a.setAttribute('data-tweet',id.replace('x.com','twitter.com').split('?')[0]);
a.setAttribute('data-wire-id',id);
a.setAttribute('data-wire-ts',isNaN(p.ts)?'':String(p.ts));
}
}
box.appendChild(a);
});
card.appendChild(box);
});
}
be.addEventListener('click',function(){
bbCount('keep-scrolling');
var y=be.getBoundingClientRect().bottom+window.pageYOffset-pinnedHeight();
window.scrollTo({top:Math.max(0,y),behavior:'smooth'});
});
// the height of what stays pinned once the header has folded
function pinnedHeight(){return Math.max(0,shell.offsetHeight+(parseFloat(shell.style.top)||0));}

// ── RENDER ──
function render(){
fetchQueue=0;
var lines=allLines.map(prep);
lastSig=timedSig();
if(lines.length===0){
clearEl(hs);
clearEl(bl);
clearEl(feed);
clearEl(af);
bh.hidden=be.hidden=true;
hs.style.display='none';
aw.style.display='none';
notice('— no intel found —');
tickMode='empty';tickerUpdate();
return;
}
var ids=lines.map(postId);
trackSeen(ids);
// FILTER: when a ticker item is active, show only matching posts as
// one list: no headline slot and no archive split.
var showing=activeFilter?filterLabel(activeFilter):'';
if(activeFilter&&!showing){activeFilter=null;tickerPause(false);} // nothing left to show: back to the full feed
drawFilterBar(showing);
if(activeFilter)lines=lines.filter(function(p){return matchesFilter(p,activeFilter);});
hs.style.display=activeFilter?'none':'';
var hIdx=activeFilter?-1:lines.findIndex(function(l){return l.tag==='headline';});
var hp=hIdx!==-1?lines.splice(hIdx,1)[0]:null;
var hKey=hp?cardKey(hp):'';
// the headline card is kept too, unless it is a different post now
if(!hp||!hs.firstElementChild||hs.firstElementChild.__bbKey!==hKey){
clearEl(hs);
if(hp){
buildHeadline(hp);
if(hs.firstElementChild)hs.firstElementChild.__bbKey=hKey;
}
}
drawSharedSlot(lines,hp);
lines=drawBrief(lines,hp);
var cut=activeFilter?lines.length:aLimit;
var live=lines.slice(0,cut),arch=lines.slice(cut);
syncCards(feed,live,55);
syncCards(af,arch,40);
archCount=arch.length;
aw.style.display=arch.length>0?'block':'none';
totalCount=lines.length;
dressFeed();
markNew(ids);
playMotion();
applyPermalink();
loadTw();
tickMode='ok';
bbUpdateStatus();
}

// ── A SHARED LINK OPENS ON ITS POST ──
// Someone who arrives through a shared link sees that post first, at the top,
// with "more from today »" under it leading into the feed. The post also
// stays in its place in the feed. It goes away with the green (see
// clearShared): tapping ✕, a filter, or loading new posts.
var sharedSlot=null,sharedKey='';
function drawSharedSlot(lines,hp){
if(!postParam&&!postCode){if(sharedSlot)sharedSlot.style.display='none';return;}
var p=null;
for(var i=0;i<lines.length&&!p;i++){
var id=postId(lines[i]);
if(id&&(id===postParam||(postCode&&bbCode(id)===postCode)))p=lines[i];
}
if(!p)return; // not in the feed now (or it is the top post): the old way
if(!sharedSlot){
sharedSlot=mkEl('div');
sharedSlot.id='bb-shared-slot';
hs.parentNode.insertBefore(sharedSlot,bh);
}
var key=cardKey(p);
if(key===sharedKey)return;
sharedKey=key;
clearEl(sharedSlot);
var lab=mkEl('div','bb-shared-label');
lab.textContent='shared with you';
sharedSlot.appendChild(lab);
var c=buildCard(p,0);
if(c)sharedSlot.appendChild(c);
var more=mkEl('button','bb-more-today');
more.type='button';
more.textContent='more from today \u00bb';
more.addEventListener('click',function(){
bbCount('more-today');
var y=(briefOn?bh:hs.firstElementChild?hs:feed).getBoundingClientRect().top+window.pageYOffset-shell.getBoundingClientRect().bottom-12;
window.scrollTo({top:Math.max(0,y),behavior:'smooth'});
});
sharedSlot.appendChild(more);
sharedSlot.style.display='';
if(!fromRss)bbCount('arrived-from-share');
}

// ── PERMALINK HANDLER ──
// BACK TO NORMAL: once the shared card is found, the ?p= / ?post=
// is taken out of the address bar, so a refresh (or a copied address) gives
// the plain home page. The green stays for this visit until the reader taps
// "shared // viewing ✕", turns on a filter, or loads new transmissions.
function applyPermalink(){
if(!postParam&&!postCode)return;
var allContainers=document.querySelectorAll('.post-container[data-post-id]');
var plTarget=null;
for(var pi=0;pi<allContainers.length;pi++){
var pid=allContainers[pi].getAttribute('data-post-id');
if(pid===postParam||(postCode&&bbCode(pid)===postCode)){plTarget=allContainers[pi];break;}
}
if(!plTarget)return;
if(!plTarget.classList.contains('bb-shared')){ // a kept card is already marked
plTarget.classList.add('bb-shared');
var note=mkEl('button','bb-shared-note');
note.type='button';
note.setAttribute('aria-label','clear the shared post');
note.appendChild(document.createTextNode('shared // viewing'));
var x=mkEl('b');
x.textContent='✕';
note.appendChild(x);
plTarget.appendChild(note);
}
if(permalinkDone)return; // re-render: keep the green card, skip the scroll
permalinkDone=true;
cleanAddress();
revealOlder(plTarget);
// the post is shown, not opened: the reader taps the card to open it
if(plTarget.closest('#bb-shared-slot'))return; // already at the top
setTimeout(function(){
centerBelowHeader(plTarget);
setTimeout(function(){
if(document.body.contains(plTarget))centerBelowHeader(plTarget);
},800);
},600);
}

// scroll so a card sits in the middle of the space under the pinned title
// and ticker; a card taller than that space starts just below them
function centerBelowHeader(el){
var top=Math.max(0,shell.getBoundingClientRect().bottom);
var r=el.getBoundingClientRect();
var room=window.innerHeight-top;
var want=top+Math.max(12,(room-r.height)/2);
window.scrollTo({top:window.pageYOffset+r.top-want,behavior:'smooth'});
}

// take ?p= / ?post= out of the address bar without reloading the page
function cleanAddress(){dropParams(['p','post']);}
function dropParams(names){
try{
var q=new URLSearchParams(window.location.search);
if(!names.some(function(n){return q.has(n);}))return;
names.forEach(function(n){q.delete(n);});
var s=q.toString();
history.replaceState(history.state,'',window.location.pathname+(s?'?'+s:'')+window.location.hash);
}catch(e){}
}

// drop the shared post: no more green, and later redraws leave it alone
function clearShared(){
if(!postParam&&!postCode)return;
postParam=postCode=null;
cleanAddress();
var els=document.querySelectorAll('.bb-shared');
for(var i=0;i<els.length;i++)els[i].classList.remove('bb-shared');
var notes=document.querySelectorAll('.bb-shared-note');
for(var j=0;j<notes.length;j++)notes[j].parentNode.removeChild(notes[j]);
if(sharedSlot){clearEl(sharedSlot);sharedSlot.style.display='none';sharedKey='';}
}

// ── STATUS ──
// The figures now live in the ticker (see TICKER at the bottom of this script).
function bbUpdateStatus(){
if(!bbSyncTime)return;
tickerUpdate();
}
setInterval(bbUpdateStatus,30000);

// ── FEED FETCH + LIVE REFRESH ──
function parseLines(text){
return text.split(/\r?\n/).map(function(l){return l.trim();}).filter(function(l){return l.length>8;}).reverse();
}

function fetchFeed(){
// EARLY START: the first call uses the request the page head already sent
var early=window.__bbFeed;
window.__bbFeed=null;
var req=early||fetch(GH+'?t='+Date.now(),{cache:'no-store'}).then(function(res){
if(!res.ok)throw new Error('HTTP '+res.status);
return res.text();
});
return req.then(parseLines);
}

function showPill(n){
pill.textContent=n+(n===1?' new transmission':' new transmissions')+' // tap to load';
pill.style.top=(Math.round(shell.getBoundingClientRect().bottom)+12)+'px';
pill.classList.add('show');
}

function hidePill(){pill.classList.remove('show');}

pill.addEventListener('click',function(){
if(!pendingLines)return hidePill();
clearShared(); // moving on to the new posts: the shared one goes back to normal
allLines=pendingLines;
pendingLines=null;
hidePill();
render();
// with a brief on top, the newest post is further down: go to it
if(briefOn)jumpToLatest();else window.scrollTo({top:0,behavior:'smooth'});
});

var checking=false,lastCheck=0,loadFailed=false;
function checkForUpdates(){
if(checking||document.hidden)return;
checking=true;
fetchFeed().then(function(lines){
checking=false;
lastCheck=Date.now();
bbSyncTime=lastCheck;
if(loadFailed||allLines.length===0){
// first successful load after a failure
loadFailed=false;
allLines=lines;
render();
return;
}
if(lines.join('\n')===allLines.join('\n')){
pendingLines=null;
hidePill();
// a #headline or #urgent passed 24h: redraw quietly while the reader is at the top
if(timedSig()!==lastSig&&window.scrollY<200&&!drawer.classList.contains('open'))render();
bbUpdateStatus();
return;
}
var have={};
allLines.forEach(function(l){have[l]=true;});
var fresh=lines.filter(function(l){return !have[l];}).length;
if(fresh>0){
pendingLines=lines;
showPill(fresh);
}else if(window.scrollY<200&&!drawer.classList.contains('open')){
// edits or removals only: apply quietly while the reader is at the top
pendingLines=null;
hidePill();
allLines=lines;
render();
}
bbUpdateStatus();
}).catch(function(err){
checking=false;
lastCheck=Date.now();
console.warn('[BlackBrief] refresh failed',err);
});
}

setInterval(checkForUpdates,POLL_MS);
// once a minute pick up the wording and media marks of new posts,
// and keep the live dots and day markers current
setInterval(function(){
if(document.hidden)return;
Promise.all([loadWire(),loadBrief()]).then(function(){
// a new brief is drawn while the reader is at the top, never under their thumb
if(allLines.length&&JSON.stringify(brief)!==briefSig&&!pendingLines&&window.scrollY<200&&!drawer.classList.contains('open'))render();
fillWire();
if(allLines.length)dressFeed();
});
},60000);
document.addEventListener('visibilitychange',function(){
if(!document.hidden&&Date.now()-lastCheck>60000)checkForUpdates();
});

// ── DRAWER ──
var overlay=document.createElement('div');
overlay.id='bb-overlay';
document.body.appendChild(overlay);
var drawer=document.createElement('div');
drawer.id='bb-drawer';
document.body.appendChild(drawer);
var dBar=document.createElement('div');
dBar.id='bb-drawer-bar';
drawer.appendChild(dBar);
var drawerDomain=document.createElement('span');
drawerDomain.id='bb-drawer-domain';
dBar.appendChild(drawerDomain);
var dAct=document.createElement('div');
dAct.id='bb-drawer-actions';
dBar.appendChild(dAct);
var drawerNewtab=document.createElement('a');
drawerNewtab.id='bb-drawer-newtab';
drawerNewtab.target='_blank';
drawerNewtab.rel='noopener noreferrer';
dAct.appendChild(drawerNewtab);
var drawerClose=document.createElement('button');
drawerClose.id='bb-drawer-close';
drawerClose.textContent='✕ close';
dAct.appendChild(drawerClose);
// SUMMARY CARD, for every article: headline, a short summary (ours, written by
// AI and labelled so, or else the publisher's own line) with credit, and a way
// to the full story. The article's page is never opened
// in here: most news sites refuse it, and the rest bring their ads and pop-ups.
var drawerBrief=mkEl('div');
drawerBrief.id='bb-drawer-brief';
drawer.appendChild(drawerBrief);
var drawerTitle=mkEl('div');
drawerTitle.id='bb-drawer-title';
drawerBrief.appendChild(drawerTitle);
var drawerSum=mkEl('div','bb-sum');
drawerBrief.appendChild(drawerSum);
var drawerSumBy=mkEl('div','bb-sum-by');
drawerBrief.appendChild(drawerSumBy);
var drawerGo=mkEl('a','bb-sum-go');
drawerGo.target='_blank';
drawerGo.rel='noopener noreferrer';
drawerGo.textContent='read the full story »';
drawerBrief.appendChild(drawerGo);
// "more from /money »" under the bar, so one story leads to the
// next. It closes the panel and shows that whole desk.
var drawerMore,drawerMoreDesk='',artUrl='';
{
drawerMore=mkEl('button');
drawerMore.type='button';
drawerMore.id='bb-drawer-more';
var drawerRow=mkEl('div');
drawerRow.id='bb-drawer-row';
drawer.appendChild(drawerRow);
drawerRow.appendChild(drawerMore);
// an article's own "§ share", at the end of that line (an X post or a video
// has one in the row at the bottom)
var artShare=mkEl('button');
artShare.type='button';
artShare.id='bb-drawer-artshare';
artShare.textContent='§ share';
artShare.addEventListener('click',function(){if(artUrl)shareFrom(artUrl,artShare);});
drawerRow.appendChild(artShare);
drawerMore.addEventListener('click',function(){
if(!drawerMoreDesk)return;
bbCount('more-from-desk');
var d=drawerMoreDesk;
closeDrawer();
setFilter('desk:'+d);
});
}
function setMore(id){
if(!drawerMore)return;
drawerMoreDesk=wireDesk(id);
clearEl(drawerMore);
drawerMore.style.display=drawerMoreDesk?'':'none';
drawerMore.parentNode.classList.toggle('no-desk',!drawerMoreDesk);
drawerMore.setAttribute('data-desk',drawerMoreDesk);
if(!drawerMoreDesk)return;
drawerMore.appendChild(document.createTextNode('more from '));
deskMark(drawerMore,drawerMoreDesk);
drawerMore.appendChild(document.createTextNode(' \u00bb'));
}

// ── WIRE CARDS: the drawer can also hold a real X post ──
// In that mode it rises only as far as the post needs, has a bottom row with
// "prev", "share" and "next" to step through the feed without closing, and
// (in either mode) can be swiped down to close.
var drawerGrab=mkEl('div');
drawerGrab.id='bb-drawer-grab';
drawer.insertBefore(drawerGrab,drawer.firstChild);
var drawerTweet=mkEl('div');
drawerTweet.id='bb-drawer-tweet';
drawer.appendChild(drawerTweet);
// SCREENING: the drawer can also hold a video. The player sits on
// top at 16:9, the kicker and title under it; the same « prev / next » row
// steps through X posts and videos alike, in feed order.
var drawerVideo=mkEl('div');
drawerVideo.id='bb-drawer-video';
var dvPlayer=mkEl('div','bb-player');
drawerVideo.appendChild(dvPlayer);
var dvInfo=mkEl('div','bb-player-info');
var dvKick=mkEl('div','wire-kicker');
var dvTitle=mkEl('div','bb-player-title');
var dvHint=mkEl('div','bb-player-hint');
dvInfo.appendChild(dvKick);
dvInfo.appendChild(dvTitle);
dvInfo.appendChild(dvHint);
drawerVideo.appendChild(dvInfo);
drawer.appendChild(drawerVideo);
var drawerNav=mkEl('div');
drawerNav.id='bb-drawer-nav';
var navPrev=mkEl('button');
navPrev.type='button';
navPrev.textContent='« prev';
var navShare=mkEl('button');
navShare.type='button';
navShare.id='bb-drawer-share';
navShare.textContent='§ share';
var navNext=mkEl('button');
navNext.type='button';
navNext.textContent='next »';
drawerNav.appendChild(navPrev);
drawerNav.appendChild(navShare);
drawerNav.appendChild(navNext);
drawer.appendChild(drawerNav);

var wireCur=null;   // the card whose post is in the drawer
var wireFirst=null; // the card that was tapped to open it
var wireSeq=0;      // goes up each time the drawer's post changes

// in the order the reader sees them
function wireList(){
return Array.prototype.slice.call(document.querySelectorAll('.wire-card[data-tweet],.screen-card[data-video],.bb-more-row:is([data-tweet],[data-video])'));
}
function wireKey(c){return c.getAttribute('data-tweet')||c.getAttribute('data-video');}
// where the current card sits in the feed (cards can be rebuilt while the drawer is open)
function wireIndex(list){
var i=list.indexOf(wireCur);
if(i===-1&&wireCur){
var u=wireKey(wireCur);
for(var k=0;k<list.length;k++)if(wireKey(list[k])===u){wireCur=list[k];return k;}
}
return i;
}

function showItem(card){
if(card.hasAttribute('data-video'))showVideo(card);else showTweet(card);
}
function showTweet(card){
wireCur=card;
setMore(card.getAttribute('data-wire-id')||card.getAttribute('data-tweet'));
var seq=++wireSeq;
stopVideo();
drawerVideo.style.display='none';
drawerTweet.style.display='block';
drawerNewtab.textContent='open on x »';
var url=card.getAttribute('data-tweet');
var id=(url.match(/status\/(\d+)/)||[])[1];
var open=url.replace('twitter.com','x.com');
var a=ago(Number(card.getAttribute('data-wire-ts'))||0);
drawerDomain.textContent=twHandle(url)+(a?' // '+a:'');
drawerNewtab.href=open;
var list=wireList(),i=wireIndex(list);
navPrev.disabled=i<=0;
navNext.disabled=i===-1||i>=list.length-1;
// hold the drawer at its present height until the next post has loaded
var h=drawerTweet.offsetHeight;
drawerTweet.style.minHeight=h>0?h+'px':'';
clearEl(drawerTweet);
drawerTweet.scrollTop=0;
var st=mkEl('div','wire-status');
st.textContent='loading post...';
drawerTweet.appendChild(st);
var box=mkEl('div');
drawerTweet.appendChild(box);
function settle(){if(seq===wireSeq)drawerTweet.style.minHeight='';}
// X would not show the post: its wording, as GitHub looked it up, stands in
function fail(){
if(seq!==wireSeq)return;
var words=wireText(card.getAttribute('data-wire-id'));
if(words){
var w=mkEl('div','bb-x-words');
w.textContent=words;
drawerTweet.insertBefore(w,st);
st.className='bb-sum-by';
st.textContent='X isn\u2019t loading this post. Here is its wording.';
}else st.textContent='this post is not available on x right now.';
st.style.display='';
settle();
}
if(!id)return fail();
var tries=0;
(function go(){
if(seq!==wireSeq||!drawer.classList.contains('open'))return; // closed, or moved on
if(window.twttr&&window.twttr.widgets&&window.twttr.widgets.createTweet){
window.twttr.widgets.createTweet(id,box,{theme:xTheme(),dnt:true,align:'center'}).then(function(el){
if(seq!==wireSeq)return;
if(el){st.style.display='none';settle();}else fail();
},fail);
return;
}
if(tries===0)loadTw();
if(++tries>80)return fail(); // X's script did not arrive in 8 seconds
setTimeout(go,100);
})();
}

function stopVideo(){clearEl(dvPlayer);}
// the player's address: no cookies from YouTube until the visitor plays
function playerUrl(v,e,auto){
if(!v)return'';
var t=v.start||0;
if(v.site==='youtube')return'https'+'://www.youtube-nocookie.com/embed/'+v.id+'?playsinline=1&rel=0'+(auto?'&autoplay=1':'')+(t?'&start='+t:'');
if(v.site==='vimeo')return'https'+'://player.vimeo.com/video/'+v.id+'?dnt=1'+(auto?'&autoplay=1':'')+(v.hash?'&h='+encodeURIComponent(v.hash):'')+(t?'#t='+t+'s':'');
var em=v.embed||e.embed;
if(v.site==='rumble'&&em&&/^v[a-z0-9]+$/i.test(em))return'https'+'://rumble.com/embed/'+em+'/?'+(auto?'autoplay=2&':'')+(t?'start='+t:'');
return'';
}
function playerFrame(src,title){
var fr=mkEl('iframe');
fr.src=src;
fr.title=title||'video';
fr.setAttribute('allow','autoplay; encrypted-media; picture-in-picture; fullscreen');
fr.setAttribute('allowfullscreen','');
fr.setAttribute('referrerpolicy','strict-origin-when-cross-origin');
return fr;
}
// THE TOP POST'S PLAYER: there from the start, waiting for a tap. When the
// site won't let a video play here (no src), its button stays instead.
function topPlayer(sc,src,title){
var b=sc.querySelector('.bb-watch'),fr=sc.querySelector('.bb-top-player');
b.hidden=!!src;
if(fr&&fr.getAttribute('src')===src)return;
if(fr)sc.removeChild(fr);
if(!src)return;
fr=playerFrame(src,title);
fr.classList.add('bb-top-player');
sc.appendChild(fr);
}
// a tap inside a player is only visible here as the page losing focus to it
window.addEventListener('blur',function(){
var a=document.activeElement;
if(a&&a.classList.contains('bb-top-player'))a.__used=true;
});
function showVideo(card){
wireCur=card;
setMore(card.getAttribute('data-video'));
++wireSeq;
var url=card.getAttribute('data-video'),v=videoOf(url),e=vidInfo(url);
var site=vidSite(v)||domain(url);
clearEl(drawerTweet);
drawerTweet.style.minHeight='';
drawerTweet.style.display='none';
drawerVideo.style.display='block';
drawerDomain.textContent=e.author?String(e.author):site;
drawerNewtab.textContent='open on '+site+' »';
drawerNewtab.href=url;
var list=wireList(),i=wireIndex(list);
navPrev.disabled=i<=0;
navNext.disabled=i===-1||i>=list.length-1;
var lt=vidLength(e.dur);
dvKick.textContent=(e.dur>=LONG_FORM_S?'long-form':'video')+(lt?' // '+lt:'')+(v&&v.start?' // from '+vidClock(v.start):'');
var t=e.title&&!isJunkTitle(e.title)?String(e.title):'';
dvTitle.textContent=t;
dvTitle.style.display=t?'':'none';
stopVideo();
var src=v&&!e.noembed?playerUrl(v,e,true):'';
clearEl(dvHint);
var a=mkEl('a');
a.href=url;
a.target='_blank';
a.rel='noopener noreferrer';
a.textContent='open on '+site+' »';
if(src){
dvPlayer.appendChild(playerFrame(src,t));
dvHint.appendChild(document.createTextNode('won\u2019t play? '));
dvHint.appendChild(a);
}else{
// the owner or the site does not let this video play on other sites
var still=vidStill(v,e);
if(still){var im=mkEl('img');im.alt='';im.src=still;dvPlayer.appendChild(im);}
var off=mkEl('div','bb-player-off');
off.appendChild(document.createTextNode(e.noembed?'this video only plays on '+site:'this video can\u2019t play here yet'));
var b=a.cloneNode(true);
b.className='bb-player-go';
off.appendChild(b);
dvPlayer.appendChild(off);
}
}
// PLAY IN PLACE: "watch video" unfolds the player right under the button;
// "close video" folds it away (and stops the sound). One video plays at a
// time. X's player is X's whole post (X has no video-only player); a video
// that can't play here opens in the panel instead.
function stopInPlace(card){
if(inPlace!==card)return;
inPlace=null;
var pl=card.querySelector('.bb-inplace');
pl.parentNode.removeChild(pl);
labelWatch(card.querySelector('.bb-watch'));
}
// everything playing on the page itself (the panel's own is stopVideo)
function stopPagePlayers(){
if(inPlace)stopInPlace(inPlace);
var fr=hs.querySelector('.bb-top-player');
if(fr&&fr.__used){fr.__used=false;fr.src=fr.src;} // back to its still
}
function playInPlace(card){
if(inPlace===card)return stopInPlace(card);
var url=card.getAttribute('data-video'),e=url?vidInfo(url):{};
var src=url&&!e.noembed?playerUrl(videoOf(url),e,true):'';
if(url&&!src)return openTweet(card);
stopPagePlayers();
inPlace=card;
tapDone();
bbCount('watch-in-feed');
var b=card.querySelector('.bb-watch'),pl=mkEl('div','bb-inplace');
labelWatch(b);
b.parentNode.insertBefore(pl,b.nextSibling);
if(src){pl.appendChild(playerFrame(src,card.querySelector('.wire-text>span').textContent));return;}
// X: its own player, in the page's look
var id=(card.getAttribute('data-tweet').match(/status\/(\d+)/)||[])[1];
var st=mkEl('div','wire-status');
st.textContent='loading...';
var box=mkEl('div');
pl.appendChild(st);
pl.appendChild(box);
function fail(){
if(!pl.parentNode)return;
clearEl(st);
st.appendChild(document.createTextNode('X isn\u2019t loading this post right now. '));
var a=mkEl('a');
a.href=card.getAttribute('data-wire-id');
a.target='_blank';
a.rel='noopener noreferrer';
a.textContent='open on x \u00bb';
st.appendChild(a);
}
if(!id)return fail();
var tries=0;
(function go(){
if(!pl.parentNode)return; // closed meanwhile
if(window.twttr&&window.twttr.widgets&&window.twttr.widgets.createTweet){
window.twttr.widgets.createTweet(id,box,{theme:xTheme(),dnt:true,align:'center',conversation:'none'}).then(function(el){
if(!pl.parentNode)return;
if(el)st.style.display='none';else fail();
},fail);
return;
}
if(tries===0)loadTw();
if(++tries>80)return fail(); // X's script did not arrive in 8 seconds
setTimeout(go,100);
})();
}

function openTweet(card){
stopPagePlayers(); // one sound at a time
tapDone();
wireFirst=card;
drawerBrief.style.display='none';
clearEl(drawerTweet);
drawerTweet.style.minHeight='';
drawer.style.transform='';
drawer.classList.add('wire-mode');
overlay.classList.add('open');
drawer.classList.add('open');
document.body.style.overflow='hidden';
bbCount(card.hasAttribute('data-video')?'open-video':'open-x');
showItem(card);
}

function wireStep(d){
if(!wireCur||!drawer.classList.contains('wire-mode'))return;
var list=wireList(),i=wireIndex(list);
if(i===-1||!list[i+d])return;
showItem(list[i+d]);
}
navPrev.addEventListener('click',function(){wireStep(-1);});
navNext.addEventListener('click',function(){wireStep(1);});
navShare.addEventListener('click',function(){if(wireCur)shareFrom(wireCur.getAttribute('data-wire-id')||wireCur.getAttribute('data-video'),navShare);});
document.addEventListener('keydown',function(e){
if(!drawer.classList.contains('open'))return;
if(e.key==='ArrowRight')wireStep(1);
else if(e.key==='ArrowLeft')wireStep(-1);
});

// swipe down to close. A touch that starts on the X post itself never
// reaches this page (it belongs to X's frame), so the swipe works from the
// bar at the top, the row at the bottom and the margins around the post.
var drag=null;
drawer.addEventListener('touchstart',function(e){
if(e.touches.length!==1){drag=null;return;}
var t=e.touches[0];
var inPost=!!(e.target.closest&&e.target.closest('#bb-drawer-tweet'));
drag={x:t.clientX,y:t.clientY,t:Date.now(),dy:0,on:false,ok:!inPost||drawerTweet.scrollTop<=0};
},{passive:true});
drawer.addEventListener('touchmove',function(e){
if(!drag||!drag.ok)return;
var t=e.touches[0],dy=t.clientY-drag.y,dx=t.clientX-drag.x;
if(!drag.on){
if(dy>8&&dy>Math.abs(dx)*1.2){drag.on=true;drawer.classList.add('wire-drag');}
else if(dy<-8||Math.abs(dx)>12){drag.ok=false;return;}
else return;
}
drag.dy=Math.max(0,dy);
drawer.style.transform='translateY('+drag.dy+'px)';
if(e.cancelable)e.preventDefault();
},{passive:false});
function dragEnd(){
if(!drag)return;
var d=drag;
drag=null;
if(!d.on)return;
var flick=d.dy>40&&Date.now()-d.t<280;
// let the browser register where the drawer is before it animates away or back
void drawer.offsetHeight;
drawer.classList.remove('wire-drag');
drawer.style.transform='';
if(d.dy>110||flick)closeDrawer();
}
drawer.addEventListener('touchend',dragEnd);
drawer.addEventListener('touchcancel',dragEnd);

function cardTitle(card){
var t=card.querySelector('.rich-preview-title,.headline-title');
return t?t.textContent.trim():'';
}

function openDrawer(url,dom,title){
stopPagePlayers(); // one sound at a time
tapDone();
// back to article mode
wireSeq++;
wireCur=wireFirst=null;
clearEl(drawerTweet);
drawerTweet.style.display='none';
stopVideo();
drawerVideo.style.display='none';
drawer.classList.remove('wire-mode');
drawer.style.transform='';
var e=wire[bbCode(url)]||{};
drawerBrief.style.display='';
if(!dom){try{dom=new URL(url).hostname.replace('www.','');}catch(ex){dom='';}}
drawerDomain.textContent=dom;
drawerGo.href=url;
artUrl=url;
drawerTitle.textContent=title&&title!==dom?title:'';
drawerTitle.style.display=drawerTitle.textContent?'':'none';
drawerSum.textContent=String(e.ai||e.sum||'');
drawerSumBy.textContent=e.ai?'AI summary of '+(e.pub||dom)+'\u2019s article':e.sum?'summary by '+(e.pub||dom):'';
zap(drawerGo);
setMore(url);
bbCount('open-article');
overlay.classList.add('open');
drawer.classList.add('open');
document.body.style.overflow='hidden';
}
window.__bbOpenDrawer=openDrawer;

function closeDrawer(){
// if the reader stepped to another post, leave the page at that card
var back=wireCur&&wireCur!==wireFirst?wireCur:null;
wireSeq++;
wireCur=wireFirst=null;
overlay.classList.remove('open');
drawer.classList.remove('open');
drawer.style.transform='';
document.body.style.overflow='';
stopVideo(); // the sound stops the moment the drawer closes
if(back&&document.body.contains(back)&&!back.closest('[hidden]'))back.scrollIntoView({block:'center'});
setTimeout(function(){
if(drawer.classList.contains('open'))return;
clearEl(drawerTweet);
drawer.classList.remove('wire-mode');
},400);
}

overlay.addEventListener('click',closeDrawer);
drawerClose.addEventListener('click',closeDrawer);
drawerNewtab.addEventListener('click',function(){bbCount('open-new-tab');});
drawerGo.addEventListener('click',function(){bbCount('read-full-story');});
document.addEventListener('keydown',function(e){if(e.key==='Escape')closeDrawer();});
document.addEventListener('click',function(e){
// "shared // viewing ✕" puts the page back to normal (and does not open the card)
var sn=e.target.closest('.bb-shared-note');
if(sn){
e.preventDefault();
clearShared();
return;
}
// a desk label on a card shows that whole desk
// a stamp shows every post with that tag
var stp=e.target.closest('.stamp[data-tag]');
if(stp){
e.preventDefault();
var tg=stp.getAttribute('data-tag');
setFilter(tg==='urgent'||tg==='sus'?tg:'tag:'+tg);
return;
}
var dkb=e.target.closest('.bb-desk-btn[data-desk]');
if(dkb){
e.preventDefault();
var dsk=dkb.getAttribute('data-desk');
if(dsk)setFilter('desk:'+dsk);
return;
}
// a short link under a big story opens like the post it stands for
var mr=e.target.closest('.bb-more');
if(mr){
mr=e.target.closest('.bb-more-row[href]');
if(!mr||e.metaKey||e.ctrlKey||e.shiftKey)return;
e.preventDefault();
if(mr.hasAttribute('data-tweet')||mr.hasAttribute('data-video'))openTweet(mr);
else openDrawer(mr.getAttribute('data-id'),'',mr.querySelector('.bb-more-title').textContent);
return;
}
if(e.target.closest('.bb-inplace'))return; // around the player: not a tap on the card
var wb=e.target.closest('.bb-watch');
if(wb){e.preventDefault();playInPlace(wb.closest('.wire-card,.screen-card'));return;}
var wc=e.target.closest('.wire-card[data-tweet],.screen-card[data-video]');
if(wc){e.preventDefault();openTweet(wc);return;}
var rp=e.target.closest('.rich-preview[data-url],.headline-card[data-url]');
if(rp){
e.preventDefault();
openDrawer(rp.getAttribute('data-url'),'',cardTitle(rp));
}
});

// ── INITIAL LOAD ──
// (fetch the wording and the brief first; the posts request is already under way)
Promise.all([loadWire(),loadBrief()]).then(fetchFeed).then(function(lines){
lastCheck=Date.now();
bbSyncTime=lastCheck;
allLines=lines;
render();
}).catch(function(err){
console.error('[BlackBrief]',err);
loadFailed=true;
lastCheck=Date.now();
notice('— communications failure —');
tickMode='fail';tickerUpdate();
});

// ── TICKER + FILTERS ──
// The tagline is the subtitle under the title. The ticker scrolls live
// figures: total, last sync, newest post, posts today, live tags, and a count
// for each desk (DESKS). Items shown in [ brackets ] can be tapped
// to filter the feed. Text is refreshed in place so the scroll never restarts; the strip
// is only rebuilt when the set of items or the ticker width changes.
var tickTrack=document.getElementById('bb-ticker-track');
var tickOuter=document.getElementById('bb-ticker-outer');
var tickMask=document.getElementById('bb-ticker-mask');
var tickPaused=false,tickTimer=null,tickSig='',tickMode='init',latestId=null;
var TICK_SPEED=32; // pixels per second

function plural(n,one,many){return n+' '+(n===1?one:many);}

function dayStart(){
var d=new Date();
return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
}

function matchesFilter(p,f){
if(f.indexOf('desk:')===0)return postDesk(p)===f.slice(5);
if(f.indexOf('tag:')===0)return p.tag===f.slice(4);
if(f==='urgent'||f==='sus')return p.tag===f;
if(f==='today')return !isNaN(p.ts)&&p.ts>=dayStart()&&p.ts<=Date.now()+60000;
return false;
}

// the figures, in ticker order. k = name, t = text, f = what a tap does.
function feedStats(){
var now=Date.now(),start=dayStart();
var n={today:0,urgent:0,sus:0},dn={},latest=0;
latestId=null;
allLines.map(prep).forEach(function(p){
if(!isNaN(p.ts)&&p.ts<=now+60000){
if(p.ts>latest){latest=p.ts;latestId=postId(p);}
if(p.ts>=start)n.today++;
}
if(p.tag==='urgent')n.urgent++;
if(p.tag==='sus')n.sus++;
var d=postDesk(p);
if(d)dn[d]=(dn[d]||0)+1;
});
var mins=Math.round((now-bbSyncTime)/60000);
var out=[
{k:'total',t:plural(allLines.length,'transmission','transmissions'),f:'all',dot:true},
{k:'sync',t:'synced '+(mins<1?'just now':mins+'m ago')}
];
var la=latest?ago(latest):'';
if(la)out.push({k:'latest',t:'latest '+la,f:'latest'});
if(n.today)out.push({k:'today',t:n.today+' today',f:'today'});
if(n.urgent)out.push({k:'urgent',t:n.urgent+' urgent',f:'urgent',c:'tick-urgent'});
if(n.sus)out.push({k:'sus',t:n.sus+' sus',f:'sus',c:'tick-noted'});
// desks, the busiest first (a tie keeps the order of DESKS)
DESKS.filter(function(d){return (dn[d]||0)>=DESK_MIN;})
.sort(function(a,b){return dn[b]-dn[a]||DESKS.indexOf(a)-DESKS.indexOf(b);})
.forEach(function(d){out.push({k:'desk-'+d,t:dn[d]+' /'+d,f:'desk:'+d,desk:d,n:dn[d]});});
return out;
}

function tickerItems(){
if(tickMode==='init')return[{k:'init',t:'initializing...'}];
if(tickMode==='fail')return[{k:'fail',t:'§ communications failure',c:'tick-urgent'}];
if(tickMode==='empty')return[{k:'empty',t:'no intel found'}];
var out=feedStats();
return out;
}

// the ticker figure a filter belongs to, or null if it has nothing to show
function statFor(f){
// a desk can be filtered from a card even when it is too small for the ticker
if(f&&f.indexOf('desk:')===0){
var d=f.slice(5);
var n=allLines.map(prep).filter(function(p){return postDesk(p)===d;}).length;
return n?{k:'desk-'+d,t:n+' /'+d,f:f,desk:d,n:n}:null;
}
// a tag, from tapping a stamp: sus or any custom tag (#wtf, #lol...)
if(f&&(f.indexOf('tag:')===0||f==='sus')){
var tg=f==='sus'?'sus':f.slice(4);
var tn=allLines.map(prep).filter(function(p){return p.tag===tg;}).length;
return tn?{k:'tag-'+tg,t:tn+' '+tg,f:f,tag:tg,n:tn}:null;
}
var items=feedStats();
for(var i=0;i<items.length;i++)if(items[i].f===f)return items[i];
return null;
}

// text for the "showing ..." bar; '' if that filter has nothing to show
function filterLabel(f){
var it=statFor(f);
return it?it.t:'';
}

// the red slash and the desk's name in its colour: "/money"
function deskMark(el,d){
var sl=mkEl('span','bb-desk-slash');
sl.textContent='/';
el.appendChild(sl);
var w=mkEl('span','bb-desk desk-'+d);
w.textContent=d;
el.appendChild(w);
}

function drawFilterBar(label){
clearEl(fb);
if(!label){fb.style.display='none';return;}
var it=statFor(activeFilter);
if(it&&it.desk){
// a desk: "/money // 15 transmissions // show all ✕"
deskMark(fb,it.desk);
fb.appendChild(document.createTextNode(' // '+plural(it.n,'transmission','transmissions')+' // '));
}else if(it&&it.tag){
// one of the curator's tags, in his amber: "wtf // 3 transmissions // show all ✕"
var tw=mkEl('span','bb-tag-word');
tw.textContent=it.tag;
fb.appendChild(tw);
fb.appendChild(document.createTextNode(' // '+plural(it.n,'transmission','transmissions')+' // '));
}else fb.appendChild(document.createTextNode('showing '+label+' // '));
var b=mkEl('b');
b.textContent='show all ✕';
fb.appendChild(b);
fb.style.display='';
}

function tickText(it){return it.f?'[ '+it.t+' ]':it.t;}
// write (or rewrite) one ticker item; a desk gets "[ 15 /money ]" with the
// slash in red and the name in the desk's colour
function fillTick(s,it){
var key=(it.dot?'dot|':'')+tickText(it);
if(s.__bbTick===key)return;
s.__bbTick=key;
clearEl(s);
if(it.dot)s.appendChild(mkEl('span','bb-tick-dot'));
if(it.desk){
s.appendChild(document.createTextNode('[ '+it.n+' '));
deskMark(s,it.desk);
s.appendChild(document.createTextNode(' ]'));
}else s.appendChild(document.createTextNode(tickText(it)));
}
function tickIsActive(it){return !!it.f&&it.f===activeFilter;}
function tickHalf(){return tickHalfW;}

// The strip is moved a little each frame by the script instead of by a CSS
// animation. That way the phone only ever draws the part you can see,
// rather than keeping the whole (very wide) strip as one moving picture,
// which is what made it flicker on iPhones.
var tickHalfW=0,tickLast=0,tickLoop=0;
function tickMeasure(){tickHalfW=tickTrack.offsetWidth/2;}
function tickFrame(now){
tickLoop=0;
if(tickPaused||document.hidden){tickLast=0;return;}
var dt=tickLast?Math.min(100,now-tickLast):0;
tickLast=now;
tickSet(tickPos+dt*TICK_SPEED/1000);
tickLoop=requestAnimationFrame(tickFrame);
}
// start (or restart) the scroll from a given position in pixels
function tickRun(pos){
tickSet(pos);
tickLast=0;
if(!tickLoop)tickLoop=requestAnimationFrame(tickFrame);
}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&!tickPaused)tickRun(tickPos);});

function tickerBuild(items){
clearEl(tickTrack);
function addSet(){
items.forEach(function(it){
var s=mkEl('span','bb-tick-item'+(it.c?' '+it.c:'')+(tickIsActive(it)?' tick-active':''));
s.setAttribute('data-k',it.k);
if(it.f)s.setAttribute('data-f',it.f);
fillTick(s,it);
tickTrack.appendChild(s);
var sep=mkEl('span','bb-tick-sep');
sep.textContent='///';
tickTrack.appendChild(sep);
});
}
// repeat the set until it is wider than the ticker, then double it so the
// scroll can loop without a visible seam
addSet();
var one=tickTrack.offsetWidth||1;
var need=Math.min(40,Math.max(1,Math.ceil((tickMask.clientWidth+200)/one)));
for(var i=1;i<need;i++)addSet();
var count=tickTrack.childNodes.length;
for(var j=0;j<count;j++)tickTrack.appendChild(tickTrack.childNodes[j].cloneNode(true));
tickMeasure();
if(tickPaused)tickSet(tickPos);else tickRun(0);
}

function tickerUpdate(){
var items=tickerItems();
var sig=items.map(function(i){return i.k;}).join('|')+'@'+tickMask.clientWidth;
if(sig!==tickSig){tickSig=sig;tickerBuild(items);return;}
items.forEach(function(it){
var on=tickIsActive(it);
var els=tickTrack.querySelectorAll('[data-k="'+it.k+'"]');
for(var i=0;i<els.length;i++){
fillTick(els[i],it);
els[i].classList.toggle('tick-active',on);
}
});
tickMeasure(); // the counts may have changed the strip's width
}

// Paused = the strip stands still exactly where it was. Running = it scrolls
// by itself, picking up from where it stood.
// TICKER DRAG: the strip can be dragged sideways with a finger (or
// the mouse) at any moment, not only while paused. It picks up scrolling 3
// seconds after it is let go, unless a filter is on.
var tickPos=0,tickDrag=null,tickDragEnd=0;
var TICK_RESUME_MS=3000;
// hold the strip at a position, wrapping round so it never runs out
function tickSet(p){
var half=tickHalf();
p=half>0?p%half:0;
if(p<0)p+=half;
tickPos=p;
var r=window.devicePixelRatio||1;
tickTrack.style.transform='translateX('+(-Math.round(p*r)/r)+'px)'; // whole screen dots keep the letters crisp
}
function tickerPause(val){
if(val===tickPaused)return;
tickPaused=val;
if(!val)tickRun(tickPos);
}
function tickResumeLater(){
if(tickTimer)clearTimeout(tickTimer);
tickTimer=setTimeout(function(){tickTimer=null;if(!activeFilter&&!tickDrag)tickerPause(false);},TICK_RESUME_MS);
}
tickMask.addEventListener('pointerdown',function(e){
if(e.pointerType==='mouse'&&e.button!==0)return;
if(tickTimer){clearTimeout(tickTimer);tickTimer=null;}
tickerPause(true);
tickDrag={id:e.pointerId,x:e.clientX,start:tickPos,moved:false};
});
window.addEventListener('pointermove',function(e){
if(!tickDrag||e.pointerId!==tickDrag.id)return;
var dx=e.clientX-tickDrag.x;
if(!tickDrag.moved){
if(Math.abs(dx)<6)return;
tickDrag.moved=true;
try{tickMask.setPointerCapture(e.pointerId);}catch(ex){}
}
tickSet(tickDrag.start-dx);
});
function tickDragStop(e){
if(!tickDrag||e.pointerId!==tickDrag.id)return;
if(tickDrag.moved)tickDragEnd=Date.now();
tickDrag=null;
if(!activeFilter)tickResumeLater();
}
window.addEventListener('pointerup',tickDragStop);
window.addEventListener('pointercancel',tickDragStop);

function setFilter(f,keepScroll){
var changed=f!==activeFilter;
if(f&&changed)bbCount('filter/'+f.replace(':','-'));
if(f)clearShared(); // the reader has moved on from the shared post
activeFilter=f;
if(tickTimer){clearTimeout(tickTimer);tickTimer=null;}
if(changed&&allLines.length)render();
tickerUpdate();
tickerPause(!!activeFilter);
if(!keepScroll)window.scrollTo({top:0});
}

function jumpToLatest(){
if(!latestId)return window.scrollTo({top:0,behavior:'smooth'});
var cs=document.querySelectorAll('.post-container[data-post-id]'),el=null;
for(var i=0;i<cs.length;i++)if(cs[i].getAttribute('data-post-id')===latestId){el=cs[i];break;}
if(!el)return window.scrollTo({top:0,behavior:'smooth'});
revealOlder(el);
setTimeout(function(){if(document.body.contains(el))el.scrollIntoView({behavior:'smooth',block:'center'});},60);
}

function tickerTap(f){
if(f==='all')return setFilter(null);
if(f==='latest'){setFilter(null,true);return jumpToLatest();}
setFilter(f===activeFilter?null:f);
}

tickOuter.addEventListener('click',function(e){
var t=e.target;
if(!t||!t.closest)return;
if(Date.now()-tickDragEnd<350)return; // the end of a drag is not a tap
var item=t.closest('.bb-tick-item[data-f]');
if(item)return tickerTap(item.getAttribute('data-f'));
// the red "§ bb" label pauses and resumes the ticker
if(t.closest('#bb-ticker-label')){
if(tickTimer){clearTimeout(tickTimer);tickTimer=null;}
tickerPause(!tickPaused);
if(tickPaused&&!activeFilter)tickResumeLater();
}
});
tickOuter.addEventListener('touchstart',function(){},{passive:true}); // lets the tap highlight show on iOS
document.addEventListener('touchstart',function(){},{passive:true}); // and the press look on cards

fb.addEventListener('click',function(){setFilter(null);});

var tickResize=null;
window.addEventListener('resize',function(){
if(tickResize)clearTimeout(tickResize);
tickResize=setTimeout(tickerUpdate,200);
});

tickerUpdate();

// ── THE HEADER FOLDS AWAY ──
// The pinned area is pulled up by the header's height (less a slim strip),
// so on scrolling the big title slides off and only the ticker stays, with
// the name in small type on the strip. Nothing below moves when it folds.
{
var hdr=document.getElementById('bb-header');
var slim=mkEl('a','bb-slim-name');
slim.href='/';
slim.setAttribute('aria-label','the black brief, home');
slim.appendChild(document.createTextNode('the '));
var sl=mkEl('span');sl.textContent='/';slim.appendChild(sl);
slim.appendChild(document.createTextNode(' black brief'));
hdr.appendChild(slim);
var SLIM_H=40,folded=null;
var fit=function(){shell.style.top=-Math.max(0,hdr.offsetHeight-SLIM_H)+'px';fold();};
var fold=function(){
var f=window.pageYOffset>hdr.offsetHeight-SLIM_H-4;
if(f===folded)return;
folded=f;
document.documentElement.classList.toggle('bb-folded',f);
};
window.addEventListener('scroll',fold,{passive:true});
window.addEventListener('resize',fit);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);
fit();
}
// how far down readers get (once each per visit): 25, 50, 75, 100%
var depthSent={};
window.addEventListener('scroll',function(){
var h=document.documentElement.scrollHeight-window.innerHeight;
if(h<=0||!allLines.length)return;
var pc=(window.pageYOffset/h)*100;
[25,50,75,100].forEach(function(d){if(pc>=d-1&&!depthSent[d]){depthSent[d]=true;bbCount('scroll-'+d);}});
},{passive:true});

// ── DISPLAY SWITCH ──
var disp=document.getElementById('bb-display');
function drawDisplay(){
var m=window.bbDisplay.get(),bs=disp.querySelectorAll('button[data-mode]');
for(var i=0;i<bs.length;i++)bs[i].setAttribute('aria-pressed',String(bs[i].getAttribute('data-mode')===m));
}
if(window.bbDisplay){
disp.addEventListener('click',function(e){
var b=e.target.closest('button[data-mode]');
if(!b)return;
window.bbDisplay.set(b.getAttribute('data-mode'));
drawDisplay();
});
drawDisplay();
}else disp.style.display='none';

})();
