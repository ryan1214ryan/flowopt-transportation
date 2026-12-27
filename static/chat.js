"use strict";
// One localStorage record per thread. A request always owns its origin object.
const initial = JSON.parse($("#initial-data").textContent);
examples = initial.examples;
const prefix = "flowopt.v5.thread.";
const activeKey = "flowopt.v5.active";
const threads = new Map();
const pending = new Map();
let current,
  graphOwner = null,
  screen = "chat",
  navigation = 0;
const titleOf = (t) => t.title || "新對話";
function storageWarning() {
  $("#storage-alert").hidden = false;
  $("#storage-alert").textContent = "瀏覽器無法儲存全部變更。請勿重新整理，以免遺失本次對話。";
}
function save(t) {
  if (threads.get(t.id) !== t) return;
  try {
    localStorage.setItem(prefix + t.id, JSON.stringify(t));
  } catch {
    storageWarning();
  }
}
function readThreads() {
  let active;
  try {
    active = localStorage.getItem(activeKey);
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(prefix)) continue;
      try {
        const t = JSON.parse(localStorage.getItem(k));
        if (
          !t ||
          k !== prefix + t.id ||
          (t.problem && t.problemThread !== t.id) ||
          !Array.isArray(t.messages) ||
          !t.messages.every((m) => m.thread_id === t.id)
        )
          continue;
        threads.set(t.id, t);
      } catch {
        storageWarning();
      }
    }
  } catch {
    storageWarning();
  }
  return threads.get(active) || [...threads.values()].sort((a, b) => b.updated - a.updated)[0];
}
function createThread() {
  const id =
    crypto.randomUUID?.() ??
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const n = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
      return (c === "x" ? n : (n & 3) | 8).toString(16);
    });
  const t = {
    id,
    title: "",
    draft: "",
    messages: [],
    boundary: 0,
    revision: 0,
    problem: null,
    updated: Date.now(),
  };
  threads.set(t.id, t);
  save(t);
  return t;
}
function drawer(open) {
  document.body.classList.toggle("drawer", open);
  $("#drawer-shade").hidden = !open;
}
function sidebar() {
  $("#threads").innerHTML = [...threads.values()]
    .sort((a, b) => b.updated - a.updated)
    .map(
      (t) =>
        `<div class="thread ${current === t ? "active" : ""}"><button data-thread="${h(t.id)}" title="${h(titleOf(t))}">${pending.has(t.id) ? "⋯ " : ""}${h(titleOf(t))}</button><button aria-label="刪除對話 ${h(titleOf(t))}" data-delete="${h(t.id)}">×</button></div>`,
    )
    .join("");
}
function changeScreen(mode) {
  navigation++;
  screen = mode;
  drawer(false);
  const chat = mode === "chat";
  document.body.classList.toggle("chat-mode", chat);
  $("#chat-screen").hidden = !chat;
  $(".chat-nav").hidden = !chat;
  $("#graph-screen").hidden = chat;
  $("#graph-nav").hidden = chat;
  $("#print").hidden = chat;
  window.scrollTo(0, 0);
}
function showChat(t) {
  current = t;
  try {
    localStorage.setItem(activeKey, t.id);
  } catch {
    storageWarning();
  }
  changeScreen("chat");
  $("#prompt").value = t.draft;
  paint();
}
function paint() {
  const t = current;
  $("#thread-title").textContent = titleOf(t);
  $("#welcome").hidden = t.messages.length > 0;
  $("#messages").innerHTML = t.messages
    .map((m) => {
      const user = m.role === "user";
      const button =
        m.strategy && m.revision === t.revision && t.problem
          ? `<button data-adopt="${h(m.strategy)}">在圖表套用「${h(planNames[m.strategy])}」</button>`
          : m.graph && m.revision === t.revision && t.problem
            ? "<button data-graph>查看運輸圖表 →</button>"
            : "";
      return `<article class="bubble ${user ? "mine" : "theirs"} ${m.error ? "error-message" : ""}"><small>${user ? "你" : h(m.source || "FlowOpt")}</small><div>${h(m.text)}</div>${button}</article>`;
    })
    .join("");
  const busy = pending.get(t.id);
  $("#request-state").textContent = busy
    ? { chat: "正在整理需求…", calculate: "正在檢查條件並計算配送路線…", recommend: "正在比較三種配送策略…" }[
        busy.action
      ]
    : "";
  $("#send").disabled = $("#calculate").disabled = $("#recommend").disabled = !!busy;
  $("#send").disabled ||= !t.draft.trim();
  $("#prompt").placeholder = t.messages.length
    ? "繼續補充這一題的條件…"
    : "例如，台北倉有 50 箱，台中倉有 30 箱…";
  sidebar();
  $("#transcript").scrollTop = $("#transcript").scrollHeight;
}
function graphCaption() {
  $("#graph-context").textContent = graphOwner.problem
    ? "對話　" + titleOf(graphOwner)
    : "目前預覽 Walsh 範例。編輯或索取策略推薦後，範例會連結到這串對話。";
}
function saveGraphEdit() {
  if (!graphOwner || !data) return;
  graphOwner.problem = deepcopy(data);
  graphOwner.problemThread = graphOwner.id;
  graphOwner.example = "";
  graphOwner.revision++;
  graphOwner.mountedRevision = graphOwner.revision;
  graphOwner.updated = Date.now();
  if (!graphOwner.title) graphOwner.title = data.supplies[0].name + " → " + data.demands[0].name;
  graphCaption();
  save(graphOwner);
}
function showGraph(t, solved = null) {
  if (t !== current) return;
  changeScreen("graph");
  if (t !== graphOwner || solved || graphOwner.revision !== t.mountedRevision) {
    graphOwner = t;
    mountGraph(t.problem || examples.walsh.problem, t.problem ? t.example || "" : "walsh", solved);
    t.mountedRevision = t.revision;
  }
  $("#recommend").disabled = pending.has(t.id);
  graphCaption();
}
function append(t, role, text, extra = {}) {
  t.messages.push({ thread_id: t.id, role, text, ...extra });
  if (!t.title && role === "user") t.title = text.replace(/\s+/g, " ").slice(0, 24);
  t.updated = Date.now();
  save(t);
}
function contextFor(t, action) {
  const prior = t.messages
    .slice(0, t.boundary)
    .filter((m) => !m.local)
    .slice(-10);
  const recent = t.messages.slice(t.boundary).filter((m) => !m.local);
  // Never truncate unprocessed requirements. The graph checkpoints older turns.
  const messages = [...prior, ...recent].map(({ thread_id, role, text }) => ({ thread_id, role, text }));
  return {
    action,
    thread_id: t.id,
    messages,
    boundary: prior.length,
    problem_thread_id: t.problem ? t.problemThread : null,
    problem: deepcopy(t.problem),
  };
}
async function requestAI(action) {
  const t = current;
  if (pending.has(t.id)) return;
  if (action === "recommend") {
    if (t !== graphOwner || !data) return;
    if (!t.problem) saveGraphEdit();
    showChat(t);
    append(t, "user", "請根據我目前的運輸圖推薦配送策略。", { local: true });
  } else {
    const draft = t.draft.trim();
    if (action === "chat" && !draft) return;
    if (draft) {
      append(t, "user", draft);
      t.draft = "";
      $("#prompt").value = "";
      save(t);
    }
    if (!t.problem && !t.messages.some((m) => m.role === "user" && !m.local)) {
      $("#request-state").textContent = "先輸入供需和運費，或點選一個範例。";
      $("#prompt").focus();
      return;
    }
  }
  const snapshot = contextFor(t, action);
  const job = { action, revision: t.revision, navigation, controller: new AbortController() };
  pending.set(t.id, job);
  paint();
  const timeout = setTimeout(() => job.controller.abort(), 65000);
  let solved;
  try {
    const body = JSON.stringify(snapshot);
    if (snapshot.messages.length > 300 || new Blob([body]).size > 123000)
      throw new Error("對話內容過長，請另開新對話並整理本題條件。");
    const res = await fetch("/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: job.controller.signal,
    });
    const reply = await res.json();
    if (threads.get(t.id) !== t || pending.get(t.id) !== job) return;
    if (!res.ok || !reply.ok) throw new Error(reply.error || "本次請求失敗，請再試一次。");
    if (reply.thread_id !== t.id) throw new Error("對話編號不符，未套用回覆。");
    if (t.revision !== job.revision) {
      append(t, "assistant", "等待期間圖表已修改，舊回覆未套用。請依最新條件再試。", { local: true });
      return;
    }
    if (action === "calculate" && reply.problem && reply.result) {
      // A new problem can reuse the same generated ids. Match the station names as well.
      const stations = (p) => ["supplies", "hubs", "demands"].map((key) =>
        p?.[key]?.map((n) => [n.id, n.name]),
      );
      if (JSON.stringify(stations(t.problem)) !== JSON.stringify(stations(reply.problem))) t.layouts = {};
      t.problem = reply.problem;
      t.problemThread = reply.thread_id;
      t.example = "";
      t.revision++;
      t.boundary = t.messages.length;
      solved = reply.result;
    }
    append(t, "assistant", reply.reply, {
      source: reply.source,
      revision: t.revision,
      graph: !!solved || !!reply.checked,
      strategy: reply.strategy,
      local: !!solved,
    });
    // Keep verified questions as context, never as a pending instruction to edit.
    if (reply.checked && snapshot.messages.slice(snapshot.boundary).filter((m) => m.role === "user").length === 1) {
      t.boundary = t.messages.length;
      save(t);
    }
  } catch (err) {
    if (threads.get(t.id) === t)
      append(
        t,
        "assistant",
        err.name === "AbortError"
          ? "等待逾時，請稍後再試。"
          : err instanceof TypeError || err instanceof SyntaxError
            ? "無法連線，請稍後再試。"
            : err.message,
        { source: "FlowOpt", local: true, error: true },
      );
  } finally {
    clearTimeout(timeout);
    if (pending.get(t.id) === job) pending.delete(t.id);
    sidebar();
    if (current === t) {
      paint();
      if (solved && (navigation === job.navigation || screen === "graph")) showGraph(t, solved);
    }
  }
}
$("#prompt").oninput = (e) => {
  current.draft = e.target.value;
  $("#send").disabled = !current.draft.trim() || pending.has(current.id);
  save(current);
};
$("#prompt").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    requestAI("chat");
  }
};
$("#send").onclick = () => requestAI("chat");
$("#calculate").onclick = () => requestAI("calculate");
$("#recommend").onclick = () => requestAI("recommend");
$("#history-toggle").onclick = () => drawer(true);
$("#drawer-shade").onclick = () => drawer(false);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") drawer(false);
});
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const d = btn.dataset;
  if ("new" in d) showChat(createThread());
  if (d.thread && threads.has(d.thread)) showChat(threads.get(d.thread));
  if (d.delete && threads.has(d.delete) && confirm("刪除此對話與它的運輸圖？")) {
    const t = threads.get(d.delete);
    pending.get(t.id)?.controller.abort();
    threads.delete(t.id);
    try {
      localStorage.removeItem(prefix + t.id);
    } catch {
      storageWarning();
    }
    if (graphOwner === t) graphOwner = null;
    if (t === current) showChat([...threads.values()][0] || createThread());
    else sidebar();
  }
  if ("graph" in d) showGraph(current);
  if ("chat" in d) showChat(current);
  if (d.sample) {
    $("#prompt").value = initial.samples[d.sample];
    $("#prompt").dispatchEvent(new Event("input"));
    $("#prompt").focus();
  }
  if (d.adopt && keys.includes(d.adopt)) {
    showGraph(current);
    setStrategy(d.adopt, true);
  }
});
showChat(readThreads() || createThread());
