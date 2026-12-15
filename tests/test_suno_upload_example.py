import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch


class FakeSession:
    def __init__(self, replies):
        self.replies = iter(replies)
        self.headers = {}
        self.calls = []

    def request(self, method, url, json=None, **kwargs):
        self.calls.append((method, url, json))
        reply = next(self.replies)
        return types.SimpleNamespace(ok=True, status_code=200, json=lambda: reply)


spec = importlib.util.spec_from_file_location(
    "suno_upload_example", Path(__file__).parents[1] / "examples" / "suno_upload_example.py"
)
assert spec is not None and spec.loader is not None
module = importlib.util.module_from_spec(spec)
fake_requests = types.ModuleType("requests")
fake_requests.__dict__.update(Session=FakeSession, RequestException=Exception)
with patch.dict(sys.modules, {"requests": fake_requests}):
    spec.loader.exec_module(module)


class SampleFlowTests(unittest.TestCase):
    def args(self):
        return types.SimpleNamespace(
            url="https://media.example.test/reference.mp3", name="Source", wait=10,
            mode="continue", continue_at=18, prompt="[Instrumental]", title="Continue",
            tags="ambient", vocals=False,
        )

    def test_cover_mode_uses_audio_url_with_ace_without_an_upload_task(self):
        args = self.args()
        args.mode = 'cover'
        args.prompt = 'A soulful pop arrangement with warm piano and expressive vocals'
        session = FakeSession([
            {"code":"success", "data":"task_cover"},
            {"code":"success", "data":{"status":"SUCCESS", "data":[{"clipId":"cover-result"}]}},
        ])
        result, exit_code = module.run(session, args)
        self.assertEqual(exit_code, 0)
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(session.calls[0][1], module.BASE_URL + '/suno/submit/music')
        payload = session.calls[0][2]
        self.assertEqual(payload['cover_clip_id'], args.url)
        self.assertEqual(payload['mv'], 'acemusic-v1.1')
        self.assertEqual(payload['gpt_description_prompt'], args.prompt)
        self.assertNotIn('continue_clip_id', payload)
        self.assertNotIn('task', payload)

    def test_cover_mode_uses_audio_url_with_ace_without_an_upload_task(self):
        args = self.args()
        args.mode = 'cover'
        args.prompt = 'A soulful pop arrangement with warm piano and expressive vocals'
        session = FakeSession([
            {"code":"success", "data":"task_cover"},
            {"code":"success", "data":{"status":"SUCCESS", "data":[{"clipId":"cover-result"}]}},
        ])
        result, exit_code = module.run(session, args)
        self.assertEqual(exit_code, 0)
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(session.calls[0][1], module.BASE_URL + '/suno/submit/music')
        payload = session.calls[0][2]
        self.assertEqual(payload['cover_clip_id'], args.url)
        self.assertEqual(payload['mv'], 'acemusic-v1.1')
        self.assertEqual(payload['gpt_description_prompt'], args.prompt)
        self.assertNotIn('continue_clip_id', payload)
        self.assertNotIn('task', payload)

    def test_import_then_continue_with_gateway_task_id_and_print_final_json(self):
        session = FakeSession([
            {"code":"success", "data":"task_upload"},
            {"code":"success", "data":{"status":"SUCCESS", "data":[{"clipId":"clip-fixture"}]}},
            {"code":"success", "data":"task_music"},
            {"code":"success", "data":{"status":"SUCCESS", "data":[{"clipId":"generated-fixture"}]}},
        ])
        result, exit_code = module.run(session, self.args())
        self.assertEqual(exit_code, 0)
        self.assertEqual(result["data"]["data"][0]["clipId"], "generated-fixture")
        self.assertEqual(session.calls[0][1], module.BASE_URL + "/suno/uploads/audio")
        self.assertEqual(session.calls[2][1], module.BASE_URL + "/suno/submit/music")
        self.assertEqual(session.calls[2][2]["continue_from_task_id"], "task_upload")
        self.assertEqual(session.calls[2][2]["task"], "upload_extend")

    def test_does_not_generate_if_completed_import_has_no_clip_id(self):
        session = FakeSession([
            {"code":"success", "data":"task_upload"},
            {"code":"success", "data":{"status":"SUCCESS", "data":[{}]}},
        ])
        result, exit_code = module.run(session, self.args())
        self.assertEqual(exit_code, 1)
        self.assertEqual(len(session.calls), 2)

    def test_does_not_generate_when_import_fails(self):
        session = FakeSession([
            {"code":"success", "data":"task_upload"},
            {"code":"success", "data":{"status":"FAILURE", "fail_reason":"fixture"}},
        ])
        result, exit_code = module.run(session, self.args())
        self.assertEqual(exit_code, 1)
        self.assertEqual(len(session.calls), 2)


if __name__ == "__main__":
    unittest.main()
