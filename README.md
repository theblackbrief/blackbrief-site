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

- `| words` replaces the article's headline, or an X post's wording. A tap still opens the full post.
- `#urgent`, `#sus` and `#headline` show as stamps. `#urgent` and `#headline` last 24 hours.
- A desk tag (`#world`, `#politics`, `#money`, `#tech`, `#anomaly`) files the post under that desk.
- A line starting with `§` is an editorial.
- The `@date` is added by the Shortcut.

## What's where

| | |
|---|---|
| `index.html` | The page: its words, links and layout |
| `assets/site.css` | The look, in one file: the colour list first, then the page from top to bottom |
| `assets/site.js` | The behaviour: reading posts, rows, ticker, drawer, filters, the folding header |
| `brief.json` | Today's brief: the stories that open the page. Built by GitHub, don't edit |
| `posts.txt` | The feed, one post per line |
| `old-posts.txt` | Posts housekeeping has taken out. Move a line back to restore it |
| `p/` and `cards/` | A share page and share picture for each post. Built by GitHub, don't edit |
| `rss.xml` | The RSS feed. Built by GitHub, don't edit |
| `shortlist/` | Sends old bookmarks to shortlist.theblackbrief.com, the private story-suggestions page (its own repo, `shortlist-page`) |
| `404.html` | Sends an unbuilt share link to the post on the main page |
| `tools/` | The scripts GitHub runs, below |

## Visit counter

`index.html` has a GoatCounter counter (cookie-free, no IP addresses, totals
only). The dashboard is theblackbrief.goatcounter.com (`CODE` at the bottom
of `index.html`). `site.js` also sends a few anonymous taps (`bbCount`): opens,
shares, archives, filters, returning visitors, how far people scroll.
`arrived-from-share` is a visit through a shared link, `arrived-from-rss` one
through the RSS feed, whose links end in `?from=rss`.

## What GitHub does by itself

`.github/workflows/update-site.yml` runs whenever `posts.txt` changes and every
6 hours. It saves everything in one commit called "site update".

1. `tools/housekeep.js` keeps 50 to 100 posts, removes posts older than 14 days and tweets X has deleted.
2. `tools/build-share.js` looks up headlines, X wording and video details. An X
   post's own "BREAKING:", "JUST IN:" and the like is left off (`dropLeadIn` in `tools/posts.js`). It
   files each post under a desk and writes the share pages. Its results are kept
   in `tools/share-cache.json`, which the page reads too. `tools/desk-report.json` shows how posts were filed.
   For an article it also saves a short summary, which a tap shows on a card with
   a link to the full story. `tools/ai-summary.js` has Claude write it from the
   article's text (about $1 a month, secret `ANTHROPIC_API_KEY`); when it can't,
   the card shows the publisher's own line.
   A headline that could only be read from the link gets its capitals and
   punctuation back the same way.
3. `tools/share-image.js` draws the share pictures, using the typefaces in `tools/fonts/`.
4. `tools/build-brief.js` picks today's brief, five to seven stories from the last
   day. Claude reads the headlines and says which posts are one story, which
   repeat another and which are about a tragedy. Three or more posts on one
   story become a lead with up to three short links under it. On a day whose big
   news is a tragedy, `#lol`, `#wtf` and the like stay out of the brief. When
   Claude can't be asked, simple word rules stand in.
5. `tools/build-rss.js` writes `rss.xml`. Articles carry the same summary and
   credit as their card on the site.

`tools/posts.js` holds the rules for reading a line of `posts.txt`, and
`tools/video.js` the rules for YouTube, Vimeo and Rumble links. Every tool uses both.

## Changing things

- **The look:** start with the colour list at the top of `assets/site.css`.
  Light mode is mostly that list changing its values.
  After changing `site.css` or `site.js`, raise the `?v=` number where
  `index.html` loads them, so returning visitors get the new file straight away.
- **The share pictures** are drawn separately, in `tools/share-image.js`, with
  their own copy of the colours. After changing them, raise `CARD_LOOK` in
  `tools/build-share.js` so every picture is redrawn.
- **The brief:** how many stories and links is at the top of `tools/build-brief.js`;
  what counts as one story, a repeat or a tragedy is in `STORIES` in `tools/ai-summary.js`.
- **Desks:** the account and word lists are in `tools/build-share.js` (DESKS).
- **Some rules exist twice**, once for the page and once for the tools: reading
  a line, video links, the share code (`bbCode`) and the headline backups.
  Each copy says where its twin is. Change both together.
