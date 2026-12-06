import { useEffect, useState } from "react";

export function useMapMotion() {
  const [override, setOverride] = useState<boolean | null>(null);
  const [reduce, setReduce] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduce(preference.matches);
    preference.addEventListener("change", change);
    return () => preference.removeEventListener("change", change);
  }, []);
  const playing = override ?? !reduce;
  return { playing, toggle: () => setOverride(!playing) };
}
