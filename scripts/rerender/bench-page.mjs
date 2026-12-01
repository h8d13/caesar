// Cost of addMessages() for a page of 50 messages with the channel mounted.
import { OWNER, TEXT_CHANNEL } from '../src/cast.mjs';
import { openSession, signUpOwner, sleep, waitForServer } from '../src/lib.mjs';

await waitForServer();
const s = await openSession();
const page = s.page;
await signUpOwner(page, OWNER.identity);
await page.getByRole('button', { name: TEXT_CHANNEL }).first().click({ force: true });
const editor = page.locator('main [contenteditable=true]');
for (let i = 0; i < 100; i++) {
    await editor.click();
    await editor.pressSequentially(`line ${i}`);
    await page.keyboard.press('Control+Enter');
}
await page.locator('main').getByText('line 99').first().waitFor();
await sleep(1500);
const result = await page.evaluate(async () => {
    const { store } = await import('/src/features/store.ts');
    const { addMessages } = await import('/src/features/server/messages/actions.ts');
    const channelId = store.getState().server.selectedChannelId;
    const all = store.getState().server.messagesMap[channelId];
    const pageOf50 = all.slice(0, 50);
    let dispatches = 0;
    const unsub = store.subscribe(() => dispatches++);
    const times = [];
    for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 50));
        const t = performance.now();
        addMessages(channelId, pageOf50);
        times.push(performance.now() - t);
    }
    unsub();
    const sorted = times.slice(5).sort((x, y) => x - y);
    return { mounted: all.length, notificationsPerPage: dispatches / 30, medianMs: +sorted[sorted.length >> 1].toFixed(2) };
});
console.log(JSON.stringify(result));
await s.close();
process.exit(0);
