import {
    createDeepFilterNetAudioWorklet,
    type DeepFilterNetAudioWorkletHandle
} from '@workadventure/noise-suppression/deepfilternet';

type TDeepFilterNetWorkletAvailability = {
    available: boolean;
    reason?: string;
};

type TDeepFilterNetWorkletConfig = {
    // the machine cannot run the model in real time (load = share of real
    // time spent): the node keeps running, the audio crackles
    onOverload?: (load: number) => void;
};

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

// Caller is expected to create the AudioContext at 48kHz, the only rate
// DeepFilterNet3 runs at (the package throws otherwise). The package fetches
// its own worklet, Wasm and model (about 12MB, HTTP-cached) on the first
// call, and resolves here only once the model is loaded: a rejected promise
// means nothing was inserted in the chain. The returned handle owns the
// node, dispose() it rather than disconnecting the node directly.
const createDeepFilterNetWorkletNode = async (
    audioContext: AudioContext,
    config: TDeepFilterNetWorkletConfig = {}
): Promise<DeepFilterNetAudioWorkletHandle> => {
    if (!isDeepFilterNetWorkletSupported()) {
        throw new Error(
            'AudioWorklet or WebAssembly is not supported in this browser.'
        );
    }

    const handle = await createDeepFilterNetAudioWorklet(audioContext, {
        onOverload: config.onOverload
    });

    try {
        await handle.ready;
    } catch (error) {
        handle.dispose();

        throw error;
    }

    return handle;
};

export {
    createDeepFilterNetWorkletNode,
    getDeepFilterNetWorkletAvailabilitySnapshot,
    isDeepFilterNetWorkletSupported,
    markDeepFilterNetWorkletUnavailable,
    subscribeDeepFilterNetWorkletAvailability
};
export type { DeepFilterNetAudioWorkletHandle };
