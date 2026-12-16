from pathlib import Path
import os
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
html_path = ROOT / "dist" / "markdown_webbook.html"
checks = []
errors = []

def check(name, condition, detail=''):
    checks.append((name, bool(condition), detail))

with sync_playwright() as p:
    launch_options = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
    if os.environ.get('CHROMIUM_PATH'):
        launch_options['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = p.chromium.launch(**launch_options)
    page = browser.new_page(viewport={"width": 1200, "height": 900})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda msg: errors.append('console error: ' + msg.text) if msg.type == 'error' else None)
    storage_script = """<script>(() => { const data = Object.create(null); const storage = { setItem(k,v){data[String(k)]=String(v)}, getItem(k){return Object.prototype.hasOwnProperty.call(data,String(k))?data[String(k)]:null}, removeItem(k){delete data[String(k)]}, clear(){Object.keys(data).forEach(k=>delete data[k])}, key(i){return Object.keys(data)[i] ?? null} }; Object.defineProperty(storage,'length',{get(){return Object.keys(data).length}}); Object.defineProperty(window,'localStorage',{configurable:true,value:storage}); })();</script>"""
    html = html_path.read_text(encoding='utf-8').replace('<head>', '<head>' + storage_script, 1)
    page.set_content(html, wait_until='load')
    page.wait_for_function("() => !!window.MDWebbook && !!window.MDWebbook.version")
    check('app boots from standalone file', page.evaluate('MDWebbook.version') == '1.9.2', str(page.evaluate('MDWebbook.version')))

    page.evaluate("MDWebbook.openMarkdown('---\\ntitle: Modal test\\nauthor: Test Author\\ndate: 2021-08-09\\n---\\n\\n# Modal test\\n\\nBody text.')")
    page.wait_for_timeout(120)

    # URL importer: generic form primitive, bare input, no meta-specific components or inline statuses.
    page.evaluate('MDWebbook.openUrlDialog.open()')
    url_state = page.evaluate("""() => {
      const input = document.getElementById('mfu-url');
      const style = getComputedStyle(input);
      const rowStyle = getComputedStyle(input.closest('.openurl-row'));
      return {
        open: MDWebbook.openUrlDialog.state().open,
        type: input.type,
        required: input.required,
        generic: input.classList.contains('form-control'),
        bare: input.classList.contains('form-control--bare'),
        padding: style.padding,
        border: style.borderWidth + ' ' + style.borderStyle,
        background: style.backgroundColor,
        rowPadding: rowStyle.padding,
        rowBorder: rowStyle.borderWidth + ' ' + rowStyle.borderStyle,
        rowBackground: rowStyle.backgroundColor,
        bodyBackground: getComputedStyle(input.closest('.app-modal__body')).backgroundColor,
        withinMetaCard: !!input.closest('.meta-card'),
        inlineStatus: !!document.querySelector('#openurl-status'),
        label: document.querySelector('label[for="mfu-url"]')?.textContent.trim()
      };
    }""")
    check('URL form uses generic primitives, not metadata form structure', url_state['generic'] and url_state['bare'] and not url_state['withinMetaCard'], str(url_state))
    check('URL input remains bare while its field boundary is visually distinct', url_state['padding'] in ('0px', '0px 0px 0px 0px') and url_state['border'].startswith('0px') and url_state['rowPadding'] in ('0px', '0px 0px 0px 0px') and url_state['rowBorder'].startswith('1px') and url_state['rowBackground'] not in ('rgba(0, 0, 0, 0)', 'transparent') and url_state['rowBackground'] != url_state['bodyBackground'], str(url_state))
    check('URL input remains semantic, required and accessibly labelled', url_state['type'] == 'url' and url_state['required'] and url_state['label'] == 'Markdown file URL', str(url_state))
    check('URL dialog has no inline status outlet', not url_state['inlineStatus'], str(url_state))
    page.locator('#mfu-url').evaluate('(el) => el.blur()')
    url_light = page.evaluate("""() => {
      const row=document.querySelector('.openurl-row'), panel=document.getElementById('openurl-panel');
      return {border:getComputedStyle(row).borderColor, bg:getComputedStyle(row).backgroundColor,
        panel:getComputedStyle(panel).backgroundColor};
    }""")
    page.evaluate("document.documentElement.setAttribute('data-theme','dark')")
    page.wait_for_timeout(220)
    url_dark = page.evaluate("""() => {
      const row=document.querySelector('.openurl-row'), panel=document.getElementById('openurl-panel');
      return {border:getComputedStyle(row).borderColor, bg:getComputedStyle(row).backgroundColor,
        panel:getComputedStyle(panel).backgroundColor};
    }""")
    check('URL field has a distinct surface and defined edge in light mode', url_light['bg'] != url_light['panel'] and url_light['border'] not in ('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'), str(url_light))
    check('URL field has a distinct surface and defined edge in dark mode', url_dark['bg'] != url_dark['panel'] and url_dark['border'] not in ('rgba(0, 0, 0, 0)', 'rgb(13, 17, 23)'), str(url_dark))
    page.evaluate("document.documentElement.setAttribute('data-theme','light')")
    page.wait_for_timeout(220)

    # Invalid URL attempt: visible result belongs to the single toast only.
    page.locator('#mfu-url').fill('file:///etc/passwd')
    page.locator('#openurl-open').click()
    page.wait_for_function("() => document.getElementById('toast').classList.contains('show')")
    url_toast = page.evaluate("""() => ({message:document.getElementById('toast-message').textContent,
      toastVisible:document.getElementById('toast').classList.contains('show'),
      dialogOpen:MDWebbook.openUrlDialog.state().open,
      dialogText:document.getElementById('openurl-panel').innerText})""")
    check('URL validation feedback appears only in the global toast', url_toast['toastVisible'] and 'http(s)' in url_toast['message'].lower() and url_toast['dialogOpen'] and url_toast['message'] not in url_toast['dialogText'], str(url_toast))
    page.evaluate('MDWebbook.openUrlDialog.close(); MDWebbook.testing.toastDismiss();')

    # Metadata: unique label/layout variants, shared field controls, native date pickers.
    page.evaluate('MDWebbook.metaDialog.open()')
    page.locator('#meta-edit').click()
    meta_state = page.evaluate("""() => {
      const ids = ['mf-title','mf-author','mf-desc','mf-date','mf-modified','mf-canonical'];
      const controls = ids.map(id => {
        const el = document.getElementById(id), style = getComputedStyle(el);
        return {id, type:el.type, generic:el.classList.contains('form-control'), metadata:el.classList.contains('meta-edit-control'),
          wrapper:!!el.closest('.form-field.meta-edit-field'), padding:style.padding, border:style.borderWidth};
      });
      return {open:MDWebbook.metaDialog.state().open, mode:MDWebbook.metaDialog.state().mode, controls,
        labels:ids.every(id => document.querySelector('label[for="'+id+'"]')),
        inlineFeedback:!!document.querySelector('.meta-feedback, #meta-feedback, #meta-read-feedback')};
    }""")
    check('Metadata fields compose shared controls with metadata-specific variants', all(x['generic'] and x['metadata'] and x['wrapper'] for x in meta_state['controls']), str(meta_state['controls']))
    check('Publication and modified dates use native date inputs', [x['type'] for x in meta_state['controls'] if x['id'] in ('mf-date','mf-modified')] == ['date','date'], str(meta_state['controls']))
    check('Metadata fields retain semantic labels and have no inline feedback outlet', meta_state['labels'] and not meta_state['inlineFeedback'], str(meta_state))
    date_light = page.evaluate("""() => {
      const el=document.getElementById('mf-date'), icon=getComputedStyle(el,'::-webkit-calendar-picker-indicator');
      return {scheme:getComputedStyle(el).colorScheme, display:icon.display,
        visibility:icon.visibility, opacity:icon.opacity};
    }""")
    page.evaluate("document.documentElement.setAttribute('data-theme','dark')")
    page.wait_for_timeout(220)
    date_dark = page.evaluate("""() => {
      const el=document.getElementById('mf-date'), icon=getComputedStyle(el,'::-webkit-calendar-picker-indicator');
      return {scheme:getComputedStyle(el).colorScheme, display:icon.display,
        visibility:icon.visibility, opacity:icon.opacity};
    }""")
    page.evaluate("document.documentElement.setAttribute('data-theme','light')")
    page.wait_for_timeout(220)
    check('Native calendar icon remains visible against light date fields', date_light['scheme'] == 'light' and date_light['display'] == 'block' and date_light['visibility'] == 'visible' and date_light['opacity'] == '1', str(date_light))
    check('Native calendar icon remains visible against dark date fields', date_dark['scheme'] == 'dark' and date_dark['display'] == 'block' and date_dark['visibility'] == 'visible' and date_dark['opacity'] == '1', str(date_dark))
    # Successful save returns to read state, with visible toast and no dialog status text.
    page.locator('#mf-title').fill('Updated metadata title')
    page.locator('#mf-date').fill('2024-02-29')
    page.locator('#mf-modified').fill('2024-03-01')
    page.locator('#meta-save').click()
    try:
        page.wait_for_function("() => document.getElementById('toast-message').textContent === 'Changes saved.'", timeout=2500)
    except Exception:
        print('DEBUG after save:', page.evaluate("() => ({state:MDWebbook.metaDialog.state(), toast:document.getElementById('toast-message').textContent, error:document.getElementById('toast').className, form:document.getElementById('meta-form').outerHTML.slice(0,200), values:['mf-title','mf-date','mf-modified','mf-canonical'].map(id=>[id,document.getElementById(id).value,document.getElementById(id).dataset.legacyValue]), stored:MDWebbook.testing.docPrefGet('meta',{})})"))
        raise
    save_state = page.evaluate("""() => ({state:MDWebbook.metaDialog.state(), backdropHidden:document.getElementById('meta-backdrop').hidden,
      mode:MDWebbook.metaDialog.state().mode, toast:document.getElementById('toast-message').textContent,
      modalText:document.getElementById('meta-panel').innerText, stored:MDWebbook.testing.docPrefGet('meta',{})})""")
    check('Metadata Save keeps dialog open and reports success only through toast', save_state['state']['open'] and save_state['mode']=='read' and not save_state['backdropHidden'] and save_state['toast']=='Changes saved.' and save_state['toast'] not in save_state['modalText'], str(save_state))
    check('Native date values persist in ISO form', save_state['stored'].get('date') == '2024-02-29' and save_state['stored'].get('modified') == '2024-03-01', str(save_state['stored']))

    # Validation failure remains in edit mode, reported on toast only.
    page.locator('#meta-edit').click()
    page.locator('#mf-canonical').fill('javascript:alert(1)')
    page.locator('#meta-save').click()
    page.wait_for_function("() => document.getElementById('toast').classList.contains('show') && document.getElementById('toast').classList.contains('is-error')")
    validation_state = page.evaluate("""() => ({state:MDWebbook.metaDialog.state(), toast:document.getElementById('toast-message').textContent,
      modalText:document.getElementById('meta-panel').innerText, inline:!!document.querySelector('.meta-feedback, #meta-feedback, #meta-read-feedback')})""")
    check('Metadata validation is toast-only and leaves editor open', validation_state['state']['open'] and validation_state['state']['mode']=='edit' and 'HTTP or HTTPS' in validation_state['toast'] and not validation_state['inline'] and validation_state['toast'] not in validation_state['modalText'], str(validation_state))

    # Cancel returns to readable mode and keeps the modal open.
    page.locator('#meta-cancel').click()
    cancel_state = page.evaluate("({state:MDWebbook.metaDialog.state(), hidden:document.getElementById('meta-backdrop').hidden})")
    check('Metadata Cancel returns to read state without closing modal', cancel_state['state']['open'] and cancel_state['state']['mode']=='read' and not cancel_state['hidden'], str(cancel_state))
    page.evaluate('MDWebbook.metaDialog.close()')

    # Malformed historical dates are preserved untouched, then cleared by real date input interaction.
    page.evaluate("MDWebbook.openMarkdown('---\\ntitle: Legacy date\\ndate: 2021/13/45\\n---\\n\\n# Legacy date')")
    page.wait_for_timeout(120)
    page.evaluate('MDWebbook.metaDialog.open()')
    page.locator('#meta-edit').click()
    legacy_state = page.evaluate("({type:document.getElementById('mf-date').type,value:document.getElementById('mf-date').value,legacy:document.getElementById('mf-date').dataset.legacyValue})")
    check('Malformed legacy date remains safely preserved behind native date picker', legacy_state == {'type':'date','value':'','legacy':'2021/13/45'}, str(legacy_state))
    page.locator('#meta-save').click()
    page.wait_for_function("() => MDWebbook.metaDialog.state().mode === 'read'")
    preserved = page.evaluate("MDWebbook.testing.docPrefGet('meta',{}).date")
    check('Unedited legacy date survives metadata Save', preserved == '2021/13/45', str(preserved))
    page.locator('#meta-edit').click()
    page.locator('#mf-date').fill('2024-12-16')
    page.locator('#meta-save').click()
    replaced = page.evaluate("MDWebbook.testing.docPrefGet('meta',{}).date")
    check('Native date picker selection replaces legacy date', replaced == '2024-12-16', str(replaced))
    page.evaluate('MDWebbook.metaDialog.close()')

    # Successful URL import announces the committed document via the global toast.
    # Hold the mocked fetch briefly to inspect the busy state before resolving it.
    page.evaluate("""() => {
      window.__resolveMockFetch = null;
      window.fetch = () => new Promise(resolve => { window.__resolveMockFetch = resolve; });
    }""")
    page.evaluate('MDWebbook.testing.toastDismiss(); MDWebbook.openUrlDialog.open()')
    page.locator('#mfu-url').fill('https://example.test/remote-book.md')
    page.locator('#openurl-open').click()
    page.wait_for_function("() => MDWebbook.openUrlDialog.state().busy", timeout=2500)
    busy_import_state = page.evaluate("""() => ({busy:MDWebbook.openUrlDialog.state().busy,
      toastVisible:document.getElementById('toast').classList.contains('show'),
      inlineStatus:!!document.querySelector('#openurl-status'),
      inlineFeedback:/fetching|loading|failed|error|opened/i.test(document.getElementById('openurl-panel').innerText),
      loadingButton:document.getElementById('openurl-open').classList.contains('is-loading')})""")
    check('URL import busy state uses button affordance without textual dialog/toast feedback', busy_import_state['busy'] and not busy_import_state['toastVisible'] and not busy_import_state['inlineStatus'] and not busy_import_state['inlineFeedback'] and busy_import_state['loadingButton'], str(busy_import_state))
    page.evaluate("""() => {
      const body = `---
title: Remote article
author: Remote Writer
---

# Remote article

Imported body.`;
      window.__resolveMockFetch(new Response(body, {
        status:200, headers:{'content-type':'text/markdown'}
      }));
    }""")
    page.wait_for_function("() => !MDWebbook.openUrlDialog.state().busy && !MDWebbook.openUrlDialog.state().open && document.getElementById('toast-message').textContent === 'Opened \"Remote article\"'", timeout=5000)
    import_state = page.evaluate("""() => ({open:MDWebbook.openUrlDialog.state().open, busy:MDWebbook.openUrlDialog.state().busy,
      toast:document.getElementById('toast-message').textContent,
      source:MDWebbook.imports.current().source})""")
    check('Successful URL import reports completion only through global toast', not import_state['open'] and not import_state['busy'] and import_state['toast'] == 'Opened \"Remote article\"' and 'Imported body.' in import_state['source'], str(import_state))

    browser.close()

for name, passed, detail in checks:
    print(('PASS' if passed else 'FAIL') + ' ' + name + ((' :: ' + detail) if detail else ''))
print(f'\nChromium modal/form checks: {sum(1 for _,p,_ in checks if p)}/{len(checks)} passed')
if errors:
    print('Browser errors:')
    for err in errors: print(' -', err)
if any(not p for _,p,_ in checks) or errors:
    raise SystemExit(1)
