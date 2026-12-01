import { ChannelPermission, ServerEvents } from '@caesar/shared';
import { userRoles } from '@caesar/shared/db/schema';
import { createMockContext } from '@server/__tests__/context';
import { getMockedToken, initTest } from '@server/__tests__/helpers';
import { tdb } from '@server/__tests__/setup';
import { appRouter } from '@server/routers';
import { pubsub } from '@server/utils/pubsub';
import type { Observable } from '@trpc/server/observable';
import { eq } from 'drizzle-orm';
import { describe, expect, test, vi } from 'vite-plus/test';

// Who learns that someone is in a voice channel. No mediasoup needed: the
// events are published straight to the listeners, as the voice routes do.
describe('voice presence events', () => {
  const channelId = 2;
  // not a listener in any test below: the user an event is about always
  // receives it, which would hide what the channel's ACL decides
  const subjectId = 4;
  const state = {
    micMuted: false,
    soundMuted: false,
    webcamEnabled: false,
    sharingScreen: false
  };

  const listen = async (userId: number) => {
    const ctx = await createMockContext({
      customToken: await getMockedToken(userId)
    });
    const received: unknown[] = [];

    ctx.authenticated = true;

    const events = await appRouter.createCaller(ctx).voice.onJoin();
    const sub = (events as unknown as Observable<unknown, unknown>).subscribe({
      next: (data) => received.push(data)
    });

    return { received, unsubscribe: () => sub.unsubscribe() };
  };

  const publishJoin = (inChannelId: number, userId = subjectId) =>
    pubsub.publish(ServerEvents.USER_JOIN_VOICE, {
      channelId: inChannelId,
      userId,
      state
    });

  // a denied listener runs the same checks as an allowed one: give it the
  // same turns before concluding it received nothing
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  const makePrivate = async (owner: Awaited<ReturnType<typeof initTest>>) =>
    owner.caller.channels.update({
      channelId,
      name: 'Voice',
      topic: null,
      private: true
    });

  test('a public channel is seen by everyone', async () => {
    const listeners = await Promise.all([listen(1), listen(2), listen(3)]);

    try {
      publishJoin(channelId);

      await vi.waitFor(() => {
        for (const listener of listeners) {
          expect(listener.received).toHaveLength(1);
        }
      });
    } finally {
      listeners.forEach((listener) => listener.unsubscribe());
    }
  });

  test('a private channel is seen by its viewers and the owner only', async () => {
    const owner = await initTest(1);

    await makePrivate(owner);
    await owner.caller.channels.updatePermissions({
      channelId,
      userId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    const ownerListener = await listen(1);
    const viewer = await listen(2);
    const outsider = await listen(3);

    try {
      publishJoin(channelId);

      await vi.waitFor(() => {
        expect(ownerListener.received).toHaveLength(1);
        expect(viewer.received).toHaveLength(1);
      });
      await settle();
      expect(outsider.received).toHaveLength(0);

      // access is read per event: a revoked viewer stops seeing them
      await owner.caller.channels.updatePermissions({
        channelId,
        userId: 2,
        permissions: []
      });
      publishJoin(channelId);

      await vi.waitFor(() => expect(ownerListener.received).toHaveLength(2));
      await settle();
      expect(viewer.received).toHaveLength(1);
      expect(outsider.received).toHaveLength(0);
    } finally {
      ownerListener.unsubscribe();
      viewer.unsubscribe();
      outsider.unsubscribe();
    }
  });

  test('a role grant shows the channel, a user deny on top hides it', async () => {
    const owner = await initTest(1);
    // users 2 and 3 share the seeded member role
    const memberRole = await tdb
      .select({ roleId: userRoles.roleId })
      .from(userRoles)
      .where(eq(userRoles.userId, 2))
      .get();

    await makePrivate(owner);
    await owner.caller.channels.updatePermissions({
      channelId,
      roleId: memberRole!.roleId,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });
    // the override row exists and allows nothing: it beats the role
    await owner.caller.channels.updatePermissions({
      channelId,
      userId: 3,
      permissions: []
    });

    const byRole = await listen(2);
    const denied = await listen(3);

    try {
      publishJoin(channelId);

      await vi.waitFor(() => expect(byRole.received).toHaveLength(1));
      await settle();
      expect(denied.received).toHaveLength(0);
    } finally {
      byRole.unsubscribe();
      denied.unsubscribe();
    }
  });

  test('the user an event is about receives it without access', async () => {
    const owner = await initTest(1);

    await makePrivate(owner);

    const subject = await listen(3);

    try {
      publishJoin(channelId, 3);

      await vi.waitFor(() => expect(subject.received).toHaveLength(1));
    } finally {
      subject.unsubscribe();
    }
  });

  test('a DM call is seen by its two participants only, not the owner', async () => {
    const { caller: two } = await initTest(2);
    const { channelId: dmChannelId } = await two.dms.open({ userId: 3 });

    const ownerListener = await listen(1);
    const participant = await listen(2);
    const peer = await listen(3);

    try {
      publishJoin(dmChannelId);

      await vi.waitFor(() => {
        expect(participant.received).toHaveLength(1);
        expect(peer.received).toHaveLength(1);
      });
      await settle();
      expect(ownerListener.received).toHaveLength(0);
    } finally {
      ownerListener.unsubscribe();
      participant.unsubscribe();
      peer.unsubscribe();
    }
  });
});
