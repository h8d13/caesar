const DTLN_WORKLET_URL = '/dtln/dtln-processor.js';
const DTLN_WORKLET_NAME = 'DtlnProcessor';
const DTLN_READY_TIMEOUT_MS = 10000;
// Cache API bucket the bundle used to be copied into; deleted on first load
const DTLN_LEGACY_CACHE_NAME = 'dtln-worklet-v3';

type TDTLNWorkletAvailability = {
    available: boolean;
    reason?: string;
};

const availabilitySubscribers = new Set<() => void>();
let runtimeUnavailableReason: string | undefined;
let availabilitySnapshotCache: TDTLNWorkletAvailability | null = null;

const notifyAvailabilitySubscribers = () => {
    availabilitySubscribers.forEach((listener) => listener());
};

const isDTLNWorkletSupported = () => {
    if (typeof window === 'undefined') return false;

    return (
        typeof window.AudioWorkletNode !== 'undefined' &&
        typeof window.AudioContext !== 'undefined' &&
        'audioWorklet' in window.AudioContext.prototype &&
        typeof WebAssembly !== 'undefined'
    );
};

const subscribeDTLNWorkletAvailability = (listener: () => void) => {
    availabilitySubscribers.add(listener);

    return () => {
        availabilitySubscribers.delete(listener);
    };
};

const getDTLNWorkletAvailabilitySnapshot = (): TDTLNWorkletAvailability => {
    const nextSnapshot: TDTLNWorkletAvailability = !isDTLNWorkletSupported()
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

const markDTLNWorkletUnavailable = (reason: string) => {
    if (runtimeUnavailableReason) return;

    runtimeUnavailableReason = reason;
    notifyAvailabilitySubscribers();
};

let legacyCacheDropped = false;

const dropLegacyDTLNCache = () => {
    if (legacyCacheDropped || typeof caches === 'undefined') return;

    legacyCacheDropped = true;
    // best effort: storage can be blocked (private mode)
    caches.delete(DTLN_LEGACY_CACHE_NAME).catch(() => {});
};

const workletLoadPromises = new WeakMap<BaseAudioContext, Promise<void>>();

const ensureDTLNWorkletLoaded = async (audioContext: AudioContext) => {
    if (!isDTLNWorkletSupported()) {
        throw new Error(
            'AudioWorklet or WebAssembly is not supported in this browser.'
        );
    }

    let loadPromise = workletLoadPromises.get(audioContext);

    if (!loadPromise) {
        // Loaded straight from its URL: the HTTP cache keeps the 4MB bundle
        // across page loads and revalidates it by ETag, so a new build is
        // picked up without a cache key to bump. A failed load is not
        // remembered past this context, the next one fetches again.
        loadPromise = audioContext.audioWorklet.addModule(DTLN_WORKLET_URL);
        workletLoadPromises.set(audioContext, loadPromise);
        dropLegacyDTLNCache();
    }

    await loadPromise;
};

const waitForDTLNReady = (node: AudioWorkletNode) =>
    new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
            reject(new Error('DTLN worklet initialization timed out'));
        }, DTLN_READY_TIMEOUT_MS);

        const handler = (event: MessageEvent) => {
            if (
                typeof event.data === 'string' &&
                event.data.startsWith('ready:')
            ) {
                clearTimeout(timeout);
                node.port.removeEventListener('message', handler);
                resolve();
            }
        };

        node.port.addEventListener('message', handler);
        node.port.start();

        node.onprocessorerror = (e) => {
            clearTimeout(timeout);
            reject(e);
        };
    });

// Caller is expected to create the AudioContext at 16kHz so the worklet
// runs its native (zero-resample) fast path. Returns a node that can be
// inserted in-chain alongside other 16k-tolerant nodes (gate is amplitude
// based, so it works at any rate).
const createDTLNWorkletNode = async (
    audioContext: AudioContext
): Promise<AudioWorkletNode> => {
    await ensureDTLNWorkletLoaded(audioContext);

    const node = new AudioWorkletNode(audioContext, DTLN_WORKLET_NAME);

    await waitForDTLNReady(node);

    return node;
};

export {
    createDTLNWorkletNode,
    getDTLNWorkletAvailabilitySnapshot,
    isDTLNWorkletSupported,
    markDTLNWorkletUnavailable,
    subscribeDTLNWorkletAvailability
};
