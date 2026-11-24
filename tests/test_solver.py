"""執行：python -m unittest discover -s tests -v"""
import copy
import unittest

from examples import get_examples
from solver import ModelError, generate_model, solve_problem


class TestTransportationLP(unittest.TestCase):
    def setUp(self):
        self.examples = get_examples()

    def example(self, name):
        return copy.deepcopy(self.examples[name]["problem"])

    def test_walsh_matches_lecture_solution(self):
        result = solve_problem(self.example("walsh"))
        self.assertEqual(result["objective"], 10043)
        self.assertEqual(result["total_delivered"], 260)
        self.assertEqual(result["total_shortage"], 30)
        # Walsh 有多個同成本最優解；只驗證最優值、守恆與滿足量，不固定唯一運送表。
        for i, farm in enumerate(self.example("walsh")["supplies"]):
            self.assertAlmostEqual(sum(result["matrices"]["source_hub"][i]), farm["supply"])
        self.assertEqual([x["delivered"] for x in result["demands"]], [90, 80, 90])
        for hub in result["hubs"]:
            self.assertAlmostEqual(hub["inflow"], hub["outflow"])

    def test_general_balanced(self):
        result = solve_problem(self.example("balanced"))
        self.assertEqual(result["total_supply"], 100)
        self.assertEqual(result["total_delivered"], 100)
        self.assertEqual(result["total_shortage"], 0)
        self.assertEqual(result["fulfillment_rate"], 100)
        self.assertGreater(result["objective"], 0)

    def test_priority_shortage_distribution(self):
        result = solve_problem(self.example("priority"))
        self.assertEqual(result["total_supply"], 75)
        self.assertEqual(result["total_delivered"], 75)
        self.assertEqual(result["total_shortage"], 35)
        self.assertEqual(result["demands"][0]["delivered"], 40)
        self.assertEqual(result["demands"][1]["delivered"], 35)
        self.assertEqual(result["demands"][2]["delivered"], 0)

    def test_cost_first_ignores_priority_order_but_ships_max(self):
        problem = self.example("priority")
        problem["strategy"] = "cost"
        result = solve_problem(problem)
        self.assertEqual(result["total_delivered"], 75)
        self.assertEqual(result["total_shortage"], 35)
        self.assertLess(result["objective"], solve_problem(self.example("priority"))["objective"])

    def test_disabled_routes_cannot_be_used(self):
        problem = self.example("balanced")
        problem["costs"]["direct"] = [[None,None,1],[None,1,None],[1,None,None]]
        result = solve_problem(problem)
        self.assertEqual(result["matrices"]["direct"][0][0], 0)
        self.assertEqual(result["matrices"]["direct"][0][1], 0)
        self.assertGreater(result["total_shortage"], 0)

    def test_hub_capacity(self):
        problem = self.example("walsh")
        problem["supply_policy"] = "up_to"
        problem["hubs"][0]["capacity"] = 100
        problem["hubs"][1]["capacity"] = 110
        result = solve_problem(problem)
        self.assertEqual(result["total_delivered"], 210)
        self.assertLessEqual(result["hubs"][0]["inflow"], 100)
        self.assertLessEqual(result["hubs"][1]["inflow"], 110)

    def test_all_supply_infeasible_when_demand_too_small(self):
        problem = self.example("balanced")
        problem["supply_policy"] = "all"
        problem["demands"][0]["demand"] = 0
        with self.assertRaises(ModelError):
            solve_problem(problem)

    def test_blank_cost_rejected_not_silently_blocked(self):
        problem = self.example("balanced")
        problem["costs"]["direct"][0][0] = ""
        with self.assertRaisesRegex(ModelError, "不能留空"):
            solve_problem(problem)

    def test_zero_cost_is_legal(self):
        problem = self.example("balanced")
        problem["costs"]["direct"] = [[0]*3 for _ in range(3)]
        result = solve_problem(problem)
        self.assertEqual(result["objective"], 0)
        self.assertEqual(result["total_delivered"], 100)

    def test_model_description_includes_correct_constraints(self):
        info = generate_model(self.example("walsh"))
        combined = "\n".join(x["formula"] for x in info["constraints"])
        self.assertIn("x1_1 + x2_1 + x3_1 = y1_1 + y1_2 + y1_3", combined)
        self.assertIn("y1_1 + y2_1 + u1 = 90", combined)

    def test_zero_edges_with_optional_supply(self):
        problem = self.example("balanced")
        problem["costs"]["direct"] = [[None]*3 for _ in range(3)]
        result = solve_problem(problem)
        self.assertEqual(result["total_delivered"], 0)
        self.assertEqual(result["total_shortage"], 100)


if __name__ == "__main__":
    unittest.main()
