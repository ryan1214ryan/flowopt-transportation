"""運輸／轉運線性規劃求解核心。數量為連續非負變數。"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.optimize import linprog

PRIORITIES = ("high", "medium", "low")
STRATEGIES = ("cost", "priority", "goal")
ROUTE_STAGES = {
    "transport": ("direct",),
    "transshipment": ("source_hub", "hub_demand"),
    "mixed": ("direct", "source_hub", "hub_demand"),
}
WEIGHTS = {"high": 3, "medium": 2, "low": 1}
LIMITS = {"supplies": 12, "hubs": 8, "demands": 12}


class ModelError(ValueError):
    """提供可直接顯示給使用者的輸入或無可行解訊息。"""


def real(value: Any, label: str, *, optional: bool = False) -> float | None:
    if optional and value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ModelError(f"{label}必須是數字，不能留空。")
    try:
        value = float(value)
    except OverflowError:
        raise ModelError(f"{label}數值過大。")
    if not math.isfinite(value) or value < 0:
        raise ModelError(f"{label}必須是大於或等於 0 的有限數字。")
    return value


def validate_matrix(raw: Any, rows: int, cols: int, label: str) -> list[list[float | None]]:
    if not isinstance(raw, list) or len(raw) != rows:
        raise ModelError(f"{label}的列數與節點數量不一致。")
    matrix = []
    for i, line in enumerate(raw):
        if not isinstance(line, list) or len(line) != cols:
            raise ModelError(f"{label}第 {i+1} 列的欄數不正確。")
        matrix.append([real(v, f"{label}（{i+1}, {j+1}）", optional=True) for j, v in enumerate(line)])
    return matrix


def validate_payload(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ModelError("請提交有效的 JSON 題目資料。")
    mode = payload.get("mode")
    if not isinstance(mode, str) or mode not in ROUTE_STAGES:
        raise ModelError("請選擇只直送、必經轉運點或兩者皆可。")
    strategy = payload.get("strategy", "priority")
    if strategy not in STRATEGIES:
        raise ModelError("求解策略不正確。")
    supply_policy = payload.get("supply_policy", "up_to")
    if supply_policy not in ("up_to", "all"):
        raise ModelError("供應條件不正確。")

    def nodes(key: str, min_count: int) -> list[dict[str, Any]]:
        raw = payload.get(key)
        if not isinstance(raw, list) or not min_count <= len(raw) <= LIMITS[key]:
            raise ModelError(f"{key}數量需介於 {min_count} 到 {LIMITS[key]} 個。")
        result = []
        seen_ids, seen_names = set(), set()
        for idx, row in enumerate(raw):
            if not isinstance(row, dict):
                raise ModelError(f"{key}第 {idx+1} 個節點格式有誤。")
            ident = row.get("id")
            name = row.get("name")
            if not isinstance(ident, str) or not ident or len(ident) > 80:
                raise ModelError(f"{key}第 {idx+1} 個節點缺少有效 ID。")
            if not isinstance(name, str) or not name.strip() or len(name) > 40:
                raise ModelError(f"{key}第 {idx+1} 個節點名稱不可空白，最多 40 字。")
            if ident in seen_ids or name.strip() in seen_names:
                raise ModelError(f"{key}的節點 ID 或名稱不能重複。")
            seen_ids.add(ident); seen_names.add(name.strip())
            cleaned = {"id": ident, "name": name.strip()}
            if key == "supplies":
                cleaned["supply"] = real(row.get("supply"), f"{name} 的供應量")
            elif key == "demands":
                cleaned["demand"] = real(row.get("demand"), f"{name} 的需求量")
                if row.get("priority", "medium") not in PRIORITIES:
                    raise ModelError(f"{name} 的優先等級不正確。")
                cleaned["priority"] = row.get("priority", "medium")
            else:
                cleaned["capacity"] = real(row.get("capacity"), f"{name} 的容量", optional=True)
            result.append(cleaned)
        return result

    supplies, demands = nodes("supplies", 1), nodes("demands", 1)
    hubs = nodes("hubs", 1) if mode != "transport" else []
    raw_costs = payload.get("costs")
    if not isinstance(raw_costs, dict):
        raise ModelError("尚未輸入運輸成本矩陣。")
    costs: dict[str, list[list[float | None]]] = {}
    if "direct" in ROUTE_STAGES[mode]:
        costs["direct"] = validate_matrix(raw_costs.get("direct"), len(supplies), len(demands), "一般運輸成本")
    if hubs:
        costs["source_hub"] = validate_matrix(raw_costs.get("source_hub"), len(supplies), len(hubs), "供應點至轉運點成本")
        costs["hub_demand"] = validate_matrix(raw_costs.get("hub_demand"), len(hubs), len(demands), "轉運點至需求點成本")
    target = real(payload.get("target_rate", 85), "各點目標滿足率")
    if target > 100:
        raise ModelError("各點目標滿足率必須介於 0% 和 100%。")
    return {"target_rate": target, "budget": real(payload.get("budget"), "運費預算", optional=True), "mode": mode, "strategy": strategy, "supply_policy": supply_policy,
            "supplies": supplies, "hubs": hubs, "demands": demands, "costs": costs}


@dataclass
class Arc:
    name: str
    stage: str
    i: int
    j: int
    cost: float


class LPModel:
    def __init__(self, problem: dict[str, Any]):
        self.p = problem
        self.s = problem["supplies"]
        self.h = problem["hubs"]
        self.d = problem["demands"]
        self.arcs: list[Arc] = []
        self.arc_indices: dict[tuple[str, int, int], int] = {}
        self.costs = []
        self._create_arcs()
        self.n_arc = len(self.arcs)
        self.start_dev = self.n_arc + len(self.d)
        self.goal = problem["strategy"] == "goal"
        self.targets = [d["demand"] * problem["target_rate"] / 100 for d in self.d]
        self.n = self.start_dev + (len(self.d) if self.goal else 0)
        self.obj_cost = np.zeros(self.n)
        self.obj_cost[:self.n_arc] = self.costs
        self.bounds = [(0, None)] * self.n_arc + [(0, d["demand"]) for d in self.d]
        if self.goal:
            self.bounds += [(0, t) for t in self.targets]
        self.ub_rows: list[np.ndarray] = []
        self.ub_rhs: list[float] = []
        self.eq_rows: list[np.ndarray] = []
        self.eq_rhs: list[float] = []
        self._constraints()

    def _create_arcs(self) -> None:
        def add(stage: str, matrix: list[list[float | None]], prefix: str) -> None:
            for i, row in enumerate(matrix):
                for j, cost in enumerate(row):
                    if cost is not None:
                        index = len(self.arcs)
                        self.arcs.append(Arc(f"{prefix}{i+1}_{j+1}", stage, i, j, cost))
                        self.arc_indices[(stage, i, j)] = index
                        self.costs.append(cost)
        if "direct" in self.p["costs"]:
            add("direct", self.p["costs"]["direct"], "z" if self.h else "x")
        if self.h:
            add("source_hub", self.p["costs"]["source_hub"], "x")
            add("hub_demand", self.p["costs"]["hub_demand"], "y")

    def _new_row(self) -> np.ndarray:
        return np.zeros(self.n)

    def _constraints(self) -> None:
        for i, node in enumerate(self.s):
            row = self._new_row()
            for ix, arc in enumerate(self.arcs):
                if arc.i == i and arc.stage in ("direct", "source_hub"):
                    row[ix] = 1
            if self.p["supply_policy"] == "all":
                self.eq_rows.append(row);self.eq_rhs.append(node["supply"])
            else:
                self.ub_rows.append(row);self.ub_rhs.append(node["supply"])

        if self.h:
            for j, hub in enumerate(self.h):
                row = self._new_row()
                for ix, arc in enumerate(self.arcs):
                    if arc.stage == "source_hub" and arc.j == j:
                        row[ix] += 1
                    elif arc.stage == "hub_demand" and arc.i == j:
                        row[ix] -= 1
                self.eq_rows.append(row);self.eq_rhs.append(0)
                if hub["capacity"] is not None:
                    cap_row = self._new_row()
                    for ix, arc in enumerate(self.arcs):
                        if arc.stage == "source_hub" and arc.j == j:
                            cap_row[ix] = 1
                    self.ub_rows.append(cap_row);self.ub_rhs.append(hub["capacity"])

        for k, demand in enumerate(self.d):
            row = self._new_row()
            for ix, arc in enumerate(self.arcs):
                if arc.j == k and arc.stage in ("direct", "hub_demand"):
                    row[ix] = 1
            row[self.n_arc + k] = 1
            self.eq_rows.append(row);self.eq_rhs.append(demand["demand"])

            if self.goal:
                # delivered + deviation >= target; shortage = demand - delivered.
                lower = self._new_row()
                lower[self.n_arc + k] = 1
                lower[self.start_dev + k] = -1
                self.ub_rows.append(lower)
                self.ub_rhs.append(demand["demand"] - self.targets[k])

    def _solve_lp(self, objective: np.ndarray, additional_eq: list[tuple[np.ndarray, float]]):
        aeq = self.eq_rows + [x[0] for x in additional_eq]
        beq = self.eq_rhs + [x[1] for x in additional_eq]
        result = linprog(objective,
                         A_ub=np.array(self.ub_rows) if self.ub_rows else None,
                         b_ub=np.array(self.ub_rhs) if self.ub_rhs else None,
                         A_eq=np.array(aeq) if aeq else None,
                         b_eq=np.array(beq) if beq else None,
                         bounds=self.bounds,
                         method="highs")
        if result.status == 2:
            if self.p["supply_policy"] == "all":
                supply = sum(s["supply"] for s in self.s)
                demand = sum(d["demand"] for d in self.d)
                if supply > demand:
                    raise ModelError(f"無可行解。供應量 {fmt(supply)} 超過總需求 {fmt(demand)}，"
                                     "無法全部運出。可改選「可有剩餘」或調整供需。")
                if self.p["mode"] == "transshipment" and all(h["capacity"] is not None for h in self.h):
                    capacity = sum(h["capacity"] for h in self.h)
                    if supply > capacity:
                        raise ModelError(f"無可行解。需要運出 {fmt(supply)}，轉運容量合計只有 {fmt(capacity)}。"
                                         "可增加容量，或依題意改選「兩者皆可」或「可有剩餘」。")
            raise ModelError("找不到符合所有限制式的可行解。請確認路線、供應必須全部運出、轉運容量等設定。")
        if result.status == 3:
            raise ModelError("模型無界，請檢查輸入條件。")
        if not result.success:
            raise ModelError(f"求解器無法完成運算：{result.message}")
        return result

    def solve(self) -> dict[str, Any]:
        fixed: list[tuple[np.ndarray, float]] = []
        stage_summaries = []
        budget = self.p.get("budget")
        if budget is not None:
            # min max(0, cost - budget), then lock that deviation for later stages.
            cheapest = self._solve_lp(self.obj_cost, fixed)
            self.ub_rows.append(self.obj_cost)
            self.ub_rhs.append(max(budget, cheapest.fun))
        if self.goal:
            objective = self._new_row()
            objective[self.start_dev:] = [WEIGHTS[d["priority"]] for d in self.d]
            optimum = self._solve_lp(objective, fixed)
            fixed.append((objective, max(0.0, float(optimum.fun))))
        if self.p["strategy"] == "priority":
            groups = [(label, [i for i, demand in enumerate(self.d) if demand["priority"] == label])
                      for label in PRIORITIES]
        else:
            groups = [("all", list(range(len(self.d))))]

        for group, indices in groups:
            if not indices:
                continue
            objective = np.zeros(self.n)
            objective[[self.n_arc + i for i in indices]] = 1.0
            result = self._solve_lp(objective, fixed)
            shortage = float(sum(result.x[self.n_arc + i] for i in indices))
            # 固定高優先群組的最小缺口，再進入下一個子問題。
            fixed.append((objective, max(0.0, shortage)))
            stage_summaries.append({"group": group, "min_shortage": clean(shortage)})

        result = self._solve_lp(self.obj_cost, fixed)
        amounts = np.maximum(result.x, 0.0)
        cost = sum(arc.cost * amounts[i] for i, arc in enumerate(self.arcs))
        fulfilled = np.zeros(len(self.d))
        shipped = np.zeros(len(self.s))
        hubs_in = np.zeros(len(self.h))
        hubs_out = np.zeros(len(self.h))
        for i, arc in enumerate(self.arcs):
            value = amounts[i]
            if arc.stage == "direct":
                shipped[arc.i] += value; fulfilled[arc.j] += value
            elif arc.stage == "source_hub":
                shipped[arc.i] += value; hubs_in[arc.j] += value
            else:
                hubs_out[arc.i] += value; fulfilled[arc.j] += value

        matrices: dict[str, list[list[float]]] = {}
        for stage, costs in self.p["costs"].items():
            matrix = [[0.0] * len(row) for row in costs]
            for arc in self.arcs:
                if arc.stage == stage:
                    matrix[arc.i][arc.j] = clean(amounts[self.arc_indices[(stage, arc.i, arc.j)]])
            matrices[stage] = matrix

        demand_results = []
        for k, demand in enumerate(self.d):
            missing = max(0.0, demand["demand"] - fulfilled[k])
            demand_results.append({**demand, "target": clean(self.targets[k]),
                                   "weight": WEIGHTS[demand["priority"]],
                                   "deviation": clean(max(0, self.targets[k]-fulfilled[k])),
                                   "delivered": clean(fulfilled[k]),
                                   "shortage": clean(missing),
                                   "rate": clean(100 * fulfilled[k] / demand["demand"]) if demand["demand"] else 100})
        priorities = []
        for level in PRIORITIES:
            group_rows = [r for r in demand_results if r["priority"] == level]
            if group_rows:
                priorities.append({"priority": level, "demand": clean(sum(r["demand"] for r in group_rows)),
                                   "delivered": clean(sum(r["delivered"] for r in group_rows)),
                                   "shortage": clean(sum(r["shortage"] for r in group_rows))})
        total_demand = sum(d["demand"] for d in self.d)
        total_delivery = sum(r["delivered"] for r in demand_results)
        return {
            "strategy": self.p["strategy"],
            "target_rate": self.p["target_rate"],
            "weighted_deviation": clean(sum(WEIGHTS[d["priority"]] * max(0, self.targets[i]-fulfilled[i])
                                            for i, d in enumerate(self.d))),
            "budget_over": None if budget is None else clean(max(0, cost-budget)),
            "status": "optimal", "objective": clean(cost), "total_supply": clean(sum(s["supply"] for s in self.s)),
            "total_demand": clean(total_demand), "total_delivered": clean(total_delivery),
            "total_shortage": clean(sum(r["shortage"] for r in demand_results)),
            "fulfillment_rate": clean(100*total_delivery/total_demand) if total_demand else 100,
            "matrices": matrices, "demands": demand_results,
            "supplies": [{**s, "shipped": clean(shipped[i]), "remaining": clean(s["supply"]-shipped[i])}
                         for i, s in enumerate(self.s)],
            "hubs": [{**h, "inflow": clean(hubs_in[j]), "outflow": clean(hubs_out[j])}
                     for j, h in enumerate(self.h)],
            "priorities": priorities, "stages": stage_summaries,
            "cost_breakdown": self._cost_breakdown(amounts),
        }

    def _cost_breakdown(self, amounts) -> list[dict[str, Any]]:
        breakdown = []
        for i, arc in enumerate(self.arcs):
            quantity = clean(amounts[i])
            if quantity <= 1e-8:
                continue
            if arc.stage == "direct":
                start, end = self.s[arc.i]["name"], self.d[arc.j]["name"]
            elif arc.stage == "source_hub":
                start, end = self.s[arc.i]["name"], self.h[arc.j]["name"]
            else:
                start, end = self.h[arc.i]["name"], self.d[arc.j]["name"]
            breakdown.append({"from": start, "to": end, "quantity": quantity,
                              "unit_cost": clean(arc.cost), "cost": clean(quantity * arc.cost),
                              "variable": arc.name})
        return breakdown

    def describe(self) -> dict[str, Any]:
        costs = [f"{fmt(arc.cost)}·{arc.name}" for arc in self.arcs]
        objective = " + ".join(costs) or "0"
        constraints: list[dict[str, str]] = []
        for i, supply in enumerate(self.s):
            terms = [a.name for a in self.arcs if a.i == i and a.stage in ("direct", "source_hub")]
            operator = "=" if self.p["supply_policy"] == "all" else "≤"
            constraints.append({"group": "供應限制", "label": supply["name"],
                                "formula": f"{' + '.join(terms) or '0'} {operator} {fmt(supply['supply'])}"})
        for j, hub in enumerate(self.h):
            inflow = [a.name for a in self.arcs if a.stage == "source_hub" and a.j == j]
            outflow = [a.name for a in self.arcs if a.stage == "hub_demand" and a.i == j]
            constraints.append({"group": "轉運流量平衡", "label": hub["name"],
                                "formula": f"{' + '.join(inflow) or '0'} = {' + '.join(outflow) or '0'}"})
            if hub["capacity"] is not None:
                constraints.append({"group": "轉運容量", "label": hub["name"],
                                    "formula": f"{' + '.join(inflow) or '0'} ≤ {fmt(hub['capacity'])}"})
        for k, demand in enumerate(self.d):
            terms = [a.name for a in self.arcs if a.stage in ("direct", "hub_demand") and a.j == k]
            constraints.append({"group": "需求與缺口", "label": demand["name"],
                                "formula": f"{' + '.join(terms + [f'u{k+1}'])} = {fmt(demand['demand'])}"})
        constraints.append({"group": "非負限制", "label": "全部變數",
                            "formula": "所有運送量與缺口變數均 ≥ 0"})
        steps = (["優先最小化高 → 中 → 低需求群組的缺口", "固定各群組最佳缺口後，最小化總運輸成本"]
                 if self.p["strategy"] == "priority" else
                 ["先最小化全部需求的總缺口（最大化總配送量）", "固定最低總缺口後，最小化總運輸成本"])
        if self.goal:
            terms = []
            for k, d in enumerate(self.d):
                terms.append(f"{WEIGHTS[d['priority']]}·g{k+1}")
                constraints.append({"group": "各點配送目標", "label": d["name"],
                                    "formula": f"{fmt(d['demand'])} − u{k+1} + g{k+1} ≥ {fmt(self.targets[k])}，g{k+1} ≥ 0"})
            steps = ["最小化加權未達量 G = " + " + ".join(terms),
                     "固定 G，再最小化總缺口", "固定前兩項，再最小化總運費"]
        if self.p.get("budget") is not None:
            steps.insert(0, "先最小化超支 d⁺ 並固定其最佳值")
            constraints.append({"group": "預算目標", "label": "運費",
                                "formula": f"Z + d⁻ − d⁺ = {fmt(self.p['budget'])}，d⁻, d⁺ ≥ 0"})
        return {"objective": f"min Z = {objective}", "constraints": constraints,
                "variable_descriptions": [
                    "xᵢⱼ：供應點 i 到需求點 j 的運送量" if not self.h else "xᵢⱼ：供應點 i 到轉運點 j 的運送量",
                    *(["yⱼₖ：轉運點 j 到需求點 k 的運送量"] if self.h else []),
                    *(["zᵢₖ：供應點 i 直送到需求點 k 的運送量"] if self.p["mode"] == "mixed" else []),
                    "uₖ：需求點 k 的未滿足數量（缺口）",
                    *(["gₖ：需求點 k 距指定滿足率還差的數量，只計不足。"] if self.goal else [])],
                "steps": steps, "number_of_variables": self.n,
                "number_of_constraints": len(self.ub_rows) + len(self.eq_rows)}


def clean(value: Any) -> float | int:
    value = float(value)
    if abs(value) < 1e-8:
        return 0
    if abs(value - round(value)) < 1e-8:
        return int(round(value))
    return round(value, 8)


def fmt(value: float) -> str:
    return str(clean(value))


def generate_model(payload: Any) -> dict[str, Any]:
    return LPModel(validate_payload(payload)).describe()


def solve_problem(payload: Any) -> dict[str, Any]:
    model = LPModel(validate_payload(payload))
    result = model.solve()
    result["model"] = model.describe()
    if payload.get("compare") is True:
        # Keep one network. Compare policies with identical capacities, routes and budget.
        plans = {}
        for strategy in STRATEGIES:
            candidate = result if strategy == model.p["strategy"] else LPModel(
                {**model.p, "strategy": strategy}).solve()
            plans[strategy] = {k: candidate[k] for k in (
                "objective", "total_delivered", "total_shortage", "weighted_deviation",
                "budget_over", "demands", "matrices", "strategy")}
        result["plans"] = plans
    return result
