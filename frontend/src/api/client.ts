import type { DashboardResponse, InboxResponse } from "../types/api";

const BASE = "/api";
const TIMEOUT_MS = 10_000;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Request failed (${res.status}): ${txt}`);
    }
    return (await res.json()) as T;
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("Request timed out after 10 seconds. Please retry.", { cause: err });
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export const api = {
  getDashboard: (asOf: string, month: string) =>
    fetchJson<DashboardResponse>(
      `${BASE}/dashboard?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getDayDetail: (asOf: string, month: string, day: string) =>
    fetchJson<any>(
      `${BASE}/readiness/days?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}&day=${encodeURIComponent(day)}`
    ),

  getOrderDetail: (asOf: string, month: string, soId: string) =>
    fetchJson<any>(
      `${BASE}/orders/${encodeURIComponent(soId)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getProductDetail: (asOf: string, month: string, fgCode: string) =>
    fetchJson<any>(
      `${BASE}/products/${encodeURIComponent(fgCode)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getMaterialDetail: (asOf: string, month: string, rmCode: string) =>
    fetchJson<any>(
      `${BASE}/materials/${encodeURIComponent(rmCode)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getPoDetail: (asOf: string, month: string, poId: string) =>
    fetchJson<any>(
      `${BASE}/purchase-orders/${encodeURIComponent(poId)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getSuppliers: (asOf: string, month?: string) =>
    fetchJson<any>(
      `${BASE}/suppliers?as_of=${encodeURIComponent(asOf)}${month ? `&month=${encodeURIComponent(month)}` : ""}`
    ),

  getActions: (asOf: string, month: string, limit?: number, offset?: number) => {
    const qs = new URLSearchParams({ as_of: asOf, month });
    if (limit !== undefined) qs.set("limit", String(limit));
    if (offset !== undefined) qs.set("offset", String(offset));
    return fetchJson<any>(`${BASE}/actions?${qs.toString()}`);
  },

  simulate: (payload: Record<string, any>) =>
    fetchJson<any>(`${BASE}/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  getBacktest: (asOf: string) =>
    fetchJson<any>(`${BASE}/backtest?as_of=${encodeURIComponent(asOf)}`),

  getInbox: (asOf: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ as_of: asOf, ...params });
    return fetchJson<InboxResponse>(`${BASE}/inbox?${qs.toString()}`);
  },

  getDataQuality: (asOf: string, month: string) =>
    fetchJson<any>(
      `${BASE}/data-quality?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getDiff: (fromAsOf: string, toAsOf: string, month: string) =>
    fetchJson<any>(
      `${BASE}/diff?from_as_of=${encodeURIComponent(fromAsOf)}&to_as_of=${encodeURIComponent(toAsOf)}&month=${encodeURIComponent(month)}`
    ),

  getAllocationCompare: (asOf: string, month: string) =>
    fetchJson<any>(
      `${BASE}/allocation-compare?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getStartNow: (asOf: string, month: string) =>
    fetchJson<any>(
      `${BASE}/start-now?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),

  getReadinessTrend: (asOf: string, month: string) =>
    fetchJson<any>(
      `${BASE}/readiness/trend?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`
    ),
};
