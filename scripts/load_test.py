"""
Concurrent 100-virtual-user load test runner (pure asyncio + httpx, multi-process client
to avoid single-core Python HTTP/gzip client bottlenecks).
Runs the exact endpoint mix of scripts/locustfile.py across N concurrent virtual users.
Usage:
  python scripts/load_test.py --host http://127.0.0.1:18000 --users 100 --duration 20 --procs 4
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import multiprocessing as mp
import random
import statistics
import time
from collections import defaultdict

import httpx

WEIGHTED_REQUESTS = [
    ("GET", "/api/dashboard?as_of=2026-12-15&month=2026-12", None, "GET /api/dashboard (cached)", 4),
    ("GET", "/api/readiness/days?as_of=2026-12-15&month=2026-12", None, "GET /api/readiness/days", 1),
    ("GET", "/api/orders?as_of=2026-12-15&month=2026-12&limit=50", None, "GET /api/orders", 1),
    ("GET", "/api/orders/SO-151?as_of=2026-12-15&month=2026-12", None, "GET /api/orders/{id}", 1),
    ("GET", "/api/products/CH-60-AB?as_of=2026-12-15&month=2026-12", None, "GET /api/products/{code}", 1),
    ("GET", "/api/actions?as_of=2026-12-15&month=2026-12&limit=50", None, "GET /api/actions", 2),
    ("GET", "/api/inbox?as_of=2026-12-15&limit=100", None, "GET /api/inbox", 1),
    ("GET", "/api/inbox?as_of=2026-12-15&severity=Critical&limit=100", None, "GET /api/inbox (filtered)", 1),
    (
        "POST",
        "/api/simulate",
        {"as_of": "2026-12-15", "month": "2026-12", "approve_po_ids": ["PO-4785"]},
        "POST /api/simulate",
        1,
    ),
    ("GET", "/api/backtest", None, "GET /api/backtest", 1),
    ("GET", "/api/data-quality?as_of=2026-12-15&month=2026-12", None, "GET /api/data-quality", 1),
    ("GET", "/api/suppliers?as_of=2026-12-15&month=2026-12", None, "GET /api/suppliers", 1),
]

POOL = [entry[:4] for entry in WEIGHTED_REQUESTS for _ in range(entry[4])]


def percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, math.ceil((pct / 100.0) * len(sorted_vals)) - 1))
    return sorted_vals[idx]


async def _worker(
    uid: int,
    client: httpx.AsyncClient,
    end_t: float,
    out_list: list[tuple[str, int, float]],
) -> None:
    rng = random.Random(1000 + uid)
    await asyncio.sleep((uid % 25) * 0.06)
    while time.perf_counter() < end_t:
        method, path, payload, label = rng.choice(POOL)
        t0 = time.perf_counter()
        try:
            if method == "GET":
                resp = await client.get(path)
            else:
                resp = await client.post(path, json=payload)
            status = resp.status_code
        except Exception:
            status = 599
        dur_ms = (time.perf_counter() - t0) * 1000.0
        out_list.append((label, status, dur_ms))
        await asyncio.sleep(rng.uniform(0.15, 0.45))


async def _run_shard(host: str, start_uid: int, count: int, duration: int) -> list[tuple[str, int, float]]:
    samples: list[tuple[str, int, float]] = []
    limits = httpx.Limits(max_connections=count + 10, max_keepalive_connections=count)
    async with httpx.AsyncClient(base_url=host, timeout=15.0, limits=limits) as client:
        end_t = time.perf_counter() + duration
        await asyncio.gather(*(_worker(start_uid + i, client, end_t, samples) for i in range(count)))
    return samples


def _proc_entry(args: tuple[str, int, int, int]) -> list[tuple[str, int, float]]:
    host, start_uid, count, duration = args
    return asyncio.run(_run_shard(host, start_uid, count, duration))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="http://127.0.0.1:18000")
    parser.add_argument("--users", type=int, default=100)
    parser.add_argument("--duration", type=int, default=20)
    parser.add_argument("--procs", type=int, default=4)
    parser.add_argument("--out", default="docs/load_test_raw.json")
    args = parser.parse_args()

    procs = max(1, min(args.procs, args.users))
    base_n, rem = divmod(args.users, procs)
    tasks = []
    uid = 0
    for p in range(procs):
        cnt = base_n + (1 if p < rem else 0)
        tasks.append((args.host, uid, cnt, args.duration))
        uid += cnt

    t_start = time.perf_counter()
    if procs == 1:
        samples = _proc_entry(tasks[0])
    else:
        with mp.Pool(processes=procs) as pool:
            shards = pool.map(_proc_entry, tasks)
        samples = [item for shard in shards for item in shard]
    total_sec = time.perf_counter() - t_start

    by_name: dict[str, list[tuple[int, float]]] = defaultdict(list)
    for label, status, ms in samples:
        by_name[label].append((status, ms))

    rows = []
    for name in sorted(by_name.keys()):
        group = by_name[name]
        lats = sorted(ms for _, ms in group)
        errs = sum(1 for st, _ in group if st >= 400)
        rows.append(
            {
                "endpoint": name,
                "count": len(group),
                "errors": errs,
                "error_pct": round((errs / len(group)) * 100, 3),
                "p50_ms": round(statistics.median(lats), 1),
                "p95_ms": round(percentile(lats, 95), 1),
                "p99_ms": round(percentile(lats, 99), 1),
                "max_ms": round(max(lats), 1),
            }
        )

    all_lats = sorted(ms for _, _, ms in samples)
    total_errs = sum(1 for _, st, _ in samples if st >= 400)
    summary = {
        "host": args.host,
        "virtual_users": args.users,
        "client_processes": procs,
        "duration_s": round(total_sec, 2),
        "total_requests": len(samples),
        "rps": round(len(samples) / total_sec, 1),
        "total_errors": total_errs,
        "error_rate_pct": round((total_errs / max(1, len(samples))) * 100, 3),
        "overall_p50_ms": round(statistics.median(all_lats), 1) if all_lats else 0.0,
        "overall_p95_ms": round(percentile(all_lats, 95), 1) if all_lats else 0.0,
        "endpoints": rows,
    }
    print(json.dumps(summary, indent=2))
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2)


if __name__ == "__main__":
    main()
