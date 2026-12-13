"""Measure real Chromium Find query/cleanup performance on 100 KB–1 MB docs.

Run: python tools/benchmark_v189_browser.py
The script attempts file:// first. Where managed Chromium blocks that scheme,
it evaluates the exact built artifact with an in-memory localStorage adapter.
This fallback measures the application code and DOM but does not certify file://.
"""
import os
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ARTIFACT = os.path.join(ROOT, "dist", "markdown_webbook.html")
FILE = "file://" + ARTIFACT
HTML = open(ARTIFACT, "r", encoding="utf-8").read()
BOOTSTRAP = """<script>(() => {
const d = Object.create(null);
const s = {get length(){return Object.keys(d).length;}, key(i){return Object.keys(d)[i] ?? null;},
getItem(k){return Object.prototype.hasOwnProperty.call(d,k) ? d[k] : null;},
setItem(k,v){d[String(k)] = String(v);}, removeItem(k){delete d[String(k)];}};
Object.defineProperty(window, 'localStorage', {configurable:true, value:s});
window.confirm = () => true;
})();</script>"""


def main():
    with sync_playwright() as p:
        executable = os.environ.get("CHROMIUM_PATH") or ("/usr/bin/chromium" if os.path.exists("/usr/bin/chromium") else None)
        browser = p.chromium.launch(executable_path=executable, args=["--no-sandbox"] if executable else [])
        page = browser.new_page(viewport={"width": 1100, "height": 900})
        file_ok = True
        try:
            page.goto(FILE, wait_until="load", timeout=8000)
        except Exception as error:
            file_ok = False
            print("file:// unavailable: " + str(error).splitlines()[0])
            page.close()
            page = browser.new_page(viewport={"width": 1100, "height": 900})
            page.set_content(HTML.replace("<head>", "<head>" + BOOTSTRAP, 1), wait_until="domcontentloaded")
        page.wait_for_function("() => window.MDWebbook && MDWebbook.version === '1.8.9'")
        print("Browser: " + page.evaluate("navigator.userAgent"))
        print("file:// execution: " + ("yes" if file_ok else "blocked; benchmarked exact artifact via set_content"))
        results = page.evaluate("""() => {
            const sizes = [100 * 1024, 500 * 1024, 1024 * 1024];
            const unit = 'Paragraph **needle emphasis** and [linked needle](https://example.test/ref) with a short phrase.\\n\\n';
            const enc = new TextEncoder();
            const rows = [];
            for (const target of sizes) {
                let source = '';
                while (enc.encode(source).length < target) source += unit;
                const bytes = enc.encode(source).length;
                MDWebbook.openMarkdown(source);
                const times = [];
                let marks = 0;
                for (let i=0; i<4; i++) {
                    const start = performance.now();
                    const result = MDWebbook.find.run('needle');
                    times.push(performance.now() - start);
                    marks = result.count;
                }
                MDWebbook.find.close();
                times.sort((a,b)=>a-b);
                rows.push({bytes, medianMs:+((times[1]+times[2])/2).toFixed(2), marks,
                    remainingMarks:document.querySelectorAll('#content mark.find-hl').length});
            }
            return rows;
        }""")
        print("source bytes | median Find.run ms (4 samples) | matches in final query | marks after close")
        for row in results:
            print(f"{row['bytes']} | {row['medianMs']:.2f} | {row['marks']} | {row['remainingMarks']}")
        browser.close()


if __name__ == "__main__":
    main()
