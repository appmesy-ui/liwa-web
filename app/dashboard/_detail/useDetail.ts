import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Period, Range, periodOf } from "@/lib/ranges";

/** El periodo va en la dirección. Sin fechas, las últimas 24 horas. */
export function usePeriod() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const from = params.get("from");
  const to = params.get("to");
  const period = useMemo<Period | null>(() => (from && to ? { from, to } : null), [from, to]);
  const choose = useCallback((range: Range) => {
    const q = new URLSearchParams(window.location.search);
    Object.entries(periodOf(range)).forEach(([k, v]) => q.set(k, v));
    router.replace(`${pathname}?${q}`, { scroll: false });
  }, [router, pathname]);
  useEffect(() => {
    if (!period) choose("24h");
  }, [period, choose]);
  return { period, choose };
}

/** Lee un punto de datos. Al cambiar de dirección conserva lo anterior hasta que llega lo nuevo. */
export function useJson<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data: T | null; failed: boolean }>({ url: null, data: null, failed: false });
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    fetch(url, { cache: "no-store", signal: abort.signal })
      .then((r) => r.json())
      .then((json) => {
        if (!json?.ok) throw new Error(json?.error);
        if (!abort.signal.aborted) setState({ url, data: json, failed: false });
      })
      .catch(() => {
        if (!abort.signal.aborted) setState({ url, data: null, failed: true });
      });
    return () => abort.abort();
  }, [url]);
  return { data: state.data, failed: state.failed, loading: state.url !== url || !url };
}
