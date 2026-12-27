"""FlowOpt Flask application, usable locally or via a production WSGI server."""

from hashlib import sha256
from pathlib import Path

from flask import Flask, Response, jsonify, make_response, render_template, request
from assistant_service import AIError, SAMPLES, configured, respond
from examples import get_examples
from solver import ModelError, generate_model, solve_problem
from sensitivity import analyze_problem, preview_problem

app = Flask(__name__)
app.json.ensure_ascii = False
app.config["MAX_CONTENT_LENGTH"] = 128 * 1024


# The graph, comparison controls and chat share one lexical scope. Ship them
# atomically so a missing or stale plans.js cannot leave the graph half loaded.
def build_frontend():
    root = Path(app.static_folder)
    parts = [(root / name).read_bytes() for name in ("app.js", "plans.js", "network.js", "chat.js")]
    return b"(() => {\n" + b"\n;\n".join(parts) + b"\n})();\n"


FRONTEND = build_frontend()
FRONTEND_VERSION = sha256(FRONTEND).hexdigest()[:16]


@app.get("/flowopt.js")
def frontend():
    response = Response(FRONTEND, mimetype="text/javascript")
    response.set_etag(FRONTEND_VERSION)
    response.cache_control.no_cache = True
    return response.make_conditional(request)


@app.get("/health")
def health():
    """Lightweight readiness endpoint for Render health checks."""
    return jsonify({"status": "ok"})


@app.route("/")
def index():
    response = make_response(
        render_template(
            "index.html",
            ai_ready=configured(),
            samples=SAMPLES,
            examples=get_examples(),
            frontend_version=FRONTEND_VERSION,
        )
    )
    response.cache_control.no_cache = True
    return response


@app.post("/api/assistant")
def assistant():
    payload = request.get_json(silent=True)
    try:
        reply = respond(payload)
        return jsonify(ok=True, thread_id=payload["thread_id"], **reply)
    except ModelError as exc:
        return jsonify(ok=False, error=str(exc)), 400
    except AIError as exc:
        return jsonify(ok=False, error=str(exc)), exc.status
    except Exception:
        return jsonify(ok=False, error="對話處理失敗，請確認題目後重試。"), 500


@app.get("/api/examples")
def examples():
    return jsonify(get_examples())


@app.post("/api/model")
def model():
    try:
        return jsonify(
            {"ok": True, "model": generate_model(request.get_json(silent=True))}
        )
    except ModelError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400


@app.post("/api/solve")
def solve():
    try:
        return jsonify(
            {"ok": True, "result": solve_problem(request.get_json(silent=True))}
        )
    except ModelError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    except Exception:
        app.logger.exception("Unexpected optimization failure")
        return (
            jsonify(
                {"ok": False, "error": "伺服器求解時發生非預期錯誤，請確認資料並重試。"}
            ),
            500,
        )


@app.post("/api/analyze")
def analyze():
    try:
        return jsonify(
            {"ok": True, "analysis": analyze_problem(request.get_json(silent=True))}
        )
    except ModelError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    except Exception:
        app.logger.exception("Unexpected sensitivity analysis failure")
        return (
            jsonify({"ok": False, "error": "敏感度分析發生錯誤，請檢查模型與參數。"}),
            500,
        )


@app.post("/api/scenario")
def scenario():
    try:
        return jsonify(
            {"ok": True, "preview": preview_problem(request.get_json(silent=True))}
        )
    except ModelError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    except Exception:
        app.logger.exception("Unexpected scenario preview failure")
        return jsonify({"ok": False, "error": "情境試算發生錯誤。"}), 500


@app.errorhandler(413)
def too_large(_):
    return jsonify({"ok": False, "error": "題目資料過大。"}), 413


if __name__ == "__main__":
    print("\n運輸最佳化計算器已啟動，請開啟 http://127.0.0.1:5000\n")
    app.run(host="127.0.0.1", port=5000, debug=False)
