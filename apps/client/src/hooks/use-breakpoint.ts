import { useSyncExternalStore } from 'react';

const createMinWidthHook = (minWidth: number) => {
    const query = window.matchMedia(`(min-width: ${minWidth}px)`);

    const subscribe = (callback: () => void) => {
        query.addEventListener('change', callback);
        return () => query.removeEventListener('change', callback);
    };

    return () => useSyncExternalStore(subscribe, () => query.matches);
};

// tailwind md / lg. Below md the channels sidebar is the mobile overlay,
// below lg the members sidebar is, so the top-bar toggles need to know
// which one to drive.
const useIsMdUp = createMinWidthHook(768);
const useIsLgUp = createMinWidthHook(1024);

export { useIsLgUp, useIsMdUp };
