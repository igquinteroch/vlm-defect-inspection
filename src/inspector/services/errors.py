class NotFound(LookupError):
    """The record does not exist (HTTP 404)."""


class Conflict(RuntimeError):
    """The request is valid but not in the current state (HTTP 409)."""
