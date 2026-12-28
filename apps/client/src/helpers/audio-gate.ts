const MICROPHONE_LEVEL_METER_MIN_DB = -70;
const MICROPHONE_LEVEL_METER_MAX_DB = 0;
const MICROPHONE_GATE_DEFAULT_THRESHOLD_DB = -48;
const MICROPHONE_GATE_CLOSE_HOLD_MS = 100;
const MICROPHONE_TEST_LEVEL_SAMPLE_INTERVAL_MS = 20;
const MICROPHONE_NOISE_GATE_WORKLET_NAME = 'caesar-noise-gate';
const MICROPHONE_AUDIO_METER_WORKLET_NAME = 'caesar-audio-meter';
const RNNOISE_WORKLET_NAME = 'caesar-rnnoise';
// Opus targets offered for the microphone and for screen share audio
const AUDIO_BITRATES_KBPS = [64, 96, 128, 192, 256, 320];
// screen share audio is stereo (music, game sound)
const DEFAULT_AUDIO_BITRATE_KBPS = 128;
// mono speech is transparent well below this; a stereo mic gets the
// stereo default
const DEFAULT_MICROPHONE_BITRATE_KBPS = 64;

const getDefaultMicrophoneBitrateKbps = (stereo: boolean) =>
    stereo ? DEFAULT_AUDIO_BITRATE_KBPS : DEFAULT_MICROPHONE_BITRATE_KBPS;

// saved settings from before the pickers, or edited by hand
const getValidAudioBitrateKbps = (
    bitrate: number | undefined,
    fallback = DEFAULT_AUDIO_BITRATE_KBPS
) =>
    bitrate !== undefined && AUDIO_BITRATES_KBPS.includes(bitrate)
        ? bitrate
        : fallback;

const clampMicrophoneDecibels = (decibels: number) =>
    Math.max(
        MICROPHONE_LEVEL_METER_MIN_DB,
        Math.min(MICROPHONE_LEVEL_METER_MAX_DB, decibels)
    );

const microphoneDecibelsToPercent = (decibels: number) =>
    ((clampMicrophoneDecibels(decibels) - MICROPHONE_LEVEL_METER_MIN_DB) /
        (MICROPHONE_LEVEL_METER_MAX_DB - MICROPHONE_LEVEL_METER_MIN_DB)) *
    100;

export {
    AUDIO_BITRATES_KBPS,
    DEFAULT_AUDIO_BITRATE_KBPS,
    DEFAULT_MICROPHONE_BITRATE_KBPS,
    getDefaultMicrophoneBitrateKbps,
    getValidAudioBitrateKbps,
    MICROPHONE_AUDIO_METER_WORKLET_NAME,
    MICROPHONE_GATE_CLOSE_HOLD_MS,
    MICROPHONE_GATE_DEFAULT_THRESHOLD_DB,
    MICROPHONE_LEVEL_METER_MAX_DB,
    MICROPHONE_LEVEL_METER_MIN_DB,
    MICROPHONE_NOISE_GATE_WORKLET_NAME,
    MICROPHONE_TEST_LEVEL_SAMPLE_INTERVAL_MS,
    RNNOISE_WORKLET_NAME,
    clampMicrophoneDecibels,
    microphoneDecibelsToPercent
};
