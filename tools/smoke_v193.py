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
    # 1.9.5: the popover's dismissal and the dialog's reveal both animate;
    # assert the settled end state (the animation contract: hidden lands
    # within ~200ms).
    page.wait_for_timeout(320)
    check("metadata editor opens from More > Edit", "!document.getElementById('meta-backdrop').hidden && document.getElementById('more-menu').hidden")
    page.keyboard.press("Escape")
    page.wait_for_timeout(260)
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
    # 1.9.5: the media viewer (a 1:1 Gallery Mode port) carries its own
    # device branches alongside the toc-sidebar's: hover-capable pointers
    # show the navigation pills, <=380px compacts the chrome, >=680px
    # widens the chrome padding and the image ceiling.
    check(
        "media queries are scoped to the toc-sidebar and media-viewer device branches",
        "(() => { const attrs = document.documentElement.dataset;"
        " const css = document.querySelector('style')?.textContent || '';"
        " const allowed = ['@media(max-width:1024px)',"
        " '@media(hover:hover)and(pointer:fine),(min-width:680px)',"
        " '@media(hover:hover)', '@media(max-width:380px)', '@media(min-width:680px)'];"
        " const queries = css.match(/@media[^{]+(?=\\{)/g) || [];"
        " return queries.length >= 1 &&"
        r" queries.every((q) => allowed.includes(q.replace(/\s+/g, ''))) &&"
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
    # 1.9.4 refinement: branches start expanded — the nested geometry is
    # measurable without preparation.
    toc_desktop = page.evaluate("""(() => {
      const sidebar = document.getElementById('toc-sidebar');
      const rail = document.getElementById('toc-resize');
      const cs = getComputedStyle(sidebar);
      const rs = getComputedStyle(rail);
      const rr = rail.getBoundingClientRect();
      const sr = sidebar.getBoundingClientRect();
      const link = document.querySelector('.toc-link');
      const ls = getComputedStyle(link);
      /* 1.9.4 refinement: the grip is the drawer's own right edge — an
         absolute 4px strip spanning the sheet's full height, flush to
         the drawer's border, no radius, and it never changes appearance
         on hover (no visual feedback while hovering or dragging). */
      const railFullHeight = Math.abs(rr.top - sr.top) < 1 && Math.abs(rr.bottom - sr.bottom) < 1;
      /* Branch rail geometry: nested rows sit right of their branch's
         guide line; one --toc-indent step (16px) per level. */
      const branch = document.querySelector('.toc-children');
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
        railVisible: rs.display !== 'none' && rs.position === 'absolute',
        railFlush: Math.abs(rr.right - sr.right) <= 1,
        railTwoPx: Math.abs(rr.width - 2) < 0.5,
        scrollbarGutter: Math.round(sr.right -
          document.getElementById('toc-content').getBoundingClientRect().right) >= 3,
        railFullHeight: railFullHeight,
        railNoRadius: rs.borderRadius === '0px',
        railNoHoverFeedback: (() => {
          rail.matches(':hover') || void 0;
          return getComputedStyle(rail).transitionDuration === '0s' ||
            getComputedStyle(rail).transitionProperty === 'none' ||
            !/background/.test(getComputedStyle(rail).transitionProperty);
        })(),
        nestedRightOfRail: !!nr && !!br && nr.left - br.left >= 9,
        indentPerLevel: !!nr && Math.abs((nr.left - rootr.left) - 16) < 1,
        rowRadius: rowRadius === '5px',
        linkOneLine: ls.whiteSpace === 'nowrap' && ls.textOverflow === 'ellipsis' &&
          link.getBoundingClientRect().height < 42,
        clamped: !!deep && deep.textContent.length === 600 && deep.textContent.endsWith('\\u2026') &&
          deep.title.length === 705 && deep.getBoundingClientRect().height < 42,
      };
    })()""")
    record("desktop drawer opens at the 300px default with overflow clipped", toc_desktop["open"] and toc_desktop["defaultWidth"] and toc_desktop["overflowX"] == "hidden")
    record("resize grip is the drawer's static 2px right edge with a scrollbar gutter and no hover feedback",
           toc_desktop["railVisible"] and toc_desktop["railFlush"] and toc_desktop["railTwoPx"] and
           toc_desktop["railFullHeight"] and toc_desktop["railNoRadius"] and
           toc_desktop["railNoHoverFeedback"] and toc_desktop["scrollbarGutter"])
    record("toc links stay on one line with ellipsis and the 600-character clamp", toc_desktop["linkOneLine"] and toc_desktop["clamped"])
    record("nested rows step right of their branch rail; rows round at 5px",
           toc_desktop["nestedRightOfRail"] and toc_desktop["indentPerLevel"] and toc_desktop["rowRadius"])

    # 1.9.4 refinement: active rows are marker+accent (no background),
    # aria-current="location", the collapsed-parent dot, no scrollspy
    # auto-expansion, and the collapse-all control.
    toc_behaviour = page.evaluate("""(() => {
      const links = [...document.querySelectorAll('.toc-link')];
      const find = (t) => links.find((a) => a.textContent.slice(0, t.length) === t);
      const rowOf = (a) => a.closest('.toc-row');
      const itemOf = (a) => a.closest('li');
      const deep = find('Deep');
      /* 1. navigate to the deep heading while everything is open. The
         smooth scroll settles asynchronously: poll until the deep row
         actually becomes the active one (bounded). */
      deep.click();
      const pollActive = () => new Promise((resolve) => {
        /* goTo sets the active row immediately, but the smooth scroll
           settles later: wait until the window's scroll position stops
           moving (the heading parks below the sticky toolbar via its
           scroll-margin). */
        let last = -1;
        const step = (tries) => {
          const y = Math.round(window.scrollY);
          if ((y === last && y > 0) || tries <= 0) resolve();
          else { last = y; setTimeout(() => step(tries - 1), 120); }
        };
        step(40);
      });
      return pollActive().then(() => new Promise((resolve) => {
        const activeRow = rowOf(deep);
        const style = getComputedStyle(deep);
        const before = {
          activeRow: activeRow.classList.contains('is-active'),
          ariaCurrent: deep.getAttribute('aria-current'),
          accent: style.color === 'rgb(9, 105, 218)',
          noBackgroundPill: getComputedStyle(activeRow).backgroundColor === 'rgba(0, 0, 0, 0)',
        };
        /* 2. fold both ancestors, then nudge the scroll: nothing re-expands,
              the hiding parents are flagged with the trailing dot. */
        const alpha = itemOf(find('Nested one'));
        const root = itemOf(links[0]);
        alpha.querySelector(':scope > .toc-row .toc-toggle').click();
        root.querySelector(':scope > .toc-row .toc-toggle').click();
        window.scrollBy(0, 40);
        setTimeout(() => {
          const after = {
            alphaFolded: alpha.classList.contains('is-collapsed'),
            rootFolded: root.classList.contains('is-collapsed'),
            alphaDotted: alpha.classList.contains('has-active-descendant') &&
              getComputedStyle(alpha.querySelector('.toc-active-dot')).display !== 'none',
            rootDotted: root.classList.contains('has-active-descendant'),
            activeKept: rowOf(deep).classList.contains('is-active') &&
              deep.getAttribute('aria-current') === 'location',
            inertWrap: alpha.querySelector(':scope > .toc-children-wrap').hasAttribute('inert'),
          };
          /* 3. The header control toggles the whole outline: everything
             is folded right now, so the first click re-opens it all and
             the second folds it all again (label + icon flip with it). */
          const btn = document.getElementById('toc-collapse-all');
          const parents = [...document.querySelectorAll('li.toc-item.has-children')];
          btn.click();
          const everyOpenAfterFirst = parents.every((li) =>
            !li.classList.contains('is-collapsed'));
          const collapseLabel = btn.getAttribute('aria-label') === 'Collapse all headings';
          btn.click();
          const everyFolded = parents.every((li) =>
            li.classList.contains('is-collapsed'));
          const flipped = btn.getAttribute('aria-label') === 'Expand all headings';
          const expandIcon = btn.classList.contains('is-expand');
          resolve(Object.assign(before, after, { everyOpenAfterFirst, collapseLabel, everyFolded, flipped, expandIcon }));
        }, 500);
      }));
    })()""")
    page.evaluate("window.scrollBy(0, -40)")
    record("active heading is accent text + marker with aria-current=location and no background pill",
           toc_behaviour["activeRow"] and toc_behaviour["ariaCurrent"] == "location" and
           toc_behaviour["accent"] and toc_behaviour["noBackgroundPill"])
    record("folded ancestors stay folded across scroll frames and carry the trailing dot",
           toc_behaviour["alphaFolded"] and toc_behaviour["rootFolded"] and
           toc_behaviour["alphaDotted"] and toc_behaviour["rootDotted"] and
           toc_behaviour["activeKept"] and toc_behaviour["inertWrap"],
           ", ".join(f"{k}={v}" for k, v in toc_behaviour.items()
                     if k in ("alphaFolded", "rootFolded", "alphaDotted", "rootDotted", "activeKept", "inertWrap")))
    record("collapse-all toggles the whole outline and flips its own label",
           toc_behaviour["everyOpenAfterFirst"] and toc_behaviour["collapseLabel"] and
           toc_behaviour["everyFolded"] and toc_behaviour["flipped"] and
           toc_behaviour["expandIcon"])

    # ---- Print/PDF metadata: the print output carries the effective
    # document title as the PDF's Title metadata (what a saved PDF
    # contains beyond that is decided by the browser's print pipeline;
    # the app makes no outline/bookmark claim). ----
    page.evaluate(
        "window.MDWebbook.openMarkdown("
        "'# PDF Head One\\n\\n' + 'text\\n\\n'.repeat(40) +"
        "'## PDF Section A\\n\\n' + 'text\\n\\n'.repeat(40) +"
        "'### PDF Deep A1\\n\\n' + 'text\\n\\n'.repeat(40) +"
        "'## PDF Section B\\n\\n' + 'text\\n\\n'.repeat(40))"
    )
    page.wait_for_timeout(150)
    page.evaluate("""(() => {
      window.MDWebbook.metaDialog.open();
      document.getElementById('meta-edit').click();
      const set = (id, v) => { document.getElementById(id).value = v; };
      set('mf-title', 'PDF Metadata Doc');
      window.MDWebbook.metaDialog.save();
      window.MDWebbook.metaDialog.close();
    })()""")
    page.wait_for_timeout(150)
    import base64 as _b64
    pdf_bytes = page.pdf(print_background=True)
    pdf_path = ROOT / "dist" / "_smoke_pdf_check.pdf"
    pdf_path.write_bytes(pdf_bytes)
    try:
        from pypdf import PdfReader as _Reader
        reader = _Reader(str(pdf_path))
        title = (reader.metadata or {}).get("/Title")
        record("print output embeds the effective document title as the PDF Title",
               title == "PDF Metadata Doc", f"title={title}")
    finally:
        pdf_path.unlink(missing_ok=True)

    # Copy Markdown embeds the same metadata block as Download .md.
    clip = page.evaluate("""(() => {
      const text = window.MDWebbook.markdownExport();
      return { starts: text.indexOf('---\\ntitle: "PDF Metadata Doc"') === 0,
               hasBody: text.indexOf('# PDF Head One') > 0 };
    })()""")
    record("Markdown-out text (download/copy) embeds the effective metadata block",
           clip["starts"] and clip["hasBody"])

    # ---- Share: present only with a valid canonical URL, before Command,
    # opening the OS share sheet with a clipboard fallback, and travelling
    # with the publication replica. ----
    share_state = page.evaluate("""(() => {
      const item = document.getElementById('mi-share');
      const R = { hiddenWithoutCanonical: item.hidden };
      window.MDWebbook.openMarkdown('---\\ncanonical: /only/relative\\n---\\n# Share doc\\ntext');
      R.hiddenFromRelativeFrontmatter = item.hidden;
      window.MDWebbook.openMarkdown('---\\ncanonical: https://share.example/doc\\n---\\n# Share doc\\ntext');
      R.visibleWithCanonical = !item.hidden;
      const order = [...document.querySelectorAll('#more-home .menu-body > button')].map((b) => b.id);
      R.beforeCommand = order.indexOf('mi-share') === order.indexOf('mi-palette') - 1;
      return R;
    })()""")
    record("Share appears before Command only with a valid canonical URL",
           share_state["visibleWithCanonical"] and share_state["beforeCommand"] and
           share_state["hiddenWithoutCanonical"] and share_state["hiddenFromRelativeFrontmatter"])
    share_flow = page.evaluate("""(() => new Promise((resolve) => {
      const item = document.getElementById('mi-share');
      const calls = [];
      navigator.share = function (data) { calls.push(data); return Promise.resolve(); };
      item.click();
      setTimeout(() => {
        navigator.share = undefined;
        item.click();
        setTimeout(() => {
          const toast = document.getElementById('toast-message').textContent;
          document.getElementById('toast-dismiss').click();
          resolve({
            sheetCalls: calls.length,
            sheetTitle: calls[0] && calls[0].title,
            sheetUrl: calls[0] && calls[0].url,
            fallbackToast: toast,
          });
        }, 350);
      }, 250);
    }))()""")
    record("Share invokes the OS sheet (title + URL) and falls back to copying the link",
           share_flow["sheetCalls"] == 1 and share_flow["sheetTitle"] == "Share doc" and
           share_flow["sheetUrl"] == "https://share.example/doc" and
           "copied" in share_flow["fallbackToast"].lower(),
           str(share_flow))
    publication_share = page.evaluate("""(() => {
      window.MDWebbook.publication.setIncludeMenu(true);
      return window.MDWebbook.publication.build().indexOf('id="mi-share"') !== -1;
    })()""")
    record("publication replica keeps the Share action", publication_share)

    # ---- 1.9.5: animated dismissal, submenu direction, the collection
    # viewer, the favicon round trip and one contents inset. ----
    # (a) A real browser defers the hide behind the Web Animations exit
    #     and the hide always lands.
    page.click("#btn-more")
    page.wait_for_timeout(220)
    mid_dismiss = page.evaluate("""(() => {
      document.getElementById('btn-more').click();
      return { anim: typeof document.getElementById('more-menu').animate === 'function' };
    })()""")
    page.wait_for_timeout(40)
    mid_flight = page.evaluate("""(() => {
      const menu = document.getElementById('more-menu');
      return { hidden: menu.hidden, opacity: parseFloat(getComputedStyle(menu).opacity) };
    })()""")
    page.wait_for_timeout(300)
    settled_hidden = page.evaluate("document.getElementById('more-menu').hidden")
    record("menu dismissal animates (opacity mid-flight) then hides",
           mid_dismiss["anim"] and mid_flight["hidden"] is False and
           mid_flight["opacity"] < 0.99 and settled_hidden is True,
           str(mid_flight))

    # (b) Submenu navigation records its direction of travel and the
    #     entering panel slides in from that side.
    page.click("#btn-more")
    page.wait_for_timeout(220)
    page.click("#mi-file")
    nav_forward = page.evaluate("""(() => ({
      nav: document.getElementById('more-menu').getAttribute('data-nav'),
      anim: getComputedStyle(document.getElementById('doc-menu')).animationName,
    }))()""")
    page.locator("#doc-menu [data-menu-back]").click()
    nav_back = page.evaluate("""(() => ({
      nav: document.getElementById('more-menu').getAttribute('data-nav'),
      anim: getComputedStyle(document.getElementById('more-home')).animationName,
    }))()""")
    page.keyboard.press("Escape")
    page.wait_for_timeout(240)
    record("submenu panels slide in from the direction of travel",
           nav_forward["nav"] == "forward" and
           nav_forward["anim"] == "panel-slide-right" and
           nav_back["nav"] == "back" and
           nav_back["anim"] == "panel-slide-left",
           str(nav_forward) + " " + str(nav_back))

    # (c) The Gallery-Mode media viewer: collection open at the clicked
    #     image (padded counter, status region), keyboard navigation,
    #     click-to-hide chrome, and a video item in the collection.
    # a real 1200×800 PNG: the image fills the stage, so a centre click
    # lands on it (the viewer's tap layer checks pointIsOnImage)
    import base64 as _b64
    import struct as _struct
    import zlib as _zlib

    def _png(w, h):
        def chunk(tag, data):
            c = tag + data
            return (_struct.pack(">I", len(data)) + c +
                    _struct.pack(">I", _zlib.crc32(c) & 0xFFFFFFFF))
        raw = b"".join(b"\x00" + b"\x40" * w for _ in range(h))
        return ("data:image/png;base64," + _b64.b64encode(
            b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR", _struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)) +
            chunk(b"IDAT", _zlib.compress(raw)) +
            chunk(b"IEND", b"")).decode())

    tiny_png = _png(1200, 800)
    page.evaluate(
        "window.MDWebbook.openMarkdown('# Viewer\\n\\n![first](%s)\\n\\n"
        "![second](%s)\\n\\n![third](%s)')" % (tiny_png, tiny_png, tiny_png))
    page.wait_for_timeout(140)
    page.locator("#content img").nth(1).click()
    page.wait_for_timeout(160)
    viewer_open = page.evaluate("""(() => ({
      open: window.MDWebbook.lightbox.state().open,
      index: window.MDWebbook.lightbox.state().index,
      count: window.MDWebbook.lightbox.state().count,
      counter: document.getElementById('lightbox-counter').textContent,
      status: document.getElementById('lightbox-status').textContent,
    }))()""")
    page.keyboard.press("ArrowRight")
    viewer_next = page.evaluate("""(() => ({
      index: window.MDWebbook.lightbox.state().index,
      counter: document.getElementById('lightbox-counter').textContent,
    }))()""")
    page.keyboard.press("Home")
    viewer_home = page.evaluate("window.MDWebbook.lightbox.state().index")
    # a single click at the image's centre hides the chrome (the stage is
    # the click surface; the image itself never takes pointer events);
    # H brings it back
    page.locator("#lightbox-stage").click(position={"x": 512, "y": 384})
    page.wait_for_timeout(320)
    chrome_hidden = page.evaluate("""(() => ({
      state: window.MDWebbook.lightbox.state().chromeVisible,
      cls: document.getElementById('lightbox-top').classList.contains('is-hidden'),
      inert: document.getElementById('lightbox-top').inert === true,
    }))()""")
    page.keyboard.press("h")
    page.wait_for_timeout(60)
    chrome_shown = page.evaluate("window.MDWebbook.lightbox.state().chromeVisible")
    page.keyboard.press("Escape")
    page.wait_for_timeout(120)
    # a video item: image syntax with a video destination is promoted to a
    # native player, joins the collection, and opens in the viewer
    page.evaluate(
        "window.MDWebbook.openMarkdown('# Video\\n\\n![still](%s)\\n\\n"
        "![demo clip](%s)\\n\\n![last](%s)')" %
        (tiny_png, "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQ==", tiny_png))
    page.wait_for_timeout(160)
    video_promoted = page.evaluate(
        "document.querySelectorAll('#content video').length === 1 && " +
        "document.querySelector('#content video').controls === true")
    page.locator("#content video").click()
    page.wait_for_timeout(160)
    video_open = page.evaluate("""(() => ({
      open: window.MDWebbook.lightbox.state().open,
      index: window.MDWebbook.lightbox.state().index,
      count: window.MDWebbook.lightbox.state().count,
      videoShown: !document.getElementById('lightbox-video').hidden,
      imageHidden: document.getElementById('lightbox-image').hidden === true,
      nativeHidden: document.getElementById('lightbox-native-size').hidden === true,
      status: document.getElementById('lightbox-status').textContent,
    }))()""")
    page.keyboard.press("Escape")
    page.wait_for_timeout(120)
    record("viewer opens the media collection at the clicked item with counter and status",
           viewer_open["open"] and viewer_open["index"] == 1 and viewer_open["count"] == 3 and
           viewer_open["counter"] == "02 / 03" and
           "Image 2 of 3: second" == viewer_open["status"] and
           viewer_next["index"] == 2 and viewer_next["counter"] == "03 / 03" and
           viewer_home == 0 and
           chrome_hidden["state"] is False and chrome_hidden["cls"] and chrome_hidden["inert"] and
           chrome_shown is True,
           str(viewer_open) + " " + str(chrome_hidden))
    record("video media joins the collection and opens as a native player",
           video_promoted and video_open["open"] and video_open["count"] == 3 and
           video_open["index"] == 1 and video_open["videoShown"] and
           video_open["imageHidden"] and video_open["nativeHidden"] and
           video_open["status"] == "Video 2 of 3: demo clip",
           str(video_open))

    # (d) The favicon round trip: select a real file through the dialog,
    #     save, swap the live tab icon, export, remove, restore.
    favicon_file = Path("/tmp/mwb_favicon_probe.png")
    favicon_file.write_bytes(bytes([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
    ]))
    page.evaluate("window.MDWebbook.openMarkdown('# Favicon probe\\n\\nbody')")
    page.wait_for_timeout(120)
    page.evaluate("window.MDWebbook.metaDialog.open()")
    page.wait_for_timeout(120)
    page.click("#meta-edit")
    page.set_input_files("#mf-favicon-file", str(favicon_file))
    page.wait_for_timeout(300)
    favicon_picked = page.evaluate("""(() => ({
      preview: !document.getElementById('mf-favicon-preview').hidden,
      src: document.getElementById('mf-favicon-preview').src.slice(0, 22),
      remove: !document.getElementById('meta-favicon-remove').hidden,
    }))()""")
    page.click("#meta-save")
    page.wait_for_timeout(160)
    favicon_saved = page.evaluate("""(() => {
      const href = document.querySelector('link[rel="icon"]').getAttribute('href');
      return { href: href.slice(0, 22), inExport: window.MDWebbook.publication.build()
        .indexOf('data:image/png;base64,') !== -1 };
    })()""")
    page.evaluate("window.MDWebbook.metaDialog.open()")
    page.wait_for_timeout(120)
    page.click("#meta-edit")
    page.click("#meta-favicon-remove")
    page.click("#meta-save")
    page.wait_for_timeout(160)
    favicon_removed = page.evaluate("""(() => ({
      href: document.querySelector('link[rel="icon"]').getAttribute('href').slice(0, 18),
      gone: window.MDWebbook.publication.build().indexOf('data:image/png;base64,') === -1,
    }))()""")
    page.evaluate("window.MDWebbook.metaDialog.close()")
    record("favicon: select, live swap, export, remove, restore",
           favicon_picked["preview"] and favicon_picked["src"] == "data:image/png;base64," and
           favicon_picked["remove"] and
           favicon_saved["href"] == "data:image/png;base64," and favicon_saved["inExport"] and
           favicon_removed["href"] == "data:image/svg+xml" and favicon_removed["gone"],
           str(favicon_saved) + " " + str(favicon_removed))

    # (e) One contents inset at every width: the sheet header and the
    #     outline body agree on both a phone and a desktop drawer.
    insets = {}
    for width, height, key in [(1280, 900, "desktop"), (390, 780, "phone")]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(120)
        page.evaluate("window.MDWebbook.openMarkdown('# Inset\\n\\n## Sub\\n\\nbody')")
        page.wait_for_timeout(100)
        page.evaluate("document.getElementById('btn-toc').click()")
        page.wait_for_timeout(120)
        insets[key] = page.evaluate("""(() => ({
          h: getComputedStyle(document.querySelector('.toc-header')).paddingLeft,
          b: getComputedStyle(document.getElementById('toc-content')).paddingLeft,
        }))()""")
        page.keyboard.press("Escape")
        page.wait_for_timeout(140)
    page.set_viewport_size({"width": 1280, "height": 900})
    record("contents sheet header and body share one inset at every width",
           insets["desktop"]["h"] == insets["desktop"]["b"] == insets["phone"]["h"] ==
           insets["phone"]["b"] and insets["desktop"]["h"] == "12px",
           str(insets))
    favicon_file.unlink(missing_ok=True)
    # The drag section below measures the grip of an OPEN drawer; leave
    # it open, exactly as the sections before this one did.
    page.click("#btn-toc")
    page.wait_for_timeout(260)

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
    # aim at the strip's centre: the 2px strip plus its invisible left
    # extension is the grab area (the sheet's overflow clip trims the
    # right extension at the sheet edge itself)
    page.mouse.move(rail_box["x"] + rail_box["width"] / 2, rail_y)
    page.mouse.down()
    page.mouse.move(rail_box["x"] + 600, rail_y, steps=8)
    page.mouse.up()
    page.wait_for_timeout(150)
    max_width = page.evaluate("document.getElementById('toc-sidebar').getBoundingClientRect().width")
    record("drawer width is draggable up to half the viewport", abs(max_width - 640) < 2, f"width={max_width:.0f}px")
    stored_max = page.evaluate("(() => { try { return localStorage.getItem('mdwb:tocWidth'); } catch (e) { return null; } })()")
    record("half-viewport ceiling persists in the mdwb: store", stored_max == "640", f"stored={stored_max}")
    page.keyboard.press("Escape")

    # Tablet width: the sheet spans the viewport and the grip is gone,
    # but the outline body renders exactly like the desktop drawer (1.9.5):
    # no sideways panning — long labels ellipsize and the column stays
    # aligned under the header on every form factor.
    page.set_viewport_size({"width": 900, "height": 780})
    page.wait_for_timeout(120)
    page.click("#btn-toc")
    page.wait_for_timeout(300)
    toc_tablet = page.evaluate("""(() => {
      const sidebar = document.getElementById('toc-sidebar');
      const body = document.getElementById('toc-content');
      const cs = getComputedStyle(body);
      const row = document.querySelector('.toc-row');
      return {
        fullSpan: Math.abs(sidebar.getBoundingClientRect().width - innerWidth) < 1,
        likeDesktop: cs.overflowX === 'hidden' &&
          cs.scrollbarWidth !== 'none' &&
          body.scrollWidth <= body.clientWidth + 1 &&
          Math.abs(row.getBoundingClientRect().right - (body.getBoundingClientRect().right - 12)) < 1,
        gripHidden: getComputedStyle(document.getElementById('toc-resize')).display === 'none',
      };
    })()""")
    record("tablet drawer spans the viewport; the outline renders like the desktop drawer",
           toc_tablet["fullSpan"] and toc_tablet["likeDesktop"] and toc_tablet["gripHidden"])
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
    sticky_state = page.evaluate(r"""(() => {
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

    # ---- Export embeds document properties; the print PDF carries the title ----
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

    # Print / save as PDF: no contents page is rendered, and the PDF
    # Title metadata carries the effective document title.
    page.evaluate("window.MDWebbook.openMarkdown('# Print title\\n\\ntext')")
    page.wait_for_timeout(120)
    print_title = page.evaluate("document.title")
    page.evaluate("document.documentElement.setAttribute('data-printing', 'true')")
    pdf_print = page.pdf(print_background=True)
    page.evaluate("document.documentElement.removeAttribute('data-printing')")
    record("print PDF carries the effective document title",
           b"/Title" in pdf_print and print_title.encode() in pdf_print,
           f"title={print_title}")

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
