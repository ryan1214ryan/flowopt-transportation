"""Exercise graph-grounded answers with the same endpoint used by the chat."""

import unittest
from copy import deepcopy
from unittest.mock import patch
from uuid import uuid4

from app import app

QUESTION = "我想問為什麼我將台北到嘉義以及嘉義到新竹設定為1元，而台北到新竹為3元，但還是不走嘉義轉運"


def sample():
    return dict(
        mode="mixed",
        strategy="cost",
        supply_policy="up_to",
        supplies=[
            dict(id="s1", name="台北", supply=50),
            dict(id="s2", name="桃園", supply=40),
        ],
        hubs=[dict(id="h1", name="嘉義", capacity=35)],
        demands=[
            dict(id="d1", name="新竹", demand=35),
            dict(id="d2", name="台中", demand=40),
        ],
        costs=dict(direct=[[2, 6], [4, 3]], source_hub=[[1], [7]], hub_demand=[[1, 7]]),
    )


class GraphChecks(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.tid = str(uuid4())
        self.problem = sample()
        mock = patch("assistant_service.generate", return_value={"reply": "模型回覆"})
        self.generate = mock.start()
        self.addCleanup(mock.stop)

    def ask(self, text, action="chat"):
        response = self.client.post(
            "/api/assistant",
            json=dict(
                thread_id=self.tid,
                problem_thread_id=self.tid,
                problem=self.problem,
                action=action,
                messages=[dict(thread_id=self.tid, role="user", text=text)],
            ),
        )
        self.assertEqual(response.status_code, 200, response.json)
        return response.json

    def test_screenshot(self):
        original = deepcopy(self.problem)
        for action in ["chat", "calculate"]:
            response = self.ask(QUESTION, action)
            self.assertTrue(response["checked"])
            self.assertNotIn("problem", response)
            answer = response["reply"]
            for fact in [
                "台北 → 新竹",
                "2 元",
                "桃園 → 台中",
                "1 + 1 = 2",
                "同價",
                "35 件",
                "總運費不變",
            ]:
                self.assertIn(fact, answer)
        self.assertEqual(original, self.problem)
        self.generate.assert_not_called()

    def test_current_price_and_aliases(self):
        self.problem["supplies"][0]["name"] = "台北倉庫"
        self.problem["costs"]["direct"][0][0] = 2.5
        r = self.ask("請問臺北 → 新竹不是３元嗎？")
        self.assertIn("台北倉庫 → 新竹", r["reply"])
        self.assertIn("2.5 元", r["reply"])
        self.generate.assert_not_called()

    def test_quantity_capacity_supply_demand_and_total(self):
        for text, expected in [
            ("台北到新竹運量不是30嗎", "運量是 35"),
            ("嘉義容量是50嗎", "容量是 35"),
            ("台北供應是40嗎", "供應量是 50"),
            ("新竹需求不是50嗎？", "需求量是 35"),
            ("總成本是225嗎？", "總運費是 190"),
            ("總缺口為15嗎？", "總缺口是 0"),
        ]:
            self.assertIn(expected, self.ask(text)["reply"], text)
        self.generate.assert_not_called()

    def test_no_assumed_unlimited_transfer_or_nonunique_match(self):
        self.problem["hubs"][0]["capacity"] = 10
        self.problem["costs"]["direct"][1][0] = 3
        answer = self.ask(QUESTION)["reply"]
        self.assertIn("10 件改走", answer)
        self.assertNotIn("桃園 → 台中", answer)

    def test_missing_leg_is_not_free(self):
        self.problem["costs"]["source_hub"][0][0] = None
        answer = self.ask(QUESTION)["reply"]
        self.assertIn("停用", answer)
        self.assertNotIn("同價", answer)

    def test_changes_and_hypotheticals_are_not_corrections(self):
        for text in [
            "幫我把台北到新竹改成3元好嗎？",
            "如果台北到新竹是3元，會怎樣？",
            "請把台北到新竹設定為3元",
            "台北到新竹改成3元",
        ]:
            self.assertEqual(self.ask(text)["source"], "Gemini")
        context = self.generate.call_args.args[1]
        leg = context["verified_graph"]["routes"][0]
        self.assertEqual(
            (leg["origin"], leg["destination"], leg["unit_cost"], leg["quantity"]),
            ("台北", "新竹", 2, 35),
        )

    def test_chain_price_is_not_assigned_to_the_last_leg(self):
        self.assertEqual(self.ask("台北→嘉義→新竹 3 元嗎？")["source"], "Gemini")
        self.generate.assert_called_once()

    def test_infeasible_graph_does_not_invent_a_flow(self):
        self.problem["supply_policy"] = "all"
        reply = self.ask(QUESTION)["reply"]
        self.assertIn("無可行解", reply)
        self.assertNotIn("35 件", reply)
