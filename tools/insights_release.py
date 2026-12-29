#!/usr/bin/env python3
"""
Publication-day step for Zoneary Insights: turn approved draft pages into public ones.

  python tools/insights_release.py --date 2027-01-05

For every page under site/insights/ that is still marked as a draft it removes the
draft guards (banner, noindex, body marker), sets the publication date and adds the
page to the sitemap, and dates the Insights landing page and the homepage there
because both show the new article; it also dates the draft feed entry. It refuses, changing
nothing, while a page still has an empty image slot. It edits files only: it does
not commit, push or publish. Run tools/check_site.py afterwards. See docs/insights.md.
"""

import argparse
import datetime as dt
import glob
import os
import re
import sys

GUARDS = (
    re.compile(r"<!-- DRAFT GUARD: not approved.*?-->\n<meta name=\"robots\"[^>]*>\n"),
    re.compile(r"<!-- DRAFT GUARD: banner -->\n<div class=\"in-test\".*?</div>\n\n?"),
)
MARK = ' data-test-content="true"'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--date", required=True, help="publication date, YYYY-MM-DD")
    ap.add_argument("--site", default="site")
    args = ap.parse_args()
    day = dt.date.fromisoformat(args.date)
    iso, words = day.isoformat(), "%s %d, %d" % (day.strftime("%B"), day.day, day.year)

    out, locs = {}, []
    for path in sorted(glob.glob(os.path.join(args.site, "insights", "**", "index.html"), recursive=True)):
        text = open(path, encoding="utf-8").read()
        if MARK not in text:
            continue
        if 'class="in-img"' in text and "<span>Lead image" in text:
            sys.exit("%s: the lead image is still missing. Nothing was changed." % path)
        for guard in GUARDS:
            text, n = guard.subn("", text)
            if n != 1:
                sys.exit("%s: expected each draft guard once. Nothing was changed." % path)
        text = text.replace(MARK, "")
        text = re.sub(r'<time datetime="[^"]*" data-release>[^<]*</time>',
                      '<time datetime="%s">%s</time>' % (iso, words), text)
        text = re.sub(r'("date(?:Published|Modified)": "|"article:(?:published|modified)_time" content=")\d{4}-\d\d-\d\d',
                      r"\g<1>" + iso, text)
        out[path] = text
        locs.append(re.search(r'rel="canonical" href="([^"]+)"', text).group(1))
    if not out:
        sys.exit("No draft pages found. Nothing was changed.")

    feed = os.path.join(args.site, "insights", "feed.xml")
    text = open(feed, encoding="utf-8").read()
    def date_entry(m):
        return re.sub(r"(<(?:published|updated)>)\d{4}-\d\d-\d\d", r"\g<1>" + iso, m.group(0)).replace("<!-- DRAFT ENTRY -->", "")
    text = re.sub(r"<entry><!-- DRAFT ENTRY -->.*?</entry>", date_entry, text, flags=re.S)
    out[feed] = re.sub(r"(<updated>)\d{4}-\d\d-\d\d", r"\g<1>" + iso, text, count=1)

    smap = os.path.join(args.site, "sitemap.xml")
    text = open(smap, encoding="utf-8").read()
    lines = "".join("  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n" % (u, iso) for u in locs if "<loc>%s</loc>" % u not in text)
    text = text.replace("</urlset>", lines + "</urlset>")
    for u in ("https://zoneary.com/", "https://zoneary.com/insights/"):
        text = re.sub(r"(<loc>%s</loc><lastmod>)[^<]*" % re.escape(u), r"\g<1>" + iso, text)
    out[smap] = text

    for path, text in out.items():
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        print("updated", path)


if __name__ == "__main__":
    main()
