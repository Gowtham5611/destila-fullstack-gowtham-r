import hashlib
import os
import pickle
import threading
from collections import OrderedDict
from collections.abc import Callable
from pathlib import Path
from typing import Any

PARAMS_VERSION = "v2.4"


class SingleFlightCache:
    """Thread-safe LRU + optional on-disk cache with per-key single-flight locking."""

    def __init__(self, max_entries: int = 128, disk_dir: Path | None = None):
        self.max_entries = max_entries
        self.disk_dir = disk_dir
        if self.disk_dir is not None:
            self.disk_dir.mkdir(parents=True, exist_ok=True)
        self._lru: OrderedDict[tuple[Any, ...], Any] = OrderedDict()
        self._guard = threading.Lock()
        self._inflight: dict[tuple[Any, ...], threading.Lock] = {}
        self.hits = 0
        self.misses = 0

    def _disk_path(self, key: tuple[Any, ...]) -> Path | None:
        if self.disk_dir is None:
            return None
        digest = hashlib.sha256(repr(key).encode("utf-8")).hexdigest()[:24]
        return self.disk_dir / f"{digest}.pkl"

    def get_or_compute(
        self,
        key: tuple[Any, ...],
        compute_fn: Callable[[], Any],
        persist_disk: bool = True,
    ) -> Any:
        # 1. Fast memory LRU hit
        with self._guard:
            if key in self._lru:
                self._lru.move_to_end(key)
                self.hits += 1
                return self._lru[key]
            lock = self._inflight.get(key)
            if lock is None:
                lock = threading.Lock()
                self._inflight[key] = lock

        # 2. Single-flight computation / disk check
        with lock:
            with self._guard:
                if key in self._lru:
                    self._lru.move_to_end(key)
                    self.hits += 1
                    return self._lru[key]

            if persist_disk:
                dpath = self._disk_path(key)
                if dpath is not None and dpath.exists():
                    try:
                        with open(dpath, "rb") as f:
                            val = pickle.load(f)
                        with self._guard:
                            self._put_lru(key, val)
                            self.hits += 1
                        return val
                    except Exception:
                        pass

            val = compute_fn()
            with self._guard:
                self._put_lru(key, val)
                self.misses += 1
                self._inflight.pop(key, None)

            if persist_disk:
                dpath = self._disk_path(key)
                if dpath is not None:
                    tmp = dpath.with_suffix(".tmp")
                    try:
                        with open(tmp, "wb") as f:
                            pickle.dump(val, f, protocol=pickle.HIGHEST_PROTOCOL)
                        os.replace(tmp, dpath)
                    except Exception:
                        tmp.unlink(missing_ok=True)
            return val

    def _put_lru(self, key: tuple[Any, ...], val: Any) -> None:
        self._lru[key] = val
        self._lru.move_to_end(key)
        while len(self._lru) > self.max_entries:
            self._lru.popitem(last=False)

    def try_get(self, key: tuple[Any, ...]) -> Any | None:
        with self._guard:
            if key in self._lru:
                self._lru.move_to_end(key)
                self.hits += 1
                return self._lru[key]
        return None

    def clear(self, clear_disk: bool = False) -> None:
        with self._guard:
            self._lru.clear()
            self._inflight.clear()
            self.hits = 0
            self.misses = 0
        if clear_disk and self.disk_dir is not None and self.disk_dir.exists():
            for p in self.disk_dir.glob("*.pkl"):
                p.unlink(missing_ok=True)

    def stats(self) -> dict[str, Any]:
        with self._guard:
            return {
                "entries": len(self._lru),
                "max_entries": self.max_entries,
                "hits": self.hits,
                "misses": self.misses,
                "params_version": PARAMS_VERSION,
            }


_default_cache_dir = Path(__file__).resolve().parents[2] / ".cache" / PARAMS_VERSION
readiness_cache = SingleFlightCache(max_entries=256, disk_dir=_default_cache_dir)
