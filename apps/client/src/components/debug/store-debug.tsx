import type { IRootState } from '@/features/store';
import { logDebug } from '@/helpers/browser-logger';
import { isDebug } from '@/helpers/is-debug';
import { useSelector } from 'react-redux';

// Logs the server state on each change, in debug mode. Outside of it the
// selector has nothing to hand back, so this never re-renders: it is
// mounted for everyone, and the state changes on every event.
const StoreDebug = () => {
    const server = useSelector((state: IRootState) =>
        isDebug() ? state.server : undefined
    );

    logDebug('Server State', server);

    return null;
};

export { StoreDebug };
