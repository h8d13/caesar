import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { playSound } from '@/features/server/sounds/actions';
import {
    useIsGuestMode,
    useIsInTempRoom
} from '@/features/server/temp-rooms/hooks';
import { SoundType } from '@/features/server/types';
import {
    joinVoice,
    leaveVoice,
    updateOwnVoiceState
} from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import {
    MICROPHONE_GATE_CLOSE_HOLD_MS,
    MICROPHONE_GATE_DEFAULT_THRESHOLD_DB,
    clampMicrophoneDecibels
} from '@/helpers/audio-gate';
import {
    createDeepFilterNetWorkletNode,
    type DeepFilterNetAudioWorkletHandle,
    getDeepFilterNetWorkletAvailabilitySnapshot,
    markDeepFilterNetWorkletUnavailable
} from '@/helpers/audio-worklet/deepfilternet-worklet';
import {
    createNoiseGateWorkletNode,
    getNoiseGateWorkletAvailabilitySnapshot,
    markNoiseGateWorkletUnavailable,
    postNoiseGateWorkletConfig
} from '@/helpers/audio-worklet/noise-gate-worklet';
import {
    createRNNoiseWorkletNode,
    getRNNoiseWorkletAvailabilitySnapshot,
    markRNNoiseWorkletUnavailable
} from '@/helpers/audio-worklet/rnnoise-worklet';
import { logVoice } from '@/helpers/browser-logger';
import { getResWidthHeight } from '@/helpers/get-res-with-height';
import { useLatestCallback } from '@/hooks/use-latest-callback';
import { getTRPCClient } from '@/lib/trpc';
import { NoiseSuppressionMode, VideoCodec } from '@/types';
import {
    DEFAULT_BITRATE,
    DEFAULT_WEBCAM_BITRATE,
    StreamKind,
    type TStreamQuality
} from '@caesar/shared';
import type {
    RtpCapabilities,
    RtpCodecCapability
} from 'mediasoup-client/types';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useDevices } from '../devices-provider/hooks/use-devices';
import { SpeakingDetector } from '../speaking-detector';
import {
    ConnectionStatus,
    MediaProviderContext,
    MediaStatsContext,
    type AudioVideoRefs,
    type TMediaProvider
} from './context';
import { FloatingPinnedCard } from './floating-pinned-card';
import { useLocalStreams } from './hooks/use-local-streams';
import { useRemoteStreams } from './hooks/use-remote-streams';
import { useTransportStats } from './hooks/use-transport-stats';
import { useTransports } from './hooks/use-transports';
import { useVoiceControls } from './hooks/use-voice-controls';
import { useVoiceEvents } from './hooks/use-voice-events';
import { useVoiceHotkeys } from './hooks/use-voice-hotkeys';
import { MediaControlProvider } from './media-control-provider';
import { StreamPreviewUploader } from './stream-preview-uploader';

// Encoding strategy:
// VP9 / AV1 -> single encoding with no scalabilityMode, so the SFU sees a
// plain ("simple") stream and always forwards it. With temporal layers
// (L1T3) the consumer is layered, and mediasoup only sends a layered
// consumer what the viewer's bandwidth estimate covers. That estimate
// falls to about the audio bitrate while a viewer receives audio only, so
// a share started mid-call got no layer at all: black until the viewer
// rejoined (a new transport starts from a high estimate). A simple stream
// also gets the very first keyframe, where a layered one waits for the
// next. The cost: no per-viewer frame rate reduction on a slow downlink.
// VP8 / H264 -> 3-layer spatial simulcast (scaleResolutionDownBy 4/2/1)
// with L1T3 each. SFU picks the right spatial layer per consumer with
// no re-encode.

// Returns the codec the browser will actually use: intersection of
// router caps and browser encoder support, in router preference order.
// Prevents force-pinning VP9/AV1 when the browser lacks an encoder
// (AV1 absent on Safari/Firefox; spotty in Chrome until libaom is
// available; VP9 absent on Safari).
const getEffectiveVideoCodec = (
    routerCaps: RtpCapabilities | null | undefined
): RtpCodecCapability | undefined => {
    if (!routerCaps?.codecs) return undefined;
    const senderCaps =
        typeof RTCRtpSender !== 'undefined' &&
        typeof RTCRtpSender.getCapabilities === 'function'
            ? RTCRtpSender.getCapabilities('video')
            : null;
    const browserMimes = new Set(
        (senderCaps?.codecs ?? []).map((c) => c.mimeType.toLowerCase())
    );
    // when getCapabilities is unavailable, fall back to first router codec
    if (browserMimes.size === 0) {
        return routerCaps.codecs.find((c) => c.kind === 'video');
    }
    return routerCaps.codecs.find(
        (c) => c.kind === 'video' && browserMimes.has(c.mimeType.toLowerCase())
    );
};

const isSingleEncodingMime = (mime: string | undefined): boolean =>
    mime === 'video/vp9' || mime === 'video/av1';

// Map producer encodings into the {spatialLayer,label} tuples the SFU and
// viewer-side picker need. Spatial-layer index matches encoding index, so
// passing the array preserves order and acts as the source of truth.
const buildSpatialQualityLayers = (
    encodings: ReturnType<typeof buildVideoEncodings>,
    opts: { baseHeight: number }
) =>
    encodings.map((enc, idx) => {
        const scale = enc.scaleResolutionDownBy ?? 1;
        const h = Math.max(1, Math.round(opts.baseHeight / scale));
        return { spatialLayer: idx, label: `${h}p` };
    });

const buildVideoEncodings = (opts: {
    maxBitrateBps: number;
    isSingleEncoding: boolean;
    isScreenShare: boolean;
}) => {
    const { maxBitrateBps, isSingleEncoding, isScreenShare } = opts;
    if (isSingleEncoding) {
        return [
            {
                scaleResolutionDownBy: 1,
                maxBitrate: maxBitrateBps,
                ...(isScreenShare ? { dtx: true } : {})
            }
        ];
    }
    const ssExtras = isScreenShare ? { dtx: true } : {};
    return [
        {
            scaleResolutionDownBy: 4,
            maxBitrate: Math.max(150_000, Math.floor(maxBitrateBps / 10)),
            scalabilityMode: 'L1T3',
            ...ssExtras
        },
        {
            scaleResolutionDownBy: 2,
            maxBitrate: Math.max(500_000, Math.floor(maxBitrateBps / 3)),
            scalabilityMode: 'L1T3',
            ...ssExtras
        },
        {
            scaleResolutionDownBy: 1,
            maxBitrate: maxBitrateBps,
            scalabilityMode: 'L1T3',
            ...ssExtras
        }
    ];
};

// Helpers below hold what the React Compiler cannot lower inside a
// component: `throw` within `try`, and dynamic `import()`.

// A missing track stops the rest of the stream before throwing, so the
// caller's catch never sees a half-live capture.
const requireTrack = (
    stream: MediaStream,
    track: MediaStreamTrack | undefined,
    message: string
): MediaStreamTrack => {
    if (track) return track;
    stream.getTracks().forEach((t) => t.stop());
    throw new Error(message);
};

// loaded on first voice join: mediasoup-client is the largest dependency
// no text-only session ever touches
const createDevice = async () => {
    const { Device } = await import('mediasoup-client');
    return new Device();
};

type TMediaProviderProps = {
    children: React.ReactNode;
};

const MediaProvider = memo(({ children }: TMediaProviderProps) => {
    const [loading, setLoading] = useState(false);
    const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
        ConnectionStatus.DISCONNECTED
    );
    // state, not a ref: useVoiceEvents re-subscribes when it changes
    const [routerRtpCapabilities, setRouterRtpCapabilities] =
        useState<RtpCapabilities | null>(null);
    const audioVideoRefsMap = useRef<Map<number, AudioVideoRefs>>(new Map());
    const ownVoiceState = useOwnVoiceState();
    const currentVoiceChannelId = useCurrentVoiceChannelId();
    const isGuestMode = useIsGuestMode();
    const isInTempRoom = useIsInTempRoom();
    const { devices } = useDevices();

    const getOrCreateRefs = useCallback((remoteId: number): AudioVideoRefs => {
        if (!audioVideoRefsMap.current.has(remoteId)) {
            audioVideoRefsMap.current.set(remoteId, {
                videoRef: { current: null },
                audioRef: { current: null },
                screenShareRef: { current: null },
                screenShareAudioRef: { current: null }
            });
        }

        return audioVideoRefsMap.current.get(remoteId)!;
    }, []);

    const {
        addRemoteUserStream,
        removeRemoteUserStream,
        clearRemoteUserStreamsForUser,
        clearRemoteUserStreams,
        remoteUserStreams
    } = useRemoteStreams();

    const {
        localAudioProducerRef,
        localVideoProducerRef,
        localAudioStream,
        localVideoStream,
        localScreenShareStream,
        localScreenShareAudioStream,
        localScreenShareProducerRef,
        localScreenShareAudioProducerRef,
        setLocalAudioStream,
        setLocalVideoStream,
        setLocalScreenShare,
        setLocalScreenShareAudio,
        clearLocalStreams
    } = useLocalStreams();

    const {
        producerTransport,
        consumerTransport,
        createProducerTransport,
        createConsumerTransport,
        consume,
        consumeExistingProducers,
        cleanupTransports,
        getConsumerCodec,
        isSimulcastConsumer,
        getStreamQualityLayers,
        pauseConsumer,
        resumeConsumer
    } = useTransports({
        addRemoteUserStream,
        removeRemoteUserStream
    });

    // Per-stream viewer-side quality picker state, keyed by remoteId-kind.
    // Auto = SFU default per-consumer bandwidth adaptation. Layer = pin a
    // specific spatial layer. Server enforces validity against the
    // producer's published layers; bogus values 400 from set-consumer-quality.
    const [streamQualities, setStreamQualities] = useState<
        Record<string, TStreamQuality>
    >({});

    const qualityKey = useCallback(
        (remoteId: number, kind: StreamKind) => `${remoteId}-${kind}`,
        []
    );

    const getStreamQuality = useCallback(
        (remoteId: number, kind: StreamKind): TStreamQuality =>
            streamQualities[qualityKey(remoteId, kind)] ?? { mode: 'auto' },
        [streamQualities, qualityKey]
    );

    const setStreamQuality = useCallback(
        (remoteId: number, kind: StreamKind, quality: TStreamQuality) => {
            const key = qualityKey(remoteId, kind);
            setStreamQualities((prev) => ({ ...prev, [key]: quality }));
            // Only video-kind consumers support setPreferredLayers; the
            // server route enforces this too, but skip the round-trip.
            if (kind !== StreamKind.VIDEO && kind !== StreamKind.SCREEN) {
                return;
            }
            getTRPCClient()
                .voice.setConsumerQuality.mutate({
                    remoteId,
                    kind,
                    quality
                })
                .catch((error) => {
                    logVoice('Error setting consumer quality', { error });
                });
        },
        [qualityKey]
    );

    const {
        stats: transportStats,
        startMonitoring,
        stopMonitoring,
        resetStats,
        setScreenShareProducer
    } = useTransportStats();
    const rawMicrophoneStreamRef = useRef<MediaStream | null>(null);
    const transmitMicrophoneTrackRef = useRef<MediaStreamTrack | null>(null);
    const microphoneNoiseGateAudioContextRef = useRef<AudioContext | null>(
        null
    );
    const microphoneNoiseGateWorkletNodeRef = useRef<AudioWorkletNode | null>(
        null
    );
    const microphoneRNNoiseWorkletNodeRef = useRef<AudioWorkletNode | null>(
        null
    );
    const microphoneDeepFilterNetWorkletRef =
        useRef<DeepFilterNetAudioWorkletHandle | null>(null);
    const micMutedRef = useRef(ownVoiceState.micMuted);

    const syncTransmitMicrophoneTrackState = useCallback(() => {
        const track = transmitMicrophoneTrackRef.current;

        if (!track) return;

        const shouldEnable = !micMutedRef.current;

        if (track.enabled !== shouldEnable) {
            track.enabled = shouldEnable;
        }
    }, []);

    const cleanupMicProcessingResources = useCallback(() => {
        if (microphoneDeepFilterNetWorkletRef.current) {
            microphoneDeepFilterNetWorkletRef.current.dispose();
            microphoneDeepFilterNetWorkletRef.current = null;
        }

        if (microphoneRNNoiseWorkletNodeRef.current) {
            microphoneRNNoiseWorkletNodeRef.current.port.postMessage({
                type: 'cleanup'
            });
            microphoneRNNoiseWorkletNodeRef.current.disconnect();
            microphoneRNNoiseWorkletNodeRef.current = null;
        }

        if (microphoneNoiseGateWorkletNodeRef.current) {
            microphoneNoiseGateWorkletNodeRef.current.disconnect();
            microphoneNoiseGateWorkletNodeRef.current = null;
        }

        if (microphoneNoiseGateAudioContextRef.current) {
            void microphoneNoiseGateAudioContextRef.current.close();
            microphoneNoiseGateAudioContextRef.current = null;
        }

        rawMicrophoneStreamRef.current
            ?.getTracks()
            .forEach((track) => track.stop());
        rawMicrophoneStreamRef.current = null;

        transmitMicrophoneTrackRef.current?.stop();
        transmitMicrophoneTrackRef.current = null;
    }, []);

    useEffect(() => {
        micMutedRef.current = ownVoiceState.micMuted;
        syncTransmitMicrophoneTrackState();
    }, [ownVoiceState.micMuted, syncTransmitMicrophoneTrackState]);

    useEffect(() => {
        if (!microphoneNoiseGateWorkletNodeRef.current) return;

        postNoiseGateWorkletConfig(microphoneNoiseGateWorkletNodeRef.current, {
            enabled: devices.noiseGateEnabled ?? true,
            holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
        });
    }, [devices.noiseGateEnabled]);

    useEffect(() => {
        if (!microphoneNoiseGateWorkletNodeRef.current) return;

        postNoiseGateWorkletConfig(microphoneNoiseGateWorkletNodeRef.current, {
            thresholdDb: clampMicrophoneDecibels(
                devices.noiseGateThresholdDb ??
                    MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
            )
        });
    }, [devices.noiseGateThresholdDb]);

    const startMicStream = useCallback(async () => {
        try {
            logVoice('Starting microphone stream');
            cleanupMicProcessingResources();

            const shouldUseNoiseGate = devices.noiseGateEnabled;
            const shouldUseRNNoise =
                devices.noiseSuppressionMode === NoiseSuppressionMode.RNNOISE;
            const shouldUseDeepFilterNet =
                devices.noiseSuppressionMode ===
                NoiseSuppressionMode.DEEPFILTERNET;
            const advancedNsSelected =
                shouldUseRNNoise || shouldUseDeepFilterNet;

            const hasSpecificMic =
                !!devices.microphoneId && devices.microphoneId !== 'default';

            // One capture + processing chain. `allowAdvancedNs: false` is the
            // retry after RNNoise/DeepFilterNet failed to come up.
            const openMic = async (allowAdvancedNs: boolean) => {
                const noiseGateAvailability =
                    getNoiseGateWorkletAvailabilitySnapshot();
                const rnnoiseAvailability =
                    getRNNoiseWorkletAvailabilitySnapshot();
                const useRNNoise =
                    allowAdvancedNs &&
                    shouldUseRNNoise &&
                    rnnoiseAvailability.available;
                const deepFilterNetAvailability =
                    getDeepFilterNetWorkletAvailabilitySnapshot();
                const useDeepFilterNet =
                    allowAdvancedNs &&
                    shouldUseDeepFilterNet &&
                    deepFilterNetAvailability.available;
                const useAdvancedNs = useRNNoise || useDeepFilterNet;
                let advancedNsFailed = false;

                const rawStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        deviceId: hasSpecificMic
                            ? { exact: devices.microphoneId }
                            : undefined,
                        autoGainControl: devices.autoGainControl,
                        echoCancellation: devices.echoCancellation,
                        // Browser-level suppression is off while an advanced
                        // mode runs: stacking two denoisers produces speech
                        // smear / musical-noise artifacts. An advanced mode that
                        // is selected but cannot run falls back to the browser's,
                        // so the mic is never left with no suppression at all.
                        noiseSuppression: advancedNsSelected
                            ? !useAdvancedNs
                            : devices.noiseSuppressionMode ===
                              NoiseSuppressionMode.BROWSER,
                        channelCount: 1
                    },
                    video: false
                });

                logVoice('Microphone stream obtained', { stream: rawStream });

                const rawAudioTrack = requireTrack(
                    rawStream,
                    rawStream.getAudioTracks()[0],
                    'Failed to obtain audio track from microphone'
                );

                let transmitTrack: MediaStreamTrack = rawAudioTrack;
                let transmitStream: MediaStream = rawStream;

                const needsProcessing =
                    (shouldUseNoiseGate && noiseGateAvailability.available) ||
                    useAdvancedNs;

                if (needsProcessing) {
                    let audioContext: AudioContext | null = null;

                    try {
                        // RNNoise and DeepFilterNet both run at 48kHz
                        audioContext = new window.AudioContext({
                            sampleRate: 48000
                        });
                        const source =
                            audioContext.createMediaStreamSource(rawStream);
                        const destination =
                            audioContext.createMediaStreamDestination();

                        let currentNode: AudioNode = source;

                        // RNNoise
                        if (useRNNoise) {
                            try {
                                const rnnoiseNode =
                                    await createRNNoiseWorkletNode(
                                        audioContext,
                                        { enabled: true }
                                    );

                                currentNode.connect(rnnoiseNode);
                                currentNode = rnnoiseNode;
                                microphoneRNNoiseWorkletNodeRef.current =
                                    rnnoiseNode;

                                logVoice(
                                    'RNNoise initialized, noise suppression active.'
                                );
                            } catch (error) {
                                logVoice(
                                    'RNNoise failed to initialize, noise suppression not active.',
                                    error
                                );
                                markRNNoiseWorkletUnavailable(
                                    'Failed to initialize the RNNoise audio processor.'
                                );
                                advancedNsFailed = true;
                            }
                        } else if (
                            shouldUseRNNoise &&
                            !rnnoiseAvailability.available
                        ) {
                            console.warn(
                                '%c[RNNOISE] Unavailable skipping noise suppression:',
                                'color: orange; font-weight: bold;',
                                rnnoiseAvailability.reason
                            );
                        }

                        // DeepFilterNet3
                        if (useDeepFilterNet) {
                            try {
                                const deepFilterNet =
                                    await createDeepFilterNetWorkletNode(
                                        audioContext,
                                        {
                                            onOverload: (load) => {
                                                logVoice(
                                                    'DeepFilterNet cannot keep up with real time',
                                                    { load }
                                                );
                                                toast.warning(
                                                    'DeepFilterNet noise suppression is too heavy for this device and may crackle. Pick a lighter mode in the device settings.'
                                                );
                                            }
                                        }
                                    );

                                currentNode.connect(deepFilterNet.node);
                                currentNode = deepFilterNet.node;
                                microphoneDeepFilterNetWorkletRef.current =
                                    deepFilterNet;

                                logVoice(
                                    'DeepFilterNet initialized, noise suppression active.'
                                );
                            } catch (error) {
                                logVoice(
                                    'DeepFilterNet failed to initialize, noise suppression not active.',
                                    error
                                );
                                markDeepFilterNetWorkletUnavailable(
                                    'Failed to initialize the DeepFilterNet audio processor.'
                                );
                                advancedNsFailed = true;
                            }
                        } else if (
                            shouldUseDeepFilterNet &&
                            !deepFilterNetAvailability.available
                        ) {
                            logVoice(
                                'DeepFilterNet unavailable, skipping noise suppression.',
                                deepFilterNetAvailability.reason
                            );
                        }

                        // Noise gate second
                        if (
                            shouldUseNoiseGate &&
                            noiseGateAvailability.available
                        ) {
                            try {
                                const noiseGateNode =
                                    await createNoiseGateWorkletNode(
                                        audioContext,
                                        {
                                            enabled: true,
                                            thresholdDb:
                                                clampMicrophoneDecibels(
                                                    devices.noiseGateThresholdDb ??
                                                        MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
                                                ),
                                            holdMs: MICROPHONE_GATE_CLOSE_HOLD_MS
                                        }
                                    );

                                currentNode.connect(noiseGateNode);
                                currentNode = noiseGateNode;
                                microphoneNoiseGateWorkletNodeRef.current =
                                    noiseGateNode;
                            } catch (error) {
                                logVoice(
                                    'Failed to initialize noise gate worklet, continuing without it',
                                    { error }
                                );
                                markNoiseGateWorkletUnavailable(
                                    'Failed to initialize the noise gate audio processor.'
                                );
                            }
                        } else if (
                            shouldUseNoiseGate &&
                            !noiseGateAvailability.available
                        ) {
                            logVoice(
                                'Noise gate unavailable, skipping noise gate',
                                {
                                    reason: noiseGateAvailability.reason
                                }
                            );
                        }

                        currentNode.connect(destination);

                        const processedTrack =
                            destination.stream.getAudioTracks()[0];

                        if (processedTrack) {
                            rawMicrophoneStreamRef.current = rawStream;
                            microphoneNoiseGateAudioContextRef.current =
                                audioContext;
                            transmitTrack = processedTrack;
                            transmitStream = destination.stream;
                        } else {
                            microphoneDeepFilterNetWorkletRef.current?.dispose();
                            microphoneDeepFilterNetWorkletRef.current = null;
                            microphoneRNNoiseWorkletNodeRef.current?.disconnect();
                            microphoneRNNoiseWorkletNodeRef.current = null;
                            microphoneNoiseGateWorkletNodeRef.current?.disconnect();
                            microphoneNoiseGateWorkletNodeRef.current = null;
                            void audioContext.close();
                            audioContext = null;
                            advancedNsFailed = useAdvancedNs;
                            logVoice(
                                'Audio processing produced no audio track, using raw mic stream'
                            );
                        }
                    } catch (error) {
                        if (audioContext) {
                            void audioContext.close();
                        }

                        advancedNsFailed = useAdvancedNs;
                        logVoice(
                            'Failed to initialize audio processing pipeline, using raw mic stream',
                            { error }
                        );
                    }
                }

                return {
                    rawStream,
                    rawAudioTrack,
                    transmitTrack,
                    transmitStream,
                    advancedNsFailed
                };
            };

            let mic = await openMic(true);

            if (mic.advancedNsFailed) {
                // that capture has browser suppression off and nothing took
                // its place: take a fresh one with the browser's on
                logVoice(
                    'Advanced noise suppression failed, re-acquiring microphone with browser noise suppression'
                );
                mic.rawStream.getTracks().forEach((track) => track.stop());
                cleanupMicProcessingResources();
                mic = await openMic(false);
            }

            const { rawAudioTrack, transmitTrack, transmitStream } = mic;

            transmitMicrophoneTrackRef.current = transmitTrack;
            setLocalAudioStream(transmitStream);
            syncTransmitMicrophoneTrackState();

            logVoice('Obtained audio track', { audioTrack: rawAudioTrack });

            const existingProducer = localAudioProducerRef.current;

            if (existingProducer && !existingProducer.closed) {
                // Reuse the live producer: swap the fresh mic track in
                // rather than building a new one. Keeps producer.id stable
                // across re-acquire (unmute after the mic track dropped
                // while muted), so the server never fans out
                // VOICE_NEW_PRODUCER and listeners never re-consume, which
                // is what triggered the cross-worker pipe race.
                await existingProducer.replaceTrack({
                    track: transmitTrack
                });
            } else {
                localAudioProducerRef.current =
                    await producerTransport.current?.produce({
                        track: transmitTrack,
                        // disableTrackOnPause:false so mediasoup-client never
                        // flips track.enabled on its own. Mute is owned
                        // solely by syncTransmitMicrophoneTrackState, and
                        // replaceTrack must not fight it.
                        disableTrackOnPause: false,
                        codecOptions: {
                            opusStereo: false,
                            opusFec: true,
                            opusDtx: false,
                            opusMaxPlaybackRate: 48000,
                            opusMaxAverageBitrate: 128000
                        },
                        appData: { kind: StreamKind.AUDIO }
                    });

                logVoice('Microphone audio producer created', {
                    producer: localAudioProducerRef.current
                });

                localAudioProducerRef.current?.on('@close', async () => {
                    logVoice('Audio producer closed');

                    // teardown race: this handler can fire after the WS+trpc
                    // cleanup has already run (kick / disconnect / refresh).
                    // wrap getTRPCClient too so the null-client throw doesn't
                    // escape as an unhandled rejection.
                    try {
                        await getTRPCClient().voice.closeProducer.mutate({
                            kind: StreamKind.AUDIO
                        });
                    } catch (error) {
                        logVoice('Error closing audio producer', { error });
                    }
                });
            }

            rawAudioTrack.onended = () => {
                logVoice('Audio track ended, cleaning up microphone');

                transmitStream.getAudioTracks().forEach((track) => {
                    track.stop();
                });
                cleanupMicProcessingResources();
                // Keep the producer alive (do not close) so the next
                // unmute can replaceTrack into it and preserve producer.id,
                // avoiding a re-consume fanout. It is closed for real on
                // leave via clearLocalStreams.
                setLocalAudioStream(undefined);
            };
        } catch (error) {
            cleanupMicProcessingResources();
            setLocalAudioStream(undefined);
            logVoice('Error starting microphone stream', { error });
        }
    }, [
        cleanupMicProcessingResources,
        producerTransport,
        setLocalAudioStream,
        localAudioProducerRef,
        syncTransmitMicrophoneTrackState,
        devices.microphoneId,
        devices.autoGainControl,
        devices.echoCancellation,
        devices.noiseGateEnabled,
        devices.noiseGateThresholdDb,
        devices.noiseSuppressionMode
    ]);

    const startWebcamStream = useCallback(async () => {
        try {
            logVoice('Starting webcam stream');

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: {
                    deviceId: { exact: devices.webcamId },
                    frameRate: devices.webcamFramerate,
                    ...getResWidthHeight(devices.webcamResolution)
                }
            });

            logVoice('Webcam stream obtained', { stream });

            setLocalVideoStream(stream);

            const videoTrack = requireTrack(
                stream,
                stream.getVideoTracks()[0],
                'Failed to obtain video track from webcam'
            );

            logVoice('Obtained video track', { videoTrack });

            // Don't force a codec. Let mediasoup-client pick the first
            // router codec the browser can actually encode.
            const effectiveCodec = getEffectiveVideoCodec(
                routerRtpCapabilities
            );
            const effectiveMime = effectiveCodec?.mimeType.toLowerCase();
            // simulcast off -> single full-quality stream (lighter on
            // sender CPU/upload, no spatial layers for the SFU to switch)
            const webcamSingleEncoding =
                isSingleEncodingMime(effectiveMime) ||
                !devices.simulcastEnabled;
            const webcamMaxBitrateKbps =
                devices.webcamBitrate ?? DEFAULT_WEBCAM_BITRATE;

            logVoice('Webcam codec resolved', {
                effectiveMime,
                webcamSingleEncoding
            });

            const webcamEncodings = buildVideoEncodings({
                maxBitrateBps: webcamMaxBitrateKbps * 1000,
                isSingleEncoding: webcamSingleEncoding,
                isScreenShare: false
            });
            const webcamQualityLayers = webcamSingleEncoding
                ? undefined
                : buildSpatialQualityLayers(webcamEncodings, {
                      baseHeight: getResWidthHeight(devices.webcamResolution)
                          .height
                  });

            localVideoProducerRef.current =
                await producerTransport.current?.produce({
                    track: videoTrack,
                    encodings: webcamEncodings,
                    codecOptions: {
                        videoGoogleStartBitrate: Math.min(
                            1000,
                            webcamMaxBitrateKbps
                        )
                    },
                    appData: {
                        kind: StreamKind.VIDEO,
                        qualityLayers: webcamQualityLayers
                    }
                });

            logVoice('Webcam video producer created', {
                producer: localVideoProducerRef.current
            });

            localVideoProducerRef.current?.on('@close', async () => {
                logVoice('Video producer closed');

                // teardown race: see audio handler comment.
                try {
                    await getTRPCClient().voice.closeProducer.mutate({
                        kind: StreamKind.VIDEO
                    });
                } catch (error) {
                    logVoice('Error closing video producer', { error });
                }
            });

            videoTrack.onended = () => {
                logVoice('Video track ended, cleaning up webcam');

                localVideoStream?.getVideoTracks().forEach((track) => {
                    track.stop();
                });
                localVideoProducerRef.current?.close();

                setLocalVideoStream(undefined);
            };
        } catch (error) {
            logVoice('Error starting webcam stream', { error });
            throw error;
        }
    }, [
        setLocalVideoStream,
        localVideoProducerRef,
        producerTransport,
        localVideoStream,
        routerRtpCapabilities,
        devices.webcamId,
        devices.webcamFramerate,
        devices.webcamResolution,
        devices.webcamBitrate,
        devices.simulcastEnabled
    ]);

    const stopWebcamStream = useCallback(() => {
        logVoice('Stopping webcam stream');

        localVideoStream?.getVideoTracks().forEach((track) => {
            logVoice('Stopping video track', { track });

            track.stop();
            localVideoStream.removeTrack(track);
        });

        localVideoProducerRef.current?.close();
        localVideoProducerRef.current = undefined;

        setLocalVideoStream(undefined);
    }, [localVideoStream, setLocalVideoStream, localVideoProducerRef]);

    const stopScreenShareStream = useCallback(() => {
        logVoice('Stopping screen share stream');

        localScreenShareStream?.getTracks().forEach((track) => {
            logVoice('Stopping screen share track', { track });

            track.stop();
            localScreenShareStream.removeTrack(track);
        });

        localScreenShareProducerRef.current?.close();
        localScreenShareProducerRef.current = undefined;

        localScreenShareAudioProducerRef.current?.close();
        localScreenShareAudioProducerRef.current = undefined;

        setScreenShareProducer(null);
        setLocalScreenShare(undefined);
        setLocalScreenShareAudio(undefined);
    }, [
        localScreenShareStream,
        setLocalScreenShare,
        setLocalScreenShareAudio,
        localScreenShareProducerRef,
        localScreenShareAudioProducerRef,
        setScreenShareProducer
    ]);

    const startScreenShareStream = useCallback(async () => {
        let stream: MediaStream | undefined;

        try {
            logVoice('Starting screen share stream');

            stream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    ...getResWidthHeight(devices.screenResolution),
                    frameRate: devices.screenFramerate
                },
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false,
                    channelCount: 2,
                    sampleRate: 48000
                }
            });

            logVoice('Screen share stream obtained', { stream });
            setLocalScreenShare(stream);

            // stable binding for the track handlers below; `stream` is
            // mutable so closures cannot rely on its narrowed type
            const displayStream = stream;

            const videoTrack = requireTrack(
                displayStream,
                displayStream.getVideoTracks()[0],
                'No video track obtained for screen share'
            );
            const audioTrack = displayStream.getAudioTracks()[0];

            logVoice('Obtained video track', { videoTrack });

            // bias the encoder toward sharpness over framerate; screen
            // content is mostly static text, not motion
            videoTrack.contentHint = 'detail';

            // Resolve effective codec: user-preferred (if browser can
            // encode it) → browser/router intersection → undefined.
            const userPreferredMime =
                devices.screenCodec && devices.screenCodec !== VideoCodec.AUTO
                    ? devices.screenCodec.toLowerCase()
                    : undefined;
            const browserSupportedCodec = getEffectiveVideoCodec(
                routerRtpCapabilities
            );
            let preferredCodec: RtpCodecCapability | undefined;
            if (userPreferredMime && routerRtpCapabilities?.codecs) {
                const senderCaps =
                    typeof RTCRtpSender !== 'undefined' &&
                    typeof RTCRtpSender.getCapabilities === 'function'
                        ? RTCRtpSender.getCapabilities('video')
                        : null;
                const browserCanEncode =
                    !senderCaps ||
                    senderCaps.codecs.some(
                        (c) => c.mimeType.toLowerCase() === userPreferredMime
                    );
                if (browserCanEncode) {
                    preferredCodec = routerRtpCapabilities.codecs.find(
                        (c) => c.mimeType.toLowerCase() === userPreferredMime
                    );
                    if (preferredCodec) {
                        logVoice('Using preferred screen share codec', {
                            codec: preferredCodec.mimeType
                        });
                    }
                } else {
                    logVoice(
                        'Browser cannot encode preferred screen codec, falling back',
                        { userPreferredMime }
                    );
                }
            }

            const maxBitrateKbps = devices.screenBitrate ?? DEFAULT_BITRATE;

            const ssCodecMime =
                preferredCodec?.mimeType.toLowerCase() ??
                browserSupportedCodec?.mimeType.toLowerCase();
            const ssSingleEncoding =
                isSingleEncodingMime(ssCodecMime) || !devices.simulcastEnabled;

            const ssEncodings = buildVideoEncodings({
                maxBitrateBps: maxBitrateKbps * 1000,
                isSingleEncoding: ssSingleEncoding,
                isScreenShare: true
            });
            const ssQualityLayers = ssSingleEncoding
                ? undefined
                : buildSpatialQualityLayers(ssEncodings, {
                      baseHeight: getResWidthHeight(devices.screenResolution)
                          .height
                  });

            localScreenShareProducerRef.current =
                await producerTransport.current?.produce({
                    track: videoTrack,
                    codec: preferredCodec,
                    encodings: ssEncodings,
                    codecOptions: {
                        videoGoogleStartBitrate: Math.min(2000, maxBitrateKbps),
                        videoGoogleMaxBitrate: maxBitrateKbps,
                        videoGoogleMinBitrate: Math.min(200, maxBitrateKbps)
                    },
                    appData: {
                        kind: StreamKind.SCREEN,
                        qualityLayers: ssQualityLayers
                    }
                });

            setScreenShareProducer(localScreenShareProducerRef.current);

            localScreenShareProducerRef.current?.on('@close', async () => {
                logVoice('Screen share producer closed');

                // teardown race: see audio handler comment.
                try {
                    await getTRPCClient().voice.closeProducer.mutate({
                        kind: StreamKind.SCREEN
                    });
                } catch (error) {
                    logVoice('Error closing screen share producer', {
                        error
                    });
                }
            });

            videoTrack.onended = () => {
                logVoice('Screen share track ended, cleaning up screen share');

                // the local stream, not the state value: the setter above
                // has not committed yet when this closure is created
                displayStream.getTracks().forEach((track) => {
                    track.stop();
                });

                localScreenShareProducerRef.current?.close();
                localScreenShareProducerRef.current = undefined;

                localScreenShareAudioProducerRef.current?.close();
                localScreenShareAudioProducerRef.current = undefined;

                setScreenShareProducer(null);
                setLocalScreenShare(undefined);
                setLocalScreenShareAudio(undefined);
            };

            if (audioTrack) {
                logVoice('Obtained audio track', { audioTrack });

                localScreenShareAudioProducerRef.current =
                    await producerTransport.current?.produce({
                        track: audioTrack,
                        codecOptions: {
                            opusStereo: true,
                            opusFec: true,
                            opusDtx: false,
                            opusMaxPlaybackRate: 48000,
                            opusMaxAverageBitrate: 128000
                        },
                        appData: { kind: StreamKind.SCREEN_AUDIO }
                    });

                setLocalScreenShareAudio(new MediaStream([audioTrack]));

                localScreenShareAudioProducerRef.current?.on(
                    '@close',
                    async () => {
                        logVoice('Screen share audio producer closed');

                        // teardown race: see audio handler comment.
                        try {
                            await getTRPCClient().voice.closeProducer.mutate({
                                kind: StreamKind.SCREEN_AUDIO
                            });
                        } catch (error) {
                            logVoice(
                                'Error closing screen share audio producer',
                                { error }
                            );
                        }
                    }
                );

                audioTrack.onended = () => {
                    localScreenShareAudioProducerRef.current?.close();
                    localScreenShareAudioProducerRef.current = undefined;

                    setLocalScreenShareAudio(undefined);
                };
            }

            return videoTrack;
        } catch (error) {
            // state was set before produce(); a throw here would otherwise
            // leave a live stream and half-built producers behind
            stream?.getTracks().forEach((track) => track.stop());

            localScreenShareAudioProducerRef.current?.close();
            localScreenShareAudioProducerRef.current = undefined;

            localScreenShareProducerRef.current?.close();
            localScreenShareProducerRef.current = undefined;

            setScreenShareProducer(null);
            setLocalScreenShare(undefined);
            setLocalScreenShareAudio(undefined);

            logVoice('Error starting screen share stream', { error });
            throw error;
        }
    }, [
        setLocalScreenShare,
        setLocalScreenShareAudio,
        localScreenShareProducerRef,
        localScreenShareAudioProducerRef,
        producerTransport,
        setScreenShareProducer,
        routerRtpCapabilities,
        devices.screenResolution,
        devices.screenFramerate,
        devices.screenCodec,
        devices.screenBitrate,
        devices.simulcastEnabled
    ]);

    // set by init, cleared here: every teardown path (leave, unmount,
    // init's own pre-clean) is a no-op when nothing was set up
    const sessionActive = useRef(false);

    const cleanup = useCallback(() => {
        if (!sessionActive.current) return;

        sessionActive.current = false;
        logVoice('Running voice provider cleanup');

        stopMonitoring();
        resetStats();
        cleanupMicProcessingResources();
        clearLocalStreams();
        clearRemoteUserStreams();
        cleanupTransports();

        setConnectionStatus(ConnectionStatus.DISCONNECTED);
    }, [
        stopMonitoring,
        resetStats,
        cleanupMicProcessingResources,
        clearLocalStreams,
        clearRemoteUserStreams,
        cleanupTransports
    ]);

    const init = useCallback(
        async (
            incomingRouterRtpCapabilities: RtpCapabilities,
            channelId: number
        ) => {
            logVoice('Initializing voice provider', {
                incomingRouterRtpCapabilities,
                channelId
            });

            cleanup();
            sessionActive.current = true;

            try {
                setLoading(true);
                setConnectionStatus(ConnectionStatus.CONNECTING);

                setRouterRtpCapabilities(incomingRouterRtpCapabilities);

                const device = await createDevice();

                await device.load({
                    routerRtpCapabilities: incomingRouterRtpCapabilities
                });

                await createProducerTransport(device);
                await createConsumerTransport(device);
                // mic first: Firefox needs an active getUserMedia capture
                // when the receive transport gathers its candidates
                await startMicStream();
                await consumeExistingProducers(incomingRouterRtpCapabilities);

                startMonitoring(
                    producerTransport.current,
                    consumerTransport.current
                );
                setConnectionStatus(ConnectionStatus.CONNECTED);
                setLoading(false);
                playSound(SoundType.OWN_USER_JOINED_VOICE_CHANNEL);
            } catch (error) {
                logVoice('Error initializing voice provider', { error });

                setConnectionStatus(ConnectionStatus.FAILED);
                setLoading(false);

                // the server already counts us in the channel: leave so
                // others don't see a ghost and the half-built transports
                // are torn down (leaving triggers cleanup below)
                void leaveVoice({ reason: 'join_failed' });

                throw error;
            }
        },
        [
            cleanup,
            createProducerTransport,
            createConsumerTransport,
            consumeExistingProducers,
            startMicStream,
            startMonitoring,
            producerTransport,
            consumerTransport
        ]
    );

    // A moderator dragged us into another voice channel. Re-run the join flow
    // for the destination; joinVoice() leaves the current channel first. Only
    // active while in voice (the server only moves users already connected).
    // Not for a guest: nobody moves them, and their socket has no such event.
    useEffect(() => {
        if (!currentVoiceChannelId || isGuestMode) return;

        const sub = getTRPCClient().voice.onForceMove.subscribe(undefined, {
            onData: async ({ channelId }) => {
                try {
                    const response = await joinVoice(channelId);
                    if (response) await init(response, channelId);
                } catch (error) {
                    logVoice('Error handling forced voice move', { error });
                }
            }
        });

        return () => sub.unsubscribe();
    }, [currentVoiceChannelId, isGuestMode, init]);

    const { toggleMic, toggleSound, toggleWebcam, toggleScreenShare } =
        useVoiceControls({
            startMicStream,
            localAudioStream,
            startWebcamStream,
            stopWebcamStream,
            startScreenShareStream,
            stopScreenShareStream
        });

    useVoiceHotkeys(toggleMic, toggleSound);

    // The server closed one of our producers (WEBCAM / SHARE_SCREEN revoked
    // mid-stream): stop capturing too. Matching the id keeps a late event
    // for an old producer from stopping a stream started since.
    const stopClosedOwnStream = useLatestCallback(
        (kind: StreamKind, producerId: string) => {
            if (
                kind === StreamKind.VIDEO &&
                localVideoProducerRef.current?.id === producerId
            ) {
                logVoice('Webcam producer closed by the server');

                stopWebcamStream();
                updateOwnVoiceState({ webcamEnabled: false });
                playSound(SoundType.OWN_USER_STOPPED_WEBCAM);
            } else if (
                kind === StreamKind.SCREEN &&
                localScreenShareProducerRef.current?.id === producerId
            ) {
                logVoice('Screen share producer closed by the server');

                stopScreenShareStream();
                updateOwnVoiceState({ sharingScreen: false });
                playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
            }
        }
    );

    useVoiceEvents({
        consume,
        removeRemoteUserStream,
        clearRemoteUserStreamsForUser,
        stopClosedOwnStream,
        rtpCapabilities: routerRtpCapabilities
    });

    // logout/disconnect unmounts before the channel id clears, so the
    // left-channel effect below never fires for it
    const cleanupOnUnmount = useLatestCallback(cleanup);

    useEffect(() => () => cleanupOnUnmount(), [cleanupOnUnmount]);

    const prevVoiceChannelId = useRef(currentVoiceChannelId);

    useEffect(() => {
        const wasInChannel = prevVoiceChannelId.current !== undefined;
        const leftChannel = currentVoiceChannelId === undefined;

        prevVoiceChannelId.current = currentVoiceChannelId;

        if (wasInChannel && leftChannel) {
            logVoice('Left voice channel, cleaning up resources');
            cleanup();
        }
    }, [currentVoiceChannelId, cleanup]);

    const contextValue = useMemo<TMediaProvider>(
        () => ({
            loading,
            connectionStatus,
            getOrCreateRefs,
            getConsumerCodec,
            isSimulcastConsumer,
            getStreamQualityLayers,
            getStreamQuality,
            setStreamQuality,
            pauseConsumer,
            resumeConsumer,
            init,

            toggleMic,
            toggleSound,
            toggleWebcam,
            toggleScreenShare,
            ownVoiceState,

            localAudioStream,
            localVideoStream,
            localScreenShareStream,
            localScreenShareAudioStream,

            remoteUserStreams
        }),
        [
            loading,
            connectionStatus,
            getOrCreateRefs,
            getConsumerCodec,
            isSimulcastConsumer,
            getStreamQualityLayers,
            getStreamQuality,
            setStreamQuality,
            pauseConsumer,
            resumeConsumer,
            init,

            toggleMic,
            toggleSound,
            toggleWebcam,
            toggleScreenShare,
            ownVoiceState,

            localAudioStream,
            localVideoStream,
            localScreenShareStream,
            localScreenShareAudioStream,
            remoteUserStreams
        ]
    );

    return (
        <MediaProviderContext.Provider value={contextValue}>
            <MediaStatsContext.Provider value={transportStats}>
                <MediaControlProvider>
                    <div className="relative">
                        <SpeakingDetector />
                        {/* previews are for people outside the call
                            hovering a streamer: a temp room has no outside */}
                        {!isInTempRoom && (
                            <>
                                <StreamPreviewUploader
                                    stream={localScreenShareStream}
                                    kind={StreamKind.SCREEN}
                                />
                                <StreamPreviewUploader
                                    stream={localVideoStream}
                                    kind={StreamKind.VIDEO}
                                />
                            </>
                        )}
                        <FloatingPinnedCard
                            remoteUserStreams={remoteUserStreams}
                            localScreenShareStream={localScreenShareStream}
                            localVideoStream={localVideoStream}
                        />
                        {children}
                    </div>
                </MediaControlProvider>
            </MediaStatsContext.Provider>
        </MediaProviderContext.Provider>
    );
});

export { MediaProvider };
