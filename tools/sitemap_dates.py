#!/usr/bin/env python3
"""
Keep the <lastmod> dates in site/sitemap.xml honest.

Search engines use lastmod only while it proves accurate, so a date moves when a
page's own content changes and stays put otherwise. This compares each page with
the version that is live now (origin/production) and looks only at what a reader
sees: text and images. Navigation, footer, scripts, styles and comments are ignored.

Usage (run `git fetch origin` first)
  python tools/sitemap_dates.py                          # report; changes nothing
  python tools/sitemap_dates.py --set 2027-01-05         # date every changed page
  python tools/sitemap_dates.py --set 2027-01-05 --skip support.html
  python tools/sitemap_dates.py --set 2027-01-05 --only sentinel/

--skip    leave a page alone because its change is trivial (a typo, a reorder)
--only    date exactly these pages, including changes this tool cannot see: a
          picture replaced under the same filename, or text drawn by a script

Pages are named as in the sitemap, without the domain; the homepage is "home".
It edits site/sitemap.xml only. See "Sitemap dates" in DEPLOYMENT.md.
"""

import argparse
import datetime as dt
import os
import re
import subprocess
import sys
from html import unescape

BASE = "https://zoneary.com/"
ENTRY = re.compile(r"<url><loc>([^<]+)</loc>(?:<lastmod>([^<]*)</lastmod>)?</url>")
IGNORED = re.compile(
    r'<!--.*?-->|<(script|style|nav|footer)\b.*?</\1>|<header class="nav\b.*?</header>', re.S)


def content(page):
    """What a reader sees: the body's text and its image files."""
    body = IGNORED.sub(" ", page[page.find("<body"):])
    images = re.findall(r'<img\b[^>]*?\bsrc="([^"?]+)', body)
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", body)).split()), images


def git_show(spec):
    r = subprocess.run(["git", "show", spec], capture_output=True)
    return r.stdout.decode("utf-8") if r.returncode == 0 else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", default="site")
    ap.add_argument("--live", default="origin/production", help="git ref holding the live site")
    ap.add_argument("--set", metavar="YYYY-MM-DD", type=dt.date.fromisoformat, help="publication date to write")
    ap.add_argument("--only", nargs="+", metavar="PAGE")
    ap.add_argument("--skip", nargs="+", metavar="PAGE", default=[])
    args = ap.parse_args()
    if args.only and not args.set:
        ap.error("--only needs --set")

    live_map = git_show(args.live + ":sitemap.xml")
    if live_map is None:
        sys.exit("cannot read %s; run: git fetch origin" % args.live)
    live_dates = dict(ENTRY.findall(live_map))

    path = os.path.join(args.site, "sitemap.xml")
    text = open(path, encoding="utf-8").read()
    pages = {loc[len(BASE):] or "home": (loc, date) for loc, date in ENTRY.findall(text)}
    unknown = [p for p in (args.only or []) + args.skip if p not in pages]
    if unknown:
        sys.exit("not in the sitemap: %s" % ", ".join(unknown))

    due = []
    for name, (loc, date) in pages.items():
        f = loc[len(BASE):]
        f = f + "index.html" if not f or f.endswith("/") else f
        old = git_show("%s:%s" % (args.live, f))
        new = open(os.path.join(args.site, f), encoding="utf-8").read()
        if args.only:
            if name in args.only:
                due.append(name)
        elif name not in args.skip and (old is None or content(old) != content(new)):
            due.append(name)

    if args.set:
        for name in due:
            loc = pages[name][0]
            text = re.sub(r"<url><loc>%s</loc>(?:<lastmod>[^<]*</lastmod>)?</url>" % re.escape(loc),
                          "<url><loc>%s</loc><lastmod>%s</lastmod></url>" % (loc, args.set), text)
            print("%s: lastmod %s" % (name, args.set))
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        if not due:
            print("no page content differs from the live site; nothing to date")
        return 0

    stale = 0
    for name in due:
        loc, date = pages[name]
        # equal dates are fine when the site is published twice in one day
        moved = bool(date) and (date > live_dates.get(loc, "") or date >= dt.date.today().isoformat())
        stale += not moved
        print("%s: content differs from the live site; lastmod %s%s"
              % (name, date or "missing", "" if moved else "  <-- not updated"))
    print("%d page(s) changed, %d with a date that was not updated" % (len(due), stale))
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
