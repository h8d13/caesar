// Re-render measurement: sets up a small server through the UI (an owner,
// two members, a dozen offline accounts, some history), then plays a list
// of scenarios against one observer page and prints what hook.js saw in
// each. Run by measure.sh; RR_USERS and RR_HISTORY size the server.
import fs from 'node:fs/promises';
import { MEMBERS, OWNER, TEXT_CHANNEL, VOICE_CHANNEL } from '../src/cast.mjs';
import {
    BASE_URL,
    createInvite,
    createTextChannel,
    openChannel,
    openSession,
    quickSignUp,
    sendMessage,
    signIn,
    signUpOwner,
    sleep,
    waitForApp,
    waitForServer
} from '../src/lib.mjs';

const EXTRA_USERS = Number(process.env.RR_USERS || 12);
const HISTORY = Number(process.env.RR_HISTORY || 40);
const hookSrc = await fs.readFile(new URL('./hook.js', import.meta.url), 'utf8');

// hook.js wraps the React DevTools hook, which only exists with the
// extension installed: this is the part of it React needs to report commits.
const HOOK_STUB = () => {
    if (window.__REACT_DEVTOOLS_GLOBAL_HOOK__) return;
    const renderers = new Map();
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        isDisabled: false, supportsFiber: true, renderers,
        inject(r) { const id = renderers.size + 1; renderers.set(id, r); return id; },
        onCommitFiberRoot() {}, onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {}
    };
};

const OTHER_CHANNEL = 'Other Text';
const [BRUTUS, CASSIUS] = MEMBERS.map((member) => member.identity);

const step = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

await waitForServer();
step('server up');

const owner = await openSession();
const page = owner.page;

await page.context().addInitScript(HOOK_STUB);
await signUpOwner(page, OWNER.identity);

const invite = await createInvite(page);

await createTextChannel(page, OTHER_CHANNEL);

const sessions = {};
for (const identity of [BRUTUS, CASSIUS]) {
    const session = await openSession();
    await quickSignUp(session.page, identity, invite);
    sessions[identity] = session;
}
step('members in');

// accounts that only fill the member list: one context each in the
// owner's browser, not a browser each
let extras = 0;
for (let i = 0; i < EXTRA_USERS; i++) {
    const context = await owner.browser.newContext();
    try {
        await quickSignUp(await context.newPage(), `legion${String(i).padStart(2, '0')}`, invite);
        extras++;
    } catch (e) {
        console.log(`extra user ${i} failed: ${e.message.split('\n')[0]}`);
        break;
    } finally {
        await context.close();
    }
}
step(`extras ${extras}`);

for (let i = 0; i < HISTORY; i++) {
    const who = i % 2 ? BRUTUS : CASSIUS;
    await sendMessage(sessions[who].page, `history line ${i} from ${who}`);
}
step('history sent');

// observer: fresh load so the hook sees a settled app
await page.goto(BASE_URL);
await waitForApp(page);
await openChannel(page, TEXT_CHANNEL);
await page.locator('main').getByText(`history line ${HISTORY - 1}`).first().waitFor();
await sleep(1500);
console.log('hook:', await page.evaluate(hookSrc));

const mark = async (name) => { await sleep(600); await page.evaluate((n) => window.__rr.mark(n), name); };
const b = sessions[BRUTUS].page;
const c = sessions[CASSIUS].page;

await mark('idle-5s');
await sleep(5000);

await mark('msg-in-viewed-channel x5');
for (let i = 0; i < 5; i++) await sendMessage(c, `live message ${i}`);

await mark('typing-by-other');
{
    await openChannel(c, TEXT_CHANNEL);
    const ed = c.locator('main [contenteditable=true]');
    await ed.click();
    await ed.pressSequentially('typing something long enough to tick', { delay: 60 });
    await sleep(4500);
    await ed.press('Control+a'); await ed.press('Backspace');
}

await mark('msg-in-other-channel x5');
for (let i = 0; i < 5; i++) await sendMessage(c, `elsewhere ${i}`, OTHER_CHANNEL);

await mark(`presence x2 (${BRUTUS} reloads)`);
for (let i = 0; i < 2; i++) {
    await b.goto('about:blank');
    await sleep(1500);
    // back in through the session, or through the form if it was dropped
    await b.goto(BASE_URL);
    await waitForApp(b).catch(() => signIn(b, BRUTUS));
}

await mark('own-typing 40 chars');
{
    const ed = page.locator('main [contenteditable=true]');
    await ed.click();
    await ed.pressSequentially('the die is cast, said the observer here', { delay: 40 });
    await ed.press('Control+a'); await ed.press('Backspace');
}

await mark('others join+leave voice');
for (const p of [b, c]) {
    await openChannel(p, VOICE_CHANNEL);
    await p.getByRole('button', { name: 'Disconnect' }).waitFor();
}
await sleep(1500);

await mark('others in voice, idle 5s (speaking)');
await sleep(5000);

await mark('observer joins voice, views it 6s');
await openChannel(page, VOICE_CHANNEL);
await page.getByRole('button', { name: 'Disconnect' }).waitFor();
await sleep(6000);

await mark('in voice, back on text 6s');
await openChannel(page, TEXT_CHANNEL);
await sleep(6000);

await mark('channel switch x6');
for (let i = 0; i < 3; i++) {
    await openChannel(page, OTHER_CHANNEL); await sleep(500);
    await openChannel(page, TEXT_CHANNEL); await sleep(500);
}

// synthetic: a field of a user changes (what users.onUpdate does: votes,
// bets, payouts, status images), for the own user and for an offline one
const synth = (which) => page.evaluate(async (which) => {
    const { store } = await import('/src/features/store.ts');
    const { serverSliceActions: a } = await import('/src/features/server/slice.ts');
    const { users, ownUserId } = store.getState().server;
    const id = which === 'own' ? ownUserId : users.find((u) => u.name.startsWith('legion')).id;
    for (let i = 0; i < 5; i++) {
        const user = store.getState().server.users.find((u) => u.id === id);
        store.dispatch(a.updateUser({ userId: id, user: { socialCredit: (user.socialCredit ?? 0) + 1 } }));
        await new Promise((r) => setTimeout(r, 120));
    }
}, which);
await mark('own user field update x5 (in voice, on text)');
await synth('own');
await mark('unrelated user field update x5 (in voice, on text)');
await synth('other');

await mark('end');
await sleep(300);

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

await Promise.all([owner, ...Object.values(sessions)].map((s) => s.close().catch(() => {})));
process.exit(0);
