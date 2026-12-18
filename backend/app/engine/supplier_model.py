import math
from bisect import bisect_left, bisect_right
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np

from app.engine.types import EngineData, ScoreParameters


@dataclass
class VendorStats:
    vendor_id: str
    name: str
    country: str
    lane: str
    n_deliveries: int
    delays: list[int]  # sorted (usable_date - promised_date).days
    delays_arr: np.ndarray
    mean_delay: float | None
    median_delay: float | None
    p90_delay: float | None
    on_time_rate: float | None  # fraction usable_date <= promised_date
    received_on_time_rate: float | None  # fraction grn_date <= promised_date
    qty_checked: float
    qty_passed: float
    raw_pass_rate: float | None
    shrunk_pass_rate: float
    p90_usable_lead_days: float | None = None


@dataclass
class SupplierModel:
    as_of: date
    params: ScoreParameters
    vendor_stats: dict[str, VendorStats]
    lane_delays: dict[str, list[int]]
    lane_delays_arr: dict[str, np.ndarray]
    global_delays: list[int]
    iqc_lags: list[int]
    iqc_lags_arr: np.ndarray
    global_pass_rate: float
    lane_p75: dict[str, float]
    lane_median_delay: dict[str, float] = field(default_factory=dict)
    lane_pass_rate: dict[str, float] = field(default_factory=dict)
    lane_p90_lead_days: dict[str, float] = field(default_factory=dict)
    global_p90_lead_days: float = 14.0
    multi_line_pos_received: int = 0
    same_day_multi_line_pos: int = 0
    same_truck_share_pct: float = 0.0
    _po_prob_cache: dict[tuple, float] = field(default_factory=dict, repr=False)
    _iqc_prob_cache: dict[tuple[date, date], float] = field(default_factory=dict, repr=False)

    def p_iqc_clears_by(self, grn_date: date, build_date: date) -> float:
        """Conditional probability an in-IQC receipt clears QC on or before build_date (O(log N))."""
        if build_date <= self.as_of:
            return 0.0
        key = (grn_date, build_date)
        cached = self._iqc_prob_cache.get(key)
        if cached is not None:
            return cached

        elapsed = max(0, (self.as_of - grn_date).days)
        target_lag = (build_date - grn_date).days
        if not self.iqc_lags:
            p = 1.0 if (build_date - self.as_of).days >= self.params.default_iqc_lag_days else 0.25
        else:
            lo = bisect_left(self.iqc_lags, elapsed)
            n_tail = len(self.iqc_lags) - lo
            if n_tail >= 3:
                hi = bisect_right(self.iqc_lags, target_lag, lo)
                p = (hi - lo) / n_tail
            else:
                horizon = max(0, (build_date - self.as_of).days)
                p = 1.0 - math.exp(-0.7 * horizon)
        res = min(0.99, max(0.0, p))
        self._iqc_prob_cache[key] = res
        return res

    def _cond_prob_from_dist(
        self,
        delays: list[int],
        elapsed_overdue: int,
        target_slack: int,
        horizon_days: int,
        lane: str,
    ) -> float:
        if horizon_days <= 0 or target_slack < elapsed_overdue:
            return 0.0
        lo = bisect_left(delays, elapsed_overdue)
        n_tail = len(delays) - lo
        if n_tail >= self.params.min_tail_samples:
            hi = bisect_right(delays, target_slack, lo)
            return (hi - lo) / n_tail
        p75 = self.lane_p75.get(lane, 25.0)
        overdue_beyond_p75 = max(0.0, float(elapsed_overdue) - p75)
        arrival_within_h = 1.0 - math.exp(-self.params.stale_hazard_per_day * horizon_days)
        stale_penalty = math.exp(-self.params.stale_overdue_decay * overdue_beyond_p75)
        return min(0.95, max(0.01, arrival_within_h * stale_penalty))

    def p_po_line_usable_by(
        self,
        vendor_id: str,
        promised_date: date,
        build_date: date,
        is_approved: bool,
        is_partly_received: bool,
        reliability_mult: float = 1.0,
    ) -> float:
        """P(unreceived PO qty arrives AND passes IQC on or before build_date | as_of)."""
        if build_date <= self.as_of:
            return 0.0

        cache_key = (vendor_id, promised_date, build_date, is_approved, is_partly_received, reliability_mult)
        cached = self._po_prob_cache.get(cache_key)
        if cached is not None:
            return cached

        vs = self.vendor_stats.get(vendor_id)
        lane = vs.lane if vs else "Domestic"
        v_delays = vs.delays if vs else []
        l_delays = self.lane_delays.get(lane) or self.global_delays

        effective_promised = promised_date
        if not is_approved:
            effective_promised = promised_date + timedelta(days=self.params.unapproved_approval_lag_days)

        elapsed_overdue = (self.as_of - effective_promised).days
        target_slack = (build_date - effective_promised).days
        horizon_days = (build_date - self.as_of).days

        p_lane = self._cond_prob_from_dist(l_delays, elapsed_overdue, target_slack, horizon_days, lane)
        if v_delays:
            p_vendor = self._cond_prob_from_dist(v_delays, elapsed_overdue, target_slack, horizon_days, lane)
            w = len(v_delays) / (len(v_delays) + self.params.k_shrink)
            p = w * p_vendor + (1.0 - w) * p_lane
        else:
            p = p_lane

        if not is_approved:
            p *= self.params.unapproved_conversion
        if is_partly_received:
            p = min(0.98, p * self.params.partly_received_boost)

        pass_rate = vs.shrunk_pass_rate if vs else self.global_pass_rate
        p = p * pass_rate * reliability_mult
        p = min(0.99, max(0.0, p))
        if self.params.prob_calibration_gamma != 1.0 and p > 0.0:
            p = p ** self.params.prob_calibration_gamma

        self._po_prob_cache[cache_key] = p
        return p

    def sample_po_offset_days(
        self,
        rng: np.random.Generator,
        vendor_id: str,
        promised_date: date,
        is_approved: bool,
        is_partly_received: bool,
        n_runs: int,
        reliability_mult: float = 1.0,
    ) -> np.ndarray:
        """Vectorized PO-level arrival day offsets relative to self.as_of (np.inf = never converts/arrives)."""
        vs = self.vendor_stats.get(vendor_id)
        lane = vs.lane if vs else "Domestic"
        v_delays = vs.delays if vs else []
        l_delays = self.lane_delays.get(lane) or self.global_delays

        effective_promised = (
            promised_date
            if is_approved
            else promised_date + timedelta(days=self.params.unapproved_approval_lag_days)
        )
        elapsed_overdue = (self.as_of - effective_promised).days
        prom_offset = (effective_promised - self.as_of).days
        w = len(v_delays) / (len(v_delays) + self.params.k_shrink) if v_delays else 0.0

        v_lo = bisect_left(v_delays, elapsed_overdue) if v_delays else 0
        v_tail_len = len(v_delays) - v_lo
        l_lo = bisect_left(l_delays, elapsed_overdue) if l_delays else 0
        l_tail_len = len(l_delays) - l_lo

        p75 = self.lane_p75.get(lane, 25.0)
        overdue_beyond_p75 = max(0.0, float(elapsed_overdue) - p75)
        stale_surv = math.exp(-self.params.stale_overdue_decay * overdue_beyond_p75)

        conv_p = (
            self.params.unapproved_conversion * reliability_mult
            if not is_approved
            else min(1.0, reliability_mult)
        )
        conv_mask = rng.random(n_runs) < conv_p
        use_v_mask = (rng.random(n_runs) < w) & (v_tail_len >= self.params.min_tail_samples)

        offsets = np.full(n_runs, 10**6, dtype=np.int32)
        if v_tail_len >= self.params.min_tail_samples:
            v_arr = vs.delays_arr[v_lo:]  # type: ignore[union-attr]
            v_idx = rng.integers(0, v_tail_len, size=n_runs)
            v_sampled = v_arr[v_idx]
        else:
            v_sampled = np.zeros(n_runs, dtype=np.int32)

        if l_tail_len >= self.params.min_tail_samples:
            l_base = self.lane_delays_arr.get(lane)
            if l_base is None:
                l_base = np.array(l_delays, dtype=np.int32)
            l_arr = l_base[l_lo:]
            l_idx = rng.integers(0, l_tail_len, size=n_runs)
            l_sampled = l_arr[l_idx]
            drawn = np.where(use_v_mask, v_sampled, l_sampled)
            if is_partly_received:
                adj = elapsed_overdue + np.maximum(
                    1, np.rint((drawn - elapsed_overdue) / self.params.partly_received_boost).astype(np.int32)
                )
                drawn = np.where(drawn > elapsed_overdue + 1, adj, drawn)
            day_off = np.maximum(1, prom_offset + drawn)
            offsets = np.where(conv_mask, day_off, 10**6)
        else:
            # Sparse tail fallback (vectorized exponential)
            surv_mask = conv_mask & (rng.random(n_runs) < stale_surv)
            exp_days = np.maximum(
                1, np.rint(rng.exponential(1.0 / self.params.stale_hazard_per_day, size=n_runs)).astype(np.int32)
            )
            offsets = np.where(surv_mask, exp_days, 10**6)
            if v_tail_len >= self.params.min_tail_samples:
                day_off_v = np.maximum(1, prom_offset + v_sampled)
                offsets = np.where(conv_mask & use_v_mask, day_off_v, offsets)

        return offsets

    def sample_iqc_offset_days(
        self, rng: np.random.Generator, grn_date: date, n_runs: int
    ) -> np.ndarray:
        """Vectorized IQC clearance day offsets relative to self.as_of."""
        elapsed = max(0, (self.as_of - grn_date).days)
        grn_offset = (grn_date - self.as_of).days
        lo = bisect_left(self.iqc_lags, elapsed) if self.iqc_lags else 0
        tail_len = len(self.iqc_lags) - lo
        if tail_len > 0:
            pool = self.iqc_lags_arr[lo:]
            lags = pool[rng.integers(0, tail_len, size=n_runs)]
        else:
            lags = elapsed + np.maximum(1, np.rint(rng.exponential(1.4, size=n_runs)).astype(np.int32))
        return np.maximum(1, grn_offset + lags)


def build_supplier_model(data: EngineData, params: ScoreParameters) -> SupplierModel:
    pol_by_id = {pl.po_line_id: pl for pl in data.purchase_order_lines}
    v_delays: dict[str, list[int]] = defaultdict(list)
    v_grn_delays: dict[str, list[int]] = defaultdict(list)
    v_lead_days: dict[str, list[int]] = defaultdict(list)
    l_delays: dict[str, list[int]] = defaultdict(list)
    l_lead_days: dict[str, list[int]] = defaultdict(list)
    g_delays: list[int] = []
    g_lead_days: list[int] = []
    iqc_lags: list[int] = []
    v_checked: dict[str, float] = defaultdict(float)
    v_passed: dict[str, float] = defaultdict(float)
    l_checked: dict[str, float] = defaultdict(float)
    l_passed: dict[str, float] = defaultdict(float)
    po_line_grns: dict[str, dict[str, set[date]]] = defaultdict(lambda: defaultdict(set))

    for rec in data.receipts:
        pol = pol_by_id.get(rec.po_line_id)
        if pol is None:
            continue
        po = data.purchase_orders.get(pol.po_id)
        if po is None:
            continue
        vendor = data.vendors.get(po.vendor_id)
        lane = vendor.lane if vendor else "Domestic"
        v_grn_delays[po.vendor_id].append((rec.grn_date - pol.promised_date).days)
        po_line_grns[po.po_id][pol.po_line_id].add(rec.grn_date)

        qc = data.quality_checks.get(rec.receipt_id)
        if qc is None:
            continue

        usable_date = max(rec.grn_date, qc.checked_at.date())
        delay = (usable_date - pol.promised_date).days
        lead_d = max(0, (usable_date - po.created_at.date()).days)
        iqc_lag = max(0, (qc.checked_at.date() - rec.grn_date).days)

        v_delays[po.vendor_id].append(delay)
        v_lead_days[po.vendor_id].append(lead_d)
        l_delays[lane].append(delay)
        l_lead_days[lane].append(lead_d)
        g_delays.append(delay)
        g_lead_days.append(lead_d)
        iqc_lags.append(iqc_lag)

        tot_q = qc.qty_passed + qc.qty_rejected
        v_checked[po.vendor_id] += tot_q
        v_passed[po.vendor_id] += qc.qty_passed
        l_checked[lane] += tot_q
        l_passed[lane] += qc.qty_passed

    multi_line_pos_received = 0
    same_day_multi_line_pos = 0
    for _po_id, lines_map in po_line_grns.items():
        if len(lines_map) >= 2:
            multi_line_pos_received += 1
            all_dates = {d for ds_set in lines_map.values() for d in ds_set}
            if len(all_dates) == 1:
                same_day_multi_line_pos += 1
    same_truck_share_pct = (
        round((same_day_multi_line_pos / multi_line_pos_received) * 100.0, 1)
        if multi_line_pos_received > 0
        else 0.0
    )

    tot_checked = sum(v_checked.values())
    tot_passed = sum(v_passed.values())
    global_pass_rate = (tot_passed / tot_checked) if tot_checked > 0 else 0.985

    vendor_stats: dict[str, VendorStats] = {}
    for vid, v in data.vendors.items():
        ds = sorted(v_delays.get(vid, []))
        lds = sorted(v_lead_days.get(vid, []))
        gds = v_grn_delays.get(vid, [])
        n = len(ds)
        ng = len(gds)
        qc_tot = v_checked.get(vid, 0.0)
        qc_pass = v_passed.get(vid, 0.0)
        raw_pr = (qc_pass / qc_tot) if qc_tot > 0 else None
        shrunk_pr = (qc_pass + params.alpha_iqc_prior * global_pass_rate) / (qc_tot + params.alpha_iqc_prior)
        p90_lead = float(lds[min(len(lds) - 1, int(0.9 * len(lds)))]) if len(lds) >= 5 else None
        vendor_stats[vid] = VendorStats(
            vendor_id=vid,
            name=v.name,
            country=v.country,
            lane=v.lane,
            n_deliveries=n,
            delays=ds,
            delays_arr=np.array(ds, dtype=np.int32),
            mean_delay=(sum(ds) / n) if n else None,
            median_delay=float(ds[n // 2]) if n else None,
            p90_delay=float(ds[min(n - 1, int(0.9 * n))]) if n else None,
            on_time_rate=(sum(1 for d in ds if d <= 0) / n) if n else None,
            received_on_time_rate=(sum(1 for d in gds if d <= 0) / ng) if ng else None,
            qty_checked=qc_tot,
            qty_passed=qc_pass,
            raw_pass_rate=raw_pr,
            shrunk_pass_rate=shrunk_pr,
            p90_usable_lead_days=p90_lead,
        )

    lane_sorted = {lane: sorted(ds) for lane, ds in l_delays.items()}
    lane_arr = {lane: np.array(ds, dtype=np.int32) for lane, ds in lane_sorted.items()}
    lane_p75 = {
        lane: float(ds[min(len(ds) - 1, int(0.75 * len(ds)))]) if ds else 25.0
        for lane, ds in lane_sorted.items()
    }
    g_sorted = sorted(g_delays)
    g_med = float(g_sorted[len(g_sorted) // 2]) if g_sorted else 0.0
    lane_median_delay = {
        lane: float(ds[len(ds) // 2]) if ds else g_med for lane, ds in lane_sorted.items()
    }
    lane_pass_rate = {
        lane: (l_passed[lane] / l_checked[lane]) if l_checked[lane] > 0 else global_pass_rate
        for lane in set(lane_sorted) | {"Domestic", "Import"}
    }
    g_lds = sorted(g_lead_days)
    global_p90_lead = float(g_lds[min(len(g_lds) - 1, int(0.9 * len(g_lds)))]) if g_lds else 14.0
    lane_p90_lead_days = {
        lane: (
            float(sorted(l_lead_days[lane])[min(len(l_lead_days[lane]) - 1, int(0.9 * len(l_lead_days[lane])))])
            if l_lead_days.get(lane)
            else global_p90_lead
        )
        for lane in set(lane_sorted) | {"Domestic", "Import"}
    }
    iqc_sorted = sorted(iqc_lags)
    return SupplierModel(
        as_of=data.as_of,
        params=params,
        vendor_stats=vendor_stats,
        lane_delays=lane_sorted,
        lane_delays_arr=lane_arr,
        global_delays=g_sorted,
        iqc_lags=iqc_sorted,
        iqc_lags_arr=np.array(iqc_sorted, dtype=np.int32),
        global_pass_rate=global_pass_rate,
        lane_p75=lane_p75,
        lane_median_delay=lane_median_delay,
        lane_pass_rate=lane_pass_rate,
        lane_p90_lead_days=lane_p90_lead_days,
        global_p90_lead_days=global_p90_lead,
        multi_line_pos_received=multi_line_pos_received,
        same_day_multi_line_pos=same_day_multi_line_pos,
        same_truck_share_pct=same_truck_share_pct,
    )
