import { useEffect, useState } from 'react';

/**
 * Debounce fast user input (search bars, filter queries) cleanly to reduce filtering work
 * during rapid typing without delaying initial empty/reset states.
 */
export function useDebouncedValue<T>(value: T, delayMs = 180): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    if (value === '' || delayMs <= 0) {
      setDebounced(value);
      return;
    }
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}
