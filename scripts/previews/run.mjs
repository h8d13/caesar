// Records the readme previews: prepares a small demo server through the UI,
// then plays each scenario in scenarios/ and writes one GIF per scenario.
// Started by entry.sh inside the previews container; see record.sh.
import fs from 'node:fs/promises';
import path from 'node:path';
import {
    MEMBERS,
    NEWCOMER,
    OWNER,
    SECOND_VOICE_CHANNEL
} from './cast.mjs';
import {
    activePanel,
    avatarOf,
    createInvite,
    DEBUG,
    iconButton,
    makeAvatars,
    openSession,
    OUT_DIR,
    quickSignUp,
    sendMessage,
    signUpOwner,
    waitForServer
} from './lib.mjs';

const SCENARIOS = ['signup', 'settings', 'features', 'plot', 'roulette'];

const setAvatar = async (page, identity) => {
    await page.getByRole('button', { name: 'User settings' }).click();
    await page.getByRole('tab', { name: 'Profile' }).click();

    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        // force: an upload hint fades in over the avatar on hover
        activePanel(page)
            .locator('[data-slot=avatar]')
            .first()
            .click({ force: true })
    ]);

    await chooser.setFiles(avatarOf(identity));
    await page.getByText('Avatar updated successfully!').waitFor();
    await page.keyboard.press('Escape');
};

// Everything the scenarios assume is already there: an owner, two members
// with avatars, a second voice channel and a little chat history.
const setup = async () => {
    const owner = await openSession();
    const page = owner.page;

    await signUpOwner(page, OWNER.identity);

    await page.getByRole('button', { name: 'Server settings' }).click();
    await page
        .getByRole('textbox', { name: 'Enter server description' })
        .fill('Voice, video and text. Self-hosted, invite only.');
    await activePanel(page).getByRole('button', { name: 'Save Changes' }).click();
    await page.keyboard.press('Escape');

    const invite = await createInvite(page);

    await page.getByRole('button', { name: 'Create channel' }).nth(1).click();

    const dialog = page.getByRole('dialog');

    await dialog.getByText('Voice Channel', { exact: true }).click();
    await dialog.getByRole('textbox', { name: 'Channel name' }).fill(SECOND_VOICE_CHANNEL);
    await dialog.getByRole('button', { name: 'Create channel' }).click();
    await page.getByRole('button', { name: SECOND_VOICE_CHANNEL }).waitFor();

    await setAvatar(page, OWNER.identity);

    // 44 BC, a few days before the Ides of March
    const chat = [
        ['caesar', 'The Senate meets on the Ides, at the Theatre of Pompey.'],
        ['brutus', 'We will all be there, Caesar.'],
        ['cassius', 'Would not miss it.']
    ];

    const sessions = { [OWNER.identity]: owner };

    for (const { identity } of MEMBERS) {
        const session = await openSession();

        await quickSignUp(session.page, identity, invite);
        await setAvatar(session.page, identity);
        sessions[identity] = session;
    }

    for (const [identity, text] of chat) {
        await sendMessage(sessions[identity].page, text);
    }

    // The members are in: drop the invite they used, so the one created
    // on camera in the signup scenario is the only one listed.
    await page.getByRole('button', { name: 'Server settings' }).click();
    await page.getByRole('tab', { name: 'Invites' }).click();
    await iconButton(activePanel(page), 'ellipsis-vertical').first().click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Delete' })
        .click();
    await activePanel(page).getByText('No invites found').waitFor();

    await Promise.all(Object.values(sessions).map((session) => session.close()));
};

const requested = process.argv.slice(2);
const unknown = requested.filter((name) => !SCENARIOS.includes(name));

if (unknown.length > 0) {
    console.error(`Unknown scenario: ${unknown.join(', ')}. Have: ${SCENARIOS.join(', ')}`);
    process.exit(2);
}

const names = requested.length > 0 ? requested : SCENARIOS;

await waitForServer();
await makeAvatars([OWNER, ...MEMBERS, NEWCOMER]);

console.log('Preparing the demo server...');

await setup().catch((error) => {
    console.error(`Preparing the demo server FAILED: ${error.message}`);
    process.exit(1);
});
let failed = false;

for (const name of names) {
    console.log(`Recording ${name}...`);

    const { default: scenario } = await import(`./scenarios/${name}.mjs`);
    // every session a scenario opens, so a failure can be screenshotted
    // and nothing is left running
    const sessions = [];
    const open = async (options) => {
        const session = await openSession(options);

        sessions.push(session);

        return session;
    };

    try {
        await scenario({ name, open });
    } catch (error) {
        failed = true;
        console.error(`  FAILED: ${error.message}`);

        if (DEBUG) {
            const dir = path.join(OUT_DIR, 'debug');

            await fs.mkdir(dir, { recursive: true });
            await Promise.all(
                sessions.map(({ page }, i) =>
                    page
                        .screenshot({ path: path.join(dir, `${name}-${i}.png`) })
                        .catch(() => {})
                )
            );
            console.error(`  screenshots: .github/previews/debug/${name}-*.png`);
        }
    }

    await Promise.all(sessions.map((session) => session.close().catch(() => {})));
}

process.exit(failed ? 1 : 0);
