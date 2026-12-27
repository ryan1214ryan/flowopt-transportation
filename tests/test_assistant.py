"""The Gemini boundary is simulated; these tests never need a live API key."""

from copy import deepcopy
import json
import os
import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError
from uuid import uuid4

from app import app
import assistant_service as ai
from examples import get_examples


def extraction(trans=False):
    p = dict(
        mode="transport",
        strategy="cost",
        supply_policy="up_to",
        target_rate=85,
        budget=None,
        supplies=[dict(name="甲", supply=10)],
        hubs=[],
        demands=[dict(name="乙", demand=8, priority="medium")],
        routes=[dict(stage="direct", origin="甲", destination="乙", cost=3)],
    )
    if trans:
        p.update(
            mode="transshipment",
            hubs=[dict(name="丙", capacity=7)],
            routes=[
                dict(stage="hub_demand", origin="丙", destination="乙", cost=2),
                dict(stage="source_hub", origin="甲", destination="丙", cost=3),
            ],
        )
    return p


class AssistantTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.a, self.b = str(uuid4()), str(uuid4())
        self.payload = dict(
            problem_thread_id=self.a,
            action="calculate",
            thread_id=self.a,
            messages=[dict(role="user", thread_id=self.a, text="只算甲倉的配送")],
        )
        env = patch.dict(
            os.environ, {"GEMINI_API_KEY": "", "GEMINI_MODEL": ai.DEFAULT_MODEL}
        )
        env.start()
        self.addCleanup(env.stop)

    def post(self, **kw):
        return self.client.post("/api/assistant", json={**self.payload, **kw})

    @patch("assistant_service.generate")
    def test_reject_cross_thread_before_gemini(self, generate):
        messages = self.payload["messages"] + [
            dict(role="assistant", thread_id=self.b, text="其他對話")
        ]
        self.assertEqual(self.post(messages=messages).status_code, 400)
        self.assertEqual(self.post(thread_id=self.b).status_code, 400)
        self.assertEqual(self.post(thread_id="").status_code, 400)
        self.assertEqual(
            self.post(
                problem=get_examples()["balanced"]["problem"], problem_thread_id=self.b
            ).status_code,
            400,
        )
        generate.assert_not_called()

    @patch("assistant_service.generate")
    def test_send_reply_without_calculation(self, generate):
        generate.return_value = {"reply": "請補充各路線的單位運費。"}
        r = self.post(action="chat").json
        self.assertEqual(r["thread_id"], self.a)
        self.assertNotIn("problem", r)
        self.assertNotIn("result", r)

    @patch("assistant_service.generate")
    def test_missing_data_stays_in_chat(self, generate):
        generate.return_value = {"problem": None, "reply": "請補充運費。"}
        r = self.post().json
        self.assertTrue(r["ok"])
        self.assertNotIn("result", r)

    @patch("assistant_service.generate")
    def test_solver_computes_actual_cost_and_fills_editor(self, generate):
        for trans, cost in [(False, 24), (True, 35)]:
            generate.return_value = {
                "reply": "已整理",
                "problem": extraction(trans),
                "result": {"objective": 999},
            }
            r = self.post().json
            self.assertEqual(r["result"]["objective"], cost)
            self.assertEqual(len(r["result"]["plans"]), 3)
            self.assertEqual(len(r["problem"]["hubs"]), 1)
            self.assertEqual(
                set(r["problem"]["costs"]), {"direct", "source_hub", "hub_demand"}
            )

    @patch("assistant_service.generate")
    def test_incomplete_untrusted_route_data(self, generate):
        for kind in ["missing", "dupe", "bad", "negative", "wrong_type", "wrong_mode"]:
            p = extraction()
            if kind == "missing":
                p["routes"] = []
            elif kind == "dupe":
                p["routes"] *= 2
            elif kind == "bad":
                p["routes"][0]["origin"] = "不存在"
            elif kind == "negative":
                p["routes"][0]["cost"] = -1
            elif kind == "wrong_type":
                p["supplies"][0]["supply"] = True
            else:
                p["routes"][0]["stage"] = "hub_demand"
            generate.return_value = {"problem": p, "reply": "請檢查"}
            r = self.post()
            self.assertEqual(r.status_code, 400)
            self.assertNotIn("result", r.json)

    @patch("assistant_service.generate")
    def test_previous_inputs_and_new_inputs_are_separate(self, generate):
        generate.return_value = {"problem": extraction(), "reply": "更新"}
        msgs = deepcopy(self.payload["messages"])
        msgs.append(dict(role="user", thread_id=self.a, text="只修改運費"))
        self.post(
            messages=msgs, boundary=1, problem=get_examples()["priority"]["problem"]
        )
        ctx = generate.call_args.args[1]
        self.assertEqual(ctx["subsequent"], [{"role": "user", "text": "只修改運費"}])
        self.assertEqual(len(ctx["prior"]), 1)
        self.assertEqual(ctx["current_graph"]["supplies"][0]["supply"], 40)

    @patch("assistant_service.generate")
    def test_recommend_recalculates_from_edited_graph(self, generate):
        p = get_examples()["balanced"]["problem"]
        p["supplies"][0]["supply"] = 25
        generate.return_value = {"strategy": "goal", "reply": "先照顧未達標站點"}
        r = self.post(action="recommend", problem=p, result={"objective": 1}).json
        self.assertEqual(r["source"], "Gemini")
        self.assertEqual(r["strategy"], "goal")
        self.assertEqual(
            generate.call_args.args[1]["verified_plans"]["cost"]["shortage"], 15
        )
        self.assertIn("缺口 15", r["reply"])

    def test_no_key(self):
        self.assertEqual(self.post().status_code, 503)
        r = self.post(
            action="recommend", problem=get_examples()["walsh"]["problem"]
        ).json
        self.assertEqual(r["source"], "求解器")
        self.assertIn("10,091", r["reply"])
        for sample, cost in [("priority", 395), ("balanced", 400), ("walsh", 10043)]:
            self.payload["messages"][0]["text"] = ai.SAMPLES[sample]
            self.assertEqual(self.post().json["result"]["objective"], cost)

    @patch("assistant_service.urlopen")
    def test_rest_schema_and_key(self, open_url):
        os.environ["GEMINI_API_KEY"] = "server-only-test"
        response = MagicMock()
        response.__enter__.return_value.read.return_value = json.dumps(
            {
                "candidates": [
                    {
                        "finishReason": "STOP",
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {"reply": "整理", "problem": extraction()}
                                    )
                                }
                            ]
                        },
                    }
                ]
            }
        ).encode()
        open_url.return_value = response
        r = self.post()
        self.assertTrue(r.json["ok"])
        req = open_url.call_args.args[0]
        self.assertIn("server-only-test", dict(req.header_items()).values())
        self.assertNotIn("server-only-test", req.full_url)
        self.assertNotIn(b"server-only-test", r.data)
        self.assertNotIn(b"server-only-test", self.client.get("/").data)
        config = json.loads(req.data)["generationConfig"]
        self.assertEqual(config["responseMimeType"], "application/json")
        self.assertEqual(config["responseJsonSchema"], ai.SCHEMAS["calculate"])

    @patch("assistant_service.urlopen")
    def test_http_error_not_exposed(self, open_url):
        os.environ["GEMINI_API_KEY"] = "server-only-test"
        open_url.side_effect = HTTPError("test", 429, "server-only-test", {}, None)
        r = self.post()
        self.assertEqual(r.status_code, 429)
        self.assertNotIn(b"server-only-test", r.data)

    @patch("assistant_service.urlopen")
    def test_limit_stops_request(self, open_url):
        os.environ.update(GEMINI_API_KEY="server-only-test", FLOWOPT_AI_DAILY_LIMIT="0")
        self.assertEqual(self.post().status_code, 429)
        open_url.assert_not_called()
