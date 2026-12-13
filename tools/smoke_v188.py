"""Targeted v1.8.8 Chromium smoke checks for U1–U5.

Run with: python tools/smoke_v188.py
Requires Python Playwright and Chromium. The harness first attempts to open the
standalone artifact through file://. Managed environments that prohibit local
file navigation fall back to evaluating the exact artifact with set_content;
that fallback exercises application behaviour but does not certify file://.
"""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ARTIFACT = os.path.abspath(os.path.join(HERE, "..", "dist", "markdown_webbook.html"))
FILE = "file://" + ARTIFACT
with open(ARTIFACT, "rb") as f:
    ARTIFACT_HTML = f.read().decode("utf-8")
LIMIT = 10 * 1024 * 1024
PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
       b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
       b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82")
passed, failed, skipped, errors = [], [], [], []
image_requests = []


def check(name, condition, detail=""):
    msg = name + (": " + str(detail) if detail else "")
    (passed if condition else failed).append(msg)
    print(("[PASS] " if condition else "[FAIL] ") + msg)


def js_stream(body_bytes):
    """Construct a browser ReadableStream for fetch-response test stubs."""
    return """new ReadableStream({start(controller) {
        const bytes = %d;
        const chunk = new Uint8Array(1024 * 1024);
        let remaining = bytes;
        while (remaining > 0) {
            const n = Math.min(remaining, chunk.length);
            controller.enqueue(n === chunk.length ? chunk.slice() : chunk.slice(0, n));
            remaining -= n;
        }
        controller.close();
    }})""" % body_bytes


def main():
    with sync_playwright() as p:
        executable = os.environ.get("CHROMIUM_PATH") or ("/usr/bin/chromium" if os.path.exists("/usr/bin/chromium") else None)
        browser = p.chromium.launch(executable_path=executable, args=["--no-sandbox"] if executable else [])
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda request: image_requests.append(request.url)
                if request.url.endswith("/pixel.png") else None)
        page.route("**/pixel.png", lambda route: route.fulfill(status=200, body=PNG, content_type="image/png"))
        try:
            page.goto(FILE, wait_until="load", timeout=8000)
        except Exception as navigation_error:
            skipped.append("file:// navigation blocked by managed Chromium: " + str(navigation_error).splitlines()[0])
            print("[SKIP] " + skipped[-1])
            # Discard the failed navigation's execution context, then create a
            # fresh about:blank document for the exact artifact. An in-memory
            # Storage-compatible adapter is installed before the app boots.
            page.close()
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("request", lambda request: image_requests.append(request.url)
                    if request.url.endswith("/pixel.png") else None)
            page.route("**/pixel.png", lambda route: route.fulfill(status=200, body=PNG, content_type="image/png"))
            storage_bootstrap = """<script>
            (() => {
              const data = Object.create(null);
              const store = {
                get length() { return Object.keys(data).length; },
                key(i) { return Object.keys(data)[i] ?? null; },
                getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
                setItem(k, v) { data[String(k)] = String(v); },
                removeItem(k) { delete data[String(k)]; },
                clear() { Object.keys(data).forEach(k => delete data[k]); }
              };
              Object.defineProperty(window, 'localStorage', {configurable:true, value:store});
              window.confirm = () => true;
            })();
            </script>"""
            page.set_content(ARTIFACT_HTML.replace("<head>", "<head>" + storage_bootstrap, 1), wait_until="domcontentloaded")
        page.wait_for_function("() => window.MDWebbook && window.MDWebbook.version === '1.8.8'")
        check("application-version", page.evaluate("MDWebbook.version") == "1.8.8")

        # U1: literal Markdown example protected, actual media removed.
        source = ('```markdown\n![example](https://media.example.test/example.png)\n```\n\n'
                  '![real](https://media.example.test/pixel.png)\n')
        page.evaluate("""async (source) => {
            MDWebbook.media.setStrip(true);
            const prepared = await MDWebbook.media.prepare(source);
            window.__preparedStrip = prepared;
            MDWebbook.openMarkdown(prepared);
        }""", source)
        prepared = page.evaluate("window.__preparedStrip")
        check("U1-code-context-protection", "![example]" in prepared and "![real]" not in prepared, prepared[:120])
        page.wait_for_timeout(150)
        check("U1-no-media-request-when-stripped", len(image_requests) == 0, len(image_requests))
        page.evaluate("""() => {
            MDWebbook.media.setStrip(false);
            MDWebbook.openMarkdown('![real](https://media.example.test/pixel.png)');
        }""")
        page.wait_for_function("() => document.querySelector('#content img') && document.querySelector('#content img').complete")
        check("U1-pass-through-when-disabled", len(image_requests) == 1, len(image_requests))

        # U2: newer successful operation retains its document/provenance.
        page.evaluate("""() => {
            const old = MDWebbook.imports.begin('imported', {name:'old.md', ext:'md'});
            const newest = MDWebbook.imports.begin('url', {name:'winner.mdx', ext:'mdx'});
            MDWebbook.imports.load('# Winner\\n\\nnewest source', 'url', newest);
            MDWebbook.imports.load('# Old\\n\\nstale source', 'imported', old);
        }""")
        owner = page.evaluate("MDWebbook.imports.current()")
        check("U2-operation-commit-ownership", owner["source"].startswith("# Winner") and owner["origin"] == "url" and owner["fileName"] == "winner.mdx" and owner["fileExt"] == "mdx", owner)
        page.evaluate("""() => {
            const earlier = MDWebbook.imports.begin('imported', {name:'deferred-large.md', ext:'md'});
            MDWebbook.imports.load('# Deferred large\\n\\n' + 'x'.repeat(210 * 1024), 'imported', earlier);
            const later = MDWebbook.imports.begin('pasted', {});
            MDWebbook.imports.load('# Later small\\n\\ncommit wins', 'pasted', later);
        }""")
        page.wait_for_timeout(90)
        deferred = page.evaluate("MDWebbook.imports.current()")
        progress_hidden = page.locator("#progress").is_hidden()
        check("U2-stale-deferred-render-cannot-replace-newer-commit",
              deferred["source"] == "# Later small\n\ncommit wins" and deferred["origin"] == "pasted" and progress_hidden,
              {"origin": deferred["origin"], "progressHidden": progress_hidden})

        # U2/U4: a real File stream imports with its own source provenance;
        # an oversized local file is rejected from File.size before reading.
        page.set_input_files("#file-input", {"name":"local-guide.mdx", "mimeType":"text/markdown", "buffer":b"# Local file\n\nread through Blob.stream()"})
        page.wait_for_function("() => MDWebbook.imports.current() && MDWebbook.imports.current().fileName === 'local-guide.mdx'")
        local_doc = page.evaluate("MDWebbook.imports.current()")
        check("U2-local-file-provenance", local_doc["source"].startswith("# Local file") and local_doc["fileExt"] == "mdx", local_doc)
        local_before = local_doc["source"]
        page.set_input_files("#file-input", {"name":"oversized.md", "mimeType":"text/markdown", "buffer":b"x" * (LIMIT + 1)})
        page.wait_for_function("() => /too large/i.test(document.getElementById('toast').textContent)", timeout=6000)
        check("U4-local-file-size-checked-before-read", page.evaluate("MDWebbook.imports.current().source") == local_before, "oversized File was rejected; prior document retained")

        # U3: partial settings writes, task state, metadata and publication prefs
        # remain usable in-session without claiming durable persistence.
        persistence = page.evaluate("""() => {
            const store = localStorage;
            const original = store.setItem;
            Object.defineProperty(store, 'setItem', {configurable:true, value(key, value) {
                if (String(key) === 'mdwb:theme' || String(key).indexOf('mdwb:docpref:') === 0) throw new DOMException('quota', 'QuotaExceededError');
                return original.call(store, key, value);
            }});
            const accepted = MDWebbook.settings.set('theme', 'dark');
            const applied = document.documentElement.getAttribute('data-theme-pref') === 'dark';
            const persisted = MDWebbook.testing.settingsPersisted();
            MDWebbook.openMarkdown('# Session prefs\\n\\n- [ ] keep this task');
            const task = document.querySelector('#content input.task-checkbox');
            task.checked = true;
            task.dispatchEvent(new Event('change', {bubbles:true}));
            const taskSavedInSession = MDWebbook.testing.docPrefGet('tasks', {})['0'] === true;
            MDWebbook.metaDialog.open();
            document.getElementById('mf-title').value = 'Session metadata';
            MDWebbook.metaDialog.save();
            const metadataRetained = MDWebbook.metaDialog.state().open &&
                MDWebbook.testing.docPrefGet('meta', {}).title === 'Session metadata';
            const publicationWrite = MDWebbook.publication.setIncludeMenu(false);
            const publicationApplied = MDWebbook.publication.includeMenu() === false;
            Object.defineProperty(store, 'setItem', {configurable:true, value:original});
            return {accepted, applied, persisted, taskSavedInSession, metadataRetained,
                publicationWrite, publicationApplied};
        }""")
        persistence_ok = persistence["accepted"] and persistence["applied"] and not persistence["persisted"] and persistence["taskSavedInSession"] and persistence["metadataRetained"] and not persistence["publicationWrite"] and persistence["publicationApplied"]
        check("U3-session-applied-not-durably-saved", persistence_ok, persistence)

        # U3: a rendered document whose source could not be saved must not be
        # followed by an ordinary success toast that contradicts the warning.
        save_outcome = page.evaluate("""() => {
            const store = localStorage;
            const original = store.setItem;
            Object.defineProperty(store, 'setItem', {configurable:true, value(key, value) {
                if (String(key) === 'mdwb:current') throw new DOMException('quota', 'QuotaExceededError');
                return original.call(store, key, value);
            }});
            MDWebbook.openMarkdown('# Unsaved source outcome');
            const toast = document.getElementById('toast').textContent;
            Object.defineProperty(store, 'setItem', {configurable:true, value:original});
            return {warning:/couldn't save on this device/i.test(toast), noFalseSuccess:!/Opened "/.test(toast), toast};
        }""")
        check("U3-no-success-toast-when-source-save-fails",
              save_outcome["warning"] and save_outcome["noFalseSuccess"], save_outcome)

        # U3/U4: declining replacement of an unsaved document keeps the URL
        # dialog and input available; accepting a retry commits the same URL.
        page.evaluate("""() => {
            window.confirm = () => false;
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/markdown':null},
                body:new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode('# URL retry after decline')); c.close(); }})});
            MDWebbook.openUrlDialog.open();
            MDWebbook.openUrlDialog.submit('https://import.example.test/retry-after-decline.md');
        }""")
        page.wait_for_function("() => !MDWebbook.openUrlDialog.state().busy", timeout=5000)
        declined = page.evaluate("""() => ({state:MDWebbook.openUrlDialog.state(),
            url:document.getElementById('mfu-url').value,
            source:MDWebbook.imports.current().source})""")
        declined_ok = declined["state"]["open"] and declined["url"] == "https://import.example.test/retry-after-decline.md" and declined["source"].startswith("# Unsaved source outcome")
        check("U3-U4-declined-replacement-retains-retry-dialog", declined_ok, declined)
        page.evaluate("""() => {
            window.confirm = () => true;
            MDWebbook.openUrlDialog.submit(document.getElementById('mfu-url').value);
        }""")
        page.wait_for_function("() => MDWebbook.imports.current().source === '# URL retry after decline' && !MDWebbook.openUrlDialog.state().open", timeout=8000)
        check("U3-U4-confirmed-retry-commits-document",
              page.evaluate("MDWebbook.imports.current().source") == "# URL retry after decline",
              page.evaluate("MDWebbook.imports.current()"))
        page.evaluate("window.confirm = () => true")

        # Clipboard and drop imports share the same preparation and commit
        # lifecycle. readText must still be invoked synchronously in the click.
        page.evaluate("""() => {
            MDWebbook.media.setStrip(false);
            window.__clipboardCalls = 0;
            Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
                readText() { window.__clipboardCalls++; return Promise.resolve('# Clipboard image\\n\\n![remote](https://media.example.test/clipboard.png)'); }
            }});
            document.getElementById('mi-paste').click();
        }""")
        page.wait_for_function("() => MDWebbook.imports.current().source.indexOf('# Clipboard image') === 0", timeout=5000)
        clipboard_state = page.evaluate("""() => ({calls:window.__clipboardCalls,
            source:MDWebbook.imports.current().source,
            image:!!document.querySelector('#content img[src="https://media.example.test/clipboard.png"]')})""")
        check("clipboard-paste-commits-and-keeps-media-by-default",
              clipboard_state["calls"] == 1 and "clipboard.png" in clipboard_state["source"] and clipboard_state["image"], clipboard_state)

        page.evaluate("""() => {
            MDWebbook.media.setStrip(true);
            window.__clipboardCalls = 0;
            Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
                readText() { window.__clipboardCalls++; return Promise.resolve('# Clipboard stripped\\n\\n![remote](https://media.example.test/remove.png)'); }
            }});
            document.getElementById('mi-paste').click();
        }""")
        page.wait_for_function("() => MDWebbook.imports.current().source.indexOf('# Clipboard stripped') === 0", timeout=5000)
        clipboard_stripped = page.evaluate("""() => ({source:MDWebbook.imports.current().source,
            image:!!document.querySelector('#content img')})""")
        check("clipboard-paste-applies-media-strip-policy",
              "remove.png" not in clipboard_stripped["source"] and not clipboard_stripped["image"], clipboard_stripped)

        page.evaluate("""() => {
            const transfer = new DataTransfer();
            transfer.setData('text/plain', '# Dropped stripped\\n\\n![remote](https://media.example.test/drop-remove.png)');
            document.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:transfer}));
        }""")
        page.wait_for_function("() => MDWebbook.imports.current().source.indexOf('# Dropped stripped') === 0", timeout=5000)
        drop_state = page.evaluate("""() => ({source:MDWebbook.imports.current().source,
            image:!!document.querySelector('#content img')})""")
        check("dragged-text-uses-common-media-preparation",
              "drop-remove.png" not in drop_state["source"] and not drop_state["image"], drop_state)
        page.evaluate("MDWebbook.media.setStrip(false)")

        # U4: cancellation aborts the operation and late completion is ignored.
        before = page.evaluate("MDWebbook.imports.current().source")
        page.evaluate("""() => {
            window.__lateFetchResolve = null;
            window.__importSignal = null;
            window.fetch = (_url, options) => {
                window.__importSignal = options.signal;
                return new Promise(resolve => { window.__lateFetchResolve = resolve; });
            };
            MDWebbook.openUrlDialog.submit('https://import.example.test/slow.md');
        }""")
        page.wait_for_function("() => MDWebbook.openUrlDialog.state().busy")
        page.click("#openurl-cancel")
        aborted = page.evaluate("!!window.__importSignal && window.__importSignal.aborted")
        page.evaluate("""() => {
            const stream = new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode('# Too late')); c.close(); }});
            window.__lateFetchResolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/markdown':null}, body:stream});
        }""")
        page.wait_for_timeout(100)
        after = page.evaluate("MDWebbook.imports.current().source")
        check("U4-cancel-aborts-and-ignores-late-result", aborted and before == after and not page.evaluate("MDWebbook.openUrlDialog.state().busy"), after[:80])

        # U4: the actual stream count overrides a misleading small Content-Length.
        page.evaluate("""() => {
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/markdown':/content-length/i.test(k)?'1':null},
                body: new ReadableStream({start(c) {
                    const chunk = new Uint8Array(1024 * 1024);
                    for (let i=0; i<11; i++) c.enqueue(chunk.slice());
                    c.close();
                }})});
            MDWebbook.openUrlDialog.submit('https://import.example.test/oversize.md');
        }""")
        page.wait_for_function("() => /too large/i.test(document.getElementById('toast').textContent)", timeout=10000)
        unchanged = page.evaluate("MDWebbook.imports.current().source") == before
        check("U4-streamed-byte-limit", unchanged and not page.evaluate("MDWebbook.openUrlDialog.state().busy"), "10 MiB + 1 byte rejected")
        page.evaluate("MDWebbook.openUrlDialog.close()")

        # U4: TextDecoder streaming preserves a UTF-8 scalar split between chunks.
        expected_utf8 = "# UTF-8 split\n\nZambia 🌻"
        page.evaluate("""(expected) => {
            const bytes = new TextEncoder().encode(expected);
            const splitAt = bytes.length - 2;
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/markdown':null},
                body:new ReadableStream({start(c) { c.enqueue(bytes.slice(0, splitAt)); c.enqueue(bytes.slice(splitAt)); c.close(); }})});
            MDWebbook.openUrlDialog.submit('https://import.example.test/utf8.md');
        }""", expected_utf8)
        page.wait_for_function("expected => MDWebbook.imports.current() && MDWebbook.imports.current().source === expected", arg=expected_utf8, timeout=8000)
        utf8_source = page.evaluate("MDWebbook.imports.current().source")
        check("U4-streaming-utf8-chunk-boundary", utf8_source == expected_utf8, utf8_source)

        # U4: timeout lifecycle is driven through the same active-operation cancel path.
        timeout_state = page.evaluate("""async () => {
            const nativeSetTimeout = window.setTimeout;
            let timeoutCallback = null;
            window.setTimeout = (callback, delay, ...args) => {
                if (delay === 30000) { timeoutCallback = callback; return 987654; }
                return nativeSetTimeout(callback, delay, ...args);
            };
            window.fetch = (_url, options) => new Promise(() => { window.__timeoutSignal = options.signal; });
            MDWebbook.openUrlDialog.submit('https://import.example.test/timeout.md');
            await Promise.resolve();
            timeoutCallback();
            window.setTimeout = nativeSetTimeout;
            return {aborted:window.__timeoutSignal.aborted, state:MDWebbook.openUrlDialog.state(),
                status:document.getElementById('openurl-status').textContent};
        }""")
        check("U4-timeout-is-distinguishable", timeout_state["aborted"] and timeout_state["state"]["open"] and not timeout_state["state"]["busy"] and "timed out" in timeout_state["status"].lower(), timeout_state)
        retained_url = page.locator("#mfu-url").input_value()
        page.evaluate("""() => {
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/markdown':null},
                body:new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode('# Retry successful')); c.close(); }})});
            MDWebbook.openUrlDialog.submit(document.getElementById('mfu-url').value);
        }""")
        page.wait_for_function("() => MDWebbook.imports.current() && MDWebbook.imports.current().source === '# Retry successful' && !MDWebbook.openUrlDialog.state().open", timeout=8000)
        check("U4-timeout-retry-preserves-url", retained_url == "https://import.example.test/timeout.md" and page.evaluate("MDWebbook.imports.current().source") == "# Retry successful", retained_url)

        # Fetch implementations vary their low-level wording; users should get
        # one actionable message and the dialog must remain retryable.
        page.evaluate("""() => {
            window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
            MDWebbook.openUrlDialog.submit('https://import.example.test/offline.md');
        }""")
        page.wait_for_function("() => /couldn't reach that url/i.test(document.getElementById('toast').textContent)", timeout=5000)
        network_state = page.evaluate("({state:MDWebbook.openUrlDialog.state(), toast:document.getElementById('toast').textContent})")
        check("U4-network-errors-are-actionable-and-retryable", network_state["state"]["open"] and not network_state["state"]["busy"] and "check it and your connection" in network_state["toast"].lower(), network_state)

        # Reject HTML and binary payloads without replacing the current document.
        guarded_before = page.evaluate("MDWebbook.imports.current().source")
        page.evaluate("""() => {
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'text/html; charset=utf-8':null},
                body:new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode('<!doctype html><html><body>Not Markdown</body></html>')); c.close(); }})});
            MDWebbook.openUrlDialog.submit('https://import.example.test/page.md');
        }""")
        page.wait_for_function("() => /html page, not a markdown file/i.test(document.getElementById('toast').textContent)", timeout=5000)
        html_guarded = page.evaluate("MDWebbook.imports.current().source") == guarded_before
        page.evaluate("""() => {
            window.fetch = () => Promise.resolve({ok:true, status:200, statusText:'OK',
                headers:{get:(k)=>/content-type/i.test(k)?'application/octet-stream':null},
                body:new ReadableStream({start(c) { c.enqueue(new Uint8Array([80,75,0,0,66,73,78])); c.close(); }})});
            MDWebbook.openUrlDialog.submit('https://import.example.test/blob.md');
        }""")
        page.wait_for_function("() => /binary file, not markdown/i.test(document.getElementById('toast').textContent)", timeout=5000)
        binary_guarded = page.evaluate("MDWebbook.imports.current().source") == guarded_before
        check("U4-HTML-and-binary-responses-do-not-commit", html_guarded and binary_guarded, {"html":html_guarded,"binary":binary_guarded})
        page.evaluate("MDWebbook.openUrlDialog.close()")

        # U5: Find mark cleanup retains live nodes and task/disclosure/table state.
        page.set_viewport_size({"width": 480, "height": 900})
        page.evaluate("""() => {
            MDWebbook.openMarkdown('# Search state\\n\\n- [ ] task needle\\n\\n<details><summary>Summary</summary>inside needle</details>\\n\\n| A | B | C | D | E | F | G | H | I | J |\\n| - | - | - | - | - | - | - | - | - | - |\\n| needle | cell | cell | cell | cell | cell | cell | cell | cell | cell |');
            const content = document.getElementById('content');
            window.__contentNode = content;
            window.__taskNode = content.querySelector('input.task-checkbox');
            window.__detailsNode = content.querySelector('details');
            window.__tableNode = content.querySelector('.table-scroll');
            MDWebbook.find.open();
            MDWebbook.find.run('needle');
            window.__taskNode.checked = true;
            window.__taskNode.dispatchEvent(new Event('change', {bubbles:true}));
            if (window.__detailsNode) window.__detailsNode.open = true;
            if (window.__tableNode) { window.__tableNode.scrollLeft = 30; window.__expectedTableScroll = window.__tableNode.scrollLeft; }
            MDWebbook.find.run('task');
            MDWebbook.find.close();
        }""")
        find_state = page.evaluate("""() => ({
            same:window.__contentNode === document.getElementById('content'),
            task:!!window.__taskNode && window.__taskNode.checked,
            stored:MDWebbook.testing.docPrefGet('tasks', {})['0'] === true,
            details:!!window.__detailsNode && window.__detailsNode.open,
            scroll:window.__tableNode && window.__tableNode.scrollLeft,
            expected:window.__expectedTableScroll,
            marks:document.querySelectorAll('#content mark.find-hl').length
        })""")
        find_ok = find_state["same"] and find_state["task"] and find_state["stored"] and find_state["details"] and find_state["scroll"] == find_state["expected"] and find_state["scroll"] > 0 and find_state["marks"] == 0
        check("U5-non-destructive-find-preserves-live-state", find_ok, find_state)

        # U3: browser storage denied before application boot must not prevent reading.
        blocked_page = browser.new_page(viewport={"width": 1280, "height": 900})
        blocked_page.on("pageerror", lambda e: errors.append("storage-denied: " + str(e)))
        no_storage = """<script>
            Object.defineProperty(window, 'localStorage', {configurable:true, get() {
                throw new DOMException('storage is blocked', 'SecurityError');
            }});
        </script>"""
        blocked_page.set_content(ARTIFACT_HTML.replace("<head>", "<head>" + no_storage, 1), wait_until="domcontentloaded")
        blocked_page.wait_for_function("() => window.MDWebbook && MDWebbook.version === '1.8.8'")
        blocked_state = blocked_page.evaluate("""() => {
            const storage = MDWebbook.testing.storageAvailable();
            const accepted = MDWebbook.settings.set('theme', 'dark');
            const applied = document.documentElement.getAttribute('data-theme-pref') === 'dark';
            MDWebbook.openMarkdown('# Read without storage');
            return {storage, accepted, applied, persisted:MDWebbook.testing.settingsPersisted(),
                source:MDWebbook.imports.current().source};
        }""")
        check("U3-storage-denied-at-startup-remains-readable",
              blocked_state["storage"] is False and blocked_state["accepted"] and blocked_state["applied"] and not blocked_state["persisted"] and blocked_state["source"] == "# Read without storage",
              blocked_state)
        blocked_page.close()

        check("browser-console-errors", not errors, errors[:5])
        browser.close()

    print("\n%d passed / %d failed / %d skipped" % (len(passed), len(failed), len(skipped)))
    if failed:
        for item in failed:
            print(" - " + item)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
