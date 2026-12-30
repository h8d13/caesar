// Shared by scenarios.mjs and mobile.mjs: hook.js, what it needs to run
// without React DevTools, and the report both end on.
import fs from 'node:fs/promises';

export const hookSrc = await fs.readFile(new URL('./hook.js', import.meta.url), 'utf8');

// hook.js wraps the React DevTools hook, which only exists with the
// extension installed: this is the part of it React needs to report commits.
export const HOOK_STUB = () => {
    if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) return;
    const renderers = new Map();
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        isDisabled: false, supportsFiber: true, renderers,
        inject(r) { const id = renderers.size + 1; renderers.set(id, r); return id; },
        onCommitFiberRoot() {}, onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {}
    };
};

export const printReport = async (page) => {
    const totals = await page.evaluate(() => window.__rr.totals());
    const table = await page.evaluate(() => window.__rr.table());
    const report = await page.evaluate(() => window.__rr.report({ top: 14 }));

    delete totals.end;
    delete totals.default;
    console.log([
        '# redundant/renders redundantMs/ms',
        JSON.stringify(totals, null, 2),
        '',
        '# every component, by render count',
        table,
        '',
        '# redundant renders, by cut root',
        report
    ].join('\n'));
};
