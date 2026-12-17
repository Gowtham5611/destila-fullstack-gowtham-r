"""
Locust load test simulating 100 concurrent users on Destila Factory Readiness.
Run headless:
  locust -f scripts/locustfile.py --headless -u 100 -r 25 -t 20s --host http://127.0.0.1:18000 --csv=docs/locust_run
"""

from __future__ import annotations

import random

from locust import HttpUser, between, task


class DestilaUser(HttpUser):
    wait_time = between(0.15, 0.5)

    @task(4)
    def overview_dashboard(self) -> None:
        self.client.get("/api/dashboard?as_of=2026-12-15&month=2026-12", name="/api/dashboard (cached)")

    @task(3)
    def drilldown_views(self) -> None:
        choice = random.choice(
            [
                ("/api/readiness/days?as_of=2026-12-15&month=2026-12", "/api/readiness/days"),
                ("/api/orders?as_of=2026-12-15&month=2026-12&limit=50", "/api/orders"),
                ("/api/orders/SO-151?as_of=2026-12-15&month=2026-12", "/api/orders/{id}"),
                ("/api/products/CH-60-AB?as_of=2026-12-15&month=2026-12", "/api/products/{code}"),
            ]
        )
        self.client.get(choice[0], name=choice[1])

    @task(2)
    def chase_actions(self) -> None:
        self.client.get("/api/actions?as_of=2026-12-15&month=2026-12&limit=50", name="/api/actions")

    @task(2)
    def inbox_browse_and_filter(self) -> None:
        url = random.choice(
            [
                "/api/inbox?as_of=2026-12-15&limit=100",
                "/api/inbox?as_of=2026-12-15&severity=Critical&limit=100",
            ]
        )
        self.client.get(url, name="/api/inbox")

    @task(1)
    def what_if_simulate(self) -> None:
        payload = random.choice(
            [
                {"as_of": "2026-12-15", "month": "2026-12", "approve_po_ids": ["PO-4785"]},
                {"as_of": "2026-12-15", "month": "2026-12", "po_date_shifts": {"PO-4804": 5}},
                {"as_of": "2026-12-15", "month": "2026-12", "extra_free_stock": {"RM-MTR-BLDC": 200}},
            ]
        )
        self.client.post("/api/simulate", json=payload, name="/api/simulate")

    @task(1)
    def backtest_and_trust(self) -> None:
        url = random.choice(
            [
                "/api/backtest",
                "/api/data-quality?as_of=2026-12-15&month=2026-12",
                "/api/suppliers?as_of=2026-12-15&month=2026-12",
            ]
        )
        self.client.get(url, name=url.split("?")[0])
