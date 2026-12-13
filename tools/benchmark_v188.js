#!/usr/bin/env node
/* Reproducible source-stage benchmark for the v1.8.8 intake limit.
 * This measures Node execution of the actual source scanner, media pass and
 * vendored Markdown parser. It is not a browser rendering or memory benchmark.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const marked = require('../src/vendor/marked.umd.js');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/js/app/markdown/source-scanner.js'), 'utf8') + '\n' +
    fs.readFileSync(path.join(root, 'src/js/app/documents/media-tools.js'), 'utf8') + '\n' +
    'globalThis.__MediaTools = MediaTools;';
const context = {
    Storage: { getJSON: (_key, fallback) => fallback, setJSON: () => true },
    LS_PREFIX: 'mdwb:',
    console,
    Set,
    Map,
    Object,
    String,
    Promise,
};
vm.runInNewContext(source, context, { filename: 'v188-source-benchmark.js' });
const MediaTools = context.__MediaTools;
const MarkdownSource = vm.runInNewContext('MarkdownSource', context);

const unit = [
    '# Engineering notes — Δοκιμή\n\n',
    'A paragraph with ordinary prose, **emphasis**, and a [reference link][shared].\n\n',
    '![chart](https://example.test/chart_(1).png)\n\n',
    '| Column A | Column B |\n| --- | --- |\n| α | β |\n\n',
    '```js\nconst example = "![not media](https://example.test/code.png)";\nconsole.log(example);\n```\n\n',
    '[shared]: https://example.test/docs\n\n',
    'A final line with `inline code` and a multilingual phrase: हिन्दी, العربية.\n\n',
].join('');
const unitBytes = Buffer.byteLength(unit, 'utf8');
const targets = [100 * 1024, 500 * 1024, 1024 * 1024, 5 * 1024 * 1024, 10 * 1024 * 1024];

function median(values) {
    return values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
function measure(fn) {
    fn(); // warmup
    const samples = [];
    for (let i = 0; i < 3; i++) {
        const start = performance.now();
        fn();
        samples.push(performance.now() - start);
    }
    return median(samples);
}

console.log('Source bytes | Mask + unmask ms | Media strip ms | Marked parse ms');
for (const target of targets) {
    const repetitions = Math.floor(target / unitBytes);
    const repeated = unit.repeat(repetitions);
    const repeatedBytes = Buffer.byteLength(repeated, 'utf8');
    // Pad with plain ASCII after a paragraph boundary so every measured
    // document is exactly the requested byte size, including the 10 MiB cap.
    const document = repeated + 'x'.repeat(target - repeatedBytes);
    const actualBytes = Buffer.byteLength(document, 'utf8');
    if (actualBytes !== target) throw new Error(`Expected ${target} bytes, got ${actualBytes}`);
    const maskMs = measure(() => {
        const masked = MarkdownSource.maskCode(document);
        MarkdownSource.unmaskCode(masked.text, masked.stash);
    });
    const stripMs = measure(() => MediaTools.stripMedia(document));
    const parseMs = measure(() => marked.parse(document));
    console.log(`${actualBytes} | ${maskMs.toFixed(1)} | ${stripMs.toFixed(1)} | ${parseMs.toFixed(1)}`);
}
console.log('\nMethod: median of three measured runs after one warmup per stage.');
console.log('Scope: Node CPU time for scanner mask/unmask, media source transformation, and marked.parse.');
console.log('Excludes: DOMPurify, application enhancement, DOM insertion, browser memory, and browser main-thread scheduling.');
