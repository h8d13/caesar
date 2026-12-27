export type TVoiceUserState = {
  micMuted: boolean;
  soundMuted: boolean;
  webcamEnabled: boolean;
  sharingScreen: boolean;
};

export type TVoiceUser = {
  userId: number;
  state: TVoiceUserState;
};

export type TChannelState = {
  users: TVoiceUser[];
  activeSince: number | null;
};

// wire format of the WebRTC transport parameters the server hands to the client
// declared here instead of imported from mediasoup so the server (mediasoup) and
// the client (mediasoup-client) can drift without breaking each other's types
export type TIceParameters = {
  usernameFragment: string;
  password: string;
  iceLite: boolean;
};

export type TIceCandidate = {
  foundation: string;
  priority: number;
  address: string;
  // deprecated alias of address: mediasoup no longer sends it, mediasoup-client
  // still declares it as required
  ip: string;
  protocol: 'udp' | 'tcp';
  port: number;
  type: 'host';
  tcpType?: 'passive';
};

export type TDtlsParameters = {
  role?: 'auto' | 'client' | 'server';
  fingerprints: {
    algorithm: 'sha-1' | 'sha-224' | 'sha-256' | 'sha-384' | 'sha-512';
    value: string;
  }[];
};

export type TTransportParams = {
  id: string;
  iceParameters: TIceParameters;
  iceCandidates: TIceCandidate[];
  dtlsParameters: TDtlsParameters;
};

export type TPublicVoiceChannelState = {
  users: {
    [userId: number]: TVoiceUserState;
  };
  activeSince: number | null;
};

export type TVoiceMap = {
  [channelId: number]: TPublicVoiceChannelState;
};

export type TStreamQualityLayer = {
  spatialLayer: number;
  label: string;
};

export type TStreamQuality =
  | { mode: 'auto' }
  | { mode: 'layer'; spatialLayer: number };

export type TConsumerType = 'simple' | 'simulcast' | 'svc' | 'pipe';

// Hover previews of a camera / screen share for users outside the call:
// the streamer uploads a downscaled JPEG still on this cadence.
export const STREAM_PREVIEW_INTERVAL_MS = 10_000;
// the server ignores uploads closer together than this
export const STREAM_PREVIEW_MIN_INTERVAL_MS = 3_000;
export const STREAM_PREVIEW_MAX_WIDTH = 480;
// base64 data URL length (~150 KB of JPEG)
export const STREAM_PREVIEW_MAX_LENGTH = 200_000;
