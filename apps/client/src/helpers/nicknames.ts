import {
    getLocalStorageItemAsJSON,
    LocalStorageKey,
    setLocalStorageItemAsJSON
} from './storage';

type NicknameMap = Record<number, string>;

// render-time readers subscribe (useNickname): a plain getNickname call
// is memoized by the React Compiler and never sees a later write
const listeners = new Set<() => void>();

const subscribeNicknames = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

// Parsed once, not on every read: a name is resolved per user on each
// member list sort and for every rendered username.
let cached: NicknameMap | undefined;

const notify = () => {
    for (const listener of listeners) listener();
};

const writeNicknameMap = (map: NicknameMap) => {
    cached = map;
    setLocalStorageItemAsJSON(LocalStorageKey.NICKNAMES, map);
    notify();
};

const getNicknameMap = (): NicknameMap =>
    (cached ??= getLocalStorageItemAsJSON<NicknameMap>(
        LocalStorageKey.NICKNAMES,
        {}
    )!);

// another tab wrote (or cleared) the nicknames: read them again
if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
        if (event.key !== null && event.key !== LocalStorageKey.NICKNAMES) {
            return;
        }

        cached = undefined;
        notify();
    });
}

const getNickname = (userId: number): string | null => {
    const map = getNicknameMap();
    return map[userId] ?? null;
};

const setNickname = (userId: number, nickname: string): void => {
    const map = getNicknameMap();
    map[userId] = nickname;
    writeNicknameMap(map);
};

const removeNickname = (userId: number): void => {
    const map = getNicknameMap();
    delete map[userId];
    writeNicknameMap(map);
};

export { getNickname, removeNickname, setNickname, subscribeNicknames };
