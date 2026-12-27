"""Routing choices, mixed-mode classroom example and natural-language fixtures."""
import unittest

from assistant_service import from_extraction
from examples import get_examples
from sensitivity import preview_problem
from solver import ModelError, solve_problem


class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.problem = get_examples()["mixed"]["problem"]

    def test_split_across_routes_and_strategy_comparison(self):
        result = solve_problem({**self.problem, "compare": True})
        for plan in result["plans"].values():
            self.assertEqual(plan["objective"], 340)
            self.assertEqual(plan["total_delivered"], 50)
            self.assertEqual(plan["matrices"], {
                "direct": [[30]], "source_hub": [[20]], "hub_demand": [[20]]
            })
        self.assertEqual(result["supplies"][0]["shipped"], 50)
        self.assertEqual(result["hubs"][0]["inflow"], result["hubs"][0]["outflow"])
        self.assertEqual({row["variable"] for row in result["cost_breakdown"]},
                         {"x1_1", "y1_1", "z1_1"})
        self.assertIn("z1_1 + x1_1 = 50", result["model"]["constraints"][0]["formula"])

    def test_mode_changes_and_infeasible_all(self):
        p = self.problem
        p["mode"] = "transport"
        self.assertEqual(solve_problem(p)["objective"], 400)
        p["mode"] = "transshipment"
        with self.assertRaisesRegex(ModelError, "轉運容量合計只有 20"):
            solve_problem(p)
        p["supply_policy"] = "up_to"
        for mode in ["transshipment", "mixed"]:
            p["mode"] = mode
            if mode == "mixed":
                p["costs"]["direct"] = [[None]]
            result = solve_problem(p)
            self.assertEqual(result["objective"], 100)
            self.assertEqual(result["total_shortage"], 30)

    def test_capacity_and_price_changes(self):
        for change, cost in [
            (dict(kind="capacity", id="h1", value=35), 295),
            (dict(kind="route_cost", stage="direct", source_id="s1", target_id="d1", value=4), 200),
            (dict(kind="route_cost", stage="source_hub", source_id="s1", target_id="h1", value=9), 400),
        ]:
            out = preview_problem(dict(problem=self.problem, change=change))
            self.assertEqual(out["scenario"]["after"]["cost"], cost)

    def test_gemini_mixed_extraction_requires_all_three_legs(self):
        p = dict(self.problem, budget=None, target_rate=85, routes=[
            dict(stage="source_hub", origin="台中倉", destination="嘉義站", cost=2),
            dict(stage="hub_demand", origin="嘉義站", destination="高雄店", cost=3),
            dict(stage="direct", origin="台中倉", destination="高雄店", cost=8),
        ])
        del p["costs"]
        self.assertEqual(solve_problem(from_extraction(p))["objective"], 340)
        p["routes"].pop()
        with self.assertRaisesRegex(ModelError, "台中倉 → 高雄店"):
            from_extraction(p)

    def test_spoken_examples(self):
        p = dict(self.problem, mode="transport", supply_policy="up_to",
                 supplies=[dict(id="s1", name="台北", supply=50), dict(id="s2", name="桃園", supply=40)],
                 demands=[dict(id="d1", name="新竹", demand=35, priority="medium"),
                          dict(id="d2", name="台中", demand=40, priority="medium")],
                 costs=dict(direct=[[2, 6], [4, 3]]))
        straight = solve_problem(p)
        self.assertEqual(straight["objective"], 190)
        self.assertEqual(straight["supplies"][0]["remaining"], 15)
        p.update(mode="transshipment", supply_policy="all",
                 supplies=[dict(id="s1", name="甲", supply=20), dict(id="s2", name="乙", supply=30)],
                 hubs=[dict(id="h1", name="中轉站", capacity=50)],
                 demands=[dict(id="d1", name="北店", demand=30, priority="medium"),
                          dict(id="d2", name="南店", demand=20, priority="medium")],
                 costs=dict(source_hub=[[2], [3]], hub_demand=[[1, 4]]))
        self.assertEqual(solve_problem(p)["objective"], 240)

    def test_split_two_stores_then_block_one_transfer(self):
        p = dict(self.problem, supplies=[dict(id="s1", name="斗六", supply=60)],
                 hubs=[dict(id="h1", name="莿桐", capacity=30)],
                 demands=[dict(id="d1", name="虎尾", demand=35, priority="medium"),
                          dict(id="d2", name="西螺", demand=25, priority="medium")],
                 costs=dict(direct=[[4, 9]], source_hub=[[2]], hub_demand=[[1, 2]]))
        r = solve_problem(p)
        self.assertEqual(r["objective"], 235)
        self.assertEqual(r["matrices"]["direct"], [[30, 0]])
        self.assertEqual(r["matrices"]["hub_demand"], [[5, 25]])
        p["costs"]["hub_demand"][0][0] = None
        self.assertEqual(solve_problem(p)["objective"], 240)
        p["supplies"][0]["supply"] = 61
        with self.assertRaisesRegex(ModelError, "超過總需求 60"):
            solve_problem(p)
