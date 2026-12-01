import { ServerEvents } from '@caesar/shared';
import { t, userEventRoute } from '@server/utils/trpc';
import { deleteMessageRoute } from './delete-message';
import { editMessageRoute } from './edit-message';
import { getMessageRoute } from './get-message';
import { getMessagesRoute } from './get-messages';
import { getPinnedRoute } from './get-pinned';
import { searchMessagesRoute } from './search-messages';
import { sendMessageRoute } from './send-message';
import { signalTypingRoute } from './signal-typing';
import { toggleMessagePinRoute } from './toggle-message-pin';
import { toggleMessageReactionRoute } from './toggle-message-reaction';
import { toggleMessageScVoteRoute } from './toggle-message-sc-vote';

export const messagesRouter = t.router({
  search: searchMessagesRoute,
  send: sendMessageRoute,
  edit: editMessageRoute,
  delete: deleteMessageRoute,
  get: getMessagesRoute,
  getPinned: getPinnedRoute,
  getOne: getMessageRoute,
  toggleReaction: toggleMessageReactionRoute,
  toggleScVote: toggleMessageScVoteRoute,
  togglePin: toggleMessagePinRoute,
  signalTyping: signalTypingRoute,
  onNew: userEventRoute(ServerEvents.NEW_MESSAGE),
  onUpdate: userEventRoute(ServerEvents.MESSAGE_UPDATE),
  onDelete: userEventRoute(ServerEvents.MESSAGE_DELETE),
  onTyping: userEventRoute(ServerEvents.MESSAGE_TYPING)
});
