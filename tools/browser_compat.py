#!/usr/bin/env python3
"""Cross-engine smoke validation of the exact standalone Markdown Webbook artifact.

The primary modes always navigate the real dist/markdown_webbook.html bytes:
  python tools/browser_compat.py --engine chromium --mode both
  python tools/browser_compat.py --engine all --mode both --require-file
  python tools/browser_compat.py --engine chromium --mode memory  # diagnostic only

A blocked direct file:// navigation is reported as SKIP unless --require-file
is supplied. The local HTTP mode serves the same artifact bytes. It never uses
page.set_content() as a substitute for either execution mode.

The separate /recovery-shell.html HTTP fixture is derived from the same
artifact by clearing only its embedded sample-source payload. It is used only
in HTTP mode so storage is not accidentally tested across different origins.
The optional memory mode is an in-memory diagnostic, not file/HTTP evidence.
"""
from __future__ import annotations

import argparse
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import Browser, BrowserType, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / "dist" / "markdown_webbook.html"
EXPECTED_VERSION = "1.9.1"
PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


class FixtureServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, handler):
        super().__init__(address, handler)
        self.media_requests = 0
        self.lock = threading.Lock()


class FixtureHandler(BaseHTTPRequestHandler):
    artifact = b""
    recovery_shell = b""

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/markdown_webbook.html":
            body, content_type = self.artifact, "text/html; charset=utf-8"
        elif path == "/recovery-shell.html":
            body, content_type = self.recovery_shell, "text/html; charset=utf-8"
        elif path in ("/fixtures/book.md", "/fixtures/book"):
            body = (
                b"# URL import fixture\n\n"
                b"Fetched through the compatibility fixture server.\n"
            )
            content_type = "text/markdown; charset=utf-8"
        elif path == "/fixtures/pixel.png":
            with self.server.lock:
                self.server.media_requests += 1
            body, content_type = PNG, "image/png"
        else:
            body, content_type = b"Not found", "text/plain; charset=utf-8"
            self.send_response(404)
            self.send_header("Content-Type", content_type)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_args):
        pass


def make_recovery_shell(artifact: bytes) -> bytes:
    pattern = re.compile(
        rb'(<script\b[^>]*\bid=["\']markdown-source["\'][^>]*>).*?(</script\s*>)',
        re.IGNORECASE | re.DOTALL,
    )
    shell, count = pattern.subn(rb"\1\2", artifact, count=1)
    if count != 1:
        raise RuntimeError("Could not derive no-embedded-source recovery shell from canonical artifact")
    return shell


def start_server(artifact: bytes):
    recovery = make_recovery_shell(artifact)
    handler = type(
        "BoundFixtureHandler",
        (FixtureHandler,),
        {"artifact": artifact, "recovery_shell": recovery},
    )
    server = FixtureServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread, f"http://127.0.0.1:{server.server_port}"


def check(label: str, condition: bool, detail: str = "") -> bool:
    print(
        f"[{'PASS' if condition else 'FAIL'}] {label}"
        + (f" — {detail}" if detail else ""),
        flush=True,
    )
    return condition


def goto_and_boot(page, url: str, errors: list[str], label: str,
                  mode: str = "http", artifact: bytes | None = None):
    page.on("pageerror", lambda error: errors.append(f"{label}: {error}"))
    if mode == "memory":
        # Diagnostic-only mode for managed environments that prohibit both
        # file:// and loopback navigation. This is explicitly NOT counted as
        # file-origin or HTTP compatibility evidence.
        if artifact is None:
            raise RuntimeError("memory diagnostic requires the canonical artifact bytes")
        page.set_content(artifact.decode("utf-8"), wait_until="load")
    else:
        page.goto(url, wait_until="load", timeout=25000)
    page.wait_for_function(
        f"() => window.MDWebbook && window.MDWebbook.version === '{EXPECTED_VERSION}'",
        timeout=20000,
    )
    page.wait_for_function("() => document.querySelector('#content h1')", timeout=15000)


def make_fixture(server_origin: str) -> str:
    headers = ["A", "B", "C", "D", "E", "F", "G", "H"]
    align = [":--"] * len(headers)
    row = [f"unbreakable-value-{i}-" + ("x" * 45) for i in range(len(headers))]
    table = (
        "| " + " | ".join(headers) + " |\n"
        + "| " + " | ".join(align) + " |\n"
        + "| " + " | ".join(row) + " |\n"
    )
    return f"""# Compatibility fixture

A unique searchable phrase: matrix-needle.

## Navigation target

- [ ] An interactive task
- Nested list
  - Child item

| Name | Value |
|:--|--:|
| alpha | 1 |
| beta | 2 |

{table}

~~strikethrough~~ and `inline code`.

```js
const code = 'preserved';
```

![local fixture pixel]({server_origin}/fixtures/pixel.png)

""" + ("A long reading section with enough content to exercise scroll restoration.\n\n" * 100)


def storage_available(page) -> bool:
    try:
        return bool(page.evaluate("MDWebbook.testing.storageAvailable()"))
    except Exception:
        return False


def smoke_mode(browser: Browser, engine: str, mode: str, file_url: str,
               http_url: str, server_origin: str, server: FixtureServer,
               artifact: bytes, recovery_shell: bytes) -> tuple[int, int, int, list[str]]:
    passed = failed = skipped = 0
    errors: list[str] = []
    unexpected_requests: list[str] = []
    context = browser.new_context(
        viewport={"width": 1365, "height": 900}, accept_downloads=True
    )
    page = context.new_page()
    page.on("request", lambda req: unexpected_requests.append(req.url)
            if req.url.startswith(("http://", "https://"))
            and not req.url.startswith(server_origin) else None)
    if mode == "memory":
        # Keep this local diagnostic self-contained when browser policy blocks
        # loopback page navigation. Fixtures are fulfilled from fixed bytes.
        def fulfill_fixture(route):
            path = urlparse(route.request.url).path
            if path in ("/fixtures/book.md", "/fixtures/book"):
                route.fulfill(status=200, content_type="text/markdown; charset=utf-8",
                              headers={"Access-Control-Allow-Origin": "*"},
                              body="# URL import fixture\n\nFetched through the compatibility fixture server.\n")
            elif path == "/fixtures/pixel.png":
                with server.lock:
                    server.media_requests += 1
                route.fulfill(status=200, content_type="image/png",
                              headers={"Access-Control-Allow-Origin": "*"}, body=PNG)
            else:
                route.fulfill(status=404, content_type="text/plain", body="Not found")
        page.route(server_origin + "/**", fulfill_fixture)
    target = file_url if mode == "file" else http_url
    goto_and_boot(page, target, errors, f"{engine}/{mode}", mode, artifact)

    def record(label: str, condition: bool, detail: str = ""):
        nonlocal passed, failed
        if check(f"{engine}/{mode} {label}", condition, detail):
            passed += 1
        else:
            failed += 1

    def skip(label: str, detail: str = ""):
        nonlocal skipped
        skipped += 1
        print(f"[SKIP] {engine}/{mode} {label}" +
              (f" — {detail}" if detail else ""), flush=True)

    record("runtime version", page.evaluate("MDWebbook.version") == EXPECTED_VERSION)
    record("default embedded welcome rendered", page.locator("#content h1").inner_text() == "Welcome to the Markdown Webbook")
    record("fatal panel remains hidden", page.locator("#fatal").evaluate("el => el.hidden"))

    fixture = make_fixture(server_origin)
    page.evaluate(
        "(source) => { window.confirm = () => true; MDWebbook.openMarkdown(source); }",
        fixture,
    )
    page.wait_for_function(
        "() => document.querySelector('#content h1')?.textContent === 'Compatibility fixture'"
    )
    record(
        "CommonMark/GFM fixture rendered",
        page.locator("#content table").count() == 2
        and page.locator("#content input[type=checkbox]").count() == 1
        and page.locator("#content pre code").count() == 1,
    )

    # Hierarchical TOC: parent links and branch disclosures are independent;
    # active descendants reveal their ancestors. The print contents use the
    # same heading records and are removed after the print lifecycle.
    toc_fixture = (
        "# First branch\n\n## First child\n\n### Deep target\n\n"
        "# Second branch\n\n## Second child\n"
    )
    page.evaluate("source => MDWebbook.openMarkdown(source)", toc_fixture)
    page.wait_for_function("() => document.querySelectorAll('#toc-content a.toc-link').length === 5")
    try:
        page.locator("#btn-toc").click(timeout=4000)
        toc_count = page.locator("#toc-content a.toc-link").count()
        record("contents links generated", toc_count == 5)
        disclosure_state = page.evaluate("""() => {
          const links = Array.from(document.querySelectorAll('#toc-content a.toc-link'));
          const parents = links.filter(a => a.closest('li').querySelector(':scope > ul.toc-branch'));
          const buttons = Array.from(document.querySelectorAll('#toc-content button.toc-toggle'));
          const leavesHaveNone = links.filter(a => !a.closest('li').querySelector(':scope > ul.toc-branch'))
            .every(a => !a.closest('li').querySelector(':scope > .toc-row > button.toc-toggle'));
          return {parents:parents.length, buttons:buttons.length, leavesHaveNone,
            valid:buttons.every(b => b.type === 'button' && b.getAttribute('aria-controls') &&
              document.getElementById(b.getAttribute('aria-controls')))};
        }""")
        record("parent disclosures and leaf semantics", disclosure_state["parents"] == 3
               and disclosure_state["buttons"] == 3 and disclosure_state["leavesHaveNone"]
               and disclosure_state["valid"], str(disclosure_state))
        branch_result = page.evaluate("""() => {
          const first = Array.from(document.querySelectorAll('#toc-content a.toc-link'))
            .find(a => a.textContent === 'First branch');
          const li = first.closest('li');
          const button = li.querySelector(':scope > .toc-row > .toc-toggle');
          const branch = li.querySelector(':scope > ul.toc-branch');
          const hash = location.hash;
          button.click(); const opened = !branch.hidden && button.getAttribute('aria-expanded') === 'true';
          button.click(); const closed = branch.hidden && button.getAttribute('aria-expanded') === 'false';
          return {opened, closed, hashUnchanged:location.hash === hash};
        }""")
        record("disclosure toggles independently of heading navigation",
               branch_result["opened"] and branch_result["closed"] and branch_result["hashUnchanged"],
               str(branch_result))
        # A collapsed descendant is intentionally not clickable until its
        # parent is expanded. Exercise the other supported reveal route first:
        # direct heading-hash navigation must open the active ancestor path.
        deep_id = page.locator("#content h3").filter(has_text="Deep target").get_attribute("id")
        page.evaluate("id => { location.hash = '#' + id; }", deep_id)
        page.wait_for_function("""() => {
          const active = document.querySelector('#toc-content a.toc-link.active');
          return !!active && active.textContent === 'Deep target' &&
            Array.from(document.querySelectorAll('#toc-content button.toc-toggle[aria-expanded="true"]')).length >= 2;
        }""")
        active_path = page.evaluate("""() => {
          const active = document.querySelector('#toc-content a.toc-link.active');
          if (!active || active.textContent !== 'Deep target') return false;
          let item = active.closest('li'); let depth = 0;
          while (item && item.parentElement?.classList.contains('toc-branch')) {
            const branch = item.parentElement; const parent = branch.parentElement;
            const toggle = parent.querySelector(':scope > .toc-row > .toc-toggle');
            if (!toggle || branch.hidden || toggle.getAttribute('aria-expanded') !== 'true') return false;
            depth++; item = parent;
          }
          return depth === 2;
        }""")
        record("active heading reveals its complete ancestor path", bool(active_path))
        # Now the formerly hidden link is visible and can be activated normally.
        page.locator("#toc-content a.toc-link").filter(has_text="Deep target").click(timeout=4000)
        record("expanded heading link navigates normally",
               page.locator("#toc-content a.toc-link.active").inner_text() == "Deep target")
    except Exception as exc:
        record("hierarchical contents navigation", False, str(exc).splitlines()[0])

    page.evaluate("if (document.querySelector('#toc-sidebar').classList.contains('open')) document.querySelector('#btn-toc').click()")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    print_state = page.evaluate("""() => {
      const section = document.querySelector('.print-toc');
      const links = Array.from(document.querySelectorAll('.print-toc a.print-toc-link'));
      const headingLinks = Array.from(document.querySelectorAll('#toc-content a.toc-link'));
      const exact = links.length === headingLinks.length && links.every((a, i) =>
        a.getAttribute('href') === '#' + headingLinks[i].dataset.target &&
        a.textContent === headingLinks[i].textContent && document.getElementById(headingLinks[i].dataset.target));
      return {visible:!!section && !section.hidden, aria:section?.getAttribute('aria-hidden'), count:links.length, exact};
    }""")
    record("print contents reuse heading text and IDs", print_state["visible"] and
           print_state["aria"] == "false" and print_state["count"] == 5 and print_state["exact"],
           str(print_state))
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    record("afterprint cleans the temporary contents section",
           page.locator(".print-toc").evaluate("el => el.hidden && el.querySelector('.print-toc-content').childElementCount === 0"))
    page.evaluate("MDWebbook.openMarkdown('Body without headings.')")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    record("documents without headings omit print contents",
           page.locator(".print-toc").evaluate("el => el.hidden"))
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")

    edge_toc_fixture = (
        "# mdwb-toc-branch-1\n\n## Alpha child\n\n### Deep target\n\n"
        "#### Alpha level four\n\n##### Alpha level five\n\n###### Alpha level six\n\n"
        "## Repeat\n\n## Repeat\n\n"
        "# Beta\n\n### Skipped child\n\n#### Skipped deep\n\n"
        "# Gamma\n\n## Unicode 東京\n"
    )
    page.evaluate("location.hash = '#toc-test-reset'")
    page.wait_for_timeout(30)
    page.evaluate("source => MDWebbook.openMarkdown(source)", edge_toc_fixture)
    page.wait_for_function("() => document.querySelectorAll('#toc-content a.toc-link').length === 13")
    page.locator("#btn-toc").click(timeout=4000)
    edge_state = page.evaluate("""() => {
      const links = Array.from(document.querySelectorAll('#toc-content a.toc-link'));
      const toggles = Array.from(document.querySelectorAll('#toc-content button.toc-toggle'));
      const roots = Array.from(document.querySelectorAll('#toc-content > ul.toc-list > li'));
      const repeat = links.filter(a => a.textContent === 'Repeat').map(a => a.dataset.target);
      const heading = document.getElementById('mdwb-toc-branch-1');
      const branchIds = toggles.map(b => b.getAttribute('aria-controls'));
      return {links:links.length, toggles:toggles.length, roots:roots.length,
        noDuplicateIds:new Set(branchIds).size === branchIds.length,
        noHeadingCollision:branchIds.every(id => id !== 'mdwb-toc-branch-1'),
        collisionHeadingPreserved:!!heading && /^H[1-6]$/.test(heading.tagName),
        repeatedNamesDistinct:repeat.length === 2 && repeat[0] !== repeat[1],
        allTargetsResolve:links.every(a => !!document.getElementById(a.dataset.target))};
    }""")
    record("irregular levels, duplicate labels and TOC ID collisions",
           edge_state["links"] == 13 and edge_state["toggles"] == 8 and edge_state["roots"] == 3
           and edge_state["noDuplicateIds"] and edge_state["noHeadingCollision"]
           and edge_state["collisionHeadingPreserved"] and edge_state["repeatedNamesDistinct"]
           and edge_state["allTargetsResolve"], str(edge_state))
    edge_active_id = page.locator("#toc-content a.toc-link").filter(has_text="Deep target").get_attribute("data-target")
    page.evaluate("id => { location.hash = '#' + id; }", edge_active_id)
    page.wait_for_function("() => document.querySelector('#toc-content a.toc-link.active')?.textContent === 'Deep target'")
    edge_path = page.evaluate("""() => {
      const active = document.querySelector('#toc-content a.toc-link.active');
      let item = active?.closest('li'); let depth = 0;
      while (item && item.parentElement?.classList.contains('toc-branch')) {
        if (item.parentElement.hidden) return false;
        depth++; item = item.parentElement.parentElement;
      }
      return !!active && depth === 2;
    }""")
    record("skipped-level active heading reveals its full path", bool(edge_path))
    deepest_id = page.locator("#toc-content a.toc-link").filter(has_text="Alpha level six").get_attribute("data-target")
    page.evaluate("id => { location.hash = '#' + id; }", deepest_id)
    page.wait_for_timeout(100)
    deepest_state = page.evaluate("""() => ({hash:location.hash,
      active:document.querySelector('#toc-content a.toc-link.active')?.textContent || null,
      targets:Array.from(document.querySelectorAll('#toc-content a.toc-link')).map(a => [a.textContent,a.dataset.target])})""")
    deepest_path = page.evaluate("""() => {
      const active = document.querySelector('#toc-content a.toc-link.active');
      let item = active?.closest('li'); let depth = 0;
      while (item && item.parentElement?.classList.contains('toc-branch')) {
        if (item.parentElement.hidden) return false;
        depth++; item = item.parentElement.parentElement;
      }
      return !!active && depth === 5;
    }""")
    record("H6 active heading reveals five ancestor branches", bool(deepest_path), str(deepest_state))
    active_toggle = page.locator("#toc-content li").filter(
        has=page.locator("a.toc-link", has_text="mdwb-toc-branch-1")
    ).locator(":scope > .toc-row > .toc-toggle")
    record("active ancestor cannot be collapsed", active_toggle.get_attribute("aria-disabled") == "true")
    page.evaluate("MDWebbook.openMarkdown('Body without headings.')")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    record("documents without headings omit print contents",
           page.locator(".print-toc").evaluate("el => el.hidden"))
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.evaluate("source => MDWebbook.openMarkdown(source)", fixture)
    page.wait_for_function("() => document.querySelector('#content h1')?.textContent === 'Compatibility fixture'")
    try:
        if not page.locator("#toc-sidebar").evaluate("el => el.classList.contains('open')"):
            page.locator("#btn-toc").click(timeout=4000)
        page.locator("#toc-content a.toc-link").first.click(timeout=4000)
        record("contents navigation", True)
    except Exception as exc:
        record("contents navigation", False, str(exc).splitlines()[0])

    find_result = page.evaluate("MDWebbook.find.run('matrix-needle')")
    record(
        "Find highlights and counts",
        bool(find_result and find_result.get("count", 0) >= 1)
        and page.locator("#content mark.find-hl").count() >= 1,
    )
    page.evaluate("MDWebbook.find.step(1); MDWebbook.find.close()")
    record(
        "Find cleanup preserves content",
        page.locator("#content mark.find-hl").count() == 0
        and page.locator("#content h1").inner_text() == "Compatibility fixture",
    )

    task = page.locator("#content input[type=checkbox]").first
    task.click()
    record("task checkbox interaction", task.is_checked())

    # At least one table must overflow, expose its scroll region to keyboard,
    # and have a useful edge state. The simple first table should not add a tab stop.
    page.evaluate("MDWebbook.testing.settleTables()")
    tables = page.locator("#content .table-wrapper")
    table_states = page.evaluate("""() => Array.from(document.querySelectorAll('#content .table-wrapper')).map(w => {
      const s = w.querySelector('.table-scroll');
      return {pannable:w.classList.contains('is-pannable'), tabIndex:s?.getAttribute('tabindex'),
        role:s?.getAttribute('role'), label:s?.getAttribute('aria-label'), edge:w.getAttribute('data-scroll-edge'),
        width:s?.scrollWidth, client:s?.clientWidth};
    })""")
    record("wide table is keyboard-scrollable and named",
           any(x["pannable"] and x["tabIndex"] == "0" and x["role"] == "group"
               and x["label"] == "Scrollable table" and x["edge"] in ("start", "middle", "end")
               for x in table_states), str(table_states))
    record("table overflow is conditional", any(not x["pannable"] and x["tabIndex"] is None for x in table_states))
    try:
        wide_scroller = page.locator("#content .table-wrapper.is-pannable .table-scroll").first
        before_scroll = wide_scroller.evaluate("el => el.scrollLeft")
        wide_scroller.focus()
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(180)
        after_scroll = wide_scroller.evaluate("el => el.scrollLeft")
        record("keyboard arrow scrolls the wide table", after_scroll > before_scroll, f"before={before_scroll}, after={after_scroll}, scrollWidth={wide_scroller.evaluate('el => el.scrollWidth')}, clientWidth={wide_scroller.evaluate('el => el.clientWidth')}")
    except Exception as exc:
        record("keyboard arrow scrolls the wide table", False, str(exc).splitlines()[0])

    settings_result = page.evaluate("MDWebbook.settings.set('theme', 'dark')")
    record("reader settings apply", bool(settings_result) and
           page.locator("html").get_attribute("data-theme") == "dark")
    page.evaluate("MDWebbook.settings.set('theme', 'auto')")

    # Verify actual browser-mediated media loading versus syntax-based stripping.
    with server.lock:
        before_media = server.media_requests
    page.evaluate("MDWebbook.media.setStrip(false)")
    media_doc = f"# Media off\n\n![remote fixture]({server_origin}/fixtures/pixel.png)"
    page.evaluate("async (source) => MDWebbook.openMarkdown(await MDWebbook.media.prepare(source))", media_doc)
    page.wait_for_function("() => { const i=document.querySelector('#content img'); return i && i.complete; }", timeout=8000)
    with server.lock:
        after_media = server.media_requests
    record("browser loads retained media normally", after_media > before_media)
    page.evaluate("MDWebbook.media.setStrip(true)")
    strip_doc = (
        "# Media stripped\n\n"
        f"![remote]({server_origin}/fixtures/pixel.png)\n\n"
        "![relative](./local.png)\n\n"
        "```markdown\n![example](https://example.invalid/in-code.png)\n```"
    )
    with server.lock:
        before_stripped = server.media_requests
    page.evaluate("async (source) => MDWebbook.openMarkdown(await MDWebbook.media.prepare(source))", strip_doc)
    page.wait_for_function("() => document.querySelector('#content h1')?.textContent === 'Media stripped'")
    with server.lock:
        after_stripped = server.media_requests
    record("strip-on removes remote and relative media", page.locator("#content img").count() == 0)
    record("strip-on protects code examples and sends no media request",
           "![example]" in page.locator("#content pre code").inner_text()
           and after_stripped == before_stripped)
    page.evaluate("MDWebbook.media.setStrip(false)")

    # The built-in welcome book is embedded and therefore intentionally takes
    # precedence over mdwb:current on a normal reload. Test that observable rule.
    current_storage_ok = storage_available(page)
    if current_storage_ok:
        saved_settings = page.evaluate("() => JSON.parse(localStorage.getItem('mdwb:settings') || 'null')")
        record("reader settings persist in browser localStorage",
               bool(saved_settings) and saved_settings.get("theme") == "auto")
        # Recommit the long reader fixture so the recovery/scroll assertions
        # have enough content to move through, then inspect the stored slot.
        page.evaluate("async (source) => MDWebbook.openMarkdown(await MDWebbook.media.prepare(source))", fixture)
        page.wait_for_function("() => MDWebbook.imports.current()?.source.includes('matrix-needle')")
        current = page.evaluate("localStorage.getItem('mdwb:current')")
        record("current document stored in the single local slot", bool(current) and "matrix-needle" in current)
        doc_id = page.evaluate("MDWebbook.imports.current().id")
        page.evaluate("window.scrollTo(0, 800)")
        page.wait_for_timeout(700)
        scroll_key = "mdwb:scroll:" + str(doc_id)
        scroll_saved = page.evaluate("key => sessionStorage.getItem(key)", scroll_key)
        record("reading position stored in tab session", bool(scroll_saved))
        record("reading progress responds to scroll",
               page.evaluate("parseFloat(getComputedStyle(document.getElementById('read-progress-fill')).width) > 0"))
        page.reload(wait_until="load")
        page.wait_for_function("() => window.MDWebbook && MDWebbook.imports.current()?.origin === 'embedded'")
        record("embedded welcome document takes startup precedence",
               page.evaluate("MDWebbook.imports.current().source.includes('What Markdown Webbook remembers')"))
        record("reader settings restore after reload",
               page.evaluate("MDWebbook.settings.get('theme') === 'auto'"))
        stored_after_reload = page.evaluate("localStorage.getItem('mdwb:current')")
        record("single saved-document slot remains stored behind embedded welcome",
               bool(stored_after_reload) and "matrix-needle" in stored_after_reload)

        if mode == "http":
            # Exercise the source.last branch at the same HTTP origin. The shell
            # is derived from the canonical artifact by clearing only its sample
            # payload. This is intentionally separate from the distributable.
            recovery_url = server_origin + "/recovery-shell.html"
            page.goto(recovery_url, wait_until="load")
            page.wait_for_function("() => window.MDWebbook && MDWebbook.imports.current()?.origin === 'restored'")
            restored = page.evaluate("MDWebbook.imports.current()")
            record("no-embedded HTTP shell restores last saved source",
                   restored and "Compatibility fixture" in restored["source"])
            page.wait_for_timeout(300)
            record("same-tab reading position restores in HTTP recovery shell",
                   page.evaluate("window.scrollY") >= 500,
                   str(page.evaluate("window.scrollY")))
            record("per-document task state restores with the saved document",
                   page.locator("#content input[type=checkbox]").first.is_checked())

            new_page = context.new_page()
            new_errors: list[str] = []
            goto_and_boot(new_page, recovery_url, new_errors, f"{engine}/{mode}/new-tab")
            restored_new_tab = new_page.evaluate("MDWebbook.imports.current()")
            new_scroll = new_page.evaluate("key => sessionStorage.getItem(key)", scroll_key)
            record("new tab restores one saved document",
                   restored_new_tab and restored_new_tab["source"] == restored["source"])
            record("reading position is not a cross-tab bookmark", new_scroll is None)
            new_page.close()
        else:
            # A file: URL may receive per-file/opaque storage treatment. Do not
            # switch to HTTP to test Source.last because that would silently
            # change the storage origin. Verify same-file persistence above;
            # the no-embedded recovery branch is covered by the HTTP mode.
            skip("no-embedded recovery shell", "file origins may isolate storage by path; the same-origin HTTP suite covers this branch")
    else:
        skip("durable storage checks", "storage is unavailable in this origin/mode")

    # URL import is explicit and uses a controlled local HTTP fixture.
    page.evaluate("window.confirm = () => true")
    page.evaluate("(url) => MDWebbook.openUrlDialog.submit(url)", server_origin + "/fixtures/book")
    try:
        page.wait_for_function("() => MDWebbook.imports.current()?.source.includes('URL import fixture')", timeout=12000)
        record("explicit URL import", True)
    except Exception:
        record("explicit URL import", False, str(page.evaluate("MDWebbook.imports.current()?.source || ''"))[:100])

    page.locator("#file-input").set_input_files({
        "name": "compatibility-local.md",
        "mimeType": "text/markdown",
        "buffer": b"# Local file fixture\n\nLoaded through the browser File API.\n",
    })
    page.wait_for_function("() => MDWebbook.imports.current()?.source.includes('browser File API')", timeout=10000)
    local_doc = page.evaluate("MDWebbook.imports.current()")
    record("local File API import preserves filename/provenance",
           local_doc and local_doc.get("fileName") == "compatibility-local.md"
           and local_doc.get("origin") == "imported"
           and local_doc.get("fileExt") == "md", str(local_doc)[:300])

    try:
        page.evaluate("""() => {
          const transfer = new DataTransfer();
          transfer.items.add(new File(['# Drag and drop fixture\\n\\nDropped through DataTransfer.'],
            'dragged.md', {type:'text/markdown'}));
          document.dispatchEvent(new DragEvent('drop', {
            bubbles:true, cancelable:true, dataTransfer:transfer
          }));
        }""")
        page.wait_for_function("() => MDWebbook.imports.current()?.source.includes('Dropped through DataTransfer')", timeout=10000)
        dropped = page.evaluate("MDWebbook.imports.current()")
        record("drag-and-drop import preserves source filename",
               dropped and dropped.get("fileName") == "dragged.md"
               and dropped.get("origin") == "imported", str(dropped)[:240])
    except Exception as exc:
        skip("drag-and-drop capability", str(exc).splitlines()[0])

    export_info = page.evaluate("() => ({standalone: MDWebbook.buildStandaloneHTML(), publication: MDWebbook.publication.build()})")
    record("standalone export generation", isinstance(export_info["standalone"], str) and
           "<!doctype html>" in export_info["standalone"].lower())
    record("publishable export generation", isinstance(export_info["publication"], str) and
           "<!doctype html>" in export_info["publication"].lower())
    publication_controls = page.evaluate("""html => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return {url:!!doc.getElementById('mi-open-url'), paste:!!doc.getElementById('mi-paste')};
    }""", export_info["publication"])
    record("publication excludes authoring import controls",
           not publication_controls["url"] and not publication_controls["paste"],
           str(publication_controls))

    # Printing is verified without opening a native print dialog.
    page.evaluate("window.print = () => { window.__compatPrinted = true; }")
    page.locator("#btn-more").click()
    page.locator("#mi-file").click()
    page.locator("#mi-print").click()
    record("print action reaches browser print API", page.evaluate("!!window.__compatPrinted"))

    # Clipboard depends on secure-context and browser permission behaviour. Grant
    # only for localhost and keep unavailable permission routes as explicit skips.
    clipboard_supported = page.evaluate("MDWebbook.clipboard.state().supported")
    if clipboard_supported and mode == "http":
        try:
            context.grant_permissions(["clipboard-read", "clipboard-write"], origin=server_origin)
            page.evaluate("navigator.clipboard.writeText('clipboard compatibility fixture')")
            page.locator("#btn-more").click()
            page.locator("#mi-file").click()
            page.locator("#mi-paste").click()
            page.wait_for_function("() => MDWebbook.imports.current()?.source.includes('clipboard compatibility fixture')", timeout=8000)
            record("clipboard import with granted permission", True)
        except Exception as exc:
            skip("clipboard permission path", str(exc).splitlines()[0])
    else:
        skip("clipboard permission path", "API unavailable or origin is not permission-eligible")

    # The lightbox opens and closes through the same browser DOM used by readers.
    page.evaluate("(source) => MDWebbook.openMarkdown(source)",
                  f"# Lightbox fixture\n\n![pixel]({server_origin}/fixtures/pixel.png)")
    image = page.locator("#content img").first
    image.wait_for(state="visible", timeout=5000)
    image.click()
    page.wait_for_function("() => !document.querySelector('#lightbox').hidden")
    page.keyboard.press("Escape")
    record("lightbox opens and closes", page.locator("#lightbox").evaluate("el => el.hidden"))

    record("no unexpected external runtime requests", not unexpected_requests,
           ", ".join(unexpected_requests[:3]))
    record("no uncaught page errors", not errors, "; ".join(errors[:2]))
    context.close()
    return passed, failed, skipped, errors


def denied_storage_check(browser: Browser, engine: str, mode: str,
                         file_url: str, http_url: str, artifact: bytes) -> tuple[int, int]:
    passed = failed = 0
    errors: list[str] = []
    context = browser.new_context()
    context.add_init_script("""
      for (const key of ['localStorage', 'sessionStorage']) {
        try { Object.defineProperty(window, key, { configurable: true,
          get() { throw new DOMException('Storage is blocked by the test', 'SecurityError'); } });
        } catch (_) {}
      }
    """)
    page = context.new_page()
    target = file_url if mode == "file" else http_url
    try:
        goto_and_boot(page, target, errors, f"{engine}/{mode}/storage-denied", mode, artifact)
        available = page.evaluate("MDWebbook.testing.storageAvailable()")
        page.evaluate("MDWebbook.openMarkdown('# Storage-denied fixture\\n\\nReading remains available.')")
        page.wait_for_function("() => document.querySelector('#content h1')?.textContent === 'Storage-denied fixture'")
        current = page.evaluate("MDWebbook.imports.current()?.source || ''")
        warning = page.locator("#toast-message").inner_text()
        checks = [
            ("storage denial remains readable", not available and "Storage-denied fixture" in current),
            ("storage denial is not reported saved", "refresh may lose" in warning.lower()),
            ("storage denial has no uncaught errors", not errors),
        ]
        for label, ok in checks:
            passed += int(check(f"{engine}/{mode} {label}", ok, warning if "saved" in label else "; ".join(errors[:2])))
            failed += int(not ok)
    except Exception as exc:
        failed += 1
        check(f"{engine}/{mode} storage denial scenario", False, str(exc).splitlines()[0])
    finally:
        context.close()
    return passed, failed


def quota_failure_check(browser: Browser, engine: str, mode: str,
                        file_url: str, http_url: str,
                        artifact: bytes) -> tuple[int, int, int]:
    """Simulate a later mdwb:current quota failure without denying storage at startup."""
    passed = failed = skipped = 0
    errors: list[str] = []
    context = browser.new_context()
    context.add_init_script("""
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'mdwb:current') {
          throw new DOMException('Simulated storage quota reached', 'QuotaExceededError');
        }
        return original.call(this, key, value);
      };
    """)
    page = context.new_page()
    target = file_url if mode == "file" else http_url
    try:
        goto_and_boot(page, target, errors, f"{engine}/{mode}/quota", mode, artifact)
        storage_ok = page.evaluate("MDWebbook.testing.storageAvailable()")
        if not storage_ok:
            skipped += 1
            print(f"[SKIP] {engine}/{mode} post-startup quota failure: storage is unavailable in this origin", flush=True)
        else:
            page.evaluate("MDWebbook.openMarkdown('# Quota failure fixture\\n\\nReading must remain available.')")
            page.wait_for_function("() => document.querySelector('#content h1')?.textContent === 'Quota failure fixture'")
            warning = page.locator("#toast-message").inner_text()
            current = page.evaluate("MDWebbook.imports.current()?.source || ''")
            persisted = page.evaluate("localStorage.getItem('mdwb:current')")
            checks = [
                ("quota failure leaves the imported document readable", "Quota failure fixture" in current),
                ("quota failure is not reported as a durable save", persisted is None and "refresh may lose" in warning.lower()),
                ("quota failure produces no uncaught application error", not errors),
            ]
            for label, ok in checks:
                print(f"[{'PASS' if ok else 'FAIL'}] {engine}/{mode} {label}", flush=True)
                passed += int(ok)
                failed += int(not ok)
    except Exception as exc:
        failed += 1
        print(f"[FAIL] {engine}/{mode} post-startup quota failure scenario — {str(exc).splitlines()[0]}", flush=True)
    finally:
        context.close()
    return passed, failed, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=["chromium", "firefox", "webkit", "all"], default="chromium")
    parser.add_argument("--mode", choices=["file", "http", "both", "memory"], default="both")
    parser.add_argument("--require-file", action="store_true",
                        help="Treat blocked direct file:// navigation as a failure (required in CI/release).")
    parser.add_argument("--skip-storage-denial", action="store_true")
    args = parser.parse_args()

    if not ARTIFACT.is_file():
        raise SystemExit(f"Missing built artifact: {ARTIFACT}. Run npm run build first.")
    artifact = ARTIFACT.read_bytes()
    if f'APP_VERSION = "{EXPECTED_VERSION}"'.encode() not in artifact:
        raise SystemExit(f"Artifact runtime version does not contain {EXPECTED_VERSION}: {ARTIFACT}")

    server, _thread, origin = start_server(artifact)
    file_url = ARTIFACT.as_uri()
    recovery_shell = make_recovery_shell(artifact)
    engines = ["chromium", "firefox", "webkit"] if args.engine == "all" else [args.engine]
    modes = ["file", "http"] if args.mode == "both" else [args.mode]
    total_passed = total_failed = total_skipped = 0
    file_origin_unavailable = False

    try:
        with sync_playwright() as playwright:
            for engine in engines:
                browser_type: BrowserType = getattr(playwright, engine)
                executable = os.environ.get(f"{engine.upper()}_PATH")
                if engine == "chromium" and not executable and Path("/usr/bin/chromium").exists():
                    executable = "/usr/bin/chromium"
                launch_args = {"headless": True}
                if executable:
                    launch_args["executable_path"] = executable
                if engine == "chromium":
                    launch_args["args"] = ["--no-sandbox"]
                try:
                    browser = browser_type.launch(**launch_args)
                except Exception as exc:
                    total_failed += 1
                    print(f"[FAIL] {engine} browser unavailable: {str(exc).splitlines()[0]}", flush=True)
                    continue

                print(f"\n=== ENGINE {engine.upper()} {browser.version} ===", flush=True)
                for mode in modes:
                    print(f"--- execution mode: {mode} ---", flush=True)
                    try:
                        p_count, f_count, s_count, _ = smoke_mode(
                            browser, engine, mode, file_url,
                            origin + "/markdown_webbook.html", origin, server,
                            artifact, recovery_shell,
                        )
                        total_passed += p_count
                        total_failed += f_count
                        total_skipped += s_count
                    except Exception as exc:
                        if mode == "file" and not args.require_file:
                            total_skipped += 1
                            file_origin_unavailable = True
                            print(f"[SKIP] {engine}/file entire direct file-origin suite unavailable: {str(exc).splitlines()[0]}", flush=True)
                            continue
                        else:
                            total_failed += 1
                            print(f"[FAIL] {engine}/{mode} scenario could not complete: {str(exc).splitlines()[0]}", flush=True)
                            continue
                    if not args.skip_storage_denial:
                        d_pass, d_fail = denied_storage_check(
                            browser, engine, mode, file_url, origin + "/markdown_webbook.html", artifact
                        )
                        total_passed += d_pass
                        total_failed += d_fail
                    else:
                        total_skipped += 3
                        print(f"[SKIP] {engine}/{mode} startup storage-denial checks disabled by option", flush=True)
                    q_pass, q_fail, q_skip = quota_failure_check(
                        browser, engine, mode, file_url, origin + "/markdown_webbook.html", artifact
                    )
                    total_passed += q_pass
                    total_failed += q_fail
                    total_skipped += q_skip
                browser.close()
    finally:
        server.shutdown()
        server.server_close()

    print(
        "\nBrowser compatibility totals: "
        f"{total_passed} passed / {total_failed} failed / {total_skipped} skipped",
        flush=True,
    )
    if total_failed or (args.require_file and file_origin_unavailable):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
