"""Real browser gestures on the local solver. No Gemini credentials required."""
import os
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import sync_playwright, expect
from werkzeug.serving import make_server
from app import app


def exercise(page, url):
    page.set_default_timeout(5000)
    errors, solves = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: solves.append(req.post_data_json) if req.url.endswith("/api/solve") else None)
    loc = page.locator
    click = page.click

    def check_endpoints():
        # Compare the actual first and last path points to the node perimeters.
        assert page.evaluate("""() => {
          const match = (point, id) => {
            const node = document.querySelector('[data-graph-node="' + id + '"]');
            const pos = node.transform.baseVal.getItem(0).matrix;
            const dx = Math.abs(point.x - pos.e), dy = Math.abs(point.y - pos.f);
            return dx <= 78.1 && dy <= 32.1 && (Math.abs(dx-78) < 0.1 || Math.abs(dy-32) < 0.1);
          };
          return [...document.querySelectorAll(".graph-link")].every(g => {
            const p = g.querySelector(".network-edge-visible");
            return match(p.getPointAtLength(0), g.dataset.from) &&
                   match(p.getPointAtLength(p.getTotalLength()), g.dataset.to);
          });
        }""")

    def check_flow():
        # Sample a fixed point in the SVG timeline to verify motion from start
        # to finish even after changing the path, without timing-dependent sleeps.
        assert page.evaluate("""() => {
          const svg = document.querySelector(".network-graph");
          const active = [...svg.querySelectorAll(".graph-link.active")];
          if (!active.length || svg.querySelector(".inactive .flow-dot")) return false;
          svg.pauseAnimations();
          try {
            return [1, 2, 6].every(t => {
              svg.setCurrentTime(t);
              return active.every(g => {
                const path = g.querySelector(".network-edge-visible");
                const dots = [...g.querySelectorAll(".flow-dot")];
                return dots.length > 0 && dots.every(dot => {
                  const motion = dot.querySelector("animateMotion");
                  const time = t - parseFloat(motion.getAttribute("begin"));
                  const progress = (time / motion.getSimpleDuration()) % 1;
                  const expected = path.getPointAtLength(path.getTotalLength() * progress);
                  const actual = path.getCTM().inverse().multiply(dot.getCTM());
                  return getComputedStyle(dot).pointerEvents === "none" &&
                    Math.hypot(expected.x - actual.e, expected.y - actual.f) < 2;
                });
              });
            });
          } finally {
            svg.unpauseAnimations();
          }
        }""")

    def drag(target, dx, dy):
        target.scroll_into_view_if_needed()
        rect = target.bounding_box()
        x = rect["x"] + rect["width"] / 2
        y = rect["y"] + rect["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=9)
        page.mouse.up()
        page.wait_for_timeout(90)

    page.goto(url)
    click("#chat-screen header [data-graph]")
    expect(loc(".network-graph")).to_be_visible()
    page.select_option("#example", "mixed")
    expect(loc(".kpi.primary")).to_contain_text("340")
    dot = loc(".flow-dot").first
    expect(dot).to_be_visible()
    page.emulate_media(reduced_motion="reduce")
    expect(dot).to_be_hidden()
    page.emulate_media(media="print", reduced_motion="no-preference")
    expect(dot).to_be_hidden()
    page.emulate_media(media="screen")
    expect(dot).to_be_visible()
    count = len(solves)
    node = loc('[data-graph-node="s1"]')
    path = loc('[data-graph-edge="direct:0:0"] .network-edge-visible')
    original = node.get_attribute("transform")
    check_endpoints()
    check_flow()
    x = node.bounding_box()["x"]
    drag(node, 510, 108)
    assert node.bounding_box()["x"] - x > 450
    check_endpoints()
    check_flow()
    click("[data-graph-undo]")
    expect(node).to_have_attribute("transform", original)
    original_path = path.get_attribute("d")
    drag(loc(".network-quantity-label").first, 85, -60)
    expect(loc(".bend-handle")).to_have_count(1)
    assert path.get_attribute("d") != original_path
    drag(loc(".bend-handle"), -55, 50)
    custom = path.get_attribute("d")
    check_endpoints()
    check_flow()
    loc(".bend-handle").dblclick()
    expect(loc(".bend-handle")).to_have_count(0)
    click("[data-graph-undo]")
    expect(path).to_have_attribute("d", custom)
    click("#zoom-in")
    check_flow()
    z = loc("#zoom-level").inner_text()
    click("#zoom-out")
    assert float(z.rstrip("%")) > float(loc("#zoom-level").inner_text().rstrip("%"))
    click("#fit-graph")
    assert loc("#graph-container").evaluate("el => el.scrollWidth <= el.clientWidth+1 && el.scrollHeight <= el.clientHeight+1")
    frame = loc(".network")
    before = frame.bounding_box()
    drag(loc("#resize-graph"), -160, 95)
    after = frame.bounding_box()
    assert after["height"] > before["height"] + 60 and after["width"] < before["width"] - 120, (before, after)
    assert len(solves) == count
    click("#compute")
    expect(loc("#graph-live-status")).to_have_text("已求得最佳解")
    assert "layouts" not in solves[-1]
    expect(path).to_have_attribute("d", custom)
    page.reload()
    click("#chat-screen header [data-graph]")
    expect(loc(".kpi.primary")).to_contain_text("340")
    expect(path).to_have_attribute("d", custom)
    page.locator(".network-quantity-label").first.click()
    click("[data-auto-route]")
    expect(path).to_have_attribute("d", original_path)
    click("#close-inspector")
    click("#layout")
    height = frame.bounding_box()["height"]
    drag(node, 120, 275)
    assert frame.bounding_box()["height"] > height + 45
    check_endpoints()
    check_flow()
    click("#layout")
    expect(node).to_have_attribute("transform", original)
    page.select_option("#example", "walsh")
    expect(loc(".kpi.primary")).to_contain_text("10,043")
    click("#used-only")
    expect(loc(".graph-link.inactive")).to_have_count(0)
    click("#used-only")
    assert loc(".graph-link.inactive").count() > 0
    check_endpoints()
    check_flow()
    click("#graph-screen [data-chat]")
    click(".new-thread")
    click("#chat-screen header [data-graph]")
    expect(loc(".kpi.primary")).to_contain_text("10,043")
    expect(loc(".bend-handle")).to_have_count(0)
    page.set_viewport_size({"width": 390, "height": 840})
    page.select_option("#example", "mixed")
    expect(loc(".kpi.primary")).to_contain_text("340")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    check_endpoints()
    check_flow()
    x = node.bounding_box()["x"]
    drag(node, 175, 67)
    assert node.bounding_box()["x"] - x > 145
    check_endpoints()
    check_flow()
    assert not errors, errors


def run():
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN") or None)
            page = browser.new_page(viewport={"width": 1450, "height": 1060})
            exercise(page, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    run()
    print("Canvas gestures passed")
