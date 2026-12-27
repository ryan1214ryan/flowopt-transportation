"""Check claims against one validated, directed transport network, without editing it."""

import math
import re
import unicodedata

from solver import clean, fmt

SIDES = {
    "direct": ("supplies", "demands"),
    "source_hub": ("supplies", "hubs"),
    "hub_demand": ("hubs", "demands"),
}


def graph_facts(problem, result):
    """Expose named legs, including disabled and unused ones, rather than bare indices."""
    routes = []
    for stage, matrix in problem["costs"].items():
        origins, destinations = SIDES[stage]
        for i, row in enumerate(matrix):
            for j, cost in enumerate(row):
                routes.append(
                    {
                        "stage": stage,
                        "origin": problem[origins][i]["name"],
                        "destination": problem[destinations][j]["name"],
                        "unit_cost": cost,
                        "quantity": result["matrices"][stage][i][j] if result else None,
                    }
                )
    return {
        "routes": routes,
        "hubs": result["hubs"] if result else problem["hubs"],
        "total_cost": result["objective"] if result else None,
        "total_delivered": result["total_delivered"] if result else None,
        "shortage": result["total_shortage"] if result else None,
    }


def normalize(text):
    text = unicodedata.normalize("NFKC", text).replace("臺", "台").lower()
    return re.sub(r"\s+", "", text)


# Keep requests to change the problem and hypothetical scenarios in the normal
# assistant flow. A report of an earlier setting ("我將…設定為…") is not an edit.
PROPOSAL = re.compile(
    r"假如|假設|如果|要是|倘若|試算|換題|另一題|新題|重新設定|"
    r"(?:請(?!問)|幫我|麻煩|我要|我想要|能不能|可以幫).{0,32}(?:改|設|調|換成|新增|變成|停用|啟用)|"
    r"改成|改為|改到|調成|調整為|調到|更正|才對|先把|接下來"
)
QUESTION = re.compile(
    r"為什麼|為何|怎麼|怎樣|怎會|怎麼會|為啥|嗎|[?？]|明明|看錯|確認|核對|圖上|我看到|顯示|不走|原因"
)
NUMBER = r"([0-9]{1,12}(?:\.[0-9]{1,8})?)(?![0-9.])"
RATE = re.compile(
    r"^(?:的)?(?:直接送|直送|直達|直接運送)?(?:的)?(?:單位運輸成本|單位運費|單位成本|運費|成本|價格|單價)?"
    r"(?:不是|應該是|設定為|設定成|設定|設為|設成|為|是|只要|要|才|收|算|=|:)?"
    r"(?:每[箱件單個台]|一[箱件單個台])?(?:是|要|算)?(?:\$)?"
    + NUMBER
    + r"(?:元|塊|圓|錢|$|[,。?、但而嗎吧])"
)
QUANTITY = re.compile(
    r"^(?:的)?(?:目前|實際|只|已)?(?:運送量|運量|配送量|運了|送了|出貨量)(?:不是|為|是|有|=|:)?"
    + NUMBER
)
ARROW = r"(?:直接送到|送到|運到|直達|直送|送往|運往|到|至|往|→|->|=>|➡|➜)"
FIELDS = {
    "supplies": ("supply", "供應量", r"供應量|供給量|供應|庫存"),
    "hubs": ("capacity", "轉運容量", r"轉運容量|容量|上限|最多能轉運|最多能收"),
    "demands": ("demand", "需求量", r"需求量|需求|需要"),
}


def same(a, b):
    return a is not None and math.isclose(a, b, abs_tol=1e-8, rel_tol=1e-10)


def station_pattern(problem):
    names, aliases = {}, {}
    for group in FIELDS:
        for node in problem[group]:
            full = normalize(node["name"])
            names.setdefault(full, []).append((group, node))
            short = re.sub(
                r"(?:轉運中心|物流中心|轉運站|轉運點|供應點|需求點|倉庫|門市|倉|店|站)$",
                "",
                full,
            )
            if len(short) >= 2 and short != full:
                aliases.setdefault(short, []).append((group, node))
    options = {**aliases, **names}
    # Never resolve an ambiguous nickname by guessing.
    lookup = {k: v[0] for k, v in options.items() if k and len(v) == 1}
    if not lookup:
        return None, {}
    return (
        re.compile(
            "|".join(re.escape(k) for k in sorted(options, key=len, reverse=True) if k)
        ),
        lookup,
    )


def comparison(route, routes, facts, mentioned):
    """Only describe a rerouting when we can prove it preserves deliveries."""
    if (
        route["stage"] != "direct"
        or route["unit_cost"] is None
        or not route["quantity"]
    ):
        return ""
    a, b = route["origin"], route["destination"]
    named = [hub for hub in facts["hubs"] if hub["name"] in mentioned]
    candidates = named or facts["hubs"]
    if len(candidates) != 1:
        return ""
    hub = candidates[0]
    h = hub["name"]
    first, second = routes.get((a, h)), routes.get((h, b))
    if (
        not first
        or not second
        or first["unit_cost"] is None
        or second["unit_cost"] is None
    ):
        return ""
    x, y, direct = first["unit_cost"], second["unit_cost"], route["unit_cost"]
    total = clean(x + y)
    text = f"經{h}轉運每件 {fmt(x)} + {fmt(y)} = {fmt(total)} 元，直送每件 {fmt(direct)} 元。"
    if same(total, direct):
        spare = (
            route["quantity"]
            if hub["capacity"] is None
            else max(0, hub["capacity"] - hub["inflow"])
        )
        movable = min(spare, route["quantity"])
        if movable > 0:
            if same(movable, route["quantity"]):
                return (
                    text
                    + f"兩種走法同價。這次直送的 {fmt(movable)} 件也可以全數改走{h}，總運費不變。"
                )
            return (
                text
                + f"兩種走法同價。這次直送 {fmt(route['quantity'])} 件，其中 {fmt(movable)} 件改走{h}也可行，總運費不變。"
            )
        return text + f"兩種走法同價，{h}目前已無剩餘容量。"
    if total > direct:
        return text + f"直送每件省 {fmt(total-direct)} 元。"
    if hub["capacity"] is not None and same(hub["capacity"], hub["inflow"]):
        return text + f"{h}已達容量上限，無法在其他路線不變的情況下增加轉運量。"
    return text


def check_question(problem, facts, raw):
    """Handle literal claims locally. Leave ambiguous language to the grounded model."""
    text = normalize(raw)
    if not QUESTION.search(text) or PROPOSAL.search(text):
        return None
    pattern, lookup = station_pattern(problem)
    if not pattern:
        return None
    matches = list(pattern.finditer(text))
    routes = {(r["origin"], r["destination"]): r for r in facts["routes"]}
    corrections, explanations, direct_legs = [], [], []
    mentioned = {lookup[m[0]][1]["name"] for m in matches if m[0] in lookup}
    pending = []
    for i, m in enumerate(matches):
        if m[0] not in lookup:
            pending.clear()
            continue
        group, node = lookup[m[0]]
        name = node["name"]
        tail = text[
            m.end() : matches[i + 1].start() if i + 1 < len(matches) else len(text)
        ]
        field, label, terms = FIELDS[group]
        value = re.match(
            r"^(?:的)?(?:" + terms + r")(?:不是|是|為|有|=|:)?" + NUMBER, tail
        )
        if value and not same(node[field], float(value[1])):
            actual = "不限" if node[field] is None else fmt(node[field])
            corrections.append(
                f"{name}的{label}是 {actual}，和你提到的 {value[1]} 不同。"
            )
        if not i or matches[i - 1][0] not in lookup:
            continue
        prev = matches[i - 1]
        if not re.fullmatch(ARROW, text[prev.end() : m.start()]):
            continue
        # A price after A → H → B may refer to the whole trip.
        if i >= 2 and re.fullmatch(ARROW, text[matches[i - 2].end() : prev.start()]):
            return None
        origin = lookup[prev[0]][1]["name"]
        leg = routes.get((origin, name))
        if not leg:
            pending.clear()
            continue
        if leg["stage"] == "direct":
            direct_legs.append(leg)
        pending.append(leg)
        if re.fullmatch(r"(?:以及|還有|跟|與|及|和|、|,)", tail):
            continue
        price, quantity = RATE.match(tail), QUANTITY.match(tail)
        for r in pending:
            link = f"{r['origin']} → {r['destination']}"
            cost = r["unit_cost"]
            if cost is None:
                corrections.append(f"圖上的「{link}」目前停用，沒有可用運費。")
            elif price and not same(cost, float(price[1])):
                corrections.append(
                    f"「{link}」圖上的單位運費是 {fmt(cost)} 元，你提到的是 {price[1]} 元。"
                )
                others = [
                    x for x in facts["routes"] if same(x["unit_cost"], float(price[1]))
                ]
                if len(others) == 1:
                    other = others[0]
                    corrections.append(
                        f"每件 {price[1]} 元的是「{other['origin']} → {other['destination']}」。"
                    )
            if (
                quantity
                and r["quantity"] is not None
                and not same(r["quantity"], float(quantity[1]))
            ):
                corrections.append(
                    f"「{link}」這次的運量是 {fmt(r['quantity'])}，你提到的是 {quantity[1]}。"
                )
        pending.clear()
    for field, label, terms in [
        ("total_cost", "總運費", "總運費|總運輸成本|總成本"),
        ("total_delivered", "實際配送量", "實際配送量|總配送量"),
        ("shortage", "總缺口", "總缺口|未滿足需求"),
    ]:
        value = re.search(r"(?:" + terms + r")(?:不是|是|為|有|=|:)?" + NUMBER, text)
        if (
            value
            and facts[field] is not None
            and not same(facts[field], float(value[1]))
        ):
            corrections.append(
                f"目前{label}是 {fmt(facts[field])}，你提到的是 {value[1]}。"
            )
    if re.search("轉運|直送|直達|不走|沒走|經過|繞", text):
        for r in direct_legs:
            note = comparison(r, routes, facts, mentioned)
            if note and (corrections or "同價" in note):
                explanations.append(note)
    if not corrections and not explanations:
        return None
    if facts["total_cost"] is None:
        explanations.append("目前無可行解，以上只核對輸入設定。")
    return "\n".join(dict.fromkeys(corrections + explanations))
