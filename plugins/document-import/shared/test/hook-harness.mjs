// Exercise the screen hooks without loading the Host or a browser.
export function mountHook(useHook) {
  const slots = [], effects = [];
  let index = 0;
  const React = {
    useRef(value) { return slots[index++] ??= { current: value }; },
    useState(value) {
      const slot = React.useRef(value);
      return [slot.current, next => { slot.current = typeof next === "function" ? next(slot.current) : next; }];
    },
    useCallback(callback) { return React.useRef(callback).current; },
    useEffect(effect, deps) {
      const slot = React.useRef(null);
      if (slot.current && deps.every((value, i) => Object.is(value, slot.current.deps[i]))) return;
      const previous = slot.current;
      slot.current = { deps, cleanup: null };
      const current = slot.current;
      effects.push(() => { previous?.cleanup?.(); current.cleanup = effect(); });
    },
  };
  return () => {
    index = 0;
    const result = useHook(React);
    for (const effect of effects.splice(0)) effect();
    return result;
  };
}
