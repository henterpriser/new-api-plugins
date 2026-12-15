---
translations:
  zh-CN: README.zh-CN.md
---
# SunoAPI

Generates songs, lyrics, and imports audio through a [SunoAPI](https://github.com/Suno-API/Suno-API) service that you deploy yourself.

## Channel setup

- Choose the SunoAPI (36) channel type.
- The key is the access key your SunoAPI service expects. The plugin sends it as a Bearer token.
- Enter the address of your SunoAPI service as the API address. This channel type has no default address.
- To use another New API gateway as the upstream, choose New API (60) and enter that gateway's address and one of its tokens. That gateway needs the SunoAPI plugin too.

## Models and endpoints

| Endpoint | What it does | Models |
| --- | --- | --- |
| `POST /suno/submit/music` | Generates songs from a description or from your own lyrics. | `suno_music` |
| `POST /suno/submit/lyrics` | Generates lyrics from a prompt. | `suno_lyrics` |
| `POST /suno/uploads/audio` | Imports audio that the provider can fetch from a public HTTPS URL. Returns an asynchronous upload task ID. | `suno_uploads` |
| `POST /v1/responses` | Generates songs or lyrics through the Responses API, as a stream, a blocking call or a background call. | `suno_music`, `suno_lyrics` |

Poll `GET /suno/fetch/{task_id}` for one task or `POST /suno/fetch` with `{"ids":[...]}` for several. A successful upload task returns a `clipId` in its result. Submit that gateway task ID to `continue_from_task_id` with `task: "upload_extend"`; the gateway verifies that it belongs to your account and resolves the returned `clipId` before calling Suno. A continuation may return two clips.

The audio URL must be publicly reachable by the provider. The URL is sent to Suno; the gateway does not download the file. Use an HTTPS URL and a descriptive `name`; `timeout` is optional and defaults to 90 seconds (range 1–300).

## Billing

Song and lyrics requests reserve 2 and 1 `clips`, respectively, then settle on the number of clips returned. Audio import is billed separately as 1 `uploads` unit when its asynchronous task succeeds. Set the `uploads` unit price on the `suno_uploads` model. Failed imports are not settled as successful uploads.

## Example: import and continue audio

```bash
# Import a publicly reachable audio file.
curl https://your-gateway.example/suno/uploads/audio \
  -H "Authorization: Bearer ***" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://media.example.com/reference.mp3","name":"Reference track","timeout":90}'
```

The response's `data` is the gateway task ID. Wait until its status is `SUCCESS`, then pass that same gateway task ID to continuation:

```bash
curl https://your-gateway.example/suno/submit/music \
  -H "Authorization: Bearer ***" \
  -H "Content-Type: application/json" \
  -d '{"task":"upload_extend","continue_from_task_id":"task_...","continue_at":18,"mv":"chirp-v6","prompt":"Continue with a new instrumental section","title":"Second chapter","tags":"ambient electronic","make_instrumental":true}'
```

The gateway resolves the clip ID from the completed, account-owned upload task; clients don't need to copy or invent the provider clip ID.

## Cover a voice recording

For a new song based on a voice recording, use ACE cover mode. OpenLux accepts a public audio URL directly in `cover_clip_id`; this path does not first create an upload task. It creates a new cover, rather than continuing from a timestamp.

```bash
export CYNO_API_KEY='***'
python3 examples/suno_upload_example.py 'https://media.example.com/my-voice.mp3' \
  --mode cover --prompt 'Soulful pop, warm piano, expressive lead vocal' --vocals
```

The example submits `mv: "acemusic-v1.1"` and uses the URL as `cover_clip_id`. ACE pricing differs by model and can differ by channel; check your configured rate before creating a song.

On a compatible channel, enable both `suno_uploads` and `suno_music` so continuation can use the same channel. This route imports by URL; it does not accept multipart file uploads.

See the [Python example](../../../examples/suno_upload_example.py) for cover and continuation modes. Install its dependency with `python3 -m pip install requests`.

## Example

```bash
curl https://your-gateway.example.com/suno/submit/music \
  -H "Authorization: Bearer sk-..." \
  -H "Content-Type: application/json" \
  -d '{"gpt_description_prompt": "A cheerful acoustic song about a cat cafe on a rainy afternoon"}'
```

The reply's `data` is the task ID. Poll it until the status is `SUCCESS`:

```bash
curl https://your-gateway.example.com/suno/fetch/{task_id} \
  -H "Authorization: Bearer sk-..."
```

## Limits

- A song request without `mv` uses `chirp-v3-0`. A request without `make_instrumental` generates vocals.
- A lyrics request needs a `prompt`.
- On `/v1/responses`, fields in `metadata` are passed to SunoAPI as request fields.
