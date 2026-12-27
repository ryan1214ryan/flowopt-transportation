"""Preemptive goal programming. Each level preserves the preceding weighted optimum."""
from time import monotonic

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from solver import ModelError, clean


def number(value):
    if type(value) not in (int, float) or not -1e9 <= value <= 1e9:
        raise ModelError("請填妥各欄數字，絕對值上限為十億。")
    return float(value)


def solve_goals(data):
    if not isinstance(data, dict) or type(data.get("integer")) is not bool:
        raise ModelError("請選擇變數類型。")
    n, rows = data.get("n"), data.get("rows")
    if type(n) is not int or not 1 <= n <= 10 or not isinstance(rows, list) or not 1 <= len(rows) <= 24:
        raise ModelError("可設定 1–10 個變數及 1–24 條條件。")
    size = n + 2 * len(rows)
    constraints, levels = [], {}
    for i, row in enumerate(rows):
        if not isinstance(row, dict) or not isinstance(row.get("a"), list) or len(row["a"]) != n:
            raise ModelError("每條條件都要填入所有係數。")
        rel, p = row.get("rel"), row.get("p")
        if rel not in ("<=", ">=", "=") or type(p) is not int or not 0 <= p <= 12:
            raise ModelError("請檢查方向與優先序。")
        a = np.zeros(size)
        a[:n] = [number(v) for v in row["a"]]
        b = number(row.get("b"))
        if p == 0:
            constraints.append(LinearConstraint(a, -np.inf if rel == "<=" else b,
                                                np.inf if rel == ">=" else b))
            continue
        w = number(row.get("weight"))
        if w < 1e-5 or w > 1e6:
            raise ModelError("權重須介於 0.00001 至 1000000。")
        j = n + 2*i
        a[j:j+2] = [1, -1]
        constraints.append(LinearConstraint(a, b, b))
        obj = levels.setdefault(p, np.zeros(size))
        obj[j:j+2] = [w if rel != "<=" else 0, w if rel != ">=" else 0]
    if not levels:
        raise ModelError("至少保留一個優先目標。")
    integrality = np.zeros(size)
    integrality[:n] = int(data["integer"])
    stages = []
    deadline = monotonic() + 5
    for priority, obj in sorted(levels.items()):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise ModelError("計算超時，請減少整數變數或條件。")
        result = milp(obj, integrality=integrality, bounds=Bounds(0, np.inf),
                      constraints=constraints, options={"time_limit": remaining, "mip_rel_gap": 0})
        if result.status == 2:
            raise ModelError("找不到可行解，請檢查硬限制及整數條件。")
        if not result.success:
            raise ModelError("未能確認最佳解，請縮小數值範圍或簡化條件。")
        constraints.append(LinearConstraint(obj, result.fun, result.fun))
        stages.append(dict(p=priority, value=clean(result.fun), x=list(map(clean, result.x[:n]))))
    values = []
    for row in rows:
        actual = np.dot(row["a"], result.x[:n])
        values.append(dict(actual=clean(actual), under=clean(max(0, row["b"]-actual)),
                           over=clean(max(0, actual-row["b"]))))
    return dict(x=stages[-1]["x"], stages=stages, values=values)
