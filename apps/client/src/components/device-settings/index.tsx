import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { SettingsFooterActions } from '@/components/server-screens/settings-footer-actions';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { usePublicServerSettings } from '@/features/server/hooks';
import { leaveVoice } from '@/features/server/voice/actions';
import {
    AUDIO_BITRATES_KBPS,
    getDefaultMicrophoneBitrateKbps,
    getValidAudioBitrateKbps,
    MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
} from '@/helpers/audio-gate';
import {
    getDTLNWorkletAvailabilitySnapshot,
    subscribeDTLNWorkletAvailability
} from '@/helpers/audio-worklet/dtln-worklet';
import {
    getNoiseGateWorkletAvailabilitySnapshot,
    subscribeNoiseGateWorkletAvailability
} from '@/helpers/audio-worklet/noise-gate-worklet';
import {
    getRNNoiseWorkletAvailabilitySnapshot,
    subscribeRNNoiseWorkletAvailability
} from '@/helpers/audio-worklet/rnnoise-worklet';
import { useForm } from '@/hooks/use-form';
import { useLatestCallback } from '@/hooks/use-latest-callback';
import { NoiseSuppressionMode, type Resolution, VideoCodec } from '@/types';
import { DEFAULT_BITRATE, DEFAULT_WEBCAM_BITRATE } from '@caesar/shared';
import {
    Alert,
    AlertDescription,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Group,
    LoadingCard,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Separator,
    Slider,
    Switch
} from '@caesar/ui';
import { filesize } from 'filesize';
import { Info } from 'lucide-react';
import {
    memo,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useSyncExternalStore
} from 'react';
import { toast } from 'sonner';
import { useAvailableDevices } from './hooks/use-available-devices';
import { useMicrophoneTest } from './hooks/use-microphone-test';
import { useWebcamTest } from './hooks/use-webcam-test';
import { MicrophoneTestLevelBar } from './microphone-test-level-bar';
import ResolutionFpsControl from './resolution-fps-control';

const DEFAULT_NAME = 'default';

type TDevicesProps = {
    // Cancel: whoever hosts the panel decides what closing it means (the
    // user settings screen for a member, the guest view for a guest)
    onClose: () => void;
};

// Device settings live in this browser only (DevicesProvider, local
// storage): nothing here talks to the server, so the panel works without a
// session.
const Devices = memo(({ onClose }: TDevicesProps) => {
    const currentVoiceChannelId = useCurrentVoiceChannelId();
    const settings = usePublicServerSettings();
    const {
        inputDevices,
        playbackDevices,
        videoDevices,
        loading: availableDevicesLoading,
        loadDevices
    } = useAvailableDevices();
    const { devices, saveDevices, loading: devicesLoading } = useDevices();
    const { values, onChange } = useForm(devices);
    const noiseGateWorkletAvailability = useSyncExternalStore(
        subscribeNoiseGateWorkletAvailability,
        getNoiseGateWorkletAvailabilitySnapshot,
        getNoiseGateWorkletAvailabilitySnapshot
    );
    const isNoiseGateAvailable = noiseGateWorkletAvailability.available;
    const rnnoiseWorkletAvailability = useSyncExternalStore(
        subscribeRNNoiseWorkletAvailability,
        getRNNoiseWorkletAvailabilitySnapshot,
        getRNNoiseWorkletAvailabilitySnapshot
    );
    const isRNNoiseAvailable = rnnoiseWorkletAvailability.available;
    const dtlnWorkletAvailability = useSyncExternalStore(
        subscribeDTLNWorkletAvailability,
        getDTLNWorkletAvailabilitySnapshot,
        getDTLNWorkletAvailabilitySnapshot
    );
    const isDTLNAvailable = dtlnWorkletAvailability.available;
    const {
        testAudioRef,
        permissionState,
        isTesting,
        getAudioLevelSnapshot,
        error: microphoneTestError,
        requestPermission,
        startTest,
        stopTest
    } = useMicrophoneTest({
        microphoneId: values.microphoneId,
        playbackId: values.playbackId,
        autoGainControl: values.autoGainControl,
        echoCancellation: values.echoCancellation,
        // the test has no RNNoise/DTLN stage: any mode but off is heard
        // through the browser's suppressor
        noiseSuppression:
            values.noiseSuppressionMode !== NoiseSuppressionMode.NONE,
        noiseGateEnabled: values.noiseGateEnabled,
        noiseGateThresholdDb:
            values.noiseGateThresholdDb ?? MICROPHONE_GATE_DEFAULT_THRESHOLD_DB
    });
    const {
        testVideoRef,
        isStarting: isVideoStarting,
        isTesting: isVideoTesting,
        isPreviewReady: isVideoPreviewReady,
        error: webcamTestError,
        startTest: startVideoTest,
        stopTest: stopVideoTest
    } = useWebcamTest({
        webcamId: values.webcamId,
        webcamResolution: values.webcamResolution,
        webcamFramerate: values.webcamFramerate
    });

    const saveDeviceSettings = useLatestCallback(() => {
        saveDevices(values);
        toast.success('Device settings saved');
    });

    // Device settings (codec, simulcast, resolution, etc.) only bind when a
    // producer is created on join, so editing them is incompatible with an
    // active call. Leave the channel on entry; changes then apply cleanly on
    // the next join. leaveVoice no-ops when not connected.
    useEffect(() => {
        if (currentVoiceChannelId) {
            void leaveVoice({ reason: 'open_device_settings' });
        }
    }, [currentVoiceChannelId]);
    const didPrimeDevicesOnGrantedRef = useRef(false);

    const requestMicrophonePermission = useCallback(async () => {
        await requestPermission();
        await loadDevices();
    }, [requestPermission, loadDevices]);

    const startWebcamTest = useCallback(async () => {
        const didStart = await startVideoTest();
        if (!didStart) return;

        await loadDevices();
    }, [startVideoTest, loadDevices]);

    useEffect(() => {
        if (permissionState !== 'granted') {
            didPrimeDevicesOnGrantedRef.current = false;
            return;
        }

        if (didPrimeDevicesOnGrantedRef.current) return;
        didPrimeDevicesOnGrantedRef.current = true;

        void loadDevices();
    }, [permissionState, requestPermission, loadDevices]);

    const hasMicrophones = inputDevices.length > 0;

    const maxBitrate = useMemo(
        () =>
            settings?.webRtcMaxBitrate ? settings.webRtcMaxBitrate / 1000 : 0,
        [settings?.webRtcMaxBitrate]
    );

    if (availableDevicesLoading || devicesLoading) {
        return <LoadingCard className="h-[600px]" />;
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Devices</CardTitle>
                <CardDescription>
                    Manage your peripheral devices and their settings.
                </CardDescription>
                <SettingsFooterActions
                    onSave={saveDeviceSettings}
                    onCancel={onClose}
                    loading={false}
                />
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="space-y-6">
                    <Group label="Playback">
                        <Select
                            onValueChange={(value) =>
                                onChange('playbackId', value)
                            }
                            value={values.playbackId}
                            disabled={playbackDevices.length === 0}
                        >
                            <SelectTrigger className="w-full sm:w-92">
                                <SelectValue placeholder="Select the output device" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    {playbackDevices.map((device) => (
                                        <SelectItem
                                            key={device?.deviceId}
                                            value={
                                                device?.deviceId || DEFAULT_NAME
                                            }
                                        >
                                            {device?.label.trim() ||
                                                'Default Output'}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </Group>

                    <Group label="Microphone">
                        <div className="space-y-4">
                            <Select
                                onValueChange={(value) =>
                                    onChange('microphoneId', value)
                                }
                                value={values.microphoneId}
                                disabled={inputDevices.length === 0}
                            >
                                <SelectTrigger className="w-full sm:w-92">
                                    <SelectValue placeholder="Select the input device" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectGroup>
                                        {inputDevices.map((device) => (
                                            <SelectItem
                                                key={device?.deviceId}
                                                value={
                                                    device?.deviceId ||
                                                    DEFAULT_NAME
                                                }
                                            >
                                                {device?.label.trim() ||
                                                    'Default Microphone'}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>

                            <div className="grid grid-cols-2 gap-4 sm:flex sm:items-center">
                                <Group label="Echo cancellation">
                                    <Switch
                                        checked={values.echoCancellation}
                                        onCheckedChange={(checked) =>
                                            onChange(
                                                'echoCancellation',
                                                checked
                                            )
                                        }
                                    />
                                </Group>

                                <Group label="Gain control">
                                    <Switch
                                        checked={values.autoGainControl}
                                        onCheckedChange={(checked) =>
                                            onChange('autoGainControl', checked)
                                        }
                                    />
                                </Group>

                                <Group label="Noise gate">
                                    <Switch
                                        checked={values.noiseGateEnabled}
                                        disabled={!isNoiseGateAvailable}
                                        onCheckedChange={(checked) =>
                                            onChange(
                                                'noiseGateEnabled',
                                                checked
                                            )
                                        }
                                    />
                                </Group>

                                <Group label="Stereo input">
                                    <Switch
                                        checked={
                                            values.stereoInput &&
                                            values.noiseSuppressionMode !==
                                                NoiseSuppressionMode.DTLN
                                        }
                                        disabled={
                                            values.noiseSuppressionMode ===
                                            NoiseSuppressionMode.DTLN
                                        }
                                        onCheckedChange={(checked) => {
                                            onChange('stereoInput', checked);

                                            // move the bitrate along with it,
                                            // unless it was picked by hand
                                            if (
                                                values.microphoneBitrate ===
                                                getDefaultMicrophoneBitrateKbps(
                                                    !checked
                                                )
                                            ) {
                                                onChange(
                                                    'microphoneBitrate',
                                                    getDefaultMicrophoneBitrateKbps(
                                                        checked
                                                    )
                                                );
                                            }
                                        }}
                                    />
                                </Group>
                            </div>

                            <Group label="Audio bitrate">
                                <Select
                                    value={String(
                                        getValidAudioBitrateKbps(
                                            values.microphoneBitrate,
                                            getDefaultMicrophoneBitrateKbps(
                                                values.stereoInput
                                            )
                                        )
                                    )}
                                    onValueChange={(value) =>
                                        onChange(
                                            'microphoneBitrate',
                                            Number(value)
                                        )
                                    }
                                >
                                    <SelectTrigger className="w-full sm:w-40">
                                        <SelectValue placeholder="Select bitrate" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectGroup>
                                            {AUDIO_BITRATES_KBPS.map(
                                                (bitrate) => (
                                                    <SelectItem
                                                        key={bitrate}
                                                        value={String(bitrate)}
                                                    >
                                                        {bitrate} kbps
                                                    </SelectItem>
                                                )
                                            )}
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                            </Group>

                            <Group label="Noise suppression">
                                <Select
                                    value={values.noiseSuppressionMode}
                                    onValueChange={(value) =>
                                        onChange(
                                            'noiseSuppressionMode',
                                            value as NoiseSuppressionMode
                                        )
                                    }
                                >
                                    <SelectTrigger className="w-full sm:w-56">
                                        <SelectValue placeholder="Select mode" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectGroup>
                                            <SelectItem
                                                value={
                                                    NoiseSuppressionMode.NONE
                                                }
                                            >
                                                Off
                                            </SelectItem>
                                            <SelectItem
                                                value={
                                                    NoiseSuppressionMode.BROWSER
                                                }
                                            >
                                                Browser built-in
                                            </SelectItem>
                                            <SelectItem
                                                value={
                                                    NoiseSuppressionMode.RNNOISE
                                                }
                                                disabled={!isRNNoiseAvailable}
                                            >
                                                RNNoise (fast)
                                            </SelectItem>
                                            <SelectItem
                                                value={
                                                    NoiseSuppressionMode.DTLN
                                                }
                                                disabled={!isDTLNAvailable}
                                            >
                                                DTLN (stronger)
                                            </SelectItem>
                                        </SelectGroup>
                                    </SelectContent>
                                </Select>
                            </Group>

                            {!isNoiseGateAvailable && (
                                <p className="text-xs text-muted-foreground">
                                    Noise gate is unavailable. Microphone audio
                                    will be sent without gating.
                                    {noiseGateWorkletAvailability.reason
                                        ? ` ${noiseGateWorkletAvailability.reason}`
                                        : ''}
                                </p>
                            )}

                            {values.noiseSuppressionMode ===
                                NoiseSuppressionMode.RNNOISE &&
                                !isRNNoiseAvailable && (
                                    <p className="text-xs text-muted-foreground">
                                        RNNoise is unavailable, using the
                                        browser's built-in suppression instead.
                                        {rnnoiseWorkletAvailability.reason
                                            ? ` ${rnnoiseWorkletAvailability.reason}`
                                            : ''}
                                    </p>
                                )}

                            {values.noiseSuppressionMode ===
                                NoiseSuppressionMode.DTLN &&
                                !isDTLNAvailable && (
                                    <p className="text-xs text-muted-foreground">
                                        DTLN is unavailable, using the browser's
                                        built-in suppression instead.
                                        {dtlnWorkletAvailability.reason
                                            ? ` ${dtlnWorkletAvailability.reason}`
                                            : ''}
                                    </p>
                                )}
                        </div>
                    </Group>

                    <Group label="Microphone Test">
                        <div className="flex flex-wrap items-center gap-2">
                            {permissionState !== 'granted' && (
                                <Button
                                    variant="outline"
                                    onClick={requestMicrophonePermission}
                                >
                                    Permit Microphone Access
                                </Button>
                            )}

                            {!isTesting ? (
                                <Button
                                    variant="secondary"
                                    onClick={() => void startTest()}
                                    disabled={
                                        permissionState === 'denied' ||
                                        !hasMicrophones
                                    }
                                >
                                    Start Test
                                </Button>
                            ) : (
                                <Button
                                    variant="secondary"
                                    onClick={() => stopTest()}
                                >
                                    Stop Test
                                </Button>
                            )}
                        </div>

                        {currentVoiceChannelId && isTesting && (
                            <p className="text-sm text-muted-foreground">
                                You are temporarily muted and deafened while the
                                test is running.
                            </p>
                        )}

                        <MicrophoneTestLevelBar
                            isTesting={isTesting}
                            noiseGateEnabled={values.noiseGateEnabled}
                            noiseGateControlsDisabled={!isNoiseGateAvailable}
                            noiseGateThresholdDb={values.noiseGateThresholdDb}
                            onThresholdChange={(value) =>
                                onChange('noiseGateThresholdDb', value)
                            }
                            getAudioLevelSnapshot={getAudioLevelSnapshot}
                        />

                        {microphoneTestError && (
                            <Alert variant="destructive">
                                <Info />
                                <AlertDescription>
                                    {microphoneTestError}
                                </AlertDescription>
                            </Alert>
                        )}

                        <audio ref={testAudioRef} className="hidden" />
                    </Group>
                </div>

                <Separator />

                <div className="space-y-6">
                    <Group label="Webcam">
                        <div className="space-y-4">
                            <Select
                                onValueChange={(value) =>
                                    onChange('webcamId', value)
                                }
                                value={values.webcamId}
                                disabled={videoDevices.length === 0}
                            >
                                <SelectTrigger className="w-full max-w-96">
                                    <SelectValue placeholder="Select the input device" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectGroup>
                                        {videoDevices.map((device) => (
                                            <SelectItem
                                                key={device?.deviceId}
                                                value={
                                                    device?.deviceId ||
                                                    DEFAULT_NAME
                                                }
                                            >
                                                {device?.label.trim() ||
                                                    'Default Webcam'}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>

                            <div className="group relative aspect-video w-full max-w-[28rem] overflow-hidden rounded-md border border-border bg-muted/40">
                                <video
                                    ref={testVideoRef}
                                    autoPlay
                                    muted
                                    playsInline
                                    className={`h-full w-full object-cover transition-opacity duration-150 ${
                                        values.mirrorOwnVideo
                                            ? '-scale-x-100'
                                            : ''
                                    } ${isVideoTesting ? 'opacity-100' : 'opacity-0'}`}
                                />

                                {!isVideoTesting && !isVideoStarting && (
                                    <div className="absolute inset-0 flex items-center justify-center">
                                        <Button
                                            variant="secondary"
                                            onClick={() =>
                                                void startWebcamTest()
                                            }
                                        >
                                            Start Video Preview
                                        </Button>
                                    </div>
                                )}

                                {(isVideoStarting ||
                                    (isVideoTesting &&
                                        !isVideoPreviewReady)) && (
                                    <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
                                        Starting camera...
                                    </div>
                                )}

                                {isVideoTesting && (
                                    <div className="pointer-events-none absolute inset-0 flex items-start justify-end p-3 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                                        <Button
                                            variant="secondary"
                                            className="pointer-events-auto"
                                            onClick={stopVideoTest}
                                        >
                                            Stop Video Preview
                                        </Button>
                                    </div>
                                )}
                            </div>

                            {webcamTestError && (
                                <Alert variant="destructive">
                                    <Info />
                                    <AlertDescription>
                                        {webcamTestError}
                                    </AlertDescription>
                                </Alert>
                            )}

                            <ResolutionFpsControl
                                framerate={values.webcamFramerate}
                                resolution={values.webcamResolution}
                                onFramerateChange={(value) =>
                                    onChange('webcamFramerate', value)
                                }
                                onResolutionChange={(value) =>
                                    onChange(
                                        'webcamResolution',
                                        value as Resolution
                                    )
                                }
                            />

                            <div className="flex flex-col gap-2">
                                <span className="text-sm font-medium">
                                    Max Bitrate
                                </span>
                                <Slider
                                    className="max-w-96"
                                    min={200}
                                    max={maxBitrate}
                                    step={100}
                                    value={[
                                        values.webcamBitrate ??
                                            DEFAULT_WEBCAM_BITRATE
                                    ]}
                                    onValueChange={([value]) =>
                                        onChange('webcamBitrate', value)
                                    }
                                    rightSlot={
                                        <span className="text-sm text-muted-foreground w-20 text-right">
                                            {filesize(
                                                (values.webcamBitrate ??
                                                    DEFAULT_WEBCAM_BITRATE) *
                                                    125,
                                                { bits: true }
                                            )}
                                            /s
                                        </span>
                                    }
                                />
                            </div>

                            <Group label="Mirror own video">
                                <Switch
                                    checked={values.mirrorOwnVideo}
                                    onCheckedChange={(checked) =>
                                        onChange('mirrorOwnVideo', checked)
                                    }
                                />
                            </Group>

                            <Group
                                label="Simulcast"
                                description="Send video and screen share in multiple quality layers so viewers on slower connections get a smoother stream."
                            >
                                <Switch
                                    checked={values.simulcastEnabled}
                                    onCheckedChange={(checked) =>
                                        onChange('simulcastEnabled', checked)
                                    }
                                />
                            </Group>

                            <Group label="Screen Sharing">
                                <div className="flex flex-col gap-2 sm:flex-row sm:gap-0">
                                    <ResolutionFpsControl
                                        framerate={values.screenFramerate}
                                        resolution={values.screenResolution}
                                        onFramerateChange={(value) =>
                                            onChange('screenFramerate', value)
                                        }
                                        onResolutionChange={(value) =>
                                            onChange(
                                                'screenResolution',
                                                value as Resolution
                                            )
                                        }
                                    />

                                    <div className="flex flex-col gap-1 sm:ml-2">
                                        <span className="text-sm font-medium">
                                            Codec
                                        </span>
                                        <Select
                                            value={
                                                values.screenCodec ??
                                                VideoCodec.AUTO
                                            }
                                            onValueChange={(value) =>
                                                onChange(
                                                    'screenCodec',
                                                    value as VideoCodec
                                                )
                                            }
                                        >
                                            <SelectTrigger className="w-full sm:w-40">
                                                <SelectValue placeholder="Select codec" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem
                                                        value={VideoCodec.AUTO}
                                                    >
                                                        Auto
                                                    </SelectItem>
                                                    <SelectItem
                                                        value={VideoCodec.VP8}
                                                    >
                                                        VP8
                                                    </SelectItem>
                                                    <SelectItem
                                                        value={VideoCodec.VP9}
                                                    >
                                                        VP9
                                                    </SelectItem>
                                                    <SelectItem
                                                        value={VideoCodec.H264}
                                                    >
                                                        H264
                                                    </SelectItem>
                                                    <SelectItem
                                                        value={VideoCodec.AV1}
                                                    >
                                                        AV1
                                                    </SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>

                                <div className="flex flex-col gap-2">
                                    <span className="text-sm font-medium">
                                        Max Bitrate
                                    </span>

                                    <Slider
                                        className="max-w-96"
                                        min={200}
                                        max={maxBitrate}
                                        step={100}
                                        value={[
                                            values.screenBitrate ??
                                                DEFAULT_BITRATE
                                        ]}
                                        onValueChange={([value]) =>
                                            onChange('screenBitrate', value)
                                        }
                                        rightSlot={
                                            <span className="text-sm text-muted-foreground w-20 text-right">
                                                {filesize(
                                                    (values.screenBitrate ??
                                                        DEFAULT_BITRATE) * 125,
                                                    {
                                                        bits: true
                                                    }
                                                )}
                                                /s
                                            </span>
                                        }
                                    />
                                </div>

                                <div className="flex flex-col gap-2">
                                    <span className="text-sm font-medium">
                                        Screen share audio bitrate
                                    </span>
                                    <Select
                                        value={String(
                                            getValidAudioBitrateKbps(
                                                values.screenAudioBitrate
                                            )
                                        )}
                                        onValueChange={(value) =>
                                            onChange(
                                                'screenAudioBitrate',
                                                Number(value)
                                            )
                                        }
                                    >
                                        <SelectTrigger className="w-full sm:w-40">
                                            <SelectValue placeholder="Select bitrate" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                {AUDIO_BITRATES_KBPS.map(
                                                    (bitrate) => (
                                                        <SelectItem
                                                            key={bitrate}
                                                            value={String(
                                                                bitrate
                                                            )}
                                                        >
                                                            {bitrate} kbps
                                                        </SelectItem>
                                                    )
                                                )}
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <span className="text-sm text-muted-foreground">
                                    These screen sharing settings are best
                                    effort and may not be supported on all
                                    platforms or browsers, which means that in
                                    some cases the actual resolution, framerate
                                    or codec used may differ from the selected
                                    ones. In the end, is up to the browser to
                                    handle the screen sharing stream in the best
                                    way possible, based on the current system
                                    performance and network conditions.
                                </span>
                            </Group>
                        </div>
                    </Group>
                </div>
            </CardContent>
        </Card>
    );
});

export { Devices };
