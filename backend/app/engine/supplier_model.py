import math
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Optional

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
    mean_delay: Optional[float]
    median_delay: Optional[float]
    p90_delay: Optional[float]
    on_time_rate: Optional[float]  # fraction delay <= 0
    qty_checked: float
    qty_passed: float
    shrunk_pass_rate: float


@dataclass
class SupplierModel:
    as_of: date
    params: ScoreParameters
    vendor_stats: dict[str, VendorStats]
    lane_delays: dict[str, list[int]]
    global_delays: list[int]
    iqc_lags: list[int]
    global_pass_rate: float
    lane_p75: dict[str, float]

    def p_iqc_clears_by(self, grn_date: date, build_date: date) -> float:
        """Conditional probability an in-IQC receipt clears QC on or before build_date."""
        if build_date < self.as_of:
            return 0.0
        # Physical waiting stock is NOT cleared at morning of as_of if build_date == as_of
        if build_date == self.as_of:
            return 0.0
        elapsed = max(0, (self.as_of - grn_date).days)
        target_lag = (build_date - grn_date).days
        if not self.iqc_lags:
            return 1.0 if (build_date - self.as_of).days >= self.params.default_iqc_lag_days else 0.25
        tail = [x for x in self.iqc_lags if x >= elapsed]
        if len(tail) >= 3:
            p = sum(1 for x in tail if x <= target_lag) / len(tail)
        else:
            # Overdue in IQC clears fast once backlog moves
            horizon = max(0, (build_date - self.as_of).days)
            p = 1.0 - math.exp(-0.7 * horizon)
        return min(0.99, max(0.0, p))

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
        tail = [d for d in delays if d >= elapsed_overdue]
        if len(tail) >= self.params.min_tail_samples:
            return sum(1 for d in tail if d <= target_slack) / len(tail)
        # Smooth tail hazard fallback when overdue exceeds empirical sample support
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
        return p

    def sample_po_usable_dates(
        self,
        rng: np.random.Generator,
        vendor_id: str,
        promised_date: date,
        is_approved: bool,
        is_partly_received: bool,
        n_runs: int,
        reliability_mult: float = 1.0,
    ) -> list[Optional[date]]:
        """Sample PO-level truck arrival+QC dates for Monte Carlo (correlated across PO lines)."""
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
        w = len(v_delays) / (len(v_delays) + self.params.k_shrink) if v_delays else 0.0

        v_tail = [d for d in v_delays if d >= elapsed_overdue]
        l_tail = [d for d in l_delays if d >= elapsed_overdue]

        # Precompute fallback exponential mean in days when tail is sparse
        p75 = self.lane_p75.get(lane, 25.0)
        overdue_beyond_p75 = max(0.0, float(elapsed_overdue) - p75)
        stale_surv = math.exp(-self.params.stale_overdue_decay * overdue_beyond_p75)

        out: list[Optional[date]] = []
        use_vendor_flags = rng.random(n_runs) < w
        conv_flags = (
            rng.random(n_runs) < (self.params.unapproved_conversion * reliability_mult)
            if not is_approved
            else rng.random(n_runs) < min(1.0, reliability_mult)
        )
        for i in range(n_runs):
            if not conv_flags[i]:
                out.append(None)
                continue
            pool = v_tail if (use_vendor_flags[i] and len(v_tail) >= self.params.min_tail_samples) else l_tail
            if len(pool) >= self.params.min_tail_samples:
                d = int(pool[int(rng.integers(0, len(pool)))])
                if is_partly_received and d > elapsed_overdue + 1:
                    d = elapsed_overdue + max(1, int(round((d - elapsed_overdue) / self.params.partly_received_boost)))
                arr = effective_promised + timedelta(days=d)
                if arr <= self.as_of:
                    arr = self.as_of + timedelta(days=1)
                out.append(arr)
            else:
                if rng.random() > stale_surv:
                    out.append(None)
                else:
                    rem_days = max(1, int(round(rng.exponential(1.0 / self.params.stale_hazard_per_day))))
                    out.append(self.as_of + timedelta(days=rem_days))
        return out

    def sample_iqc_clear_dates(
        self, rng: np.random.Generator, grn_date: date, n_runs: int
    ) -> list[date]:
        elapsed = max(0, (self.as_of - grn_date).days)
        tail = [x for x in self.iqc_lags if x >= elapsed]
        out: list[date] = []
        for _ in range(n_runs):
            if tail:
                lag = int(tail[int(rng.integers(0, len(tail)))])
            else:
                lag = elapsed + max(1, int(round(rng.exponential(1.4))))
            clr = grn_date + timedelta(days=lag)
            if clr <= self.as_of:
                clr = self.as_of + timedelta(days=1)
            out.append(clr)
        return out


def build_supplier_model(data: EngineData, params: ScoreParameters) -> SupplierModel:
    pol_by_id = {pl.po_line_id: pl for pl in data.purchase_order_lines}
    v_delays: dict[str, list[int]] = defaultdict(list)
    l_delays: dict[str, list[int]] = defaultdict(list)
    g_delays: list[int] = []
    iqc_lags: list[int] = []
    v_checked: dict[str, float] = defaultdict(float)
    v_passed: dict[str, float] = defaultdict(float)

    for rec in data.receipts:
        qc = data.quality_checks.get(rec.receipt_id)
        if qc is None:
            continue
        pol = pol_by_id.get(rec.po_line_id)
        if pol is None:
            continue
        po = data.purchase_orders.get(pol.po_id)
        if po is None:
            continue
        vendor = data.vendors.get(po.vendor_id)
        lane = vendor.lane if vendor else "Domestic"

        usable_date = max(rec.grn_date, qc.checked_at.date())
        delay = (usable_date - pol.promised_date).days
        iqc_lag = max(0, (qc.checked_at.date() - rec.grn_date).days)

        v_delays[po.vendor_id].append(delay)
        l_delays[lane].append(delay)
        g_delays.append(delay)
        iqc_lags.append(iqc_lag)

        tot_q = qc.qty_passed + qc.qty_rejected
        v_checked[po.vendor_id] += tot_q
        v_passed[po.vendor_id] += qc.qty_passed

    tot_checked = sum(v_checked.values())
    tot_passed = sum(v_passed.values())
    global_pass_rate = (tot_passed / tot_checked) if tot_checked > 0 else 0.985

    vendor_stats: dict[str, VendorStats] = {}
    for vid, v in data.vendors.items():
        ds = sorted(v_delays.get(vid, []))
        n = len(ds)
        qc_tot = v_checked.get(vid, 0.0)
        qc_pass = v_passed.get(vid, 0.0)
        shrunk_pr = (qc_pass + params.alpha_iqc_prior * global_pass_rate) / (qc_tot + params.alpha_iqc_prior)
        vendor_stats[vid] = VendorStats(
            vendor_id=vid,
            name=v.name,
            country=v.country,
            lane=v.lane,
            n_deliveries=n,
            delays=ds,
            mean_delay=(sum(ds) / n) if n else None,
            median_delay=float(ds[n // 2]) if n else None,
            p90_delay=float(ds[min(n - 1, int(0.9 * n))]) if n else None,
            on_time_rate=(sum(1 for d in ds if d <= 0) / n) if n else None,
            qty_checked=qc_tot,
            qty_passed=qc_pass,
            shrunk_pass_rate=shrunk_pr,
        )

    lane_sorted = {lane: sorted(ds) for lane, ds in l_delays.items()}
    lane_p75 = {
        lane: float(ds[min(len(ds) - 1, int(0.75 * len(ds)))]) if ds else 25.0
        for lane, ds in lane_sorted.items()
    }
    return SupplierModel(
        as_of=data.as_of,
        params=params,
        vendor_stats=vendor_stats,
        lane_delays=lane_sorted,
        global_delays=sorted(g_delays),
        iqc_lags=sorted(iqc_lags),
        global_pass_rate=global_pass_rate,
        lane_p75=lane_p75,
    )
