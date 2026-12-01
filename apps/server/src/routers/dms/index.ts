import { ServerEvents } from '@caesar/shared';
import { protectedProcedure, t, userEventRoute } from '@server/utils/trpc';
import { observable } from '@trpc/server/observable';
import { acceptCallRoute } from './accept-call';
import { callRoute, isRingingFresh, pendingCalls } from './call';
import { getDirectMessagesRoute } from './get-direct-messages';
import { getE2eeContextRoute } from './get-e2ee-context';
import { getEphemeralRoute } from './get-ephemeral';
import { hangupCallRoute } from './hangup-call';
import { openDirectMessageRoute } from './open-direct-message';
import { setEphemeralRoute } from './set-ephemeral';
import { wipeConversationRoute } from './wipe-conversation';

const onCallRingRoute = protectedProcedure.subscription(async ({ ctx }) => {
  return observable<{ channelId: number; callerId: number }>((observer) => {
    const upstream = ctx.pubsub
      .subscribeFor(ctx.userId, ServerEvents.DM_CALL_RING)
      .subscribe(observer);

    // Replay a ring that fired while this client had no WS connection
    // (woken by the call push): the original DM_CALL_RING landed nowhere,
    // but pendingCalls still knows the call is ringing. Scoped to this
    // observer so already-connected devices don't get a duplicate.
    for (const [channelId, call] of pendingCalls) {
      if (call.peerId !== ctx.userId || !isRingingFresh(call)) continue;

      observer.next({ channelId, callerId: call.callerId });
    }

    return upstream;
  });
});

export const dmsRouter = t.router({
  get: getDirectMessagesRoute,
  open: openDirectMessageRoute,
  getEphemeral: getEphemeralRoute,
  getE2eeContext: getE2eeContextRoute,
  setEphemeral: setEphemeralRoute,
  wipeConversation: wipeConversationRoute,
  startCall: callRoute,
  acceptCall: acceptCallRoute,
  hangupCall: hangupCallRoute,
  onConversationOpen: userEventRoute(ServerEvents.DM_CONVERSATION_OPEN),
  onEphemeralUpdate: userEventRoute(ServerEvents.DM_EPHEMERAL_UPDATE),
  onWiped: userEventRoute(ServerEvents.DM_WIPED),
  onCallRing: onCallRingRoute,
  onCallAccepted: userEventRoute(ServerEvents.DM_CALL_ACCEPTED),
  onCallEnded: userEventRoute(ServerEvents.DM_CALL_ENDED),
  onRead: userEventRoute(ServerEvents.DM_READ)
});
