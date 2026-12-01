import type { TTempFile } from '@caesar/shared';
import { initTest, uploadFile } from '@server/__tests__/helpers';
import { describe, expect, test } from 'vite-plus/test';

describe('sounds router', () => {
  test('should throw when user lacks permissions (add)', async () => {
    const { caller } = await initTest(2);

    await expect(
      caller.sounds.add([{ fileId: 'test-file-id', name: 'test_sound' }])
    ).rejects.toThrow('Insufficient permissions');
  });

  test('should add a sound', async () => {
    const { caller, mockedToken } = await initTest();

    const file = new File(['sound content'], 'sound.mp3', {
      type: 'audio/mpeg'
    });
    const uploadResponse = await uploadFile(file, mockedToken);
    const uploadData = (await uploadResponse.json()) as TTempFile;

    await caller.sounds.add([{ fileId: uploadData.id, name: 'test_sound' }]);

    const sounds = await caller.sounds.getAll();

    expect(sounds.some((sound) => sound.name === 'test_sound')).toBe(true);
  });

  test('should reject a file that is not audio', async () => {
    const { caller, mockedToken } = await initTest();

    const file = new File(['not a sound'], 'image.png', { type: 'image/png' });
    const uploadResponse = await uploadFile(file, mockedToken);
    const uploadData = (await uploadResponse.json()) as TTempFile;

    await expect(
      caller.sounds.add([{ fileId: uploadData.id, name: 'test_sound' }])
    ).rejects.toThrow('Invalid file type. Sounds must be audio files.');
  });

  test('should rate limit excessive add sound attempts', async () => {
    const { caller } = await initTest();

    for (let i = 0; i < 10; i++) {
      await caller.sounds.add([]);
    }

    await expect(caller.sounds.add([])).rejects.toThrow(
      'Too many requests. Please try again shortly.'
    );
  });
});
