// Store-side cost of a presence event with many users: time of a synchronous
// dispatch(updateUser) with the app mounted (selectors of every mounted
// component run inside it).
import { OWNER, TEXT_CHANNEL } from '../src/cast.mjs';
import { openSession, signUpOwner, sleep, waitForServer } from '../src/lib.mjs';

await waitForServer();
const s = await openSession();
const page = s.page;
await signUpOwner(page, OWNER.identity);
await page.getByRole('button', { name: TEXT_CHANNEL }).first().click({ force: true });
const editor = page.locator('main [contenteditable=true]');
for (let i = 0; i < 30; i++) {
    await editor.click();
    await editor.pressSequentially(`line ${i}`);
    await page.keyboard.press('Control+Enter');
}
await sleep(1000);

const out = {};
for (const n of [50, 500, 2000]) {
    out[n] = await page.evaluate(async (n) => {
        const { store } = await import('/src/features/store.ts');
        const { serverSliceActions: a } = await import('/src/features/server/slice.ts');
        const own = store.getState().server.users;
        const base = own[0];
        const users = own.filter((u) => u.id < 100000);
        for (let i = 0; i < n; i++) {
            users.push({ ...base, id: 100000 + i, name: `user ${(i * 7919) % n} ${i}`, status: i % 3 ? 'offline' : 'online' });
        }
        // the whole list in one action, as joining the server does
        const server = store.getState().server;
        store.dispatch(a.setInitialData({
            ...server, users, readStates: server.readStatesMap
        }));
        await new Promise((r) => setTimeout(r, 500));
        const run = () => {
            const t = performance.now();
            for (let i = 0; i < 100; i++) {
                const id = 100000 + ((i * 131) % n);
                store.dispatch(a.updateUser({ userId: id, user: { status: i % 2 ? 'online' : 'offline' } }));
            }
            return (performance.now() - t) / 100;
        };
        run();
        await new Promise((r) => setTimeout(r, 500));
        const ms = [run(), run(), run()].sort((x, y) => x - y)[1];
        return `${ms.toFixed(3)} ms/dispatch`;
    }, n);
    await sleep(500);
}
console.log(JSON.stringify(out, null, 1));
await s.close();
process.exit(0);
