"""FlowOpt v3: one-at-a-time scenario sensitivity with full lexicographic re-optimization.

Important: This is scenario analysis, not a claimed allowable-range/shadow-price report.
Every case rebuilds the original LP and solves every priority stage again.
"""
from __future__ import annotations
from copy import deepcopy
import math
from typing import Any
from solver import ModelError, LPModel, PRIORITIES, validate_payload, clean


def _get_metrics(result: dict) -> dict:
    shorts = {r['priority']: float(r['shortage']) for r in result['priorities']}
    return {
        'cost': clean(result['objective']),
        'deviation': result['weighted_deviation'],
        'over': result.get('budget_over') or 0,
        'delivered': clean(result['total_delivered']),
        'shortage': clean(result['total_shortage']),
        'priority_shortage': {p: clean(shorts.get(p, 0.0)) for p in PRIORITIES},
    }


def _comparison(before: dict, after: dict, strategy: str) -> str:
    # Compare the actual hierarchy, never trade priority fulfillment against a cheaper total cost.
    if before['over'] - after['over'] > 1e-6: return 'cost_better'
    if after['over'] - before['over'] > 1e-6: return 'cost_worse'
    if strategy == 'goal':
        diff = before['deviation'] - after['deviation']
        if diff > 1e-6: return 'coverage_better'
        if diff < -1e-6: return 'coverage_worse'
    if strategy == 'priority':
        for p in PRIORITIES:
            change = float(before['priority_shortage'][p]) - float(after['priority_shortage'][p])
            if change > 1e-6: return 'coverage_better'
            if change < -1e-6: return 'coverage_worse'
    else:
        change = float(before['shortage']) - float(after['shortage'])
        if change > 1e-6: return 'coverage_better'
        if change < -1e-6: return 'coverage_worse'
    cost_change = float(before['cost']) - float(after['cost'])
    if cost_change > 1e-6: return 'cost_better'
    if cost_change < -1e-6: return 'cost_worse'
    return 'same'


def apply_change(problem: dict, change: Any) -> tuple[dict, str]:
    if not isinstance(change, dict):
        raise ModelError('情境變更格式不正確。')
    kind = change.get('kind')
    raw = change.get('value')
    if isinstance(raw, bool) or not isinstance(raw, (float, int)) or not math.isfinite(float(raw)) or raw < 0:
        raise ModelError('情境數值必須是非負的有限數字。')
    value = float(raw)
    new = deepcopy(problem)
    if kind in ('supply', 'demand', 'capacity'):
        collection, field = {'supply': ('supplies', 'supply'), 'demand': ('demands', 'demand'),
                             'capacity': ('hubs', 'capacity')}[kind]
        if collection == 'hubs' and new['mode'] != 'transshipment':
            raise ModelError('一般運輸模式沒有轉運站容量。')
        node = next((x for x in new[collection] if x['id'] == change.get('id')), None)
        if node is None: raise ModelError('找不到指定的情境節點。')
        old = node[field]
        node[field] = value
        label = f"{node['name']} 的{ {'supply':'供應量','demand':'需求量','capacity':'容量'}[kind] }：{old if old is not None else '不限'} → {clean(value)}"
    elif kind == 'route_cost':
        stage = change.get('stage')
        stages = ('direct',) if new['mode'] == 'transport' else ('source_hub', 'hub_demand')
        if stage not in stages: raise ModelError('所選路線不屬於目前問題模式。')
        start, end = {'direct': ('supplies', 'demands'), 'source_hub': ('supplies', 'hubs'),
                      'hub_demand': ('hubs', 'demands')}[stage]
        i = next((i for i, x in enumerate(new[start]) if x['id'] == change.get('source_id')), None)
        j = next((j for j, x in enumerate(new[end]) if x['id'] == change.get('target_id')), None)
        if i is None or j is None: raise ModelError('找不到指定的情境路線。')
        old = new['costs'][stage][i][j]
        new['costs'][stage][i][j] = value
        label = f"{new[start][i]['name']} → {new[end][j]['name']} 單位運費：{old if old is not None else '停用'} → {clean(value)}"
    else:
        raise ModelError('不支援的情境調整項目。')
    return new, label


def simulate(problem: dict, change: Any, before: dict | None = None) -> dict:
    after_problem, label = apply_change(problem, change)
    if before is None: before = _get_metrics(LPModel(problem).solve())
    try:
        after = _get_metrics(LPModel(after_problem).solve())
        return {
            'ok': True, 'label': label, 'change': change, 'after': after,
            'cost_change': clean(float(after['cost']) - float(before['cost'])),
            'shortage_change': clean(float(after['shortage']) - float(before['shortage'])),
            'quality': _comparison(before, after, problem['strategy']),
        }
    except ModelError as ex:
        return {'ok': False, 'label': label, 'change': change, 'error': str(ex)}


def preview_problem(payload: Any) -> dict:
    if not isinstance(payload, dict): raise ModelError('情境資料格式不正確。')
    problem = validate_payload(payload.get('problem'))
    before = _get_metrics(LPModel(problem).solve())
    candidate = simulate(problem, payload.get('change'), before)
    return {'baseline': before, 'scenario': candidate}


def _size(value: float, percent: float) -> float:
    # Zero starting values get a one-unit stress-test instead of an unchanged "10%" case.
    if value <= 1e-10: return 1.0
    return value * percent / 100.0


def analyze_problem(payload: Any) -> dict:
    if not isinstance(payload, dict): raise ModelError('敏感度分析資料格式不正確。')
    problem = validate_payload(payload.get('problem'))
    p_raw = payload.get('percent', 10)
    if isinstance(p_raw, bool) or not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)) or not 1 <= p_raw <= 50:
        raise ModelError('分析幅度請設定為 1%～50%。')
    percent = float(p_raw)
    baseline_full = LPModel(problem).solve()
    before = _get_metrics(baseline_full)
    rows = []
    suggestions = []

    def add_axis(title: str, kind: str, original: float, setup, *, candidate: bool, note: str):
        delta = _size(float(original), percent)
        plus = setup(clean(float(original) + delta))
        minus = setup(clean(max(0.0, float(original) - delta)))
        added = simulate(problem, plus, before)
        reduced = simulate(problem, minus, before)
        rows.append({'label': title, 'kind': kind, 'original': clean(original),
                     'plus': added, 'minus': reduced, 'note': note})
        if candidate and added['ok'] and added['quality'] in ('coverage_better', 'cost_better'):
            suggestions.append({**added, 'kind': kind, 'category': 'optimization', 'note': note})
        if kind == 'route_cost' and reduced['ok'] and reduced['quality'] == 'cost_better':
            suggestions.append({**reduced, 'kind': kind, 'category': 'negotiation',
                                'note': '假設可以談到較低單價；減少的成本不代表原運價條件下求解有誤。'})

    for src in problem['supplies']:
        add_axis(f"供應量 · {src['name']}", 'supply', src['supply'],
                 lambda val, node_id=src['id']: {'kind': 'supply', 'id': node_id, 'value': val},
                 candidate=True, note='假設供應量可以實際增加；未計入額外採購或產能投資成本。')

    if problem['mode'] == 'transshipment':
        for hub, baseline_hub in zip(problem['hubs'], baseline_full['hubs']):
            if hub['capacity'] is None: continue
            saturated = float(baseline_hub['inflow']) >= float(hub['capacity']) - 1e-6
            add_axis(f"轉運容量 · {hub['name']}", 'capacity', hub['capacity'],
                     lambda val, node_id=hub['id']: {'kind': 'capacity', 'id': node_id, 'value': val},
                     candidate=saturated, note='假設可以擴充轉運容量；未計入設備或租賃費用。')

    for demand in problem['demands']:
        add_axis(f"需求量 · {demand['name']}", 'demand', demand['demand'],
                 lambda val, node_id=demand['id']: {'kind': 'demand', 'id': node_id, 'value': val},
                 candidate=False, note='需求變化是壓力測試，不建議為了讓缺口變少而直接減少真實需求。')

    # Route cost analysis: only used routes, to bound CPU time and avoid dozens of valueless rows.
    stage_nodes = {'direct': ('supplies', 'demands'), 'source_hub': ('supplies', 'hubs'),
                   'hub_demand': ('hubs', 'demands')}
    routes = sorted(baseline_full['cost_breakdown'], key=lambda x: -float(x['cost']))[:10]
    for route in routes:
        for stage, matrix in problem['costs'].items():
            a, b = stage_nodes[stage]
            match = None
            for i, line in enumerate(matrix):
                for j, cost in enumerate(line):
                    if cost is not None and problem[a][i]['name'] == route['from'] and problem[b][j]['name'] == route['to']:
                        match = (i, j, cost)
                        break
                if match is not None: break
            if match is None: continue
            i, j, cost = match
            add_axis(f"單位運費 · {route['from']} → {route['to']}", 'route_cost', cost,
                     lambda val, stage=stage, i=i, j=j, a=a, b=b: {
                         'kind': 'route_cost', 'stage': stage, 'source_id': problem[a][i]['id'],
                         'target_id': problem[b][j]['id'], 'value': val},
                     candidate=False, note='單位成本變動情境；降低單價須實際議價或找到更便宜的運輸方式。')
            break

    def score(item):
        after = item['after']; delta = tuple(float(before['priority_shortage'][p]) - float(after['priority_shortage'][p]) for p in PRIORITIES)
        if problem['strategy'] == 'cost': delta = (float(before['shortage'])-float(after['shortage']),)
        if problem['strategy'] == 'goal':
            delta = (before['deviation'] - after['deviation'], before['shortage'] - after['shortage'])
        return (before["over"] - after["over"], *delta, float(before['cost'])-float(after['cost']))
    optimization = sorted([s for s in suggestions if s['category']=='optimization'], key=score, reverse=True)[:6]
    negotiation = sorted([s for s in suggestions if s['category']=='negotiation'], key=score, reverse=True)[:4]
    return {
        'baseline': before, 'percent': percent, 'rows': rows,
        'suggestions': optimization + negotiation,
        'note': '單一變數在目前值上下變動的完整重新求解；不是影子價格或允許增減範圍。不可直接將不同情境節省金額相加。'
    }
