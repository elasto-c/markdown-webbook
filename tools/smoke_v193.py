#!/usr/bin/env python3
"""Optional Chromium interaction/viewport smoke test for Markdown Webbook v1.9.3.

This diagnostic exercises the canonical built HTML in an in-memory browser page.
It is not a substitute for `npm run verify` and does not claim to validate
file:// storage/clipboard behaviour or cross-engine compatibility.
"""
import json
from pathlib import Path
import os
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / "dist" / "markdown_webbook.html"
if not ARTIFACT.is_file():
    raise SystemExit(f"Build the canonical artifact first: {ARTIFACT}")

html = ARTIFACT.read_text(encoding="utf-8")
results = []


def record(name, passed, detail=""):
    results.append((name, bool(passed)))
    print(("PASS" if passed else "FAIL"), name, detail if detail else bool(passed))


with sync_playwright() as playwright:
    launch = {"headless": True}
    executable = os.environ.get("MARKDOWN_WEBBOOK_CHROMIUM") or shutil.which("chromium") or shutil.which("chromium-browser")
    if executable:
        launch["executable_path"] = executable
    try:
        browser = playwright.chromium.launch(**launch)
    except Exception as error:
        raise SystemExit(
            "Chromium is unavailable. Install it with `python -m playwright install chromium` "
            f"or set MARKDOWN_WEBBOOK_CHROMIUM. Details: {error}"
        )

    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page_errors = []
    page.on("pageerror", lambda error: page_errors.append(str(error)))
    # Load the canonical artifact as a real file:// document: this is how
    # the product is opened, and it gives the page a real origin so
    # localStorage-based persistence is actually exercised (an in-memory
    # set_content page is an opaque origin where storage is denied).
    page.goto(ARTIFACT.as_uri(), wait_until="domcontentloaded")
    page.wait_for_timeout(120)

    def check(name, expression):
        value = page.evaluate(expression)
        record(name, value)
        return value

    check("application boots without fatal panel", "!document.querySelector('#fatal') || document.querySelector('#fatal').hidden")
    check(
        "unified toolbar has TOC, Search and More controls only",
        "JSON.stringify([...document.querySelectorAll('#app-toolbar button')].map(button => button.id)) === '[\\\"btn-toc\\\",\\\"btn-search\\\",\\\"btn-more\\\"]'",
    )
    check("legacy toolbar triggers are absent", "!document.getElementById('btn-docs') && !document.getElementById('btn-aa')")

    page.click("#btn-more")
    check("More opens its single primary surface", "!document.getElementById('more-menu').hidden && document.activeElement.id === 'mi-file'")
    page.click("#mi-view")
    check("View route exposes persisted settings", "!document.getElementById('aa-popover').hidden && document.getElementById('mi-view').getAttribute('aria-expanded') === 'true'")
    check("auto-hide defaults Off", "document.querySelector('[data-setting=autoHide] [aria-pressed=true]')?.dataset.value === 'off'")
    check("text alignment defaults Left", "document.querySelector('[data-setting=align] [aria-pressed=true]')?.dataset.value === 'left'")
    page.locator("#aa-popover [data-menu-back]").click()
    check("View Back returns focus to its More route", "!document.getElementById('more-home').hidden && document.activeElement.id === 'mi-view'")

    page.click("#mi-file")
    check(
        "File route retains import/export groups behind one separation line",
        "(() => { const p = document.getElementById('doc-menu');"
        " const labels = [...p.querySelectorAll('.section-label')].map(x => x.textContent.trim());"
        " const sep = p.querySelectorAll('.menu-separation-line');"
        " return !p.hidden && labels.join('|') === 'Import|Export' && sep.length === 1"
        " && sep[0].nextElementSibling.id === 'mi-strip'; })()",
    )
    check(
        "menu surface is the shared 264px / 10px component",
        "(() => { const m = getComputedStyle(document.getElementById('more-menu'));"
        " return m.width === '264px' && m.padding === '10px'; })()",
    )
    page.locator("#doc-menu [data-menu-back]").click()
    page.click("#mi-edit")
    check("Edit route opens existing metadata editor", "!document.getElementById('edit-menu').hidden")
    page.click("#mi-meta")
    check("metadata editor opens from More > Edit", "!document.getElementById('meta-backdrop').hidden && document.getElementById('more-menu').hidden")
    page.keyboard.press("Escape")
    check("metadata dialog dismisses normally", "document.getElementById('meta-backdrop').hidden")

    page.evaluate("window.MDWebbook.openMarkdown('# Test\\n\\nSome content for Find.\\n\\n## Second\\n\\nMore text.')")
    page.wait_for_timeout(90)
    page.click("#btn-more")
    page.click("#mi-view")
    page.click('[data-setting="autoHide"] [data-value="on"]')
    check("auto-hide setting applies to root and Settings", "document.documentElement.dataset.autoHide === 'on' && window.MDWebbook.settings.get('autoHide') === 'on'")
    page.locator("#aa-popover [data-menu-back]").click()
    page.keyboard.press("Escape")

    page.evaluate("document.activeElement.blur(); window.MDWebbook.toolbar.updateScroll(0); window.MDWebbook.toolbar.updateScroll(120); window.MDWebbook.toolbar.updateScroll(165)")
    check("toolbar hides after sustained downward threshold", "window.MDWebbook.toolbar.state().hidden === true && document.documentElement.dataset.toolbarHidden === 'true'")
    page.evaluate("window.MDWebbook.toolbar.updateScroll(145); window.MDWebbook.toolbar.updateScroll(120)")
    check("toolbar reveals after upward threshold", "window.MDWebbook.toolbar.state().hidden === false")

    page.evaluate("window.MDWebbook.toolbar.setHidden(true); document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 10, pointerType: 'mouse' }))")
    check("top-edge pointer movement reveals toolbar", "window.MDWebbook.toolbar.state().hidden === false")
    page.evaluate("window.MDWebbook.toolbar.setHidden(true); document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 10, pointerType: 'touch' }))")
    check("top-edge touch press reveals toolbar", "window.MDWebbook.toolbar.state().hidden === false")

    page.evaluate("document.getElementById('btn-more').focus(); window.MDWebbook.toolbar.updateScroll(0); window.MDWebbook.toolbar.updateScroll(150)")
    check("focused toolbar control suspends auto-hide", "window.MDWebbook.toolbar.state().hidden === false")
    page.evaluate("document.activeElement.blur(); window.MDWebbook.more.open('view'); window.MDWebbook.toolbar.updateScroll(0); window.MDWebbook.toolbar.updateScroll(150)")
    check("open More view suspends auto-hide", "window.MDWebbook.toolbar.state().hidden === false")
    page.evaluate("window.MDWebbook.more.close()")

    # The reading-progress line must stay visible at the top of the viewport
    # even while the auto-hiding toolbar is collapsed.
    page.evaluate("window.scrollTo(0, 0); document.activeElement.blur(); window.MDWebbook.toolbar.updateScroll(0); window.MDWebbook.toolbar.setHidden(true); window.scrollTo(0, 400); window.MDWebbook.toolbar.updateScroll(400)")
    page.wait_for_timeout(260)
    check(
        "hidden toolbar keeps the read-progress line pinned to the viewport top",
        "(() => { const bar = document.getElementById('read-progress');"
        " const r = bar.getBoundingClientRect(); const cs = getComputedStyle(bar);"
        " return window.MDWebbook.toolbar.state().hidden === true &&"
        " cs.position === 'fixed' && cs.display !== 'none' &&"
        " Math.abs(r.top) < 1 && r.height > 0; })()",
    )
    check(
        "the only media queries are the toc-sidebar device branch; capability state drives the rest",
        "(() => { const attrs = document.documentElement.dataset;"
        " const css = document.querySelector('style')?.textContent || '';"
        " const queries = css.match(/@media[^{]+(?=\\{)/g) || [];"
        " return queries.length >= 1 &&"
        r" queries.every((q) => q.replace(/\s+/g, '') === '@media(max-width:1024px)') &&"
        " ('hover' in attrs) && ('pointer' in attrs) && ('reducedMotion' in attrs); })()",
    )
    page.evaluate("window.MDWebbook.toolbar.updateScroll(0); window.scrollTo(0, 0)")

    # The reported flicker: with auto-hide on, continuous downward scrolling
    # briefly switched the toolbar hidden → visible → hidden. Root cause was
    # the collapsing height shifting layout mid-scroll (scroll anchoring fed
    # its own corrections back to the direction state machine). Drive REAL
    # wheel events over a long document and require the toolbar to stay
    # hidden without a single reveal transition once hidden.
    page.evaluate(
        "window.MDWebbook.openMarkdown('# Long reading document\\n\\n' + 'text paragraph\\n\\n'.repeat(220))"
    )
    page.wait_for_timeout(120)
    page.evaluate("window.MDWebbook.toolbar.updateScroll(0); window.scrollTo(0, 0)")
    page.wait_for_timeout(120)
    reveals = 0
    hidden_seen = False
    for _ in range(10):
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(110)
        hidden_now = page.evaluate("window.MDWebbook.toolbar.state().hidden")
        if hidden_now:
            hidden_seen = True
        elif hidden_seen:
            reveals += 1
    record("toolbar stays hidden through continuous downward wheel scroll", hidden_seen and reveals == 0,
           f"hiddenSeen={hidden_seen} reveals={reveals}")
    page.evaluate("window.MDWebbook.toolbar.updateScroll(0); window.scrollTo(0, 0)")
    page.wait_for_timeout(200)
    page.mouse.wheel(0, 300)
    page.wait_for_timeout(200)
    page.mouse.wheel(0, -400)
    page.wait_for_timeout(250)
    check("toolbar still reveals on genuine upward scroll after the slide-out fix",
          "window.MDWebbook.toolbar.state().hidden === false")
    page.evaluate("window.MDWebbook.toolbar.updateScroll(0); window.scrollTo(0, 0)")
    page.wait_for_timeout(150)

    page.evaluate("window.MDWebbook.toolbar.setHidden(true)")
    page.keyboard.press("Control+f")
    check("Find opens from shortcut and reveals/focuses toolbar search", "window.MDWebbook.find.state().open && !window.MDWebbook.toolbar.state().hidden && document.activeElement.id === 'find-input'")
    check(
        "Find is a 48px chrome row with 32px field and buttons",
        "(() => { const layer = document.getElementById('findbar');"
        " const field = layer.querySelector('.search-field');"
        " const btn = document.getElementById('find-prev');"
        " return Math.abs(parseFloat(getComputedStyle(layer).height) - 48) < 1 &&"
        " Math.abs(parseFloat(getComputedStyle(field).height) - 32) < 1 &&"
        " Math.abs(parseFloat(getComputedStyle(btn).height) - 32) < 1; })()",
    )
    # With auto-hide on, the toolbar now hides even while Find is open.
    # The Find row docks to the reading-progress line at the top of the
    # viewport; an upward scroll reveals the toolbar again and returns the
    # row below it.
    page.evaluate("document.activeElement.blur(); window.MDWebbook.toolbar.updateScroll(0); window.scrollTo(0, 0)")
    page.wait_for_timeout(150)
    for _ in range(4):
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(110)
    docked = page.evaluate("""(() => {
      const layer = document.getElementById('findbar');
      return {
        hidden: window.MDWebbook.toolbar.state().hidden,
        findOpen: window.MDWebbook.find.state().open,
        top: layer.getBoundingClientRect().top,
      };
    })()""")
    record("toolbar hides with Find open; the bar docks to the progress line",
           docked["hidden"] and docked["findOpen"] and abs(docked["top"]) < 2,
           f"top={docked['top']:.1f}")
    page.mouse.wheel(0, -400)
    page.wait_for_timeout(300)
    restored = page.evaluate("""(() => ({
      hidden: window.MDWebbook.toolbar.state().hidden,
      top: document.getElementById('findbar').getBoundingClientRect().top,
    }))()""")
    record("upward scroll reveals the toolbar and returns the Find row below it",
           not restored["hidden"] and abs(restored["top"] - 48) < 2,
           f"top={restored['top']:.1f}")
    # Menu and Find are mutually exclusive: each opening path dismisses the other.
    page.click("#btn-more")
    check("opening a menu dismisses the findbar", "!window.MDWebbook.find.state().open && window.MDWebbook.more.state().open")
    page.keyboard.press("Escape")
    page.evaluate("window.MDWebbook.find.open()")
    check("opening Find dismisses the menu", "!window.MDWebbook.more.state().open && window.MDWebbook.find.state().open")
    page.click("#find-close")
    check("Find restores focus to Search trigger", "document.activeElement.id === 'btn-search'")

    page.click("#btn-more")
    page.click("#mi-view")
    page.click('[data-setting="align"] [data-value="center"]')
    check("centre text alignment is persisted and applied", "window.MDWebbook.settings.get('align') === 'center' && document.documentElement.dataset.align === 'center'")
    check("alignment CSS leaves code and tables left-aligned", "getComputedStyle(document.querySelector('#content pre') || document.body).textAlign !== 'center' && document.querySelector('html[data-align=center] #content p') !== null")
    page.keyboard.press("Escape")

    # Every width preset must produce the intended physical inner measure,
    # independent of Sans/Serif font metrics. With the browser's default
    # 16px root size the 40/48/60rem targets are 640/768/960px.
    width_measurements = {}
    for key, expected_px in (("s", 640), ("m", 768), ("l", 960)):
        for family in ("sans", "serif"):
            page.evaluate(
                "([width, family]) => { const W = window.MDWebbook; W.settings.set('width', width); W.settings.set('family', family); }",
                [key, family],
            )
            measured = page.locator("main.container").evaluate(
                "el => el.getBoundingClientRect().width - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight)"
            )
            width_measurements[(key, family)] = measured
            record(
                f"{key.upper()} width has its target inner measure in {family}",
                abs(measured - expected_px) < 1,
                f"measured={measured:.1f}px expected={expected_px}px",
            )
    same_across_families = all(
        abs(width_measurements[(key, "sans")] - width_measurements[(key, "serif")]) < 1
        for key in ("s", "m", "l")
    )
    distinct_and_ordered = (
        width_measurements[("s", "sans")] < width_measurements[("m", "sans")] < width_measurements[("l", "sans")]
    )
    record("all S/M/L measures are font-independent", same_across_families)
    record("S/M/L measures are distinct and progressively wider", distinct_and_ordered)
    page.evaluate("window.MDWebbook.settings.set('width', 'm'); window.MDWebbook.settings.set('family', 'sans')")

    # ---- Contents drawer: geometry, alignment, one-line links, resize ----
    page.evaluate(
        "window.MDWebbook.openMarkdown("
        "'# Top\\n\\n' + 'text\\n\\n'.repeat(30) +"
        "'## Nested one\\n\\n' + 'text\\n\\n'.repeat(20) +"
        "'### Deep ' + 'L'.repeat(700) + '\\n\\n' + 'text\\n\\n'.repeat(20) +"
        "'## Nested two\\n\\n' + 'more text')"
    )
    page.wait_for_timeout(120)
    page.click("#btn-toc")
    page.wait_for_timeout(300)
    # Branches start collapsed — expand the first two so the nested
    # geometry (guide line vs expand icon, deep link) is measurable.
    page.evaluate(
        "document.querySelectorAll('.toc-toggle[aria-controls]').forEach((b, i) => { if (i < 2) b.click(); })"
    )
    page.wait_for_timeout(150)
    toc_desktop = page.evaluate("""(() => {
      const sidebar = document.getElementById('toc-sidebar');
      const rail = document.getElementById('toc-resize');
      const cs = getComputedStyle(sidebar);
      const rs = getComputedStyle(rail);
      const rr = rail.getBoundingClientRect();
      const sr = sidebar.getBoundingClientRect();
      const link = document.querySelector('.toc-link');
      const ls = getComputedStyle(link);
      /* The rail is the drawer's outside right edge: fixed, full height,
         exactly 5px wide, flush against the drawer's border, no radius. */
      const railFullHeight = Math.abs(rr.top - sr.top) < 1 && Math.abs(rr.bottom - sr.bottom) < 1;
      /* Branch rail geometry: nested rows sit right of their branch's
         guide line, one 19px step per level (10px margin + 1px border +
         8px padding). */
      const branch = document.querySelector('.toc-branch:not([hidden])');
      const br = branch && branch.getBoundingClientRect();
      const nestedRow = branch && branch.querySelector(':scope > li .toc-row');
      const nr = nestedRow && nestedRow.getBoundingClientRect();
      const rootRow = document.querySelector('#toc-content > ul > li > .toc-row');
      const rootr = rootRow.getBoundingClientRect();
      const rowRadius = getComputedStyle(rootRow).borderTopLeftRadius;
      /* The level-3 link belongs to a 700-character heading: clamped to
         600 characters plus the ellipsis. */
      const deep = [...document.querySelectorAll('.toc-link')].find((a) => a.textContent.indexOf('Deep') === 0);
      return {
        open: sidebar.classList.contains('open'),
        width: sr.width,
        defaultWidth: Math.abs(sr.width - 300) < 1,
        overflowX: cs.overflowX,
        railVisible: rs.display !== 'none' && rs.position === 'fixed',
        railFlush: Math.abs(rr.left - sr.right) < 1,
        railFivePx: Math.abs(rr.width - 5) < 0.5,
        railFullHeight: railFullHeight,
        railNoRadius: rs.borderRadius === '0px',
        nestedRightOfRail: !!nr && !!br && nr.left - br.left >= 9,
        indentPerLevel: !!nr && Math.abs((nr.left - rootr.left) - 19) < 1,
        rowRadius: rowRadius === '8px',
        linkOneLine: ls.whiteSpace === 'nowrap' && ls.textOverflow === 'ellipsis' &&
          link.getBoundingClientRect().height < 42,
        clamped: !!deep && deep.textContent.length === 600 && deep.textContent.endsWith('\\u2026') &&
          deep.title.length === 705 && deep.getBoundingClientRect().height < 42,
      };
    })()""")
    record("desktop drawer opens at the 300px default with overflow clipped", toc_desktop["open"] and toc_desktop["defaultWidth"] and toc_desktop["overflowX"] == "hidden")
    record("resize rail spans the drawer's full height flush at its outside right edge",
           toc_desktop["railVisible"] and toc_desktop["railFlush"] and toc_desktop["railFivePx"] and toc_desktop["railFullHeight"] and toc_desktop["railNoRadius"])
    record("toc links stay on one line with ellipsis and the 600-character clamp", toc_desktop["linkOneLine"] and toc_desktop["clamped"])
    record("nested rows step right of their branch rail; rows round at 8px",
           toc_desktop["nestedRightOfRail"] and toc_desktop["indentPerLevel"] and toc_desktop["rowRadius"])

    # Drag the rail: the drawer follows the pointer, the width clamps to
    # 240px–half the viewport, and the result persists.
    grip_box = page.locator("#toc-resize").bounding_box()
    grip_x = grip_box["x"] + grip_box["width"] / 2
    grip_y = grip_box["y"] + grip_box["height"] / 2
    page.mouse.move(grip_x, grip_y)
    page.mouse.down()
    page.mouse.move(grip_x - 40, grip_y, steps=8)
    page.mouse.up()
    page.wait_for_timeout(150)
    dragged_width = page.evaluate("document.getElementById('toc-sidebar').getBoundingClientRect().width")
    record("dragging the rail resizes the drawer", abs(dragged_width - 260) < 2, f"width={dragged_width:.0f}px")
    stored_width = page.evaluate("(() => { try { return localStorage.getItem('mdwb:tocWidth'); } catch (e) { return null; } })()")
    record("dragged width persists in the mdwb: store", stored_width == "260", f"stored={stored_width}")

    # The upper ceiling is half the viewport (640px at 1280px wide).
    rail_box = page.locator("#toc-resize").bounding_box()
    rail_y = rail_box["y"] + rail_box["height"] / 2
    page.mouse.move(rail_box["x"] + 2, rail_y)
    page.mouse.down()
    page.mouse.move(rail_box["x"] + 600, rail_y, steps=8)
    page.mouse.up()
    page.wait_for_timeout(150)
    max_width = page.evaluate("document.getElementById('toc-sidebar').getBoundingClientRect().width")
    record("drawer width is draggable up to half the viewport", abs(max_width - 640) < 2, f"width={max_width:.0f}px")
    stored_max = page.evaluate("(() => { try { return localStorage.getItem('mdwb:tocWidth'); } catch (e) { return null; } })()")
    record("half-viewport ceiling persists in the mdwb: store", stored_max == "640", f"stored={stored_max}")
    page.keyboard.press("Escape")

    # Tablet width: the sheet spans the viewport, pans sideways without a
    # visible scrollbar, and the grip is gone.
    page.set_viewport_size({"width": 900, "height": 780})
    page.wait_for_timeout(120)
    page.click("#btn-toc")
    page.wait_for_timeout(300)
    toc_tablet = page.evaluate("""(() => {
      const sidebar = document.getElementById('toc-sidebar');
      const cs = getComputedStyle(sidebar);
      return {
        fullSpan: Math.abs(sidebar.getBoundingClientRect().width - innerWidth) < 1,
        pans: cs.overflowX === 'auto',
        noScrollbar: cs.scrollbarWidth === 'none',
        gripHidden: getComputedStyle(document.getElementById('toc-resize')).display === 'none',
      };
    })()""")
    record("tablet drawer spans the viewport and pans without a scrollbar",
           toc_tablet["fullSpan"] and toc_tablet["pans"] and toc_tablet["noScrollbar"] and toc_tablet["gripHidden"])
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 1280, "height": 900})
    page.wait_for_timeout(120)

    # Verify a compact viewport without changing toolbar structure.
    page.set_viewport_size({"width": 320, "height": 780})
    page.wait_for_timeout(80)
    compact = page.evaluate("""(() => {
      const toolbar = document.getElementById('app-toolbar');
      const title = document.getElementById('header-title');
      const search = document.getElementById('btn-search');
      const more = document.getElementById('btn-more');
      const style = getComputedStyle(title);
      return toolbar.scrollWidth <= toolbar.clientWidth + 1 &&
        more.getBoundingClientRect().right <= innerWidth + 1 &&
        search.getBoundingClientRect().right < more.getBoundingClientRect().left &&
        style.whiteSpace === 'nowrap' && style.overflow === 'hidden' && style.textOverflow === 'ellipsis';
    })()""")
    record("320px toolbar retains one layout and truncates title without overflow", compact)
    page.set_viewport_size({"width": 1280, "height": 900})

    pub_on = page.evaluate("window.MDWebbook.publication.build()")
    page2 = browser.new_page()
    page2_errors = []
    page2.on("pageerror", lambda error: page2_errors.append(str(error)))
    page2.set_content(pub_on, wait_until="domcontentloaded")
    page2.wait_for_timeout(100)
    pub_on_help = page2.locator("#help-panel .help-row").evaluate_all("rows => rows.map(row => ({ label: row.firstElementChild?.textContent.trim() || '', keys: [...row.querySelectorAll('.keys .kbd')].map(key => key.textContent.trim()) }))")
    pub_on_help_map = {row["label"]: row["keys"] for row in pub_on_help}
    pub_on_help_labels = set(pub_on_help_map)
    pub_on_checks = {
        "publication retains More and Search": page2.locator("#btn-more").count() == 1 and page2.locator("#btn-search").count() == 1,
        "publication retains File by default": page2.locator("#mi-file").count() == 1 and page2.locator("#mi-file").evaluate("el => !el.hidden"),
        "publication Export section is exactly the five reader items": page2.evaluate("""(() => {
          const menu = document.getElementById('doc-menu');
          const label = [...menu.querySelectorAll('.section-label')]
            .find((el) => el.textContent.trim() === 'Export');
          const items = [];
          let node = label && label.nextElementSibling;
          while (node && !node.classList.contains('menu-separation-line')) {
            if (node.classList.contains('menu-item')) items.push(node);
            node = node.nextElementSibling;
          }
          return items.map((el) => el.id).join(',') ===
              'mi-copy-md,mi-copy-text,mi-download,mi-publish,mi-print' &&
            items.map((el) => el.querySelector('.menu-item-text').textContent.trim()).join('|') ===
              'Copy Markdown|Copy rendered text|Download .md|Export publishable HTML|Print / save as PDF';
        })()"""),
        "publication removes Edit and metadata": page2.locator("#mi-edit").count() == 0 and page2.locator("#mi-meta").count() == 0,
        "publication removes authoring imports": page2.locator("#mi-open").count() == 0 and page2.locator("#mi-open-url").count() == 0,
        "publication retains View and Command": page2.locator("#mi-view").count() == 1 and page2.locator("#mi-palette").count() == 1,
        "publication retains File and View help labels with correct route hints": pub_on_help_map.get("File actions") == ["More", "›", "File"] and pub_on_help_map.get("View settings") == ["More", "›", "View"],
        "publication retains reader shortcut hints and removes import-only rows": pub_on_help_map.get("Command palette") == ["Ctrl", "K"] and pub_on_help_map.get("This shortcut map") == ["?"] and "Open a file" not in pub_on_help_labels and "Paste from clipboard" not in pub_on_help_labels,
    }
    for name, value in pub_on_checks.items():
        record(name, value)
    page2.close()

    # The per-document preference must suppress File only, not the whole More reader surface.
    page.evaluate("window.MDWebbook.publication.setIncludeMenu(false)")
    pub_off = page.evaluate("window.MDWebbook.publication.build()")
    page3 = browser.new_page()
    page3_errors = []
    page3.on("pageerror", lambda error: page3_errors.append(str(error)))
    page3.set_content(pub_off, wait_until="domcontentloaded")
    page3.wait_for_timeout(100)
    pub_off_help = page3.locator("#help-panel .help-row").evaluate_all("rows => rows.map(row => ({ label: row.firstElementChild?.textContent.trim() || '', keys: [...row.querySelectorAll('.keys .kbd')].map(key => key.textContent.trim()) }))")
    pub_off_help_map = {row["label"]: row["keys"] for row in pub_off_help}
    pub_off_checks = {
        "File preference hides only File route": page3.locator("#mi-file").evaluate("el => el.hidden"),
        "File preference preserves More and Search": page3.locator("#btn-more").count() == 1 and page3.locator("#btn-search").count() == 1,
        "File preference preserves View and Command": page3.locator("#mi-view").count() == 1 and page3.locator("#mi-palette").count() == 1,
        "File preference preserves Shortcuts": page3.locator("#mi-shortcuts-menu").count() == 1,
        "File preference removes File help but keeps View route hint": "File actions" not in pub_off_help_map and pub_off_help_map.get("View settings") == ["More", "›", "View"],
        "File preference retains reader shortcut hints": pub_off_help_map.get("Command palette") == ["Ctrl", "K"] and pub_off_help_map.get("This shortcut map") == ["?"],
    }
    for name, value in pub_off_checks.items():
        record(name, value)
    page3.close()

    # ---- Sticky table headers (1.9.4): explicit-header pinning, chrome
    # offset contract, pan alignment, and lifecycle. Real geometry only. ----
    sticky_md = ("# Sticky\n\n| " + " | ".join("col_header_%d" % i for i in range(1, 9)) + " |\n" +
                 "| " + " | ".join("---" for _ in range(8)) + " |\n" +
                 "\n".join("| " + " | ".join("x" * 30 for _ in range(8)) + " |" for _ in range(30)) +
                 "\n\n" + "Filler paragraph.\n\n" * 12 +
                 "<table>\n<tr><td>no</td><td>header</td></tr>\n</table>\n" +
                 "\n\n" + "Tail paragraph.\n\n" * 12)
    page.evaluate("window.MDWebbook.openMarkdown(%r)" % sticky_md)
    page.wait_for_timeout(150)
    page.evaluate("window.scrollTo(0, document.querySelector('.table-scroll').getBoundingClientRect().top + window.scrollY - 0 + 100)")
    page.wait_for_timeout(400)
    sticky_state = page.evaluate("""(() => {
      const o = document.querySelector('.table-sticky');
      if (!o) return { present: false };
      const or_ = o.getBoundingClientRect();
      const sc = document.querySelector('.table-scroll');
      const mirrorCells = [...o.querySelectorAll('th')].map((c) => c.getBoundingClientRect());
      const realCells = [...sc.querySelectorAll('thead th')].map((c) => c.getBoundingClientRect());
      return {
        present: true,
        top: or_.top,
        label: o.textContent.trim().replace(/\s+/g, ' '),
        ariaHidden: o.getAttribute('aria-hidden') === 'true',
        inert: o.hasAttribute('inert'),
        pointerEvents: getComputedStyle(o).pointerEvents,
        opaque: getComputedStyle(o).backgroundColor !== 'rgba(0, 0, 0, 0)',
        aligns: mirrorCells.every((m, i) =>
          Math.abs(m.left - realCells[i].left) < 0.6 && Math.abs(m.width - realCells[i].width) < 0.6),
      };
    })()""")
    record("sticky header mirror pins at the toolbar line for an explicit thead",
           sticky_state.get("present") and abs(sticky_state.get("top", -1) - 48) < 1.5 and
           (sticky_state.get("label") or "").startswith("col_header_1 col_header_2 col_header_3"))
    record("sticky mirror is inert, aria-hidden, non-interactive and opaque",
           sticky_state.get("ariaHidden") and sticky_state.get("inert") and
           sticky_state.get("pointerEvents") == "none" and sticky_state.get("opaque"))
    record("sticky mirror columns align with the real table (incl. width)",
           sticky_state.get("aligns") is True)
    # Horizontal pan: the mirror tracks the scroller's own scrollLeft.
    page.evaluate("document.querySelector('.table-scroll').scrollLeft = 90")
    page.wait_for_timeout(200)
    pan = page.evaluate("""(() => {
      const sc = document.querySelector('.table-scroll');
      const o = document.querySelector('.table-sticky');
      if (!o) return { present: false };
      const mt = o.firstChild.getBoundingClientRect();
      const rt = sc.querySelector('table').getBoundingClientRect();
      return { delta: Math.abs(mt.left - rt.left) };
    })()""")
    record("sticky mirror tracks horizontal panning", pan.get("present", True) and pan["delta"] < 0.6)
    # Auto-hide: the toolbar line collapses to the viewport top.
    page.evaluate("window.MDWebbook.settings.set('autoHide', 'on')")
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.evaluate("window.scrollBy(0, 400)")
    page.wait_for_timeout(500)
    hidden_top = page.evaluate("""(() => {
      const o = document.querySelector('.table-sticky');
      return { hidden: document.documentElement.getAttribute('data-toolbar-hidden'),
               top: o ? o.getBoundingClientRect().top : null };
    })()""")
    record("sticky mirror docks to the viewport top when the toolbar auto-hides",
           hidden_top["hidden"] == "true" and abs(hidden_top["top"] - 0) < 1.5)
    # Find open: the mirror sits below toolbar + Find bar (96 after the slide).
    page.evaluate("window.scrollBy(0, -300)")
    page.wait_for_timeout(400)
    page.keyboard.press("Control+f")
    page.wait_for_timeout(500)
    find_top = page.evaluate("""(() => {
      const o = document.querySelector('.table-sticky');
      return { find: !!document.documentElement.getAttribute('data-find'),
               top: o ? o.getBoundingClientRect().top : null };
    })()""")
    record("sticky mirror follows the Find bar below the toolbar",
           find_top["find"] and abs(find_top["top"] - 96) < 1.5)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    # Lifecycle: past the table, headerless tables, print, replacement.
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_timeout(300)
    past = page.evaluate("!document.querySelector('.table-sticky')")
    headerless = page.evaluate("""(() => {
      const scs = document.querySelectorAll('.table-scroll');
      const target = scs[scs.length - 1];
      window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY + 30);
      return null;
    })()""")
    page.wait_for_timeout(350)
    no_mirror = page.evaluate("!document.querySelector('.table-sticky')")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    page.wait_for_timeout(100)
    printed = page.evaluate("!document.querySelector('.table-sticky')")
    # A real beforeprint is always followed by afterprint, which returns
    # the app to its screen presentation; mirror that lifecycle.
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.wait_for_timeout(100)
    page.evaluate("window.MDWebbook.openMarkdown('# Fresh\\n\\nNo tables.')")
    page.wait_for_timeout(200)
    replaced = page.evaluate("!document.querySelector('.table-sticky')")
    record("sticky mirror leaves when the table passes and never pins a headerless table",
           past and no_mirror)
    record("print clears the mirror and replacement removes it", printed and replaced)

    # Later sections expect the default reading settings.
    page.evaluate("window.MDWebbook.settings.set('autoHide', 'off')")
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(300)

    # Minified build (1.9.4): no token leftovers, no raw <!-- anywhere
    # (the containment contract), and a compact artifact.
    artifact_text = (ROOT / "dist" / "markdown_webbook.html").read_text(encoding="utf-8")
    record("minified artifact is token-free, comment-free and compact",
           "__WB_INLINE" not in artifact_text and
           "<!--" not in artifact_text and
           len(artifact_text) < 400000)

    # ---- Export embeds document properties; print PDFs get bookmarks ----
    page.evaluate("window.MDWebbook.openMarkdown('# Export metadata\\n\\nBody text.')")
    page.wait_for_timeout(120)
    page.evaluate("""(() => {
      window.MDWebbook.metaDialog.open();
      document.getElementById('meta-edit').click();
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; };
      set('mf-title', 'Export metadata');
      set('mf-desc', 'A description with "quotes" to prove escaping.');
      set('mf-author', 'Ada Lovelace\\nGrace Hopper');
      set('mf-date', '2026-12-16');
      set('mf-modified', '2026-12-17');
      set('mf-canonical', 'https://example.com/export-metadata');
      window.MDWebbook.metaDialog.save();
      window.MDWebbook.metaDialog.close();
    })()""")
    page.wait_for_timeout(120)
    page.click("#btn-more")
    page.click("#mi-file")
    with page.expect_download() as download_info:
        page.click("#mi-download")
    download = download_info.value
    exported = Path(download.path()).read_text(encoding="utf-8")
    fm_expected = (
        exported.startswith("---\n") and
        'title: "Export metadata"' in exported and
        'description: "A description with \\"quotes\\" to prove escaping."' in exported and
        'author: ["Ada Lovelace","Grace Hopper"]' in exported and
        'date: "2026-12-16"' in exported and
        'modified: "2026-12-17"' in exported and
        'canonical: "https://example.com/export-metadata"' in exported and
        exported.endswith("---\n# Export metadata\n\nBody text.")
    )
    record("Download .md embeds the document properties as YAML front matter",
           fm_expected and download.suggested_filename == "export-metadata.md",
           f"file={download.suggested_filename}")

    # Re-importing the exported file restores the same properties.
    page.evaluate("window.MDWebbook.openMarkdown(%s)" % json.dumps(exported))
    page.wait_for_timeout(120)
    roundtrip = page.evaluate("""(() => {
      window.MDWebbook.metaDialog.open();
      const read = (id) => document.getElementById(id).textContent.trim();
      const out = {
        title: document.title,
        author: read('meta-read-author'),
        desc: read('meta-read-description'),
        date: read('meta-read-date'),
        modified: read('meta-read-modified'),
        canonical: read('meta-read-canonical'),
      };
      window.MDWebbook.metaDialog.close();
      return out;
    })()""")
    record("re-importing the exported file restores the same properties",
           roundtrip["title"] == "Export metadata" and
           "Ada Lovelace" in roundtrip["author"] and "Grace Hopper" in roundtrip["author"] and
           roundtrip["desc"] == 'A description with "quotes" to prove escaping.' and
           roundtrip["date"] == "December 16, 2026" and roundtrip["modified"] == "December 17, 2026" and
           roundtrip["canonical"] == "https://example.com/export-metadata",
           str(roundtrip))

    # A document without metadata downloads with its original bytes.
    page.evaluate("window.MDWebbook.openMarkdown('# Plain\\n\\ntext')")
    page.wait_for_timeout(120)
    page.click("#btn-more")
    page.click("#mi-file")
    with page.expect_download() as download_info:
        page.click("#mi-download")
    plain = Path(download_info.value.path()).read_text(encoding="utf-8")
    record("documents without metadata download byte-for-byte", plain == "# Plain\n\ntext", repr(plain)[:70])

    # Print / save as PDF: no contents page is rendered; the semantic
    # headings are what a PDF reader turns into the document outline, and
    # the PDF Title metadata carries the effective document title.
    page.evaluate("window.MDWebbook.openMarkdown('# Outline one\\n\\ntext\\n\\n## Outline two\\n\\nmore\\n\\n### Deep three\\n\\nend')")
    page.wait_for_timeout(120)
    outline_title = page.evaluate("document.title")
    page.evaluate("document.documentElement.setAttribute('data-printing', 'true')")
    pdf_with = page.pdf(outline=True, tagged=True)
    page.evaluate("document.documentElement.removeAttribute('data-printing')")
    page.evaluate("window.MDWebbook.openMarkdown('Just prose, no headings at all.')")
    page.wait_for_timeout(120)
    page.evaluate("document.documentElement.setAttribute('data-printing', 'true')")
    pdf_without = page.pdf(outline=True, tagged=True)
    page.evaluate("document.documentElement.removeAttribute('data-printing')")
    record("print PDF carries heading-derived bookmarks and the document title",
           b"/Outlines" in pdf_with and b"/Title" in pdf_with and outline_title.encode() in pdf_with,
           f"title={outline_title}")
    record("documents without headings produce no bookmarks", b"/Outlines" not in pdf_without)

    # The palette input is the documented exception: bare focus, no ring.
    page.keyboard.press("Control+k")
    page.wait_for_timeout(250)
    check(
        "palette input keeps its bare focus styling (documented exception)",
        "(() => { const input = document.getElementById('palette-input'); input.focus();"
        " const cs = getComputedStyle(input);"
        " return cs.boxShadow === 'none' && cs.borderTopWidth === '0px' && cs.outlineStyle === 'none'; })()",
    )
    page.keyboard.press("Escape")

    page_errors.extend(page2_errors)
    page_errors.extend(page3_errors)
    record("no uncaught page errors in source or published views", not page_errors, " | ".join(page_errors[:4]))
    browser.close()

failed = [result for result in results if not result[1]]
print(f"\nTOTAL {len(results)} PASS {len(results) - len(failed)} FAIL {len(failed)}")
if failed:
    raise SystemExit(1)
