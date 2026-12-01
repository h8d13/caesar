import { logDebug } from '@/helpers/browser-logger';

// A tRPC subscription route as seen from here. Its subscribe has two
// forms, taking callbacks (the one used below) or returning an async
// iterator of the events: both are spelled out because the payload type
// is inferred from the second.
type TEventRoute<TData> = {
    subscribe: {
        (
            input: undefined,
            handlers: {
                onData: (data: TData) => void;
                onError: (error: unknown) => void;
            }
        ): { unsubscribe: () => void };
        (input: undefined): AsyncIterable<TData>;
    };
};

// Subscribes `handler` to one server event and returns the unsubscribe.
// Every event is logged in debug mode, a failed subscription always.
// `name` is the route's path (users.onJoin), for those logs.
const onEvent = <TData>(
    name: string,
    route: TEventRoute<TData>,
    handler: (data: TData) => void
) => {
    const label = `[EVENTS] ${name}`;
    const subscription = route.subscribe(undefined, {
        onData: (data) => {
            logDebug(label, data);
            handler(data);
        },
        onError: (error) => console.error(`${name} subscription error:`, error)
    });

    return () => subscription.unsubscribe();
};

// one unsubscribe for several; a subscription left out is undefined
const unsubscribeAll =
    (...unsubscribes: ((() => void) | undefined)[]) =>
    () => {
        for (const unsubscribe of unsubscribes) unsubscribe?.();
    };

export { onEvent, unsubscribeAll };
