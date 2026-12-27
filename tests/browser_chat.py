"""Optional integration test. Requires Playwright and Chromium, never calls Gemini."""

import os
import sys
import threading
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import sync_playwright, expect
from werkzeug.serving import make_server
from app import app

started = threading.Event()
release = threading.Event()
calls = []


def simulated(action, context):
    calls.append((action, context))
    text = str(context)
    assert not ("甲倉" in text and "乙倉" in text), "mixed threads"
    name = "甲倉" if "甲倉" in text else "乙倉"
    if action == "chat":
        return {"reply": f"{name}還需要單位運費。"}
    if action == "recommend":
        assert context["verified_plans"]["cost"]["cost"] == 56
        assert context["current_graph"]["supplies"][0]["name"] == "甲倉"
        return {"strategy": "priority", "reply": "只推薦給甲倉"}
    if name == "甲倉":
        started.set()
        assert release.wait(15)
    return {
        "reply": "已確認條件",
        "problem": {
            "mode": "transport",
            "strategy": "cost",
            "supply_policy": "up_to",
            "budget": None,
            "target_rate": 85,
            "supplies": [{"name": name, "supply": 10}],
            "hubs": [],
            "demands": [{"name": "商店", "demand": 10, "priority": "medium"}],
            "routes": [
                {
                    "stage": "direct",
                    "origin": name,
                    "destination": "商店",
                    "cost": 7 if name == "甲倉" else 3,
                }
            ],
        },
    }


def run():
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with patch(
            "assistant_service.generate", side_effect=simulated
        ), sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                executable_path=os.getenv("CHROMIUM_BIN") or None
            )
            page = browser.new_page(viewport={"width": 1360, "height": 900})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(5000)
            click = page.click

            def has(selector, txt):
                expect(page.locator(selector)).to_contain_text(txt)

            # Reproduce the failure where a separate plans.js request never arrived.
            page.route("**/static/plans.js*", lambda route: route.abort())
            page.goto(f"http://127.0.0.1:{server.server_port}")
            expect(page.locator("#load-error")).to_be_hidden()
            assert not page.is_visible("#graph-screen")
            page.fill("#prompt", "甲倉供應 10，商店需要 10")
            click("#send")
            has("#messages", "甲倉還需要")
            page.fill("#prompt", "運費 7")
            click("#calculate")
            assert started.wait(4)
            click(".new-thread")
            assert not page.inner_text("#messages")
            page.fill("#prompt", "乙倉供應 10，商店需要 10，運費 3")
            click("#calculate")
            has(".kpi.primary", "30")
            has("#graph-container", "乙倉")
            release.set()
            page.wait_for_function(
                "() => document.querySelector('#threads').innerText.indexOf('⋯')===-1"
            )
            assert page.is_visible("#graph-screen")
            has("#graph-container", "乙倉")
            click("#graph-screen [data-chat]")
            assert "甲倉" not in page.inner_text("#messages")
            page.fill("#prompt", "乙倉的未送出草稿")
            click('[data-thread][title^="甲倉"]')
            assert page.input_value("#prompt") == ""
            has("#messages", "總運費 70")
            assert "乙倉" not in page.inner_text("#messages")
            click("#chat-screen header [data-graph]")
            has("#graph-container", "甲倉")
            click('[data-graph-node="s1"]')
            page.fill("[data-graph-node-field=supply]", "8")
            page.press("[data-graph-node-field=supply]", "Tab")
            has(".kpi.primary", "56")
            click("#recommend")
            has("#messages", "只推薦給甲倉")
            click("[data-adopt]")
            expect(page.locator("#strategy")).to_have_value("priority")
            click("#graph-screen [data-chat]")
            click('[data-thread][title^="乙倉"]')
            assert "甲倉" not in page.inner_text("#messages")
            assert page.input_value("#prompt") == "乙倉的未送出草稿"
            page.reload()
            has("#messages", "總運費 30")
            click("#chat-screen header [data-graph]")
            has(".kpi.primary", "30")
            expect(page.locator(".network-graph")).to_be_visible()
            expect(page.locator("#graph-live-alert")).to_be_hidden()
            click("#compare-btn")
            expect(page.locator("#compare table").first).to_be_visible()
            click("#compare [data-use=goal]")
            expect(page.locator("#strategy")).to_have_value("goal")
            click("#compute")
            expect(page.locator("#graph-live-status")).to_have_text("已求得最佳解")
            expect(page.locator(".network-graph")).to_be_visible()
            page.route("**/flowopt.js*", lambda route: route.abort(), times=1)
            page.reload()
            expect(page.locator("#load-error")).to_be_visible()
            click("#load-error a")
            has("#messages", "總運費 30")
            click("#chat-screen header [data-graph]")
            expect(page.locator("#strategy")).to_have_value("goal")
            expect(page.locator(".network-graph")).to_be_visible()

            # A one-leg conversation has no implied free transfers.
            click("[data-mode=mixed]")
            expect(page.locator("#route-help")).to_be_visible()
            click("#route-prices")
            for stage, cost in [("source_hub", "0"), ("hub_demand", "2")]:
                page.uncheck(f"[data-toggle-cost={stage}]")
                field = page.locator(f"[data-cost={stage}]")
                expect(field).to_have_value("")
                field.fill(cost)
                field.press("Tab")
            expect(page.locator("#route-help")).to_be_hidden()
            has(".kpi.primary", "20")
            click("#graph-screen [data-chat]")
            click('[data-thread][title^="甲倉"]')
            click("#chat-screen header [data-graph]")
            expect(page.locator("[data-mode=transport]")).to_have_attribute("aria-pressed", "true")
            has(".kpi.primary", "56")
            click("#graph-screen [data-chat]")
            click('[data-thread][title^="乙倉"]')
            click("#chat-screen header [data-graph]")
            expect(page.locator("[data-mode=mixed]")).to_have_attribute("aria-pressed", "true")
            has(".kpi.primary", "20")

            page.select_option("#example", "mixed")
            has(".kpi.primary", "340")
            has(".results-kpis", "直送 30 · 轉運 20")
            expect(page.locator(".graph-link.active")).to_have_count(3)
            expect(page.locator("#setup [data-mode]")).to_have_count(0)
            click("[data-mode=transport]")
            has(".kpi.primary", "400")
            expect(page.locator("[data-graph-node=h1]")).to_have_count(0)
            click("[data-mode=transshipment]")
            has("#graph-live-alert", "轉運容量合計只有 20")
            click(".graph-options [data-policy=up_to]")
            has(".kpi.primary", "100")
            expect(page.locator("#setup [data-policy=up_to]")).to_have_attribute("aria-pressed", "true")
            click("#settings")
            click("#setup [data-policy=all]")
            expect(page.locator(".graph-options [data-policy=all]")).to_have_attribute("aria-pressed", "true")
            click("[data-graph-undo]")
            expect(page.locator(".graph-options [data-policy=up_to]")).to_have_attribute("aria-pressed", "true")
            page.set_viewport_size({"width": 390, "height": 850})
            click("[data-mode=mixed]")
            has(".kpi.primary", "340")
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.locator(".network-quantity-label").first.click()
            expect(page.locator("[data-graph-edge-cost]")).to_have_value("8")
            click("#graph-screen [data-chat]")
            page.fill("#prompt", "台中到高雄不是9元嗎？")
            click("#send")
            has("#messages", "圖表核對")
            has("#messages", "圖上的單位運費是 8 元")
            click("#calculate")
            has(".kpi.primary", "340")
            expect(page.locator(".network-graph")).to_be_visible()
            assert not errors, errors
            assert [c[0] for c in calls] == [
                "chat",
                "calculate",
                "calculate",
                "recommend",
            ]
            assert calls[1][1]["subsequent"][-1]["text"] == "運費 7"
            browser.close()
    finally:
        release.set()
        server.shutdown()


if __name__ == "__main__":
    run()
    print("Conversation isolation passed")
