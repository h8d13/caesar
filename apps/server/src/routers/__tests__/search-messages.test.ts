import { messages } from '@caesar/shared/db/schema';
import { initTest } from '@server/__tests__/helpers';
import { tdb } from '@server/__tests__/setup';
import { describe, expect, test } from 'vite-plus/test';

type TRow = { channelId: number; content: string; createdAt: number };

const insertMessages = async (rows: TRow[]) => {
  for (let i = 0; i < rows.length; i += 500) {
    await tdb.insert(messages).values(
      rows.slice(i, i + 500).map((row) => ({
        ...row,
        userId: 1,
        metadata: null
      }))
    );
  }
};

const makePrivate = async (channelId: number) => {
  const { caller: owner } = await initTest(1);

  await owner.channels.update({
    channelId,
    name: 'Private',
    topic: null,
    private: true
  });
};

describe('messages.search', () => {
  test('returns the newest matches first, across channels', async () => {
    const { caller } = await initTest(1);
    const now = Date.now();

    await insertMessages([
      { channelId: 1, content: '<p>alpha one</p>', createdAt: now - 3000 },
      { channelId: 2, content: '<p>alpha two</p>', createdAt: now - 2000 },
      { channelId: 1, content: '<p>beta</p>', createdAt: now - 1000 },
      { channelId: 1, content: '<p>ALPHA three</p>', createdAt: now }
    ]);

    const results = await caller.messages.search({ query: 'alpha' });

    expect(results.map((row) => row.content)).toEqual([
      '<p>ALPHA three</p>',
      '<p>alpha two</p>',
      '<p>alpha one</p>'
    ]);
  });

  test('leaves out a channel the user cannot view', async () => {
    const now = Date.now();

    await insertMessages([
      { channelId: 1, content: '<p>alpha public</p>', createdAt: now - 1000 },
      { channelId: 2, content: '<p>alpha private</p>', createdAt: now }
    ]);
    await makePrivate(2);

    const { caller: member } = await initTest(2);
    const results = await member.messages.search({ query: 'alpha' });

    expect(results.map((row) => row.content)).toEqual(['<p>alpha public</p>']);
  });

  // More messages than the search tries first (RECENT_MESSAGES): a term in
  // common use is answered from the newest ones, a rare one from all.
  describe('on a server with many messages', () => {
    const TOTAL = 12_000;
    const now = Date.now();
    const history: TRow[] = Array.from({ length: TOTAL }, (_, n) => ({
      channelId: n % 2 === 0 ? 1 : 2,
      content: n === 5 ? '<p>one zebra</p>' : `<p>common ${n}</p>`,
      createdAt: now - (TOTAL - n) * 1000
    }));
    const newest = (rows: TRow[], count: number) =>
      rows
        .filter((row) => row.content.includes('common'))
        .slice(-count)
        .reverse()
        .map((row) => row.content);

    test('a common term returns the newest matches', async () => {
      const { caller } = await initTest(1);

      await insertMessages(history);

      const results = await caller.messages.search({
        query: 'common',
        limit: 25
      });

      expect(results.map((row) => row.content)).toEqual(newest(history, 25));
    });

    test('a rare term is still found among the old messages', async () => {
      const { caller } = await initTest(1);

      await insertMessages(history);

      const results = await caller.messages.search({ query: 'zebra' });

      expect(results.map((row) => row.content)).toEqual(['<p>one zebra</p>']);
    });

    test('the newest messages of a channel the user cannot view are left out', async () => {
      await insertMessages(history);
      await makePrivate(2);

      const { caller: member } = await initTest(2);
      const results = await member.messages.search({
        query: 'common',
        limit: 25
      });

      expect(results.every((row) => row.channelId === 1)).toBe(true);
      expect(results.map((row) => row.content)).toEqual(
        newest(
          history.filter((row) => row.channelId === 1),
          25
        )
      );
    });
  });
});
