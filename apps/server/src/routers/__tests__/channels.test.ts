import { ChannelPermission, ChannelType, Permission } from '@caesar/shared';
import { messages } from '@caesar/shared/db/schema';
import { initTest, makeModerator } from '@server/__tests__/helpers';
import { tdb } from '@server/__tests__/setup';
import {
  getAffectedUserIdsForChannel,
  getChannelsReadStatesForUser
} from '@server/db/queries/channels';
import {
  generateFileToken,
  verifyFileToken
} from '@server/helpers/files-crypto';
import { desc, eq } from 'drizzle-orm';
import { describe, expect, test } from 'vite-plus/test';

describe('channels router', () => {
  test('should throw when user lacks permissions (add)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.add({
        type: ChannelType.TEXT,
        name: 'new-channel',
        categoryId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (get)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.get({
        channelId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (update)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.update({
        channelId: 1,
        name: 'updated-channel',
        topic: 'Updated topic',
        private: false
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (delete)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.delete({
        channelId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (reorder)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.reorder({
        categoryId: 1,
        channelIds: [2, 1]
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (updatePermissions)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.updatePermissions({
        channelId: 1,
        roleId: 1,
        permissions: [ChannelPermission.VIEW_CHANNEL]
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (getPermissions)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.getPermissions({
        channelId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (deletePermissions)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.deletePermissions({
        channelId: 1,
        roleId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should throw when user lacks permissions (rotateFileAccessToken)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.channels.rotateFileAccessToken({
        channelId: 1
      })
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should create a new text channel', async () => {
    const { caller } = await initTest();

    await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'test-channel',
      categoryId: 1
    });

    const channel = await caller.channels.get({
      channelId: 4
    });

    expect(channel).toBeDefined();
    expect(channel.name).toBe('test-channel');
    expect(channel.type).toBe(ChannelType.TEXT);
    expect(channel.categoryId).toBe(1);
  });

  // creating a voice channel spins up a VoiceRuntime, which needs the
  // mediasoup native worker
  test('should create a new voice channel', async () => {
    const { caller } = await initTest();

    await caller.channels.add({
      type: ChannelType.VOICE,
      name: 'voice-lounge',
      categoryId: 1
    });

    const channel = await caller.channels.get({
      channelId: 4
    });

    expect(channel).toBeDefined();
    expect(channel.name).toBe('voice-lounge');
    expect(channel.type).toBe(ChannelType.VOICE);
  });

  test('should get existing channel', async () => {
    const { caller } = await initTest();

    const channel = await caller.channels.get({
      channelId: 1
    });

    expect(channel).toBeDefined();
    expect(channel.id).toBe(1);
    expect(channel.name).toBeDefined();
  });

  test('should update channel name, topic, and private status', async () => {
    const { caller } = await initTest();

    await caller.channels.update({
      channelId: 1,
      name: 'updated-channel',
      topic: 'This is a test topic',
      private: true
    });

    const channel = await caller.channels.get({
      channelId: 1
    });

    expect(channel.name).toBe('updated-channel');
    expect(channel.topic).toBe('This is a test topic');
    expect(channel.private).toBe(true);
  });

  test('should update channel topic to null', async () => {
    const { caller } = await initTest();

    await caller.channels.update({
      channelId: 1,
      name: 'test-channel',
      topic: null,
      private: false
    });

    const channel = await caller.channels.get({
      channelId: 1
    });

    expect(channel.topic).toBeNull();
  });

  test('should delete existing channel', async () => {
    const { caller } = await initTest();

    const newChannelId = await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'temp-channel',
      categoryId: 1
    });

    await caller.channels.delete({
      channelId: newChannelId
    });

    await expect(
      caller.channels.get({
        channelId: newChannelId
      })
    ).rejects.toThrow('Channel not found');
  });

  test('should throw when deleting non-existing channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.delete({
        channelId: 999
      })
    ).rejects.toThrow('Channel not found');
  });

  test('should throw when getting non-existing channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.get({
        channelId: 999
      })
    ).rejects.toThrow('Channel not found');
  });

  test('should reorder channels in a category', async () => {
    const { caller } = await initTest();

    await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'channel-a',
      categoryId: 1
    });

    await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'channel-b',
      categoryId: 1
    });

    // 3 is the seeded DM channel: not reorderable, and not what the
    // assertions below look at
    await caller.channels.reorder({
      categoryId: 1,
      channelIds: [4, 5, 1, 2]
    });

    const [channel1, channel2, channel4, channel5] = await Promise.all([
      caller.channels.get({ channelId: 1 }),
      caller.channels.get({ channelId: 2 }),
      caller.channels.get({ channelId: 4 }),
      caller.channels.get({ channelId: 5 })
    ]);

    expect(channel4.position).toBe(1);
    expect(channel5.position).toBe(2);
    expect(channel1.position).toBe(3);
    expect(channel2.position).toBe(4);
  });

  test('should set channel permissions for a role', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [
        ChannelPermission.VIEW_CHANNEL,
        ChannelPermission.SEND_MESSAGES
      ]
    });

    const permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    expect(permissions).toBeDefined();
    expect(permissions.rolePermissions).toBeDefined();
    expect(permissions.rolePermissions.length).toBeGreaterThan(0);

    const rolePerms = permissions.rolePermissions.filter((p) => p.roleId === 2);

    expect(rolePerms.length).toBeGreaterThan(0);

    const viewChannelPerm = rolePerms.find(
      (p) => p.permission === ChannelPermission.VIEW_CHANNEL
    );
    const sendMessagesPerm = rolePerms.find(
      (p) => p.permission === ChannelPermission.SEND_MESSAGES
    );

    expect(viewChannelPerm?.allow).toBe(true);
    expect(sendMessagesPerm?.allow).toBe(true);
  });

  test('should set channel permissions for a user', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      userId: 1,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    const permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    expect(permissions.userPermissions).toBeDefined();
    expect(permissions.userPermissions.length).toBeGreaterThan(0);

    const userPerms = permissions.userPermissions.filter((p) => p.userId === 1);

    expect(userPerms.length).toBeGreaterThan(0);

    const viewChannelPerm = userPerms.find(
      (p) => p.permission === ChannelPermission.VIEW_CHANNEL
    );

    expect(viewChannelPerm?.allow).toBe(true);
  });

  test('should create empty permission set with isCreate flag', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      isCreate: true,
      permissions: [ChannelPermission.VIEW_CHANNEL] // should be ignored
    });

    const permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const rolePerms = permissions.rolePermissions.filter((p) => p.roleId === 2);
    const allowedPerms = rolePerms.filter((p) => p.allow);

    expect(allowedPerms.length).toBe(0);
  });

  test('should delete channel permissions for a role', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    let permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const rolePermsBeforeDelete = permissions.rolePermissions.filter(
      (p) => p.roleId === 2
    );

    expect(rolePermsBeforeDelete.length).toBeGreaterThan(0);

    await caller.channels.deletePermissions({
      channelId: 1,
      roleId: 2
    });

    permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const rolePermsAfterDelete = permissions.rolePermissions.filter(
      (p) => p.roleId === 2
    );

    expect(rolePermsAfterDelete.length).toBe(0);
  });

  test('should delete channel permissions for a user', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      userId: 1,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    let permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const userPermsBeforeDelete = permissions.userPermissions.filter(
      (p) => p.userId === 1
    );

    expect(userPermsBeforeDelete.length).toBeGreaterThan(0);

    await caller.channels.deletePermissions({
      channelId: 1,
      userId: 1
    });

    permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const userPermsAfterDelete = permissions.userPermissions.filter(
      (p) => p.userId === 1
    );

    expect(userPermsAfterDelete.length).toBe(0);
  });

  test('should mark channel as read', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    const beforeMsgSendReadStates = await getChannelsReadStatesForUser(2);

    // before sending any messages, there should be no read state
    expect(beforeMsgSendReadStates[2]).toBeUndefined();

    await caller1.messages.send({
      channelId: 2,
      content: 'Test message for read state',
      files: []
    });

    const beforeReadStates = await getChannelsReadStatesForUser(2);

    // message has been sent, there should be 1 unread message
    expect(beforeReadStates[2]).toBeDefined();
    expect(beforeReadStates[2]).toBe(1);

    await caller2.channels.markAsRead({
      channelId: 2
    });

    const afterReadStates = await getChannelsReadStatesForUser(2);

    // after marking as read, there should be 0 unread messages
    expect(afterReadStates[2]).toBeDefined();
    expect(afterReadStates[2]).toBe(0);
  });

  // channel_read_states.last_read_message_id is ON DELETE SET NULL, so
  // deleting whatever message the pointer names (a manual delete, or the
  // expired-message cron) wipes it. Without a fallback the channel then
  // reads as fully unread, which only surfaces on the next reconnect
  // because the live badge is driven by events.
  test('keeps a channel read after its last-read message is deleted', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    for (const content of ['One', 'Two', 'Three']) {
      await caller1.messages.send({ channelId: 2, content, files: [] });
    }

    await caller2.channels.markAsRead({ channelId: 2 });

    expect((await getChannelsReadStatesForUser(2))[2]).toBe(0);

    const newest = await tdb
      .select()
      .from(messages)
      .where(eq(messages.channelId, 2))
      .orderBy(desc(messages.id))
      .limit(1)
      .get();

    await caller1.messages.delete({ messageId: newest!.id });

    const afterDelete = await getChannelsReadStatesForUser(2);

    expect(afterDelete[2]).toBe(0);
  });

  test('counts only messages newer than a lost read pointer', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    for (const content of ['One', 'Two']) {
      await caller1.messages.send({ channelId: 2, content, files: [] });
    }

    await caller2.channels.markAsRead({ channelId: 2 });

    const newest = await tdb
      .select()
      .from(messages)
      .where(eq(messages.channelId, 2))
      .orderBy(desc(messages.id))
      .limit(1)
      .get();

    await caller1.messages.delete({ messageId: newest!.id });

    // arrives after the pointer was lost, so it is genuinely unread
    await caller1.messages.send({
      channelId: 2,
      content: 'Three',
      files: []
    });

    expect((await getChannelsReadStatesForUser(2))[2]).toBe(1);
  });

  test('should mark channel as read with no messages', async () => {
    const { caller } = await initTest();

    // channel 2 has no messages, so marking as read should do nothing
    await caller.channels.markAsRead({
      channelId: 2
    });

    const readStates = await getChannelsReadStatesForUser(1);

    // should not create a read state for empty channel
    expect(readStates[2]).toBeUndefined();
  });

  test('should update existing read state when marking as read again', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    // user 1 sends first message
    await caller1.messages.send({
      channelId: 2,
      content: 'First message',
      files: []
    });

    // user 2 marks as read
    await caller2.channels.markAsRead({
      channelId: 2
    });

    const firstReadStates = await getChannelsReadStatesForUser(2);

    expect(firstReadStates[2]).toBe(0);

    // user 1 sends another message
    await caller1.messages.send({
      channelId: 2,
      content: 'Second message',
      files: []
    });

    const beforeSecondMark = await getChannelsReadStatesForUser(2);

    expect(beforeSecondMark[2]).toBe(1);

    // user 2 marks as read again
    await caller2.channels.markAsRead({
      channelId: 2
    });

    const afterSecondMark = await getChannelsReadStatesForUser(2);

    expect(afterSecondMark[2]).toBe(0);
  });

  test('should track unread count correctly with multiple messages', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    // user 1 sends 3 messages
    await caller1.messages.send({
      channelId: 2,
      content: 'Message 1',
      files: []
    });

    await caller1.messages.send({
      channelId: 2,
      content: 'Message 2',
      files: []
    });

    await caller1.messages.send({
      channelId: 2,
      content: 'Message 3',
      files: []
    });

    const readStates = await getChannelsReadStatesForUser(2);

    // user 2 should have 3 unread messages
    expect(readStates[2]).toBe(3);

    // user 2 marks as read
    await caller2.channels.markAsRead({
      channelId: 2
    });

    const afterMark = await getChannelsReadStatesForUser(2);

    expect(afterMark[2]).toBe(0);
  });

  test('should not count own messages as unread', async () => {
    const { caller } = await initTest();

    // user sends messages to channel
    await caller.messages.send({
      channelId: 2,
      content: 'My message 1',
      files: []
    });

    await caller.messages.send({
      channelId: 2,
      content: 'My message 2',
      files: []
    });

    const readStates = await getChannelsReadStatesForUser(1);

    // should have 0 unread messages since user sent them themselves
    expect(readStates[2]).toBe(0);
  });

  test('should not include DM channels between other users in read states', async () => {
    // the seed creates a DM channel (id 3) between User A (3) and User B (4)
    // with a message from User A. User 1 and User 2 should NOT see this in their read states.

    const readStatesUser1 = await getChannelsReadStatesForUser(1);
    const readStatesUser2 = await getChannelsReadStatesForUser(2);

    // channel 3 is the DM between User A and User B - should not appear for User 1 or User 2
    expect(readStatesUser1[3]).toBeUndefined();
    expect(readStatesUser2[3]).toBeUndefined();
  });

  test('should include DM channels the user participates in for read states', async () => {
    // User B (4) is a participant in the DM channel (3) with User A (3)
    // User A sent a message, so User B should see 1 unread
    const readStatesUserB = await getChannelsReadStatesForUser(4);

    expect(readStatesUserB[3]).toBe(1);
  });

  test('should not count own messages as unread in DM channels', async () => {
    // User A (3) sent the message in the DM channel (3), so they should see 0 unread
    const readStatesUserA = await getChannelsReadStatesForUser(3);

    expect(readStatesUserA[3]).toBe(0);
  });

  test('should still include regular channels in read states when DM channels exist', async () => {
    // the seed has a message in channel 1 (General) from User 1 (Test Owner)
    // User 2 should see 1 unread in channel 1
    const readStatesUser2 = await getChannelsReadStatesForUser(2);

    expect(readStatesUser2[1]).toBe(1);
  });

  test('should track unread counts correctly across multiple channels', async () => {
    const { caller: caller1 } = await initTest(1);
    const { caller: caller2 } = await initTest(2);

    // user 1 sends messages in channel 1 and channel 2
    await caller1.messages.send({
      channelId: 1,
      content: 'Message in channel 1',
      files: []
    });

    await caller1.messages.send({
      channelId: 2,
      content: 'Message in channel 2',
      files: []
    });

    const readStatesUser2 = await getChannelsReadStatesForUser(2);

    expect(readStatesUser2[1]).toBe(2); // 1 message from mocks + 1 new message
    expect(readStatesUser2[2]).toBe(1);

    // user 2 marks channel 1 as read
    await caller2.channels.markAsRead({ channelId: 1 });

    const afterMarkUser2 = await getChannelsReadStatesForUser(2);

    expect(afterMarkUser2[1]).toBe(0);
    expect(afterMarkUser2[2]).toBe(1);
  });

  test('should validate channel name length (too short)', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.add({
        type: ChannelType.TEXT,
        name: '',
        categoryId: 1
      })
    ).rejects.toThrow();
  });

  test('should validate channel name length (too long)', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.add({
        type: ChannelType.TEXT,
        name: 'this-is-a-very-long-channel-name-that-exceeds-the-limit',
        categoryId: 1
      })
    ).rejects.toThrow();
  });

  test('should validate topic length (too long)', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.update({
        channelId: 1,
        name: 'test-channel',
        topic: 'a'.repeat(200),
        private: false
      })
    ).rejects.toThrow();
  });

  test('should create channel with incrementing position', async () => {
    const { caller } = await initTest();

    const firstChannelId = await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'first-channel',
      categoryId: 1
    });

    const firstChannel = await caller.channels.get({
      channelId: firstChannelId
    });

    const secondChannelId = await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'second-channel',
      categoryId: 1
    });

    const secondChannel = await caller.channels.get({
      channelId: secondChannelId
    });

    expect(secondChannel.position).toBeGreaterThan(firstChannel.position);
  });

  test('should allow multiple permission types on same channel', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    await caller.channels.updatePermissions({
      channelId: 1,
      userId: 1,
      permissions: [ChannelPermission.SEND_MESSAGES]
    });

    const permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    expect(permissions.rolePermissions.length).toBeGreaterThan(0);
    expect(permissions.userPermissions.length).toBeGreaterThan(0);
  });

  test('should update existing permissions when called again', async () => {
    const { caller } = await initTest();

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    await caller.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [
        ChannelPermission.VIEW_CHANNEL,
        ChannelPermission.SEND_MESSAGES
      ]
    });

    const permissions = await caller.channels.getPermissions({
      channelId: 1
    });

    const rolePerms = permissions.rolePermissions.filter((p) => p.roleId === 2);

    const sendMessagesPerm = rolePerms.find(
      (p) => p.permission === ChannelPermission.SEND_MESSAGES
    );

    expect(sendMessagesPerm?.allow).toBe(true);
  });

  test('should create channels in different categories', async () => {
    const { caller } = await initTest();

    await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'cat-1-channel',
      categoryId: 1
    });

    await caller.channels.add({
      type: ChannelType.TEXT,
      name: 'cat-2-channel',
      categoryId: 2
    });

    const channel1 = await caller.channels.get({ channelId: 4 });
    const channel2 = await caller.channels.get({ channelId: 5 });

    expect(channel1.categoryId).toBe(1);
    expect(channel2.categoryId).toBe(2);
  });

  test('should rotate file access token for a channel', async () => {
    const { caller } = await initTest();

    const channelBefore = await caller.channels.get({ channelId: 1 });
    const originalToken = channelBefore.fileAccessToken;

    expect(originalToken).toBeDefined();
    expect(channelBefore.fileAccessTokenUpdatedAt).toBeDefined();

    await caller.channels.rotateFileAccessToken({
      channelId: 1
    });

    const channelAfter = await caller.channels.get({ channelId: 1 });
    const newToken = channelAfter.fileAccessToken;

    expect(newToken).toBeDefined();
    expect(newToken).not.toBe(originalToken);
    expect(channelAfter.fileAccessTokenUpdatedAt).toBeGreaterThan(
      channelBefore.fileAccessTokenUpdatedAt!
    );
  });

  test('should throw when rotating token for non-existing channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.rotateFileAccessToken({
        channelId: 999
      })
    ).rejects.toThrow('Channel not found');
  });

  test('should generate unique tokens on multiple rotations', async () => {
    const { caller } = await initTest();

    const channel = await caller.channels.get({ channelId: 1 });
    const originalToken = channel.fileAccessToken;

    await caller.channels.rotateFileAccessToken({
      channelId: 1
    });

    const afterFirstRotation = await caller.channels.get({ channelId: 1 });
    const firstNewToken = afterFirstRotation.fileAccessToken;

    await caller.channels.rotateFileAccessToken({
      channelId: 1
    });

    const afterSecondRotation = await caller.channels.get({ channelId: 1 });
    const secondNewToken = afterSecondRotation.fileAccessToken;

    expect(originalToken).not.toBe(firstNewToken);
    expect(firstNewToken).not.toBe(secondNewToken);
    expect(originalToken).not.toBe(secondNewToken);
  });

  test('should invalidate old file tokens after rotation', async () => {
    const { caller } = await initTest();

    await caller.channels.update({
      channelId: 1,
      private: true
    });

    const channelBefore = await caller.channels.get({ channelId: 1 });
    const oldToken = channelBefore.fileAccessToken!;

    const oldFileToken = generateFileToken(123, oldToken);

    await caller.channels.rotateFileAccessToken({
      channelId: 1
    });

    const channelAfter = await caller.channels.get({ channelId: 1 });
    const newToken = channelAfter.fileAccessToken!;

    const newFileToken = generateFileToken(123, newToken);

    expect(oldFileToken).not.toBe(newFileToken);

    const isOldTokenValid = verifyFileToken(123, newToken, oldFileToken);
    const isNewTokenValid = verifyFileToken(123, newToken, newFileToken);

    expect(isOldTokenValid).toBe(false);
    expect(isNewTokenValid).toBe(true);
  });

  test('should allow rotating token for both public and private channels', async () => {
    const { caller } = await initTest();

    const publicChannelBefore = await caller.channels.get({ channelId: 1 });
    const publicTokenBefore = publicChannelBefore.fileAccessToken;

    await caller.channels.rotateFileAccessToken({
      channelId: 1
    });

    const publicChannelAfter = await caller.channels.get({ channelId: 1 });
    const publicTokenAfter = publicChannelAfter.fileAccessToken;

    expect(publicTokenAfter).not.toBe(publicTokenBefore);

    await caller.channels.update({
      channelId: 2,
      private: true
    });

    const privateChannelBefore = await caller.channels.get({ channelId: 2 });
    const privateTokenBefore = privateChannelBefore.fileAccessToken;

    await caller.channels.rotateFileAccessToken({
      channelId: 2
    });

    const privateChannelAfter = await caller.channels.get({ channelId: 2 });
    const privateTokenAfter = privateChannelAfter.fileAccessToken;

    expect(privateTokenAfter).not.toBe(privateTokenBefore);
  });

  test('should throw when deleting a DM channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.delete({
        channelId: 3
      })
    ).rejects.toThrow('Cannot delete DM channels');
  });

  test('should throw when updating a DM channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.update({
        channelId: 3,
        name: 'new-name',
        topic: 'new-topic',
        private: false
      })
    ).rejects.toThrow('Cannot update DM channels');
  });

  test('should throw when rotating file token for a DM channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.rotateFileAccessToken({
        channelId: 3
      })
    ).rejects.toThrow('Only text channels have a file access token to rotate');
  });

  test('a voice channel has no file access token and holds no messages', async () => {
    const { caller } = await initTest();

    const channelId = await caller.channels.add({
      type: ChannelType.VOICE,
      name: 'voice-no-files',
      categoryId: 1
    });

    const channel = await caller.channels.get({ channelId });

    expect(channel.fileAccessToken).toBeNull();
    expect(channel.fileAccessTokenUpdatedAt).toBeNull();

    await expect(
      caller.channels.rotateFileAccessToken({ channelId })
    ).rejects.toThrow('Only text channels have a file access token to rotate');

    await expect(
      caller.messages.send({ channelId, content: 'hello', files: [] })
    ).rejects.toThrow('This channel does not hold messages.');
  });

  test('should refuse to create a DM channel through channels.add', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.add({
        // @ts-expect-error DM is not a server channel type
        type: ChannelType.DM,
        name: 'not-a-dm',
        categoryId: 1
      })
    ).rejects.toThrow();
  });

  test('should mark DM channel as read', async () => {
    // seed: DM channel 3 between User A (3) and User B (4), with 1 message from User A
    const { caller: callerB } = await initTest(4);

    const beforeRead = await getChannelsReadStatesForUser(4);

    expect(beforeRead[3]).toBe(1);

    await callerB.channels.markAsRead({ channelId: 3 });

    const afterRead = await getChannelsReadStatesForUser(4);

    expect(afterRead[3]).toBe(0);
  });

  test('should track unread count correctly with multiple DM messages', async () => {
    // seed already has 1 message from User A in DM channel 3
    const { caller: callerA } = await initTest(3);

    await callerA.messages.send({
      channelId: 3,
      content: 'DM message 2',
      files: []
    });

    await callerA.messages.send({
      channelId: 3,
      content: 'DM message 3',
      files: []
    });

    const readStatesB = await getChannelsReadStatesForUser(4);

    // 1 from seed + 2 new = 3 unread for User B
    expect(readStatesB[3]).toBe(3);
  });

  test('should update existing DM read state when marking as read again', async () => {
    const { caller: callerA } = await initTest(3);
    const { caller: callerB } = await initTest(4);

    // User B marks as read (clears the seed message)
    await callerB.channels.markAsRead({ channelId: 3 });

    const afterFirstMark = await getChannelsReadStatesForUser(4);

    expect(afterFirstMark[3]).toBe(0);

    // User A sends another message
    await callerA.messages.send({
      channelId: 3,
      content: 'New DM after mark',
      files: []
    });

    const beforeSecondMark = await getChannelsReadStatesForUser(4);

    expect(beforeSecondMark[3]).toBe(1);

    // User B marks as read again
    await callerB.channels.markAsRead({ channelId: 3 });

    const afterSecondMark = await getChannelsReadStatesForUser(4);

    expect(afterSecondMark[3]).toBe(0);
  });

  test('should not count own messages as unread in DM (interactive)', async () => {
    const { caller: callerA } = await initTest(3);

    // User A sends more messages in the DM
    await callerA.messages.send({
      channelId: 3,
      content: 'Another message from A',
      files: []
    });

    const readStatesA = await getChannelsReadStatesForUser(3);

    // User A sent all messages, so they should have 0 unread
    expect(readStatesA[3]).toBe(0);
  });

  test('should throw when non-participant tries to mark DM channel as read', async () => {
    // User 1 is not a participant in DM channel 3 (between User A and User B)
    const { caller } = await initTest(1);

    await expect(caller.channels.markAsRead({ channelId: 3 })).rejects.toThrow(
      'You are not a participant in this DM channel'
    );
  });

  test('should throw when updating permissions for a DM channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.updatePermissions({
        channelId: 3,
        roleId: 1,
        permissions: [ChannelPermission.VIEW_CHANNEL]
      })
    ).rejects.toThrow('Cannot update DM channel permissions');
  });

  test('should throw when deleting permissions for a DM channel', async () => {
    const { caller } = await initTest();

    await expect(
      caller.channels.deletePermissions({
        channelId: 3,
        roleId: 1
      })
    ).rejects.toThrow('Cannot delete DM channel permissions');
  });

  test('should leave a role member with a user deny out of the private channel audience', async () => {
    const { caller: owner } = await initTest();

    await owner.channels.update({
      channelId: 1,
      name: 'secret',
      private: true
    });
    // role 2 (Member) may view; user 2 is explicitly configured with nothing
    await owner.channels.updatePermissions({
      channelId: 1,
      roleId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });
    await owner.channels.updatePermissions({
      channelId: 1,
      userId: 2,
      isCreate: true,
      permissions: []
    });

    const { caller: member } = await initTest(2);

    // the access check already refused them ...
    await expect(
      member.messages.get({ channelId: 1, cursor: null })
    ).rejects.toThrow();

    // ... and the event audience (new messages, typing, push) must agree
    const audience = await getAffectedUserIdsForChannel(1, {
      permission: ChannelPermission.VIEW_CHANNEL
    });

    expect(audience).not.toContain(2);
    expect(audience).toContain(1); // owner
    expect(audience).toContain(3); // other role members are unaffected
  });

  test('should refuse to reorder a DM channel into a category', async () => {
    const { caller } = await initTest();

    // channel 3: seeded DM. Moved into a category, deleting that category
    // would delete the conversation.
    await expect(
      caller.channels.reorder({ categoryId: 1, channelIds: [3] })
    ).rejects.toThrow('Direct message channels cannot be reordered');
  });

  test('managing the permissions of a private channel requires seeing it', async () => {
    const { caller: owner } = await initTest(1);
    const channelId = await owner.channels.add({
      type: ChannelType.TEXT,
      name: 'perm-hidden',
      categoryId: 1
    });

    await owner.channels.update({
      channelId,
      name: 'perm-hidden',
      private: true
    });

    const { caller: mod } = await makeModerator(owner, [
      Permission.MANAGE_CHANNEL_PERMISSIONS
    ]);

    await expect(mod.channels.getPermissions({ channelId })).rejects.toThrow(
      'Insufficient channel permissions'
    );
    // the global permission alone used to let its holder grant themselves in
    await expect(
      mod.channels.updatePermissions({
        channelId,
        userId: 2,
        permissions: [ChannelPermission.VIEW_CHANNEL]
      })
    ).rejects.toThrow('Insufficient channel permissions');
    await expect(
      mod.channels.deletePermissions({ channelId, roleId: 2 })
    ).rejects.toThrow('Insufficient channel permissions');

    await owner.channels.updatePermissions({
      channelId,
      userId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    await expect(
      mod.channels.getPermissions({ channelId })
    ).resolves.toBeDefined();
  });

  test('managing a private channel requires seeing it', async () => {
    const { caller: owner } = await initTest(1);
    const channelId = await owner.channels.add({
      type: ChannelType.TEXT,
      name: 'mgmt-hidden',
      categoryId: 1
    });

    await owner.channels.update({
      channelId,
      name: 'mgmt-hidden',
      private: true
    });

    const { caller: mod } = await makeModerator(owner, [
      Permission.MANAGE_CHANNELS
    ]);

    // the row carries the channel's fileAccessToken
    await expect(mod.channels.get({ channelId })).rejects.toThrow(
      'Insufficient channel permissions'
    );
    await expect(
      mod.channels.update({ channelId, name: 'mgmt-open', private: false })
    ).rejects.toThrow('Insufficient channel permissions');
    await expect(
      mod.channels.rotateFileAccessToken({ channelId })
    ).rejects.toThrow('Insufficient channel permissions');
    await expect(mod.channels.delete({ channelId })).rejects.toThrow(
      'Insufficient channel permissions'
    );

    await owner.channels.updatePermissions({
      channelId,
      userId: 2,
      permissions: [ChannelPermission.VIEW_CHANNEL]
    });

    await expect(mod.channels.get({ channelId })).resolves.toBeDefined();
    await mod.channels.delete({ channelId });
  });
});
