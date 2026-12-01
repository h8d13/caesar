// One publish hands the same payload object to every listener of a topic,
// and every connected socket has one: whatever a listener looks up about
// an event would run once per socket. Wrapped in this, the lookup runs for
// the first listener and the others share its result.
const oncePerEvent = <TData extends object, TResult>(
  resolve: (data: TData) => Promise<TResult>
) => {
  const results = new WeakMap<object, Promise<TResult>>();

  return (data: TData) => {
    let result = results.get(data);

    if (!result) results.set(data, (result = resolve(data)));

    return result;
  };
};

export { oncePerEvent };
