import type { DashboardResponse, InboxResponse } from "../types/api";

const BASE = "/api";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`API ${res.status}: ${txt}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getDashboard: (asOf: string, month: string) =>
    fetchJson<DashboardResponse>(`${BASE}/dashboard?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

  getDayDetail: (asOf: string, month: string, day: string) =>
    fetchJson<any>(`${BASE}/readiness/days?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}&day=${encodeURIComponent(day)}`),

  getOrderDetail: (asOf: string, month: string, soId: string) =>
    fetchJson<any>(`${BASE}/orders/${encodeURIComponent(soId)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

  getProductDetail: (asOf: string, month: string, fgCode: string) =>
    fetchJson<any>(`${BASE}/products/${encodeURIComponent(fgCode)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

  getMaterialDetail: (asOf: string, month: string, rmCode: string) =>
    fetchJson<any>(`${BASE}/materials/${encodeURIComponent(rmCode)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

  getPoDetail: (asOf: string, month: string, poId: string) =>
    fetchJson<any>(`${BASE}/purchase-orders/${encodeURIComponent(poId)}?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

  getSuppliers: (asOf: string) =>
    fetchJson<any>(`${BASE}/suppliers?as_of=${encodeURIComponent(asOf)}`),

  getActions: (asOf: string, month: string) =>
    fetchJson<any>(`${BASE}/actions?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),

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
    fetchJson<any>(`${BASE}/data-quality?as_of=${encodeURIComponent(asOf)}&month=${encodeURIComponent(month)}`),
};
