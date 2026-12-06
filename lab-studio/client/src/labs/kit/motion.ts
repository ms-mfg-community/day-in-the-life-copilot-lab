import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether the reader asked for reduced motion. It is false while rendering, so the server's markup and the first paint
 * agree, then read from matchMedia in an effect and kept current if the setting changes while the page is open. The
 * stylesheet answers the same query for the transitions it owns; this is for the parts that are script, such as the
 * attribute the stepper stamps on itself so a test or a stylesheet can see what it decided.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(QUERY);
    setReduced(query.matches);
    const onChange = (event: MediaQueryListEvent): void => setReduced(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
