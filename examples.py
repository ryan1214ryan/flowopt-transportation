"""預設教學題目（Walsh 例題依 W8(S).pdf 第 6–23 頁）。"""


def get_examples():
    return {
        "walsh": {
            "title": "Walsh 水果公司（轉運／講義）",
            "description": "3 農場 → 2 加工廠 → 3 配銷中心；總供給 260、需求 290，講義成本 10,043。",
            "problem": {
                "mode": "transshipment", "strategy": "cost", "supply_policy": "all",
                "supplies": [
                    {"id": "s1", "name": "Ohio", "supply": 72},
                    {"id": "s2", "name": "Pennsylvania", "supply": 105},
                    {"id": "s3", "name": "New York", "supply": 83},
                ],
                "hubs": [{"id": "h1", "name": "Indiana", "capacity": None},
                         {"id": "h2", "name": "Georgia", "capacity": None}],
                "demands": [
                    {"id": "d1", "name": "Virginia", "demand": 90, "priority": "medium"},
                    {"id": "d2", "name": "Kentucky", "demand": 80, "priority": "medium"},
                    {"id": "d3", "name": "Louisiana", "demand": 120, "priority": "medium"},
                ],
                "costs": {"direct": [[4, 6, 5], [7, 5, 8], [6, 4, 3]],
                          "source_hub": [[16, 21], [18, 16], [22, 25]],
                          "hub_demand": [[23, 15, 29], [20, 17, 24]]},
            },
        },
        "mixed": {
            "title": "直送與轉運分流（嘉義限量）",
            "description": "台中出貨 50 箱，嘉義最多轉運 20 箱，其餘直送高雄。",
            "problem": {
                "mode": "mixed", "strategy": "cost", "supply_policy": "all",
                "supplies": [{"id": "s1", "name": "台中倉", "supply": 50}],
                "hubs": [{"id": "h1", "name": "嘉義站", "capacity": 20}],
                "demands": [{"id": "d1", "name": "高雄店", "demand": 50, "priority": "medium"}],
                "costs": {"direct": [[8]], "source_hub": [[2]], "hub_demand": [[3]]},
            },
        },
        "balanced": {
            "title": "一般運輸（供需平衡）",
            "description": "3 個工廠供應 100，3 個商店需求 100；展示一般運輸最低成本。",
            "problem": {
                "mode": "transport", "strategy": "cost", "supply_policy": "up_to",
                "supplies": [{"id": "s1", "name": "工廠 A", "supply": 40},
                             {"id": "s2", "name": "工廠 B", "supply": 35},
                             {"id": "s3", "name": "工廠 C", "supply": 25}],
                "hubs": [{"id": "h1", "name": "轉運站 1", "capacity": None}],
                "demands": [{"id": "d1", "name": "商店 A", "demand": 30, "priority": "medium"},
                            {"id": "d2", "name": "商店 B", "demand": 40, "priority": "medium"},
                            {"id": "d3", "name": "商店 C", "demand": 30, "priority": "medium"}],
                "costs": {"direct": [[4, 7, 6], [6, 4, 5], [5, 8, 3]],
                          "source_hub": [[2], [5], [4]],
                          "hub_demand": [[2, 3, 4]]},
            },
        },
        "priority": {
            "title": "一般運輸（缺口與優先順序）",
            "description": "供給 75、需求 110，優先滿足高優先商店，再依序配送。",
            "problem": {
                "mode": "transport", "strategy": "priority", "supply_policy": "up_to",
                "supplies": [{"id": "s1", "name": "倉庫 A", "supply": 40},
                             {"id": "s2", "name": "倉庫 B", "supply": 35}],
                "hubs": [{"id": "h1", "name": "物流中心", "capacity": None}],
                "demands": [{"id": "d1", "name": "醫療站（高）", "demand": 40, "priority": "high"},
                            {"id": "d2", "name": "商店（中）", "demand": 45, "priority": "medium"},
                            {"id": "d3", "name": "補貨點（低）", "demand": 25, "priority": "low"}],
                "costs": {"direct": [[9, 2, 1], [8, 3, 2]],
                          "source_hub": [[3], [2]],
                          "hub_demand": [[8, 2, 1]]},
            },
        },
    }
