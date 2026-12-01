export * from './metrics';
export * from './permissions';
export * from './storage';

export const DEFAULT_MESSAGES_LIMIT = 50;

// The only third-party hosts a client loads images from directly. Every
// other off-site image goes through the server's /proxy/image, so a
// message cannot make viewers' browsers call a host its author picked.
// One list for both sides: the client leaves these URLs alone, the server's
// CSP img-src allows exactly these.
// Giphy: the GIF picker. The others: the built-in emoji image sets shipped
// as URLs in the tiptap emoji dataset (fixed paths, nothing member-made).
export const GIPHY_MEDIA_HOST_SUFFIX = '.giphy.com';
export const DIRECT_IMAGE_URL_PREFIXES = [
  'https://cdn.jsdelivr.net/npm/emoji-datasource-apple/',
  'https://github.githubassets.com/images/icons/emoji/'
];

// Unread badges show exact counts up to this, then "<max>+". The server
// stops counting at max + 1, which is all the badge can tell apart.
export const UNREAD_COUNT_MAX = 99;

// Sized for E2EE: ciphertext is base64 (~1.37x the HTML it encrypts).
export const MESSAGE_MAX_LENGTH = 32_000;

export const REACTION_EMOJI_MAX_LENGTH = 64;

export const OWNER_ROLE_ID = 1;

// How often a typing client re-signals. Each signal is a mutation plus one
// frame to every online user who can see the channel, so this is the rate
// of that fan-out per typist; receivers keep the indicator for this long
// plus a margin, and drop it at once when the message arrives.
export const TYPING_MS = 2000;

// Must fall in the application range 4000-4999 per RFC 6455.
export enum DisconnectCode {
  KICKED = 4000,
  BANNED = 4001,
  SESSION_SUPERSEDED = 4003,
  LOGGED_OUT = 4004,
  // guest socket: the temp room it was in closed or expired
  TEMP_ROOM_CLOSED = 4005
}

// identity and name of the placeholder user; the UI renders "Deleted"
export const DELETED_USER_IDENTITY_AND_NAME = '__deleted_user__';

export const DEFAULT_BITRATE = 6000; // kbps, screen share
export const DEFAULT_WEBCAM_BITRATE = 2500; // kbps, top simulcast/SVC layer

// Password KDF, run client-side: priv = argon2id(password, sha256(identity))
// is the E2EE key, and authKey = HKDF-SHA256(priv, AUTH_KEY_INFO) is what
// /login and updatePassword receive instead of the password. The server
// re-derives it only for temporary passwords it generates, so both sides
// must use the same parameters. m is in KiB.
export const PASSWORD_KDF = { t: 3, m: 64 * 1024, p: 1, dkLen: 32 } as const;
// test suites only: correctness, not strength
export const PASSWORD_KDF_TEST = { t: 1, m: 256, p: 1, dkLen: 32 } as const;
export const AUTH_KEY_INFO = 'caesar-auth-v1';
// 32 bytes (authKey, E2EE wrap key), base64 with padding
export const BASE64_32_BYTES_REGEX = /^[A-Za-z0-9+/]{43}=$/;

// enforced client-side: the server only ever sees the authKey
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_LENGTH_ERROR = `Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters long`;
