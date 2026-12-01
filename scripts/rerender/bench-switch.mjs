// Time of a channel switch between two text channels whose messages are
// already in the store, from the dispatch until React has nothing left to
// do (render, commit, layout, deferred effects and the renders they cause).
// Two authors alternate, so each channel is 50 message groups.
import { MEMBERS, OWNER, TEXT_CHANNEL } from '../src/cast.mjs';
import {
    createInvite,
    createTextChannel,
    openSession,
    quickSignUp,
    signUpOwner,
    sleep,
    waitForServer
} from '../src/lib.mjs';

const OTHER_CHANNEL = 'Other Text';

await waitForServer();
const s = await openSession();
const page = s.page;
await signUpOwner(page, OWNER.identity);
await createTextChannel(page, OTHER_CHANNEL);

// a second author, so the channels hold many message groups with avatars
// and vote buttons, not one long group of own messages
const invite = await createInvite(page);
const member = await openSession();
await quickSignUp(member.page, MEMBERS[0].identity, invite);

for (const ch of [TEXT_CHANNEL, OTHER_CHANNEL]) {
    const editors = [];
    for (const p of [page, member.page]) {
        await p.getByRole('button', { name: ch }).first().click({ force: true });
        editors.push([p, p.locator('main [contenteditable=true]')]);
    }
    for (let i = 0; i < 50; i++) {
        const [p, editor] = editors[i % 2];
        await editor.click();
        await editor.pressSequentially(`${ch} line ${i} with **some** markdown`);
        await p.keyboard.press('Control+Enter');
        await page.locator('main').getByText(`${ch} line ${i} `).first().waitFor();
    }
}
await sleep(1500);
// park the pointer away from the message list
await page.mouse.move(5, 5);

const result = await page.evaluate(async () => {
    const { store } = await import('/src/features/store.ts');
    const { serverSliceActions: a } = await import('/src/features/server/slice.ts');
    const ids = store.getState().server.channels.filter((c) => c.type === 'TEXT').map((c) => c.id);
    // Hops through the task queue without a timer clamp: effects React
    // defers to a later task, and the renders they trigger, run in between,
    // so the elapsed time is the whole switch and not only its first pass.
    const hop = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
    const tick = async () => { for (let i = 0; i < 12; i++) { await hop(); void document.body.offsetHeight; } };
    const times = [];
    for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const t = performance.now();
        store.dispatch(a.setSelectedChannelId(ids[i % 2]));
        await tick();
        times.push(performance.now() - t);
    }
    const sorted = times.slice(10).sort((x, y) => x - y);
    return {
        rows: document.querySelectorAll('[data-message-id]').length,
        groups: document.querySelectorAll('main [data-slot=avatar]').length,
        nodes: document.querySelectorAll('main *').length,
        medianMs: +sorted[sorted.length >> 1].toFixed(1),
        p90Ms: +sorted[Math.floor(sorted.length * 0.9)].toFixed(1)
    };
});
console.log(JSON.stringify(result));
await Promise.all([s.close(), member.close()]);
process.exit(0);
