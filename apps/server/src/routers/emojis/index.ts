import { ServerEvents } from '@caesar/shared';
import { eventRoute, t } from '@server/utils/trpc';
import { addEmojiRoute } from './add-emoji';
import { deleteEmojiRoute } from './delete-emoji';
import { getEmojisRoute } from './get-emojis';
import { updateEmojiRoute } from './update-emoji';

export const emojisRouter = t.router({
  add: addEmojiRoute,
  update: updateEmojiRoute,
  delete: deleteEmojiRoute,
  getAll: getEmojisRoute,
  onCreate: eventRoute(ServerEvents.EMOJI_CREATE),
  onDelete: eventRoute(ServerEvents.EMOJI_DELETE),
  onUpdate: eventRoute(ServerEvents.EMOJI_UPDATE)
});
