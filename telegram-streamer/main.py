import asyncio
import logging
import mimetypes
import os
import re
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional, Tuple

import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from hydrogram import Client, filters
from hydrogram.errors import RPCError
from hydrogram.types import Message

# ---------------------------------------------------------------------------
# Configuration via Environment Variables
# ---------------------------------------------------------------------------
def _parse_int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        logging.warning("Invalid integer for %s=%r; using default %s", name, raw, default)
        return default


API_ID: int = _parse_int_env("API_ID", 0)
API_HASH: str = os.getenv("API_HASH", "").strip()
BOT_TOKEN: str = os.getenv("BOT_TOKEN", "").strip()
CHANNEL_ID: int = _parse_int_env("CHANNEL_ID", -1005962671852)
PORT: int = _parse_int_env("PORT", 7860)

CHUNK_SIZE: int = 1024 * 1024  # 1 MiB (matches Hydrogram/MTProto stream_media chunk size)
SAFE_FILENAME_RE = re.compile(r"[^a-zA-Z0-9._ -]+")

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("telegram-video-streamer")


def _is_configured() -> bool:
    return bool(API_ID > 0 and API_HASH and BOT_TOKEN and CHANNEL_ID != 0)


# ---------------------------------------------------------------------------
# Hydrogram MTProto Bot Client (in-memory session)
# ---------------------------------------------------------------------------
tg_client: Optional[Client] = None
if _is_configured():
    tg_client = Client(
        name="telegram_video_streamer",
        api_id=API_ID,
        api_hash=API_HASH,
        bot_token=BOT_TOKEN,
        in_memory=True,
    )

    @tg_client.on_message(
        filters.chat(CHANNEL_ID)
        & (filters.video | filters.document | filters.animation | filters.audio)
    )
    async def auto_id_channel_listener(client: Client, message: Message) -> None:
        """Reply to newly posted media in CHANNEL_ID with its message_id and stream path."""
        try:
            media = message.video or message.document or message.animation or message.audio
            if not media:
                return
            filename = getattr(media, "file_name", None) or f"video_{message.id}.mp4"
            file_size = int(getattr(media, "file_size", 0) or 0)
            size_mb = file_size / (1024 * 1024)
            stream_path = f"/stream/{message.id}"
            await message.reply_text(
                f"Video indexed for streaming\n\n"
                f"Message ID: `{message.id}`\n"
                f"File: `{filename}` ({size_mb:.2f} MB)\n"
                f"Stream Path: `{stream_path}`\n\n"
                f"Append `{stream_path}` to your deployed backend URL to embed in `<video>`.",
                quote=True,
            )
            logger.info("Auto-ID replied for message_id=%s (%s, %.2f MB)", message.id, filename, size_mb)
        except Exception as exc:
            logger.warning("Auto-ID listener failed for message_id=%s: %s", getattr(message, "id", "?"), exc)


# ---------------------------------------------------------------------------
# FastAPI Lifespan & App
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    if tg_client is None:
        logger.warning(
            "Telegram client NOT started: set API_ID, API_HASH, BOT_TOKEN, and CHANNEL_ID "
            "environment variables before streaming."
        )
        yield
        return

    logger.info("Starting Hydrogram MTProto client in memory for CHANNEL_ID=%s ...", CHANNEL_ID)
    await tg_client.start()
    try:
        me = await tg_client.get_me()
        logger.info("Telegram bot connected as @%s (id=%s)", me.username, me.id)
    except Exception as exc:
        logger.warning("Connected, but get_me failed: %s", exc)

    try:
        yield
    finally:
        logger.info("Stopping Hydrogram MTProto client...")
        try:
            await tg_client.stop()
        except Exception as exc:
            logger.warning("Error while stopping Telegram client: %s", exc)


app = FastAPI(
    title="Telegram MTProto Video Streaming Backend",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "HEAD", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["Accept-Ranges", "Content-Range", "Content-Length", "Content-Type"],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _extract_media(message: Message) -> Optional[Tuple[object, int, str, str]]:
    """Return (media_obj, file_size, mime_type, safe_filename) or None."""
    media = message.video or message.document or message.animation or message.audio
    if media is None:
        return None

    file_size = int(getattr(media, "file_size", 0) or 0)
    if file_size <= 0:
        return None

    raw_name = getattr(media, "file_name", None) or f"video_{message.id}.mp4"
    base_name = os.path.basename(str(raw_name)).strip()
    safe_name = SAFE_FILENAME_RE.sub("_", base_name).strip(" ._") or f"video_{message.id}.mp4"

    raw_mime = (getattr(media, "mime_type", None) or "").strip().lower()
    if not raw_mime:
        guessed, _ = mimetypes.guess_type(safe_name)
        raw_mime = guessed or "video/mp4"
    if message.video and not raw_mime.startswith("video/"):
        raw_mime = "video/mp4"
    if raw_mime == "application/octet-stream" and safe_name.lower().endswith(
        (".mp4", ".m4v", ".mov", ".webm", ".mkv")
    ):
        raw_mime = "video/mp4" if not safe_name.lower().endswith(".webm") else "video/webm"

    return media, file_size, raw_mime, safe_name


def _parse_range_header(range_header: Optional[str], file_size: int) -> Tuple[int, int, bool]:
    """
    Parse an HTTP Range header (`bytes=start-end`, `bytes=start-`, or `bytes=-suffix`).
    Returns (start, end, is_partial). Raises HTTPException(416) if invalid/unsatisfiable.
    """
    if not range_header:
        return 0, file_size - 1, False

    raw = range_header.strip()
    if not raw.lower().startswith("bytes="):
        raise HTTPException(
            status_code=416,
            detail="Unsupported Range unit. Only bytes ranges are supported.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    # Multi-range requests are not needed for HTML5 video scrubbing; take the first range.
    spec = raw[6:].split(",", 1)[0].strip()
    if "-" not in spec:
        raise HTTPException(
            status_code=416,
            detail="Malformed Range header.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    start_str, end_str = spec.split("-", 1)
    start_str = start_str.strip()
    end_str = end_str.strip()

    try:
        if start_str == "" and end_str == "":
            raise ValueError("Empty range bounds")
        if start_str == "":
            # Suffix range: bytes=-N (last N bytes)
            suffix_len = int(end_str)
            if suffix_len <= 0:
                raise ValueError("Non-positive suffix range")
            start = max(0, file_size - suffix_len)
            end = file_size - 1
        elif end_str == "":
            # Open-ended range: bytes=start-
            start = int(start_str)
            end = file_size - 1
        else:
            start = int(start_str)
            end = min(int(end_str), file_size - 1)
    except ValueError as exc:
        raise HTTPException(
            status_code=416,
            detail="Invalid Range header values.",
            headers={"Content-Range": f"bytes */{file_size}"},
        ) from exc

    if start < 0 or start >= file_size or start > end:
        raise HTTPException(
            status_code=416,
            detail="Requested range not satisfiable.",
            headers={"Content-Range": f"bytes */{file_size}"},
        )

    return start, end, True


async def _fetch_channel_message(message_id: int) -> Message:
    if tg_client is None or not tg_client.is_connected:
        raise HTTPException(
            status_code=503,
            detail="Telegram streaming client is not connected. Verify API_ID, API_HASH, BOT_TOKEN, and CHANNEL_ID.",
        )
    if message_id < 1:
        raise HTTPException(status_code=400, detail="message_id must be a positive integer.")

    try:
        msg = await tg_client.get_messages(CHANNEL_ID, message_id)
    except RPCError as exc:
        logger.warning("Telegram RPC error fetching message_id=%s: %s", message_id, exc)
        raise HTTPException(status_code=502, detail=f"Telegram API error: {exc}") from exc

    if not msg or getattr(msg, "empty", False):
        raise HTTPException(status_code=404, detail=f"Message {message_id} not found in channel.")

    return msg


async def _stream_range_chunks(
    message: Message,
    start: int,
    end: int,
) -> AsyncIterator[bytes]:
    """
    Yield exact bytes [start..end] inclusive using Hydrogram's stream_media (1 MiB chunks).
    """
    assert tg_client is not None
    start_chunk = start // CHUNK_SIZE
    end_chunk = end // CHUNK_SIZE
    chunk_count = end_chunk - start_chunk + 1
    first_chunk_skip = start % CHUNK_SIZE
    bytes_remaining = end - start + 1

    first = True
    try:
        async for raw_chunk in tg_client.stream_media(
            message,
            limit=chunk_count,
            offset=start_chunk,
        ):
            if not raw_chunk or bytes_remaining <= 0:
                break
            chunk = bytes(raw_chunk)
            if first:
                first = False
                if first_chunk_skip:
                    chunk = chunk[first_chunk_skip:]
            if len(chunk) > bytes_remaining:
                chunk = chunk[:bytes_remaining]
            if chunk:
                bytes_remaining -= len(chunk)
                yield chunk
    except asyncio.CancelledError:
        # Normal when a browser aborts a range request while scrubbing.
        return
    except RPCError as exc:
        logger.warning("Telegram stream interrupted for message_id=%s: %s", message.id, exc)
        return


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/")
async def health_check() -> JSONResponse:
    return JSONResponse({"status": "running"})


@app.get("/health")
async def detailed_health() -> JSONResponse:
    return JSONResponse(
        {
            "status": "running",
            "configured": _is_configured(),
            "telegram_connected": bool(tg_client is not None and tg_client.is_connected),
            "channel_id": CHANNEL_ID,
        }
    )


@app.api_route("/stream/{message_id}", methods=["GET", "HEAD"])
async def stream_video(message_id: int, request: Request) -> Response:
    message = await _fetch_channel_message(message_id)
    extracted = _extract_media(message)
    if extracted is None:
        raise HTTPException(
            status_code=404,
            detail=f"Message {message_id} does not contain streamable video or document media.",
        )

    _media, file_size, mime_type, safe_name = extracted
    start, end, is_partial = _parse_range_header(request.headers.get("range"), file_size)
    content_length = end - start + 1

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(content_length),
        "Content-Type": mime_type,
        "Content-Disposition": f'inline; filename="{safe_name}"',
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    }
    status_code = 200
    if is_partial:
        status_code = 206
        headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"

    if request.method == "HEAD":
        return Response(status_code=status_code, headers=headers)

    return StreamingResponse(
        _stream_range_chunks(message, start, end),
        status_code=status_code,
        headers=headers,
        media_type=mime_type,
    )


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=PORT,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )
