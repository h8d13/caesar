import deepFilterNetGlobalsShimUrl from '@/audio-worklets/deepfilternet-globals-shim.js?url';
import deepFilterNetWasmUrl from '@lofcz/deepfilternet-web/df_bg.wasm?url';
import deepFilterNetProcessorUrl from '@lofcz/deepfilternet-web/worklet?url';

// registered by the package's worklet
const DEEPFILTERNET_WORKLET_NAME = 'deepfilternet-processor';
// Most the model may attenuate, in dB. Unlimited (100, the package default)
// gates the background to silence between words, which is heard as dropouts
// and a metallic voice; the noise gate after it handles the pauses.
const DEEPFILTERNET_ATTENUATION_LIMIT_DB = 30;

type TDeepFilterNetWorkletAvailability = {
    available: boolean;
    reason?: string;
};

const workletLoadPromises = new WeakMap<BaseAudioContext, Promise<void>>();
const availabilitySubscribers = new Set<() => void>();
let runtimeUnavailableReason: string | undefined;
let availabilitySnapshotCache: TDeepFilterNetWorkletAvailability | null = null;

const notifyAvailabilitySubscribers = () => {
    availabilitySubscribers.forEach((listener) => listener());
};

const isDeepFilterNetWorkletSupported = () => {
    if (typeof window === 'undefined') return false;

    return (
        typeof window.AudioWorkletNode !== 'undefined' &&
        typeof window.AudioContext !== 'undefined' &&
        'audioWorklet' in window.AudioContext.prototype &&
        typeof WebAssembly !== 'undefined'
    );
};

const subscribeDeepFilterNetWorkletAvailability = (listener: () => void) => {
    availabilitySubscribers.add(listener);

    return () => {
        availabilitySubscribers.delete(listener);
    };
};

const getDeepFilterNetWorkletAvailabilitySnapshot =
    (): TDeepFilterNetWorkletAvailability => {
        const nextSnapshot: TDeepFilterNetWorkletAvailability =
            !isDeepFilterNetWorkletSupported()
                ? {
                      available: false,
                      reason: 'This browser does not support AudioWorklet or WebAssembly.'
                  }
                : runtimeUnavailableReason
                  ? {
                        available: false,
                        reason: runtimeUnavailableReason
                    }
                  : { available: true };

        if (
            availabilitySnapshotCache &&
            availabilitySnapshotCache.available === nextSnapshot.available &&
            availabilitySnapshotCache.reason === nextSnapshot.reason
        ) {
            return availabilitySnapshotCache;
        }

        availabilitySnapshotCache = nextSnapshot;

        return availabilitySnapshotCache;
    };

const markDeepFilterNetWorkletUnavailable = (reason: string) => {
    if (runtimeUnavailableReason) return;

    runtimeUnavailableReason = reason;
    notifyAvailabilitySubscribers();
};

const ensureDeepFilterNetWorkletLoaded = async (audioContext: AudioContext) => {
    let loadPromise = workletLoadPromises.get(audioContext);

    if (!loadPromise) {
        // two modules, one global scope: the shim has to run first
        loadPromise = audioContext.audioWorklet
            .addModule(deepFilterNetGlobalsShimUrl)
            .then(() =>
                audioContext.audioWorklet.addModule(deepFilterNetProcessorUrl)
            );
        workletLoadPromises.set(audioContext, loadPromise);
    }

    await loadPromise;
};

// The model weights are baked into the Wasm (34MB, about a third of that on
// the wire, HTTP-cached). Compiled once per page: a WebAssembly.Module can be
// handed to any number of worklets. A failed load is not remembered.
let wasmModulePromise: Promise<WebAssembly.Module> | null = null;

const loadDeepFilterNetWasmModule = () => {
    wasmModulePromise ??= (async () => {
        const response = await fetch(deepFilterNetWasmUrl);

        if (!response.ok) {
            throw new Error(
                `Failed to fetch DeepFilterNet WASM: ${response.status}`
            );
        }

        return WebAssembly.compile(await response.arrayBuffer());
    })().catch((error: unknown) => {
        wasmModulePromise = null;

        throw error;
    });

    return wasmModulePromise;
};

// Caller is expected to create the AudioContext at 48kHz, the only rate
// DeepFilterNet3 runs at. The processor instantiates the Wasm in its
// constructor and reports nothing back: if that fails it passes the
// microphone through untouched, which cannot be detected from here.
const createDeepFilterNetWorkletNode = async (
    audioContext: AudioContext
): Promise<AudioWorkletNode> => {
    if (!isDeepFilterNetWorkletSupported()) {
        throw new Error(
            'AudioWorklet or WebAssembly is not supported in this browser.'
        );
    }

    const [wasmModule] = await Promise.all([
        loadDeepFilterNetWasmModule(),
        ensureDeepFilterNetWorkletLoaded(audioContext)
    ]);

    return new AudioWorkletNode(audioContext, DEEPFILTERNET_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        outputChannelCount: [1],
        processorOptions: {
            wasmModule,
            attenuationLimit: DEEPFILTERNET_ATTENUATION_LIMIT_DB
        }
    });
};

export {
    createDeepFilterNetWorkletNode,
    getDeepFilterNetWorkletAvailabilitySnapshot,
    isDeepFilterNetWorkletSupported,
    markDeepFilterNetWorkletUnavailable,
    subscribeDeepFilterNetWorkletAvailability
};
