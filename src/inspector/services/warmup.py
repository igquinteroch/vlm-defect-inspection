import logging
import threading
import time
from collections.abc import Callable
from typing import Literal

logger = logging.getLogger(__name__)


class WarmUp:
    """Loads what the first inspection needs, once, in a thread.

    Cloud Run reads the image as it is used, so importing torch takes over a minute in a new
    instance. It also gives almost no CPU to a thread while no request is open: that is why
    `POST /warmup` stays open until this ends (docs/decisions.md #35).
    """

    def __init__(self, load: Callable[[], None]):
        self._load = load
        self._lock = threading.Lock()
        self.status: Literal["cold", "loading", "ready", "failed"] = "cold"
        self.seconds: float | None = None

    def start(self) -> None:
        """Does nothing if it is loading or ready. After a failure it tries again."""
        with self._lock:
            if self.status in ("loading", "ready"):
                return
            self.status = "loading"
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self) -> None:
        started = time.monotonic()
        try:
            self._load()
        except Exception:  # inspections load what they need, and report their own errors
            logger.exception("The warm-up failed")
            self.status = "failed"
            return
        self.seconds = round(time.monotonic() - started, 1)
        self.status = "ready"
