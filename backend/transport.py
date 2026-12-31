"""Bounded, cancellable local transport for workflow and advisor calls."""
import json
import queue
import socket
import threading
import time
import urllib.error


SLOTS = threading.BoundedSemaphore(16)


class Window:
    def __init__(self, seconds):
        self.until = time.monotonic() + seconds
        self.stopped = threading.Event()

    def remaining(self):
        return max(0.0, self.until - time.monotonic())

    def cancel(self):
        self.stopped.set()


def fetch(opener, request, seconds, parse, window=None):
    """Bound the *whole* read, including trickle streams and delayed headers.

    Retries transient HTTP 429 responses with short exponential backoff (0.8s, 2.0s)
    strictly within the caller's remaining deadline.
    """
    window = window or Window(seconds)
    deadline = min(window.until, time.monotonic() + seconds)
    backoffs = (0.8, 2.0)

    for attempt in range(len(backoffs) + 1):
        result = queue.Queue(1)
        expired = threading.Event()
        active = []

        def read():
            try:
                left = deadline - time.monotonic()
                if expired.is_set() or window.stopped.is_set() or left <= 0:
                    raise TimeoutError()
                with opener.open(request, timeout=left) as response:
                    active.append(response)
                    if expired.is_set() or window.stopped.is_set() or time.monotonic() >= deadline:
                        raise TimeoutError()
                    value = parse(response)
                result.put((value, None))
            except urllib.error.HTTPError as exc:
                exc.close()
                result.put((None, exc))
            except Exception as exc:
                result.put((None, exc))
            finally:
                SLOTS.release()

        if not SLOTS.acquire(blocking=False):
            raise TimeoutError()
        try:
            threading.Thread(target=read, name="giftright-upstream", daemon=True).start()
        except Exception:
            SLOTS.release()
            raise
        while True:
            left = deadline - time.monotonic()
            if window.stopped.is_set() or left <= 0:
                expired.set()
                # HTTPResponse.close can block on a readline lock. Signal EOF on
                # the underlying socket instead and let the owning reader close.
                if active:
                    raw = getattr(getattr(active[0], "fp", None), "raw", None)
                    sock = getattr(raw, "_sock", None)
                    if sock:
                        try:
                            sock.shutdown(socket.SHUT_RDWR)
                        except (OSError, ValueError):
                            pass
                raise TimeoutError()
            try:
                value, failure = result.get(timeout=min(left, .1))
            except queue.Empty:
                continue
            if window.stopped.is_set() or time.monotonic() >= deadline:
                raise TimeoutError()
            if failure is not None:
                if (
                    isinstance(failure, urllib.error.HTTPError)
                    and failure.code == 429
                    and attempt < len(backoffs)
                ):
                    wait = backoffs[attempt]
                    retry_after = getattr(failure, "headers", None)
                    if retry_after:
                        ra_val = retry_after.get("Retry-After")
                        if ra_val and str(ra_val).strip().isdigit():
                            wait = min(float(ra_val), 3.0)
                    remaining = deadline - time.monotonic()
                    if remaining > wait + 0.5 and not window.stopped.is_set():
                        window.stopped.wait(wait)
                        if not window.stopped.is_set():
                            break
                raise failure
            return value


def chat_stream(lines):
    """Return a single validated completion, never publish replaceable text."""
    chunks, metadata = [], {}
    length = 0
    for raw in lines:
        line = (raw.decode("utf-8") if isinstance(raw, bytes) else raw).strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload:
            continue
        if payload == "[DONE]":
            if chunks:
                return "".join(chunks).strip() or None, metadata
            break
        try:
            obj = json.loads(payload)
        except ValueError:
            return None, {}
        if not isinstance(obj, dict):
            return None, {}
        event = obj.get("event", "message")
        if event == "error":
            return None, {}
        if isinstance(obj.get("metadata"), dict):
            metadata = obj["metadata"]
        if event == "message_end":
            return "".join(chunks).strip() or None, metadata
        if event in ("message", "agent_message", "message_replace"):
            piece = obj.get("answer")
            if not isinstance(piece, str):
                return None, {}
            if event == "message_replace":
                chunks.clear()
                length = 0
            length += len(piece)
            if length > 65536:
                return None, {}
            chunks.append(piece)
    return None, {}


class _ThinkFilter:
    """Incrementally strip <think>...</think> blocks while streaming tokens."""

    def __init__(self):
        self.in_think = False
        self.buf = ""

    def feed(self, piece: str) -> str:
        if not piece:
            return ""
        self.buf += piece
        out = []
        while self.buf:
            if self.in_think:
                end = self.buf.lower().find("</think>")
                if end == -1:
                    if len(self.buf) > 16:
                        self.buf = self.buf[-16:]
                    break
                self.buf = self.buf[end + 8 :]
                self.in_think = False
            else:
                start = self.buf.lower().find("<think")
                if start == -1:
                    # Keep potential partial opening tag "<thin" at buffer tail
                    tail = self.buf.rfind("<")
                    if tail != -1 and len(self.buf) - tail < 8:
                        out.append(self.buf[:tail])
                        self.buf = self.buf[tail:]
                    else:
                        out.append(self.buf)
                        self.buf = ""
                    break
                out.append(self.buf[:start])
                gt = self.buf.find(">", start)
                if gt == -1:
                    self.buf = self.buf[start:]
                    break
                self.buf = self.buf[gt + 1 :]
                self.in_think = True
        return "".join(out)

    def flush(self) -> str:
        if self.in_think:
            self.buf = ""
            return ""
        rest, self.buf = self.buf, ""
        return rest


def _iter_sse_lines(opener, request, seconds, window=None):
    """Stream raw decoded SSE lines with bounded slot & hard deadline."""
    window = window or Window(seconds)
    deadline = min(window.until, time.monotonic() + seconds)
    if not SLOTS.acquire(blocking=False):
        raise TimeoutError()
    response = None
    try:
        left = deadline - time.monotonic()
        if window.stopped.is_set() or left <= 0:
            raise TimeoutError()
        response = opener.open(request, timeout=left)
        for raw in response:
            if window.stopped.is_set() or time.monotonic() >= deadline:
                raise TimeoutError()
            yield raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else str(raw)
    finally:
        if response is not None:
            try:
                response.close()
            except Exception:
                pass
        SLOTS.release()


def iter_dify_chat_stream(opener, request, seconds, window=None):
    """Yield progressive ('delta', chunk, {}), ('replace', text, {}), ('done', full, meta)."""
    chunks, metadata = [], {}
    length = 0
    tf = _ThinkFilter()
    for raw in _iter_sse_lines(opener, request, seconds, window=window):
        line = raw.strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload:
            continue
        if payload == "[DONE]":
            tail = tf.flush()
            if tail:
                chunks.append(tail)
                yield ("delta", tail, {})
            full = "".join(chunks).strip()
            if full:
                yield ("done", full, metadata)
            return
        try:
            obj = json.loads(payload)
        except ValueError:
            return
        if not isinstance(obj, dict):
            return
        event = obj.get("event", "message")
        if event == "error":
            return
        if isinstance(obj.get("metadata"), dict):
            metadata = obj["metadata"]
        if event == "message_end":
            tail = tf.flush()
            if tail:
                chunks.append(tail)
                yield ("delta", tail, {})
            full = "".join(chunks).strip()
            if full:
                yield ("done", full, metadata)
            return
        if event in ("message", "agent_message", "message_replace"):
            piece = obj.get("answer")
            if not isinstance(piece, str):
                return
            if event == "message_replace":
                chunks.clear()
                length = 0
                tf = _ThinkFilter()
                cleaned = tf.feed(piece) + tf.flush()
                if cleaned:
                    chunks.append(cleaned)
                    length = len(cleaned)
                yield ("replace", cleaned, {})
                continue
            length += len(piece)
            if length > 65536:
                return
            cleaned = tf.feed(piece)
            if cleaned:
                chunks.append(cleaned)
                yield ("delta", cleaned, {})


def iter_openai_stream(opener, request, seconds, window=None):
    """Yield progressive ('delta', chunk, {}) and ('done', full, meta) for OpenAI/OpenRouter SSE."""
    chunks = []
    length = 0
    tf = _ThinkFilter()
    meta = {"provider": "direct_llm"}
    for raw in _iter_sse_lines(opener, request, seconds, window=window):
        line = raw.strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload:
            continue
        if payload == "[DONE]":
            break
        try:
            obj = json.loads(payload)
        except ValueError:
            continue
        if not isinstance(obj, dict):
            continue
        choices = obj.get("choices")
        if not isinstance(choices, list) or not choices:
            continue
        delta = (choices[0].get("delta") or {}).get("content")
        if not isinstance(delta, str) or not delta:
            continue
        length += len(delta)
        if length > 65536:
            break
        cleaned = tf.feed(delta)
        if cleaned:
            chunks.append(cleaned)
            yield ("delta", cleaned, {})
    tail = tf.flush()
    if tail:
        chunks.append(tail)
        yield ("delta", tail, {})
    full = "".join(chunks).strip()
    if full:
        yield ("done", full, meta)
