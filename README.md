# the / black brief

The site behind [theblackbrief.com](https://theblackbrief.com): a newsfeed of
things we don't wanna see in a world that isn't supposed to be.

It's a plain static site on GitHub Pages. There's no build step and nothing to
install. The page reads `posts.txt` straight from this repository, and GitHub
does the rest of the work by itself.

## Posting

Every post is one line of `posts.txt`, added by the Shortcut. Newest is at the bottom.

```
https://x.com/someone/status/123 @2026-12-05T09:11:38-07:00
https://www.example.com/story | my own headline #urgent @2026-12-05T10:00:00-07:00
§ an editorial, in my own words #sus
```

- `| words` replaces the article's headline.
- `#urgent`, `#sus` and `#headline` show as stamps. `#urgent` and `#headline` last 24 hours.
- A desk tag (`#world`, `#politics`, `#money`, `#tech`, `#anomaly`) files the post under that desk.
- A line starting with `§` is an editorial.
- The `@date` is added by the Shortcut.

## What's where

| | |
|---|---|
| `index.html` | The page: its words, links and layout |
| `assets/site.css` | The look. Every colour and typeface is named once at the top |
| `assets/site.js` | The behaviour: reading posts, cards, ticker, drawer, filters |
| `posts.txt` | The feed, one post per line |
| `old-posts.txt` | Posts housekeeping has taken out. Move a line back to restore it |
| `p/` and `cards/` | A share page and share picture for each post. Built by GitHub, don't edit |
| `rss.xml` | The RSS feed. Built by GitHub, don't edit |
| `shortlist/` | The private story-suggestions page. Its data lives in the private `blackbrief-shortlist` repo |
| `404.html` | Sends an unbuilt share link to the post on the main page |
| `tools/` | The scripts GitHub runs, below |

## The redesign (preview)

The new look runs beside the current one until it is switched on for everyone.

- `theblackbrief.com/?look=new` turns it on for that device (it is remembered);
  `?look=old` turns it off again. Nobody else sees it.
- `assets/new.css` holds the whole look. It loads on top of `site.css` only
  in the preview, and every rule in it starts with `html.bb-new`.
- `site.js` reads the same mark (`NEW`) for the few things that behave
  differently: the folding header, the time on each post, the shared-link
  landing, the "new since your last visit" line and "more from /desk »".
- To switch everyone over later: mark every page `bb-new` (the PREVIEW
  script in `index.html`), then the share pictures and the shortlist page follow.

## Visit counter

`index.html` has a GoatCounter counter (cookie-free, no IP addresses, totals
only). It stays off until a GoatCounter code is put in `CODE` at the bottom of
`index.html`. `site.js` then sends a few anonymous taps (`bbCount`): opens,
shares, archives, filters, returning visitors, how far people scroll.

## What GitHub does by itself

`.github/workflows/update-site.yml` runs whenever `posts.txt` changes and every
6 hours. It saves everything in one commit called "site update".

1. `tools/housekeep.js` keeps 50 to 100 posts, removes posts older than 14 days and tweets X has deleted.
2. `tools/build-share.js` looks up headlines, X wording and video details. It
   files each post under a desk and writes the share pages. Its results are kept
   in `tools/share-cache.json`, which the page reads too. `tools/desk-report.json` shows how posts were filed.
3. `tools/share-image.js` draws the share pictures, using the typefaces in `tools/fonts/`.
4. `tools/build-rss.js` writes `rss.xml`.

`tools/posts.js` holds the rules for reading a line of `posts.txt`, and
`tools/video.js` the rules for YouTube, Vimeo and Rumble links. Every tool uses both.

## Changing things

- **The look:** start with the colour list at the top of `assets/site.css`.
  After changing `site.css` or `site.js`, raise the `?v=` number where
  `index.html` loads them, so returning visitors get the new file straight away.
- **The share pictures** are drawn separately, in `tools/share-image.js`, with
  their own copy of the colours. After changing them, raise `CARD_LOOK` in
  `tools/build-share.js` so every picture is redrawn.
- **Desks:** the account and word lists are in `tools/build-share.js` (DESKS).
- **Some rules exist twice**, once for the page and once for the tools: reading
  a line, video links, the share code (`bbCode`) and the headline backups.
  Each copy says where its twin is. Change both together.
