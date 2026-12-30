# Telegram MTProto Video Streaming Backend

Lightweight FastAPI + Hydrogram backend that streams videos (up to 2 GB) from a private Telegram channel to HTML5 `<video>` players with HTTP `206 Partial Content` byte-range seeking and an Auto-ID channel listener.

## Environment Variables

| Variable | Type | Default | Required | Notes |
| --- | --- | --- | --- | --- |
| `API_ID` | integer | — | Yes | From https://my.telegram.org |
| `API_HASH` | string | — | Yes | Keep in host Secrets (never commit!) |
| `BOT_TOKEN` | string | — | Yes | From `@BotFather`; keep in host Secrets |
| `CHANNEL_ID` | integer | `-1005962671852` | No | Private channel ID (`-100...`). Add your bot as an **Admin** in this channel. |
| `PORT` | integer | `7860` | No | Auto-set by Hugging Face Spaces / Render / Koyeb |

## Endpoints

- `GET /` → `{"status": "running"}`
- `GET /health` → connection readiness JSON (no secrets exposed)
- `GET /stream/{message_id}` (and `HEAD`) → streams 1 MiB MTProto chunks with `206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, `Content-Length`, and `Content-Type`.
- **Auto-ID Bot Listener**: Whenever a video, document, animation, or audio file is posted in `CHANNEL_ID`, the bot replies with the `message_id` and `/stream/{message_id}` path.

## Deployment Instructions

### Option A: Hugging Face Spaces (Free, Docker SDK)
1. Create a new Space at https://huggingface.co/new-space → pick **Docker** SDK (Blank).
2. Upload `main.py`, `requirements.txt`, and `Dockerfile` from this folder.
3. Open **Settings → Variables and secrets**:
   - Add Secret: `API_HASH`
   - Add Secret: `BOT_TOKEN`
   - Add Variable (or Secret): `API_ID`
   - (Optional) Add Variable: `CHANNEL_ID` (defaults to `-1005962671852`)
4. Wait for the build to finish. Your public URL will look like `https://<username>-<space-name>.hf.space`.
5. Add the bot as an **Administrator** of your private Telegram channel and post a video—the bot replies with `/stream/{message_id}`.

### Option B: Render
1. Create a **New Web Service** connected to your repo, set **Root Directory** to `telegram-streamer`, and choose **Docker** runtime.
2. Add Environment Variables: `API_ID`, `API_HASH`, `BOT_TOKEN`, and optionally `CHANNEL_ID` (`-1005962671852`).
3. Deploy and verify `GET https://<your-app>.onrender.com/` returns `{"status": "running"}`.

### Option C: Koyeb
1. Create a new Web Service from your repo using **Dockerfile** (`telegram-streamer/Dockerfile`).
2. Expose port `7860` and configure `API_ID`, `API_HASH`, `BOT_TOKEN`, and optionally `CHANNEL_ID`.
3. Deploy and check `GET /` returns `{"status": "running"}`.

## HTML5 `<video>` Test Snippet (`/stream/3`)

```html
<!doctype html>
<html lang="en">
  <body style="margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh;">
    <video
      controls
      playsinline
      preload="metadata"
      style="width:min(960px,96vw);aspect-ratio:16/9;background:#000;border-radius:12px;"
      src="https://YOUR-BACKEND-URL/stream/3"
    ></video>
  </body>
</html>
```

## Connect to SkillSwap Admin Console

Open the **Admin Console → Command Console** and run:

```text
/server set telegram https://YOUR-BACKEND-URL
```

To switch back to Backblaze B2 anytime:

```text
/server set b2
```

To check the active server:

```text
/server status
```
