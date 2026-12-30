// Re-render measurement on a phone: the parts of the client that only exist
// or behave differently there (drawers, tapped messages, touch controls),
// against an observer page with a phone's viewport and touch input. Same
// report as scenarios.mjs, which covers the rest on a desktop. Run by
// measure.sh.
import { MEMBERS, OWNER, TEXT_CHANNEL, VOICE_CHANNEL } from '../src/cast.mjs';
import {
    BASE_URL,
    createInvite,
    openChannel,
    openSession,
    quickSignUp,
    sendMessage,
    signUpOwner,
    sleep,
    waitForServer
} from '../src/lib.mjs';
import { HOOK_STUB, hookSrc, printReport } from './lib.mjs';

const HISTORY = 10;
const PHONE = {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true
};

await waitForServer();

const owner = await openSession();

await signUpOwner(owner.page, OWNER.identity);

const invite = await createInvite(owner.page);
const members = [];
for (const { identity } of MEMBERS) {
    const session = await openSession();
    await quickSignUp(session.page, identity, invite);
    members.push(session);
}

const [b, c] = members.map((session) => session.page);

for (let i = 0; i < HISTORY; i++) await sendMessage(b, `history line ${i}`);

// observer: the owner's session, moved to a phone
const phone = await owner.browser.newContext({
    ...PHONE,
    storageState: await owner.page.context().storageState()
});

phone.setDefaultTimeout(15_000);
await owner.page.close();
await phone.addInitScript(HOOK_STUB);

const page = await phone.newPage();

// React's touch handlers, not the browser's: a real swipe in headless
// Chromium may navigate back
const swipe = async (from, to) => {
    await page.evaluate(([from, to]) => {
        const target = document.elementFromPoint(from, 400);
        const fire = (type, clientX) => {
            const touch = new Touch({ identifier: 1, target, clientX, clientY: 400 });

            target.dispatchEvent(new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                touches: type === 'touchend' ? [] : [touch],
                changedTouches: [touch]
            }));
        };

        fire('touchstart', from);
        fire('touchmove', (from + to) / 2);
        fire('touchmove', to);
        fire('touchend', to);
    }, [from, to]);
    // drawer transition
    await sleep(700);
};
const swipeRight = () => swipe(60, 300);
const swipeLeft = () => swipe(300, 60);

// channels are in the drawer, which stays open on a selection
const pickChannel = async (name) => {
    await swipeRight();
    await openChannel(page, name);
    await swipeLeft();
};

await page.goto(BASE_URL);
await page.getByRole('button', { name: TEXT_CHANNEL }).waitFor({ state: 'attached' });
await sleep(800);
await pickChannel(TEXT_CHANNEL);
await page.locator('main').getByText(`history line ${HISTORY - 1}`).first().waitFor();
await sleep(1500);
console.log('hook:', await page.evaluate(hookSrc));

const mark = async (name) => { await sleep(600); await page.evaluate((n) => window.__rr.mark(n), name); };

await mark('channels drawer x3');
for (let i = 0; i < 3; i++) { await swipeRight(); await swipeLeft(); }

await mark('members drawer x3');
for (let i = 0; i < 3; i++) { await swipeLeft(); await swipeRight(); }

// the first tap mounts a message's action bar, the next ones only move focus
const messages = page.locator('main [data-message-id]');
const tapMessages = async () => {
    for (let i = 0; i < 5; i++) {
        // left edge: the open bar covers the right of the message above
        await messages.nth(HISTORY - 1 - i).tap({ position: { x: 12, y: 10 } });
        await sleep(200);
    }
};
await mark('tap 5 messages');
await tapMessages();
await mark('tap the same 5 again');
await tapMessages();

await mark('joins voice with two others');
for (const p of [b, c]) {
    await openChannel(p, VOICE_CHANNEL);
    await p.getByRole('button', { name: 'Disconnect' }).waitFor();
}
await pickChannel(VOICE_CHANNEL);
await sleep(2500);

await mark('voice view 5s (speaking)');
await sleep(5000);

await mark('another mutes+unmutes x3');
for (let i = 0; i < 3; i++) {
    await b.getByTitle('Mute (M)', { exact: true }).click();
    await sleep(300);
    await b.getByTitle('Unmute (M)').click();
    await sleep(300);
}

await mark('channels drawer x3, in voice');
for (let i = 0; i < 3; i++) { await swipeRight(); await swipeLeft(); }

await mark('end');
await sleep(300);
await printReport(page);

await Promise.all([owner, ...members].map((s) => s.close().catch(() => {})));
process.exit(0);
