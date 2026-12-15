#!/usr/bin/env python3
"""Cover a voice recording or extend it from a timestamp on Cyno."""
import argparse
import json
import math
import os
import sys
import time
from urllib.parse import quote

import requests

BASE_URL = "https://api.cyno.ir"
MV = "chirp-v6"
COVER_MV = "acemusic-v1.1"


def call(session, method, path, payload=None):
    response = session.request(method, BASE_URL + path, json=payload,
                               timeout=(10, 35), allow_redirects=False)
    try:
        result = response.json()
    except ValueError:
        raise RuntimeError(f"{method} {path}: HTTP {response.status_code}, expected JSON") from None
    if not response.ok or not isinstance(result, dict) or result.get("code") != "success":
        if isinstance(result, dict):
            message = result.get("message")
            if not message and isinstance(result.get("error"), dict):
                message = result["error"].get("message")
        else:
            message = None
        raise RuntimeError(f"{method} {path}: HTTP {response.status_code}: {message or 'request failed'}")
    return result


def submit(session, path, payload):
    task_id = call(session, "POST", path, payload).get("data")
    if not isinstance(task_id, str) or not task_id.startswith("task_"):
        raise RuntimeError(f"{path}: expected a Cyno task ID")
    print(f"Task: {task_id}", file=sys.stderr, flush=True)
    return task_id


def poll(session, task_id, phase, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = call(session, "GET", "/suno/fetch/" + quote(task_id, safe=""))
        task = result.get("data")
        if not isinstance(task, dict) or not isinstance(task.get("status"), str):
            raise RuntimeError(f"{phase}: invalid task response")
        status = task["status"]
        print(f"{phase}: {status}", file=sys.stderr, flush=True)
        if status in ("SUCCESS", "FAILURE", "FAILED", "CANCELED", "CANCELLED"):
            return result
        time.sleep(min(5, max(0, deadline - time.monotonic())))
    raise RuntimeError(f"{phase}: stopped waiting for {task_id}; don't resubmit automatically")


def run(session, args):
    if args.mode == "cover":
        generation_id = submit(session, "/suno/submit/music", {
            "gpt_description_prompt": args.prompt,
            "cover_clip_id": args.url,
            "mv": COVER_MV,
            "make_instrumental": not args.vocals,
        })
        generation = poll(session, generation_id, "Cover generation", args.wait)
        return generation, 0 if generation["data"]["status"] == "SUCCESS" else 1

    upload_id = submit(session, "/suno/uploads/audio", {"url": args.url, "name": args.name, "timeout": 90})
    upload = poll(session, upload_id, "Import", args.wait)
    if upload["data"]["status"] != "SUCCESS":
        return upload, 1
    clips = upload["data"].get("data")
    if not isinstance(clips, list) or not any(isinstance(clip, dict) and isinstance(clip.get("clipId"), str) and clip["clipId"].strip() for clip in clips):
        print("Import finished without a clipId; generation not submitted", file=sys.stderr)
        return upload, 1
    generation_id = submit(session, "/suno/submit/music", {
        "task": "upload_extend", "continue_from_task_id": upload_id,
        "continue_at": args.continue_at, "mv": MV, "prompt": args.prompt,
        "title": args.title, "tags": args.tags, "make_instrumental": not args.vocals,
    })
    generation = poll(session, generation_id, "Generation", args.wait)
    return generation, 0 if generation["data"]["status"] == "SUCCESS" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Direct public HTTPS URL to an audio file you can use")
    parser.add_argument("--mode", choices=("continue", "cover"), default="continue", help="continue from a timestamp or make a new ACE cover")
    parser.add_argument("--continue-at", type=float, help="Position in seconds within the source audio (continue mode)")
    parser.add_argument("--name", default="Reference audio")
    parser.add_argument("--title", default="Continuation")
    parser.add_argument("--tags", default="ambient electronic")
    parser.add_argument("--prompt", help="Arrangement description in cover mode; lyrics or instructions in continue mode")
    parser.add_argument("--vocals", action="store_true")
    parser.add_argument("--wait", type=int, default=600, help="Seconds to wait per task")
    args = parser.parse_args()
    if args.prompt is None:
        args.prompt = "Create a new arrangement based on the reference recording" if args.mode == "cover" else "[Instrumental]"
    if args.mode == "continue" and (args.continue_at is None or not math.isfinite(args.continue_at) or args.continue_at < 0):
        parser.error("--continue-at is required in continue mode and must be finite and nonnegative")
    if args.wait <= 0:
        parser.error("--wait must be positive")
    key = os.environ.get("CYNO_API_KEY")
    if not key:
        parser.error("set CYNO_API_KEY to your Cyno inference API key")
    try:
        with requests.Session() as session:
            session.headers["Authorization"] = "Bearer " + key
            result, status = run(session, args)
    except (requests.RequestException, RuntimeError) as exc:
        print(str(exc).replace(key, "[REDACTED]"), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return status


if __name__ == "__main__":
    raise SystemExit(main())
