# Zoneary Insights: how the article section works

Insights is the article section at `/insights/`. Like the rest of the site it is hand-written static
HTML. There is no generator. This note is the contract for adding an article by hand, and for any
later tool that writes these files.

## Files

| Path | What it is |
|---|---|
| `site/insights/index.html` | Landing page: featured article, filters, article cards |
| `site/insights/insights.css` | The section's own sheet. Sits on top of `css/styles.css` |
| `site/insights/<slug>/index.html` | One article. Its images live beside it in the same folder |
| `site/insights/editorial-standards/index.html` | How articles are written and approved |
| `site/insights/feed.xml` | Atom feed, newest first |
| `docs/insights/example-article.html` | Every article feature with placeholder text. Copy from it. Not deployed |

## Drafts cannot be published by accident

A page that is not approved yet:

- shows a banner and carries `<meta name="robots" content="noindex, nofollow">`;
- is marked `<body data-test-content="true">`;
- is left out of `site/sitemap.xml`.

`tools/check_site.py` fails while any page is marked, and the production publish workflow runs that
check. For local work, run `python tools/check_site.py --allow-test-content`.

## Publication day

After the exact page is approved:

```
python tools/insights_release.py --date 2027-01-05
python tools/check_site.py
```

The first command removes the draft guards, sets the publication date everywhere it appears (page,
metadata, structured data, feed), adds the sitemap lines and dates the landing page and homepage there. It refuses while an image slot is empty.
Update the homepage link in the same change (step 11 below). It changes files only: commit, review and publish as `DEPLOYMENT.md` describes.

## Adding an article

Article text comes from a sealed PRESS package. In the Zoneary-Media repository, `tools/press_html.py`
writes it between the page's `press:body` markers and, with `--check`, proves the page still matches.

1. **Copy** `docs/insights/example-article.html` (every feature, placeholder text) or an existing article
   to `site/insights/<slug>/index.html`. A slug is lower-case words joined by
   hyphens. It never changes after publication.
2. **Fill the head:** `<title>`, description, canonical (`https://zoneary.com/insights/<slug>/`),
   Open Graph and Twitter tags, `article:published_time` and `article:modified_time`, and both JSON-LD
   blocks (`Article` and `BreadcrumbList`). The JSON-LD must say what the page shows.
3. **Fill the body:** category line, `<h1>`, description, published and updated dates in `<time>`
   elements, reading time, the hero image with real alt text, the text, the sources list.
4. **Product reference:** at most one `aside.ar-product`, after the text, labelled as shown. Product
   statements must be approved wording.
5. **Previous and next:** update `nav.ar-pn` on the new page and on its neighbours.
6. **Related articles:** two cards in `section.ar-related`.
7. **Landing page:** add a card at the top of `.in-grid` with `data-type` (`educational` or `product`)
   and `data-product` (`wt`, `pg`, `sn` or `none`). Move the featured block if this is the new lead.
8. **Feed:** add an `<entry>` at the top of `feed.xml` and set the feed's `<updated>`.
   Put `<!-- DRAFT ENTRY -->` straight after `<entry>` until publication day.
9. **Dates and sitemap:** mark the visible dates `<time datetime="..." data-release>`. The release step
   sets them and adds the sitemap line.
10. **Image text:** every image in the article has real alt text, including the byline icon
   (`alt="Zoneary logo"`). Bing reports an empty alt as missing.
11. **Homepage:** on publication day, point the "Latest from Zoneary Insights" link in `site/index.html`
   at the new article, with the same title as the feed entry and the article's own description.
   `check_site.py` fails if the link and the newest published feed entry disagree.
12. **Check:** `python tools/check_site.py`, then preview locally.

When an article is corrected later, change the visible "Updated" date, `article:modified_time`,
`dateModified`, the feed entry's `<updated>` and the sitemap's `<lastmod>` together, and say what changed
at the end of the article: `<p class="ar-correction"><strong>Correction, January 9, 2027.</strong> ...</p>`.

## Filters

The landing-page filters need no JavaScript. Six radio inputs sit before the chips; `insights.css`
hides the cards whose `data-type` or `data-product` does not match the checked one.

## Images

Original diagrams and real product screenshots only. 1600 by 900, WebP, stored in the article's own
folder. Every image needs alt text that says what it shows.
