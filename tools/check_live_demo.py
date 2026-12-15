#!/usr/bin/env python3
"""Verify that the public Pages demo serves the expected embedded app version."""
import argparse
import re
import sys
import urllib.request

DEFAULT_URL = "https://elasto-c.github.io/markdown-webbook/dist/markdown_webbook.html"
VERSION_RE = re.compile(rb'\bAPP_VERSION\s*=\s*["\']([^"\']+)["\']')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expect", required=True, help="Expected application version, e.g. 1.9.1")
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--timeout", type=float, default=20)
    args = parser.parse_args()
    request = urllib.request.Request(args.url, headers={"User-Agent": "Markdown-Webbook-release-check/1"})
    try:
        with urllib.request.urlopen(request, timeout=args.timeout) as response:
            if response.status != 200:
                raise RuntimeError(f"HTTP status {response.status}")
            html = response.read()
            final_url = response.geturl()
    except Exception as error:
        print(f"live demo check: ERROR — {error}", file=sys.stderr)
        return 1
    match = VERSION_RE.search(html)
    if not match:
        print("live demo check: ERROR — runtime APP_VERSION was not found in the served artifact", file=sys.stderr)
        return 1
    actual = match.group(1).decode("ascii", "replace")
    if actual != args.expect:
        print(f"live demo check: FAIL — public demo is {actual}, expected {args.expect} ({final_url})", file=sys.stderr)
        return 1
    print(f"live demo check: PASS — {final_url} serves Markdown Webbook {actual} ({len(html)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
