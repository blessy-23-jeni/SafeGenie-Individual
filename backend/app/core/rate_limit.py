from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def check_and_record(
        self,
        key: str,
        *,
        max_requests: int,
        window_seconds: int,
    ) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - max(1, window_seconds)
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max(1, max_requests):
                retry_after = max(1, int(bucket[0] + window_seconds - now) + 1)
                return False, retry_after
            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def get_rate_limit_settings(
    max_env_var: str,
    window_env_var: str,
    *,
    default_max: int,
    default_window_seconds: int,
) -> tuple[int, int]:
    try:
        max_requests = max(1, int(os.getenv(max_env_var, str(default_max)).strip()))
    except ValueError:
        max_requests = default_max
    try:
        window_seconds = max(
            1,
            int(os.getenv(window_env_var, str(default_window_seconds)).strip()),
        )
    except ValueError:
        window_seconds = default_window_seconds
    return max_requests, window_seconds
