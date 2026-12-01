import {
  type ChannelPermission,
  type UserStatus,
  type Permission,
  type TChannelAccess,
  type TChannelPermissionsMap,
  type TUser
} from '@caesar/shared';
import { initTRPC, TRPCError } from '@trpc/server';
import type WebSocket from 'ws';
import { config } from '../config';
import { logger } from '../logger';
import type { TConnectionInfo } from '../types';
import { IS_DEVELOPMENT } from './env';
import { invariant } from './invariant';
import { type Events, type pubsub } from './pubsub';
import {
  createRateLimiter,
  getClientRateLimitKey
} from './rate-limiters/rate-limiter';

// What a caller can hand the channel-permission check to spare it repeating
// lookups it has already done. Server-internal, so it does not live in
// @caesar/shared alongside the types the client consumes.
export type TChannelPermissionHints = {
  channel?: TChannelAccess;
  isDmParticipant?: boolean;
};

export type Context = {
  handshakeHash: string;
  authenticated: boolean;
  pubsub: typeof pubsub;
  user: TUser;
  userId: number;
  token: string;
  currentVoiceChannelId: number | undefined;
  hasPermission: (
    targetPermission: Permission | Permission[]
  ) => Promise<boolean>;
  needsPermission: (
    targetPermission: Permission | Permission[]
  ) => Promise<void>;
  getChannelPermissions: (
    channelId: number,
    opts?: TChannelPermissionHints
  ) => Promise<TChannelPermissionsMap>;
  hasChannelPermission: (
    channelId: number,
    targetPermission: ChannelPermission,
    opts?: TChannelPermissionHints
  ) => Promise<boolean>;
  needsChannelPermission: (
    channelId: number,
    targetPermission: ChannelPermission,
    opts?: TChannelPermissionHints
  ) => Promise<void>;
  getOwnWs: () => WebSocket | undefined;
  getStatusById: (userId: number) => UserStatus;
  setWsUserId: (userId: number) => void;
  getUserWsList: (userId: number) => WebSocket[];
  getConnectionInfo: () => TConnectionInfo | undefined;
  throwValidationError: (field: string, message: string) => never;
  saveUserIp: (userId: number, ip: string) => void;
};

// tRPC defaults isDev to NODE_ENV !== 'production', but prod only sets
// CAESAR_ENV: left implicit, every error shape sent its stack to clients
const t = initTRPC.context<Context>().create({ isDev: IS_DEVELOPMENT });

const timingMiddleware = t.middleware(async ({ path, next }) => {
  if (!config.server.debug) {
    return next();
  }

  const start = performance.now();
  const result = await next();
  const end = performance.now();
  const duration = end - start;

  logger.debug(`[tRPC] ${path} took ${duration.toFixed(2)}ms`);

  return result;
});

const authMiddleware = t.middleware(async ({ ctx, next }) => {
  invariant(ctx.authenticated, {
    code: 'UNAUTHORIZED',
    message: 'You must be authenticated to perform this action.'
  });

  // A kicked or banned socket is closing, not yet closed, for a moment (see
  // closeSocket), and ws still delivers what the client sends meanwhile.
  const ws = ctx.getOwnWs();

  invariant(!ws || ws.readyState === ws.OPEN, {
    code: 'UNAUTHORIZED',
    message: 'This connection is closing.'
  });

  return next();
});

type TRateLimitedProcedureOptions = {
  maxRequests: number;
  windowMs: number;
  logLabel: string;
  maxEntries?: number;
};

const rateLimitedProcedure = (
  procedure: typeof t.procedure,
  options: TRateLimitedProcedureOptions
) => {
  const limiter = createRateLimiter({
    maxRequests: options.maxRequests,
    windowMs: options.windowMs,
    maxEntries: options.maxEntries
  });

  const rateLimitMiddleware = t.middleware(async ({ ctx, next, path }) => {
    const connectionInfo = ctx.getConnectionInfo();

    if (!connectionInfo?.ip) {
      // if we have no IP, it means we have no way to identify the client
      // if we can't identify the client, we can't apply rate limiting, so we log a warning and skip it for this request
      logger.warn(
        `[RateLimit] Missing IP in connection info, skipping limit for path=${path}`
      );

      return next();
    }

    const key = getClientRateLimitKey(connectionInfo.ip);
    const rateLimit = limiter.consume(key);

    if (!rateLimit.allowed) {
      logger.debug(`[RateLimit] ${options.logLabel} blocked key=${key}`);

      throw new TRPCError({
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again shortly.'
      });
    }

    return next();
  });

  return procedure.use(rateLimitMiddleware);
};

// this should be used for all queries and mutations apart from the join server one
// it prevents users that only are connected to the wss but did not join the server from accessing protected procedures
const protectedProcedure = t.procedure
  .use(timingMiddleware)
  .use(authMiddleware);

const publicProcedure = t.procedure.use(timingMiddleware);

// Subscription routes that only relay one pubsub topic to the client, which
// is most of them. eventRoute is for topics published to every socket
// (pubsub.publish), userEventRoute for topics published to chosen users
// (pubsub.publishFor): who may receive an event is decided where it is
// published, not here. `procedure` is the base, for routes behind more than
// authentication (activitiesProcedure).
const eventRoute = <TTopic extends keyof Events>(
  topic: TTopic,
  procedure: typeof protectedProcedure = protectedProcedure
) => procedure.subscription(async ({ ctx }) => ctx.pubsub.subscribe(topic));

const userEventRoute = <TTopic extends keyof Events>(
  topic: TTopic,
  procedure: typeof protectedProcedure = protectedProcedure
) =>
  procedure.subscription(async ({ ctx }) =>
    ctx.pubsub.subscribeFor(ctx.userId, topic)
  );

export {
  eventRoute,
  protectedProcedure,
  publicProcedure,
  rateLimitedProcedure,
  t,
  userEventRoute
};
