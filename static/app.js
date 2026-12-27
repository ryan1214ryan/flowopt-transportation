/* FlowOpt 運輸／轉運最佳化計算器；不需前端 CDN，離線也可載入介面。 */
"use strict";
let examples = {};
let selectedExample = "walsh";
let data = null;

const auto = () => $("#auto").checked;
let lastResult = null;
let idCounter = 100;
const priorityLabels = { high: "高", medium: "中", low: "低" };
const matrixNames = {
  direct: "供應點 → 需求點",
  source_hub: "供應點 → 轉運點",
  hub_demand: "轉運點 → 需求點",
};
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const h = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const nfmt = (v) =>
  typeof v === "number" && Number.isFinite(v)
    ? v.toLocaleString("zh-TW", { maximumFractionDigits: 5 })
    : String(v ?? "—");
const deepcopy = (v) => JSON.parse(JSON.stringify(v));
function notice(message, success = false) {
  const div = $("#notice");
  $("#notice-text").textContent = message;
  div.classList.toggle("success", success);
  div.classList.remove("hidden");
}
function clearNotice() {
  $("#notice").classList.add("hidden");
}
async function api(path, payload) {
  let response, value;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    value = await response.json();
  } catch (_err) {
    throw new Error("無法連接後端，請確認執行視窗仍開啟且 Python 伺服器正常運作。");
  }
  if (!response.ok || !value.ok) throw new Error(value.error || "伺服器回應錯誤。");
  return value;
}
function renderExamples() {
  $("#example").innerHTML =
    '<option value="">自訂題目</option>' +
    Object.entries(examples)
      .map(([k, ex]) => `<option value="${k}">${h(ex.title)}</option>`)
      .join("");
  $("#example").value = selectedExample;
}
function loadExample(key) {
  if (!examples[key]) return;
  mountGraph(examples[key].problem, key);
  saveGraphEdit();
  graphOwner.example = key;
  graphOwner.boundary = graphOwner.messages.length;
  save(graphOwner);
}
function mountGraph(problem, key = "", solved = null) {
  for (const k of Object.keys(graphDisabledCostCache)) delete graphDisabledCostCache[k];
  graphHasPendingChanges = false;
  graphSelection = null;
  graphHistory = [];
  clearTimeout(graphSolveTimer);
  graphSolveVersion++;
  for (const key of Object.keys(graphPositions)) graphPositions[key] = {};
  selectedExample = key;
  data = deepcopy(problem);
  idCounter = Math.max(
    100,
    ...[...data.supplies, ...data.hubs, ...data.demands].map((n) => Number(n.id.slice(1)) || 0),
  );
  graphDraft = { stage: graphStages()[0], i: 0, j: 0, cost: 0 };
  analysisPercent = 10;
  $("#setup").open = false;
  $("#prices").open = false;
  sensitivityInvalidated();
  clearNotice();
  renderExamples();
  renderSettings();
  renderNodeEditors();
  renderMatrices();
  lastResult = null;
  graphHasPendingChanges = true;
  $("#result-container").innerHTML = "";
  if (solved) {
    graphHasPendingChanges = false;
    lastResult = solved;
    renderResult(solved);
    graphSetStatus("已求得最佳解", "ready");
  } else {
    $("#result-container").innerHTML = networkMarkup();
    $("#graph-container").appendChild(resultNetwork({ matrices: {} }));
    $("#result-container").classList.remove("stale");
    if (auto() || !window.started) solveGraphNow();
    else graphSetStatus("尚未計算，請按重新計算", "pending");
  }
  window.started = true;
}
function renderSettings() {
  $("#transport").classList.toggle("mixed-routing", data.mode === "mixed");
  $("#budget").value = data.budget ?? "";
  for (const [key, value] of [["mode", data.mode], ["policy", data.supply_policy]]) {
    for (const button of $$(`[data-${key}]`)) {
      const selected = button.dataset[key] === value;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
  }
  updateRouteHelp();
  $("#strategy").value = data.strategy;
  $("#target").value = data.target_rate ?? 85;
  $("#goal-controls").hidden = data.strategy !== "goal";
  $("#strategy-tip").textContent =
    data.strategy === "goal"
      ? "各站達標會先降低各需求點的加權未達量，再降低總缺口，最後降低運費。"
      : data.strategy === "priority"
        ? "分級需求：先依序降低高、中、低優先等級的缺口，最後在相同服務水準下最小化運輸成本。"
        : "總缺口優先：先使總配送量最大，再最小化運費；各需求點的高、中、低等級不影響分配順序。";
}
function updateRouteHelp() {
  const missing = graphStages().filter((stage) =>
    data.costs[stage].every((row) => row.every((cost) => cost === null)),
  );
  $("#route-help").hidden = missing.length === 0;
  $("#route-help span").textContent = missing.length
    ? `${missing.map((stage) => matrixNames[stage]).join("、")} 尚無可用路線。取消「停用」並填入單位運費即可啟用。`
    : "";
}
function renderNodeEditors() {
  const configs = [
    ["supplies", "供應點", "工廠／倉庫", "▣"],
    ["hubs", "轉運點", "物流中心／加工廠", "◇"],
    ["demands", "需求點", "商店／配銷中心", "◎"],
  ];
  $("#node-editors").innerHTML = configs
    .map(([key, title, sub, icon]) => {
      const rows = data[key]
        .map((node, index) => {
          const label = `<div><label class="field-label">節點名稱</label><input class="node-input" maxlength="40" data-node="${key}" data-id="${h(node.id)}" data-field="name" value="${h(node.name)}" /></div>`;
          let details = "";
          if (key === "supplies")
            details = `<div><label class="field-label">供應量</label><input type="number" min="0" step="any" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="supply" value="${h(node.supply)}" /></div>`;
          if (key === "hubs")
            details = `<div><label class="field-label">轉運容量（空白＝不限）</label><input type="number" min="0" step="any" placeholder="不限制" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="capacity" value="${h(node.capacity ?? "")}" /></div>`;
          if (key === "demands")
            details = `<div><label class="field-label">需求量</label><input type="number" min="0" step="any" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="demand" value="${h(node.demand)}" /></div><div><label class="field-label">優先順序</label><select class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="priority">${["high", "medium", "low"].map((p) => `<option value="${p}" ${node.priority === p ? "selected" : ""}>${priorityLabels[p]}優先</option>`).join("")}</select></div>`;
          return `<div class="node-row"><div class="node-top"><span class="node-index">NODE ${String(index + 1).padStart(2, "0")}</span><button class="icon-button" type="button" data-remove="${key}" data-id="${h(node.id)}" title="刪除節點" aria-label="刪除 ${h(node.name)}">×</button></div>${label}<div class="node-fields" style="grid-template-columns:${key === "demands" ? "1fr 1fr" : "1fr"}">${details}</div></div>`;
        })
        .join("");
      return `<div class="panel node-panel ${key === "hubs" && data.mode === "transport" ? "disabled" : ""}"><div class="node-panel-header"><div><span class="node-icon">${icon}</span><div class="node-title">${title} <span style="color:#98aeac">${data[key].length}</span></div><small>${sub}</small></div></div>${rows}<button type="button" class="add-node" data-add="${key}">＋ 新增${title}</button></div>`;
    })
    .join("");
}
function costMatrix(stage, rows, cols) {
  const matrix = data.costs[stage];
  const head = cols.map((col) => `<th>${h(col.name)}</th>`).join("");
  const body = rows
    .map(
      (row, i) =>
        `<tr><th>${h(row.name)}</th>${cols
          .map((col, j) => {
            const value = matrix[i]?.[j];
            const disabled = value === null;
            return `<td><div class="cost-box ${disabled ? "off" : ""}"><input type="number" min="0" step="any" class="cost-input" value="${h(disabled ? "" : value)}" data-cost="${stage}" data-i="${i}" data-j="${j}" ${disabled ? "disabled" : ""} aria-label="${h(row.name)} 到 ${h(col.name)} 的成本"/><label><input type="checkbox" data-toggle-cost="${stage}" data-i="${i}" data-j="${j}" ${disabled ? "checked" : ""}/>停用</label></div></td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  return `<div class="panel"><div class="matrix-title"><h3>${matrixNames[stage]}</h3><small>單位成本 · 可小數</small></div><div class="table-wrap"><table class="data-table"><thead><tr><th>出發 / 到達</th>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}
function renderMatrices() {
  $("#matrix-panels").innerHTML =
    graphStages().map((stage) => costMatrix(stage, ...graphSides(stage))).join("");
}
function addNode(key) {
  const limit = { supplies: 12, hubs: 8, demands: 12 }[key];
  if (data[key].length >= limit) {
    notice(`最多只能建立 ${limit} 個${{ supplies: "供應點", hubs: "轉運點", demands: "需求點" }[key]}。`);
    return;
  }
  recordGraphUndo();
  const id = `${key[0]}${++idCounter}`;
  if (key === "supplies") {
    data.supplies.push({ id, name: `新供應點 ${data.supplies.length + 1}`, supply: 20 });
    data.costs.direct.push(data.demands.map(() => null));
    data.costs.source_hub.push(data.hubs.map(() => null));
  } else if (key === "hubs") {
    data.hubs.push({ id, name: `新轉運點 ${data.hubs.length + 1}`, capacity: null });
    data.costs.source_hub.forEach((line) => line.push(null));
    data.costs.hub_demand.push(data.demands.map(() => null));
  } else {
    data.demands.push({ id, name: `新需求點 ${data.demands.length + 1}`, demand: 20, priority: "medium" });
    data.costs.direct.forEach((line) => line.push(null));
    data.costs.hub_demand.forEach((line) => line.push(null));
  }
  {
    graphSelection = { type: "node", key, id };
    graphMutated();
    renderInspector();
  }
}
function removeNode(key, id) {
  if (data[key].length <= 1) {
    notice("每一種使用中的節點至少要保留 1 個。");
    return;
  }
  const i = data[key].findIndex((n) => n.id === id);
  if (i < 0) return;
  recordGraphUndo();
  data[key].splice(i, 1);
  if (key === "supplies") {
    data.costs.direct.splice(i, 1);
    data.costs.source_hub.splice(i, 1);
  } else if (key === "hubs") {
    data.costs.source_hub.forEach((row) => row.splice(i, 1));
    data.costs.hub_demand.splice(i, 1);
  } else {
    data.costs.direct.forEach((row) => row.splice(i, 1));
    data.costs.hub_demand.forEach((row) => row.splice(i, 1));
  }
  {
    graphSelection = null;
    Object.values(graphPositions).forEach((p) => delete p[id]);
    graphMutated();
    renderInspector();
  }
}
function modelMarkup(model) {
  const groups = {};
  model.constraints.forEach((c) => (groups[c.group] ??= []).push(c));
  return `<div class="model-intro"><div class="tag">OBJECTIVE FUNCTION</div><pre>${h(model.objective)}</pre><div style="color:#9fbcb9;font-size:11px">最佳化階段：${h(model.steps.join(" → "))}</div></div>
 <div class="model-grid"><div class="panel"><h3>限制式 · Subject to</h3>${Object.entries(groups)
   .map(
     ([group, arr]) =>
       `<div class="formula-group"><h4>${h(group)}</h4>${arr.map((c) => `<div class="formula-line"><small>${h(c.label)}</small><span class="math-box">${h(c.formula)}</span></div>`).join("")}</div>`,
   )
   .join("")}</div>
 <div class="panel"><h3>模型說明</h3><ul class="bullet-lines">${model.variable_descriptions.map((x) => `<li>${h(x)}</li>`).join("")}</ul><div class="tip">每一步先固定已求得的最佳目標值，仍可調整路線與運量。</div><div style="margin-top:17px;color:#789093;font-size:11px">模型變數：${nfmt(model.number_of_variables)} 個<br/>基礎限制式：${nfmt(model.number_of_constraints)} 條（不含變數界限）</div></div></div>`;
}
function resultMatrix(stage, rows, cols, matrices) {
  const m = matrices[stage];
  return `<div class="panel"><div class="matrix-title"><h3>${matrixNames[stage]}</h3><span class="badge">最佳運送量</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>出發 / 到達</th>${cols.map((c) => `<th>${h(c.name)}</th>`).join("")}<th>總出貨</th></tr></thead><tbody>${rows.map((row, i) => `<tr><th>${h(row.name)}</th>${m[i].map((v) => `<td style="${v > 0 ? "font-weight:850;color:#087e73" : "color:#acbdbb"}">${nfmt(v)}</td>`).join("")}<td><strong>${nfmt(m[i].reduce((a, b) => a + b, 0))}</strong></td></tr>`).join("")}<tr><th>總收貨</th>${cols.map((_, j) => `<td><strong>${nfmt(m.reduce((a, line) => a + line[j], 0))}</strong></td>`).join("")}<td>—</td></tr></tbody></table></div></div>`;
}
/* ===== v2: 結果頁直接編輯網路圖 ===== */
let graphSelection = null;
let graphHistory = [];
let graphSolveTimer = null;
let graphSolveVersion = 0;
let graphHasPendingChanges = false;
let graphDraft = { stage: "direct", i: 0, j: 0, cost: 0 };
const graphDisabledCostCache = {};
const graphPositions = { transport: {}, transshipment: {}, mixed: {} };
const graphNodeTypes = { supplies: "供應點", hubs: "轉運點", demands: "需求點" };
const graphNodeLimits = { supplies: 12, hubs: 8, demands: 12 };
const stagesByMode = {
  transport: ["direct"],
  transshipment: ["source_hub", "hub_demand"],
  mixed: ["direct", "source_hub", "hub_demand"],
};
const graphStages = () => stagesByMode[data.mode];
const graphSides = (stage) =>
  stage === "direct"
    ? [data.supplies, data.demands]
    : stage === "source_hub"
      ? [data.supplies, data.hubs]
      : [data.hubs, data.demands];
const graphRouteKey = (stage, i, j) => {
  const [rows, cols] = graphSides(stage);
  return `${stage}:${rows[i]?.id}:${cols[j]?.id}`;
};
function recordGraphUndo() {
  graphHistory.push(deepcopy(data));
  if (graphHistory.length > 25) graphHistory.shift();
}
function graphSetStatus(message, kind = "ready") {
  const status = $("#graph-live-status"),
    banner = $("#graph-live-alert");
  if (status) {
    status.textContent = message;
    status.className = `graph-live-status ${kind}`;
  }
  if (banner) {
    banner.classList.toggle("hidden", kind !== "error");
    if (kind === "error") banner.textContent = "" + message;
  }
}
function refreshGraphInputs() {
  selectedExample = "";
  renderExamples();
  renderNodeEditors();
  renderMatrices();
  renderSettings();
}
function graphMutated(keepEditor = "") {
  saveGraphEdit();
  sensitivityInvalidated();
  graphHasPendingChanges = true;
  const undo = $("[data-graph-undo]");
  if (undo) undo.disabled = graphHistory.length === 0;
  if (keepEditor) {
    selectedExample = "";
    renderExamples();
    if (keepEditor === "node") renderMatrices();
    if (keepEditor === "cost") updateRouteHelp();
  } else refreshGraphInputs();
  const add = $("#graph-add");
  if (add) {
    const hub = add.querySelector('[value="hubs"]');
    if (data.mode === "transport") hub?.remove();
    else if (!hub) add.options.add(new Option("轉運點", "hubs"), 2);
  }
  graphSetStatus(auto() ? "更新中…" : "已修改，請重新計算", "pending");
  $("#result-container").classList.add("stale");
  if ($("#graph-container")) {
    $("#graph-container").replaceChildren(resultNetwork({ matrices: {} }));
    markGraphSelection();
  }
  clearTimeout(graphSolveTimer);
  const version = ++graphSolveVersion;
  if (auto()) graphSolveTimer = setTimeout(() => solveGraphVersion(version), 380);
}
async function solveGraphVersion(version) {
  if (version !== graphSolveVersion) return;
  graphSetStatus("重新求解中…", "pending");
  try {
    const payload = deepcopy(data);
    const response = await api("/api/solve", { ...payload, compare: true });
    if (version !== graphSolveVersion) return;
    lastResult = response.result;
    graphHasPendingChanges = false;
    renderResult(lastResult);
    graphSetStatus("已求得最佳解", "ready");
  } catch (e) {
    if (version === graphSolveVersion) {
      graphSetStatus(e.message, "error");
    }
  }
}
function solveGraphNow() {
  if (!data) return;
  clearTimeout(graphSolveTimer);
  solveGraphVersion(++graphSolveVersion);
}
function graphUndo() {
  if (!graphHistory.length) return;
  data = graphHistory.pop();
  graphSelection = null;
  const ids = new Set([...data.supplies, ...data.hubs, ...data.demands].map((n) => n.id));
  Object.values(graphPositions).forEach((positions) =>
    Object.keys(positions).forEach((id) => {
      if (!ids.has(id)) delete positions[id];
    }),
  );
  graphMutated();
  renderInspector();
}
function makeGraphChange(update) {
  recordGraphUndo();
  update();
  graphMutated();
}
function selectGraphNode(key, id) {
  graphSelection = { type: "node", key, id };
  renderInspector();
  markGraphSelection();
}
function selectGraphEdge(stage, i, j) {
  graphSelection = { type: "edge", stage, i, j };
  renderInspector();
  markGraphSelection();
}
function markGraphSelection() {
  const svg = $("#graph-container svg");
  if (!svg) return;
  svg
    .querySelectorAll("[data-graph-node]")
    .forEach((el) =>
      el.classList.toggle(
        "selected-graph-item",
        graphSelection?.type === "node" && el.dataset.graphNode === graphSelection.id,
      ),
    );
  svg
    .querySelectorAll("[data-graph-edge]")
    .forEach((el) =>
      el.classList.toggle(
        "selected-graph-item",
        graphSelection?.type === "edge" &&
          el.dataset.graphEdge === `${graphSelection.stage}:${graphSelection.i}:${graphSelection.j}`,
      ),
    );
}
function graphInspectorNode(item, key) {
  const numeric = key === "supplies" ? "supply" : key === "demands" ? "demand" : "capacity";
  const lkey = key === "supplies" ? "供應量" : key === "demands" ? "需求量" : "轉運容量（空白＝不限）";
  return `<div class="inspector-eyebrow">編輯${graphNodeTypes[key]}</div><h4>${h(item.name)}</h4>
 <label class="inspector-field">節點名稱<input type="text" maxlength="40" data-graph-node-field="name" value="${h(item.name)}"/></label>
 <label class="inspector-field">${lkey}<input type="number" min="0" step="any" data-graph-node-field="${numeric}" value="${h(item[numeric] ?? "")}" placeholder="${numeric === "capacity" ? "不限" : "0"}"/></label>
 ${key === "demands" ? `<label class="inspector-field">需求優先順序<select data-graph-node-field="priority">${["high", "medium", "low"].map((x) => `<option value="${x}" ${item.priority === x ? "selected" : ""}>${priorityLabels[x]}優先</option>`).join("")}</select></label>` : ""}
 <div class="graph-inspector-actions"><button type="button" class="button button-ghost button-small danger-action" data-graph-delete-node>刪除此節點</button></div>
 <p class="inspector-help">拖曳圖上的節點只會調整顯示位置，不改變運送條件。</p>`;
}
function graphInspectorEdge(stage, i, j) {
  const [rows, cols] = graphSides(stage),
    cost = data.costs[stage]?.[i]?.[j];
  if (!rows?.[i] || !cols?.[j]) return "";
  const used = graphHasPendingChanges ? "待計算" : (lastResult?.matrices?.[stage]?.[i]?.[j] ?? 0);
  return `<div class="inspector-eyebrow">編輯運輸路線</div><h4>${h(rows[i].name)} → ${h(cols[j].name)}</h4>
 <div class="inspector-stats"><span>目前運送量 <strong>${nfmt(used)}</strong></span><span>單位成本 <strong>${cost === null ? "已停用" : nfmt(cost)}</strong></span></div>
 <label class="inspector-field">單位運輸成本<input type="number" min="0" step="any" data-graph-edge-cost value="${h(cost ?? 0)}" ${cost === null ? "disabled" : ""}/></label>
 <label class="graph-check"><input type="checkbox" data-graph-edge-enabled ${cost !== null ? "checked" : ""}/> 啟用此路線</label>
 <button type="button" class="button button-ghost button-small" data-graph-edit-other>選擇其他路線</button>
 <p class="inspector-help">路線數量由線性規劃求解器決定，不能直接指定最佳運送量。你可以修改成本或禁止路線，再重新計算。</p>`;
}
function graphInspectorBuilder() {
  let stage = graphStages().includes(graphDraft.stage) ? graphDraft.stage : graphStages()[0];
  let [rows, cols] = graphSides(stage);
  const i = Math.min(rows.length - 1, Math.max(0, graphDraft.i));
  const j = Math.min(cols.length - 1, Math.max(0, graphDraft.j));
  const existing = data.costs[stage][i][j];
  const cost = graphDraft.cost === null || graphDraft.cost === undefined ? (existing ?? 0) : graphDraft.cost;
  return `<div class="inspector-eyebrow">新增或重新啟用路線</div><h4>設定連線</h4>
 <label class="inspector-field">運輸階段<select data-graph-builder="stage">${graphStages()
   .map((k) => `<option value="${k}" ${stage === k ? "selected" : ""}>${matrixNames[k]}</option>`)
   .join("")}</select></label>
 <label class="inspector-field">起點<select data-graph-builder="i">${rows.map((x, k) => `<option value="${k}" ${i === k ? "selected" : ""}>${h(x.name)}</option>`).join("")}</select></label>
 <label class="inspector-field">終點<select data-graph-builder="j">${cols.map((x, k) => `<option value="${k}" ${j === k ? "selected" : ""}>${h(x.name)}</option>`).join("")}</select></label>
 <label class="inspector-field">單位成本<input type="number" min="0" step="any" data-graph-builder="cost" value="${h(cost)}"/></label>
 <p class="inspector-help">目前路線：${existing === null ? "已停用" : "已啟用，成本 " + nfmt(existing)}。</p>
 <button type="button" class="button button-primary" data-graph-save-route>儲存／啟用路線 ↗</button>`;
}
function renderInspector() {
  const root = $("#graph-inspector");
  if (!root) return;
  const selection = graphSelection;
  root.hidden = !selection;
  if (!selection) {
    root.innerHTML = "";
    return;
  }
  if (selection.type === "node") {
    const item = data[selection.key]?.find((n) => n.id === selection.id);
    if (!item) {
      graphSelection = null;
      return renderInspector();
    }
    root.innerHTML = graphInspectorNode(item, selection.key);
  } else if (selection.type === "edge") {
    const markup = graphInspectorEdge(selection.stage, selection.i, selection.j);
    if (!markup) {
      graphSelection = null;
      return renderInspector();
    }
    root.innerHTML = markup;
  } else if (selection.type === "builder") root.innerHTML = graphInspectorBuilder();
  root.insertAdjacentHTML("afterbegin", '<button id="close-inspector" aria-label="關閉編輯">×</button>');
}
function focusGraphRemember() {
  const el = document.activeElement;
  if (!el || !$("#graph-inspector")?.contains(el)) return null;
  const key = ["graphNodeField", "graphEdgeCost", "graphEdgeEnabled", "graphBuilder"].find(
    (k) => el.dataset[k] !== undefined,
  );
  if (!key) return null;
  const out = { key, value: el.dataset[key] };
  if (el.type === "text" && el.selectionStart !== null) {
    out.start = el.selectionStart;
    out.end = el.selectionEnd;
  }
  return out;
}
function focusGraphRestore(memory) {
  if (!memory) return;
  const el = [...$("#graph-inspector").querySelectorAll("input,select")].find(
    (x) => x.dataset[memory.key] === memory.value,
  );
  if (!el) return;
  el.focus({ preventScroll: true });
  if (memory.start !== undefined && el.setSelectionRange) el.setSelectionRange(memory.start, memory.end);
}
function validGraphNumber(raw, nullable = false) {
  if (raw.trim() === "" && nullable) return null;
  if (raw.trim() === "" || !Number.isFinite(Number(raw)) || Number(raw) < 0) return undefined;
  return Number(raw);
}
function changeGraphNodeField(target) {
  if (graphSelection?.type !== "node") return;
  const item = data[graphSelection.key]?.find((n) => n.id === graphSelection.id),
    field = target.dataset.graphNodeField;
  if (!item) return;
  let value = target.value;
  if (field === "name") {
    value = value.trim();
    if (!value || value.length > 40) {
      graphSetStatus("名稱不可空白、最多 40 字。", "error");
      target.value = item.name;
      return;
    }
    if (data[graphSelection.key].some((n) => n !== item && n.name === value)) {
      graphSetStatus("節點名稱不可與同類節點重複。", "error");
      target.value = item.name;
      return;
    }
  } else if (field === "priority") {
    if (!priorityLabels[value]) return;
  } else {
    value = validGraphNumber(value, field === "capacity");
    if (value === undefined) {
      graphSetStatus("數量或成本必須是非負數。", "error");
      target.value = item[field] ?? "";
      return;
    }
  }
  if (item[field] === value) return;
  makeGraphChange(() => {
    item[field] = value;
  });
  // 名稱／優先順序變更後，更新右側標題並保留選取狀態；求解完成會重畫整個網路圖。
  renderInspector();
  markGraphSelection();
}
function changeGraphEdgeCost(target) {
  if (graphSelection?.type !== "edge") return;
  const { stage, i, j } = graphSelection,
    number = validGraphNumber(target.value);
  if (number === undefined) {
    graphSetStatus("運輸成本必須是大於或等於零的數字。", "error");
    target.value = data.costs[stage][i][j] ?? 0;
    return;
  }
  if (data.costs[stage][i][j] === number) return;
  makeGraphChange(() => {
    data.costs[stage][i][j] = number;
  });
}
function toggleGraphEdge(target) {
  if (graphSelection?.type !== "edge") return;
  const { stage, i, j } = graphSelection,
    prior = data.costs[stage][i][j];
  if (target.checked === (prior !== null)) return;
  makeGraphChange(() => {
    const key = graphRouteKey(stage, i, j);
    if (!target.checked) graphDisabledCostCache[key] = prior;
    data.costs[stage][i][j] = target.checked ? (graphDisabledCostCache[key] ?? 0) : null;
  });
  renderInspector();
}
function saveGraphRoute() {
  if (graphSelection?.type !== "builder") return;
  const stage = graphStages().includes(graphDraft.stage) ? graphDraft.stage : graphStages()[0],
    [rows, cols] = graphSides(stage);
  const i = Number(graphDraft.i),
    j = Number(graphDraft.j);
  const cost = validGraphNumber(String(graphDraft.cost));
  if (
    !Number.isInteger(i) ||
    !Number.isInteger(j) ||
    i < 0 ||
    j < 0 ||
    i >= rows.length ||
    j >= cols.length ||
    cost === undefined
  ) {
    graphSetStatus("請選擇有效的起點、終點與非負運輸成本。", "error");
    return;
  }
  makeGraphChange(() => {
    data.costs[stage][i][j] = cost;
  });
  graphSelection = { type: "edge", stage, i, j };
  renderInspector();
}
function resultNetwork(result) {
  const groups =
    data.mode === "transport" ? [data.supplies, data.demands] : [data.supplies, data.hubs, data.demands];
  const kinds = data.mode === "transport" ? ["supplies", "demands"] : ["supplies", "hubs", "demands"];
  const small = matchMedia("(max-width: 800px)").matches;
  const xs = small
    ? groups.length === 2
      ? [90, 570]
      : [90, 330, 570]
    : groups.length === 2
      ? [175, 905]
      : [145, 540, 935];
  const limit = small ? 10 : 65;
  const maxNum = Math.max(...groups.map((g) => g.length));
  const mixed = data.mode === "mixed";
  const directCount = result.matrices.direct?.flat().filter((v) => v > 1e-8).length || 0;
  const lanes = Math.min(12, Math.max(1, directCount));
  const top = mixed ? 45 + (lanes - 1) * 31 : 0;
  const height = Math.max(340, maxNum * 101 + 107) + top,
    width = small ? 660 : 1080;
  const ns = "http://www.w3.org/2000/svg",
    svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", "network-graph");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", "可編輯的運輸網路圖：點選節點或路線修改，拖曳節點調整顯示位置");
  const make = (tag, attrs = {}, text) => {
    let e = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, String(v)));
    if (text !== undefined) e.textContent = String(text);
    return e;
  };
  const defs = make("defs"),
    marker = make("marker", {
      id: "flowArrow",
      markerWidth: 9,
      markerHeight: 9,
      refX: 8,
      refY: 3,
      orient: "auto",
      markerUnits: "userSpaceOnUse",
    });
  marker.appendChild(make("path", { d: "M0,0 L8,3 L0,6 Z", fill: "#c05b31" }));
  defs.appendChild(marker);
  if (mixed) {
    const directMarker = marker.cloneNode(true);
    directMarker.id = "directArrow";
    directMarker.firstChild.setAttribute("fill", "#207460");
    defs.appendChild(directMarker);
  }
  svg.appendChild(defs);
  const cache = graphPositions[data.mode],
    points = {};
  groups.forEach((group, gi) =>
    group.forEach((item, i) => {
      const base = { x: xs[gi], y: top + ((height - top) * (i + 1)) / (group.length + 1) };
      const old = cache[item.id];
      points[item.id] = old
        ? {
            x: Math.min(xs[gi] + limit, Math.max(xs[gi] - limit, old.x)),
            y: Math.min(height - 46, Math.max(70 + top, old.y)),
          }
        : base;
    }),
  );
  const edgeInfo = graphStages().map((key) => ({
    key,
    from: key === "hub_demand" ? 1 : 0,
    to: key === "source_hub" ? 1 : groups.length - 1,
  }));
  let maxValue = 0,
    active = 0;
  edgeInfo.forEach(({ key }) =>
    result.matrices[key]?.forEach((row) =>
      row.forEach((v) => {
        maxValue = Math.max(maxValue, v);
        if (v > 1e-8) active++;
      }),
    ),
  );
  // Direct shipments bypass the hub column, even while nodes are dragged.
  let directIndex = 0;
  function curve(a, b, lane) {
    const sx = a.x + 78,
      ex = b.x - 78,
      d = Math.max(8, (ex - sx) * 0.42);
    if (lane) {
      const left = sx + (ex - sx) * 0.33, right = ex - (ex - sx) * 0.33;
      return `M${sx},${a.y - 12} C${sx + 60},${a.y - 12} ${sx + 12},${lane} ${left},${lane} H${right} C${ex - 12},${lane} ${ex - 60},${b.y - 12} ${ex},${b.y - 12}`;
    }
    return `M${sx},${a.y} C${sx + d},${a.y} ${ex - d},${b.y} ${ex},${b.y}`;
  }
  const linkParts = [];
  for (const { key, from, to } of edgeInfo) {
    data.costs[key].forEach((row, i) =>
      row.forEach((cost, j) => {
        if (cost === null) return;
        const s = groups[from][i],
          t = groups[to][j];
        if (!s || !t) return;
        const amount = result.matrices[key]?.[i]?.[j] || 0,
          isActive = amount > 1e-8,
          fromP = points[s.id],
          toP = points[t.id];
        const g = make("g", {
          class: `graph-link ${isActive ? "active" : "inactive"}`,
          "data-graph-edge": `${key}:${i}:${j}`,
        });
        const bypass = mixed && key === "direct";
        const index = bypass && isActive ? directIndex++ : 0;
        const lane = bypass ? 54 + 31 * (isActive ? index % lanes : (i + j) % lanes) : 0;
        const shape = curve(fromP, toP, lane);
        const path = make("path", {
          d: shape,
          class: "network-edge-visible",
          fill: "none",
          stroke: isActive ? (bypass ? "#207460" : "#c05b31") : "#d8cdc0",
          "stroke-width": isActive ? 2.5 + Math.sqrt(amount / (maxValue || 1)) * 5 : 1.7,
          "stroke-linecap": "round",
          "marker-end": isActive ? (bypass ? "url(#directArrow)" : "url(#flowArrow)") : "none",
        });
        const hit = make("path", {
          d: shape,
          class: "network-edge-hit",
          fill: "none",
          stroke: "transparent",
          "stroke-width": 20,
          tabindex: 0,
          role: "button",
          "aria-label": `${s.name} 到 ${t.name}：成本 ${nfmt(cost)}，目前運送 ${nfmt(amount)}。按下可編輯`,
        });
        g.appendChild(path);
        g.appendChild(hit);
        g.appendChild(
          make("title", {}, `${s.name} → ${t.name}；運送 ${nfmt(amount)}；單位成本 ${nfmt(cost)}`),
        );
        const open = () => selectGraphEdge(key, i, j);
        hit.addEventListener("click", open);
        hit.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        });
        if (isActive) svg.appendChild(g);
        else svg.prepend(g);
        linkParts.push({ g, fromId: s.id, toId: t.id, lane });
        if (isActive && active <= 12) {
          const labelG = make("g", { class: "network-quantity-label" }),
            tx = (fromP.x + toP.x) / 2,
            ty = (fromP.y + toP.y) / 2;
          labelG.appendChild(
            make("rect", {
              x: -Math.max(26, nfmt(+amount.toFixed(2)).length * 5),
              y: -13,
              width: Math.max(52, nfmt(+amount.toFixed(2)).length * 10),
              height: 24,
              rx: 11,
              fill: "#fffaf3",
              stroke: bypass ? "#79b5a3" : "#e4b395",
            }),
          );
          labelG.appendChild(
            make(
              "text",
              { x: 0, y: 3, "text-anchor": "middle", fill: bypass ? "#186552" : "#943b1a", "font-size": 15, "font-weight": 800 },
              nfmt(+amount.toFixed(2)),
            ),
          );
          labelG.setAttribute("transform", `translate(${tx},${ty})`);
          labelG.addEventListener("click", open);
          svg.appendChild(labelG);
          linkParts[linkParts.length - 1].labelG = labelG;
        }
      }),
    );
  }
  linkParts.forEach((part) => {
    if (part.labelG) svg.appendChild(part.labelG);
  });
  function updateLinks() {
    const placed = [];
    for (const part of linkParts) {
      const a = points[part.fromId],
        b = points[part.toId];
      const d = curve(a, b, part.lane);
      part.g.querySelectorAll("path").forEach((el) => el.setAttribute("d", d));
      if (!part.labelG) continue;
      if (part.lane) {
        part.labelG.setAttribute("transform", `translate(${(a.x + b.x) / 2},${part.lane})`);
        continue;
      }
      const sx = a.x + 78,
        ex = b.x - 78,
        delta = Math.max(8, (ex - sx) * 0.42);
      const width = Number(part.labelG.firstChild.getAttribute("width"));
      // Anchor each label on its own Bézier curve, moving away from nearby labels.
      for (const t of [0.5, 0.28, 0.72, 0.16, 0.84, 0.37, 0.63]) {
        const u = 1 - t;
        const x = u ** 3 * sx + 3 * u * u * t * (sx + delta) + 3 * u * t * t * (ex - delta) + t ** 3 * ex;
        const y = (u ** 3 + 3 * u * u * t) * a.y + (3 * u * t * t + t ** 3) * b.y;
        if (placed.some((p) => Math.abs(x - p.x) < (p.width + width) / 2 + 3 && Math.abs(y - p.y) < 28))
          continue;
        part.labelG.setAttribute("transform", `translate(${x},${y})`);
        placed.push({ x, y, width });
        break;
      }
    }
  }
  updateLinks();
  const toSVG = (e) => {
    let p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };
  groups.forEach((group, gi) => {
    svg.appendChild(
      make(
        "text",
        { x: xs[gi], y: 27, "text-anchor": "middle", "font-size": 14, fill: "#75665c", "font-weight": 800 },
        graphNodeTypes[kinds[gi]],
      ),
    );
    group.forEach((item) => {
      const p = points[item.id],
        g = make("g", {
          class: "graph-node",
          "data-graph-node": item.id,
          tabindex: 0,
          role: "button",
          "aria-label": `編輯${graphNodeTypes[kinds[gi]]}${item.name}`,
          transform: `translate(${p.x},${p.y})`,
        });
      g.appendChild(
        make("rect", {
          x: -78,
          y: -32,
          width: 156,
          height: 64,
          rx: 12,
          fill: gi === 0 ? "#e2f1eb" : gi === groups.length - 1 ? "#fff0de" : "#f1e9fd",
          stroke: gi === 0 ? "#71a592" : gi === groups.length - 1 ? "#e0a36b" : "#af96cc",
          "stroke-width": 2,
        }),
      );
      const truncated =
        item.name.length > 13 || (/[一-龥]/.test(item.name) && item.name.length > 8)
          ? item.name.slice(0, 7) + "…"
          : item.name;
      g.appendChild(
        make(
          "text",
          { x: 0, y: -6, "text-anchor": "middle", "font-size": 16, fill: "#382d25", "font-weight": 800 },
          truncated,
        ),
      );
      const sub =
        kinds[gi] === "supplies"
          ? `供應 ${nfmt(item.supply)}`
          : kinds[gi] === "demands"
            ? `需求 ${nfmt(item.demand)}`
            : `容量 ${item.capacity === null ? "不限" : nfmt(item.capacity)}`;
      g.appendChild(
        make("text", { x: 0, y: 15, "text-anchor": "middle", "font-size": 14, fill: "#60554d" }, sub),
      );
      g.appendChild(make("title", {}, `點選編輯 ${item.name}；拖曳調整位置`));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectGraphNode(kinds[gi], item.id);
        }
      });
      let drag = null;
      g.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        const at = toSVG(e);
        drag = {
          id: e.pointerId,
          x: at.x,
          y: at.y,
          originalX: points[item.id].x,
          originalY: points[item.id].y,
          moved: false,
        };
        g.setPointerCapture(e.pointerId);
      });
      g.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const at = toSVG(e),
          dx = at.x - drag.x,
          dy = at.y - drag.y;
        if (Math.hypot(dx, dy) > 5) drag.moved = true;
        if (!drag.moved) return;
        points[item.id] = {
          x: Math.max(xs[gi] - limit, Math.min(xs[gi] + limit, drag.originalX + dx)),
          y: Math.max(70 + top, Math.min(height - 46, drag.originalY + dy)),
        };
        cache[item.id] = { ...points[item.id] };
        g.setAttribute("transform", `translate(${points[item.id].x},${points[item.id].y})`);
        updateLinks();
      });
      g.addEventListener("pointerup", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const wasMoved = drag.moved;
        drag = null;
        if (g.hasPointerCapture(e.pointerId)) g.releasePointerCapture(e.pointerId);
        if (!wasMoved) selectGraphNode(kinds[gi], item.id);
      });
      g.addEventListener("pointercancel", () => {
        drag = null;
      });
      svg.appendChild(g);
    });
  });
  return svg;
}

/* ===== v3: full re-solving scenario sensitivity and editable recommendations ===== */
let analysisCache = null;
let analysisCacheVersion = -1;
let analysisPending = false;
let scenarioPreview = null;
let scenarioPreviewVersion = -1;
let analysisPercent = 10;
const analysisQualityLabels = {
  coverage_better: "需求服務改善",
  cost_better: "成本降低",
  coverage_worse: "服務水準下降",
  cost_worse: "成本增加",
  same: "指標不變",
};
function sensitivityInvalidated() {
  analysisCache = null;
  analysisCacheVersion = -1;
  scenarioPreview = null;
  scenarioPreviewVersion = -1;
  if ($("#analysis-output"))
    $("#analysis-output").innerHTML =
      '<p class="analysis-explain">資料已修改，分析結果已失效。請等候重新求解後，再執行敏感度分析。</p>';
  if ($("#scenario-output")) $("#scenario-output").innerHTML = "";
}
function adjustmentTargets() {
  const targets = [];
  for (const s of data.supplies)
    targets.push({ label: `供應量｜${s.name}`, kind: "supply", id: s.id, original: s.supply });
  for (const d of data.demands)
    targets.push({ label: `需求量｜${d.name}`, kind: "demand", id: d.id, original: d.demand });
  if (data.mode !== "transport")
    for (const t of data.hubs) {
      targets.push({ label: `轉運容量｜${t.name}`, kind: "capacity", id: t.id, original: t.capacity });
    }
  for (const stage of graphStages()) {
    const [src, dst] = graphSides(stage);
    data.costs[stage].forEach((line, i) =>
      line.forEach((cost, j) =>
        targets.push({
          label: `路線運費｜${src[i].name} → ${dst[j].name}${cost === null ? "（目前停用）" : ""}`,
          kind: "route_cost",
          stage,
          source_id: src[i].id,
          target_id: dst[j].id,
          original: cost,
        }),
      ),
    );
  }
  return targets;
}
function analysisMetricChange(delta) {
  return `${delta > 0 ? "+" : ""}${nfmt(delta)}`;
}
function analysisScenarioSummary(item) {
  if (!item.ok) return `<span class="analysis-invalid">不可行：${h(item.error)}</span>`;
  return `<span class="${item.quality === "coverage_better" || item.quality === "cost_better" ? "analysis-positive" : ""}">成本 ${nfmt(item.after.cost)}（${analysisMetricChange(item.cost_change)}）<br>缺口 ${nfmt(item.after.shortage)}（${analysisMetricChange(item.shortage_change)}）${data.strategy === "goal" ? "<br>加權未達量 " + nfmt(item.after.deviation) : ""}</span>`;
}
function sensitivityReportMarkup(a) {
  const diffLabel = (x) => (x > 0 ? "增加" : x < 0 ? "降低" : "沒有變化");
  return `<div class="analysis-explain">已將每個條件獨立調整約 ±${nfmt(a.percent)}%，並完整重新求解。供應量或成本從 0 起算時，正向測試使用 +1 單位。</div>
   <div class="analysis-mini-kpis"><span>基準總運費 <b>${nfmt(a.baseline.cost)}</b></span><span>基準總缺口 <b>${nfmt(a.baseline.shortage)}</b></span><span>分析參數 <b>${a.rows.length} 項</b></span></div>
   <h4 class="analysis-subheading">系統找到的調整方向</h4>
   ${
     a.suggestions.length
       ? `<div class="advice-list">${a.suggestions.map((s, i) => `<div class="advice-row"><div class="advice-rank">${i + 1}</div><div class="advice-body"><div class="advice-name">${h(s.label)}</div><div class="advice-tags"><span class="analysis-tag">${s.category === "negotiation" ? "議價假設" : "供需／容量調整"}</span><span class="analysis-tag">${analysisQualityLabels[s.quality] || ""}</span></div><p>${data.strategy === "goal" ? "加權未達量 " + nfmt(s.after.deviation) + "，" : ""}新缺口 <b>${nfmt(s.after.shortage)}</b>（變動 ${analysisMetricChange(s.shortage_change)}）；新運費 <b>${nfmt(s.after.cost)}</b>（變動 ${analysisMetricChange(s.cost_change)}）。</p><p class="analysis-caveat">${h(s.note)}</p></div><button type="button" class="button button-ghost button-small" data-suggestion-apply="${i}">套用情境</button></div>`).join("")}</div>`
       : '<p class="analysis-explain">測試幅度內沒有找到能改善目前服務目標或運費的單一條件調整；原模型本身已是最優解。你仍可透過下方情境試算探索其他條件。</p>'
   }
   <details class="analysis-details"><summary>查看逐項敏感度測試表（${a.rows.length} 個條件）</summary><div class="table-wrap"><table class="data-table analysis-table"><thead><tr><th>測試項目</th><th>原始值</th><th>增加情境</th><th>減少情境</th></tr></thead><tbody>${a.rows.map((row) => `<tr><th>${h(row.label)}</th><td>${nfmt(row.original)}</td><td>${analysisScenarioSummary(row.plus)}</td><td>${analysisScenarioSummary(row.minus)}</td></tr>`).join("")}</tbody></table></div></details>
   <p class="analysis-caveat">${h(a.note)} 各情境一次只調整一個輸入，並未計算追加貨源、擴建設備或談判取得折扣的實際費用。</p>`;
}
function scenarioPreviewMarkup(p) {
  const c = p.scenario;
  if (!c.ok) return `<p class="analysis-invalid">${h(c.label)}：${h(c.error)}</p>`;
  const old = p.baseline,
    now = c.after;
  const levels = Object.keys(priorityLabels)
    .map(
      (k) =>
        `${priorityLabels[k]}優先缺口 ${nfmt(old.priority_shortage[k])} → ${nfmt(now.priority_shortage[k])}`,
    )
    .join(" · ");
  return `<div class="scenario-preview"><p><strong>${h(c.label)}</strong></p><div class="analysis-mini-kpis"><span>運費 <b>${nfmt(old.cost)} → ${nfmt(now.cost)}</b></span><span>缺口 <b>${nfmt(old.shortage)} → ${nfmt(now.shortage)}</b></span></div><p class="analysis-caveat">${levels}</p><p>${h(analysisQualityLabels[c.quality])}。這是重新求解的假設結果，尚未修改原始題目。</p><button type="button" class="button button-primary button-small" data-scenario-apply>確認套用到網路圖</button></div>`;
}
function sensitivityPanelMarkup() {
  const targets = adjustmentTargets();
  return `<div class="panel analysis-panel" id="sensitivity-panel"><div class="matrix-title"><div><h3>敏感度分析與改善建議 <span class="hidden"></span></h3><p class="graph-subtitle">逐項變更供需、容量及運費，完整重新求解，找出有幫助的調整方向。</p></div></div>
  <div class="analysis-toolbar"><label>分析變動幅度 <select id="analysis-percent">${[5, 10, 20, 30].map((v) => `<option value="${v}" ${analysisPercent === v ? "selected" : ""}>±${v}%</option>`).join("")}</select></label><button type="button" class="button button-primary button-small" data-analysis-run>產生敏感度分析與建議</button></div>
  <div id="analysis-output">${analysisCache && analysisCacheVersion === graphSolveVersion ? sensitivityReportMarkup(analysisCache) : '<p class="analysis-explain">按下「產生敏感度分析與建議」，比較目前最佳解與不同條件變更後的新最佳解。</p>'}</div>
  <div class="scenario-builder"><h4>自己模擬一項調整</h4><p class="analysis-explain">試填新的供應量、需求量、轉運容量或單位運費；先預覽效果，再決定是否修改題目。停用的路線可填新運價重新啟用。</p><div class="scenario-controls"><label>想要調整的條件<select id="scenario-target">${targets.map((x, i) => `<option value="${i}">${h(x.label)}</option>`).join("")}</select></label><label>新數值<input type="number" id="scenario-new-value" min="0" step="any" value="${h(targets[0]?.original ?? 0)}"/></label><button type="button" class="button button-ghost button-small" data-scenario-preview>試算新方案</button></div><div id="scenario-output"></div></div></div>`;
}
async function runSensitivity() {
  if (!lastResult || analysisPending || graphHasPendingChanges) return;
  const beforeVersion = graphSolveVersion;
  const btn = $("[data-analysis-run]"),
    output = $("#analysis-output");
  analysisPercent = Number($("#analysis-percent")?.value || 10);
  if (btn) {
    btn.disabled = true;
    btn.textContent = "分析計算中…";
  }
  if (output) output.innerHTML = '<p class="analysis-explain">正在逐一重新求解各項情境…</p>';
  analysisPending = true;
  try {
    const resp = await api("/api/analyze", { problem: deepcopy(data), percent: analysisPercent });
    if (beforeVersion !== graphSolveVersion) return;
    analysisCache = resp.analysis;
    analysisCacheVersion = beforeVersion;
    if ($("#analysis-output")) $("#analysis-output").innerHTML = sensitivityReportMarkup(resp.analysis);
  } catch (e) {
    if (beforeVersion === graphSolveVersion && $("#analysis-output"))
      $("#analysis-output").innerHTML = `<p class="analysis-invalid">${h(e.message)}</p>`;
  } finally {
    analysisPending = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = "產生敏感度分析與建議";
    }
  }
}
async function runScenarioPreview(change) {
  if (!lastResult || graphHasPendingChanges) return;
  const beforeVersion = graphSolveVersion;
  const out = $("#scenario-output");
  if (out) out.innerHTML = '<p class="analysis-explain">正在重新求解新情境…</p>';
  try {
    const r = await api("/api/scenario", { problem: deepcopy(data), change });
    if (beforeVersion !== graphSolveVersion) return;
    scenarioPreview = r.preview;
    scenarioPreviewVersion = beforeVersion;
    if ($("#scenario-output")) $("#scenario-output").innerHTML = scenarioPreviewMarkup(r.preview);
  } catch (e) {
    if (beforeVersion === graphSolveVersion && out)
      out.innerHTML = `<p class="analysis-invalid">${h(e.message)}</p>`;
  }
}
function applyScenarioChange(change) {
  if (!change || graphHasPendingChanges) return;
  makeGraphChange(() => {
    if (change.kind === "route_cost") {
      const [src, dst] = graphSides(change.stage);
      const i = src.findIndex((x) => x.id === change.source_id),
        j = dst.findIndex((x) => x.id === change.target_id);
      if (i !== -1 && j !== -1) data.costs[change.stage][i][j] = Number(change.value);
    } else {
      const mapping = {
        supply: ["supplies", "supply"],
        demand: ["demands", "demand"],
        capacity: ["hubs", "capacity"],
      };
      const [key, field] = mapping[change.kind] || [];
      const obj = data[key]?.find((x) => x.id === change.id);
      if (obj) obj[field] = Number(change.value);
    }
  });
}

function networkMarkup() {
  return ` <div class="network">
 <div class="netbar"><h2>配送路線</h2>
 <div class="tools"><select id="graph-add" aria-label="新增節點或路線"><option value="">＋ 新增</option><option value="supplies">供應點</option>${data.mode !== "transport" ? '<option value="hubs">轉運點</option>' : ""}<option value="demands">需求點</option><option value="route">路線</option></select>
 <button data-graph-undo ${graphHistory.length ? "" : "disabled"}>↶ 復原</button><button id="layout">重排</button></div></div>
 <div class="graph-workspace"><div id="graph-container"></div><aside id="graph-inspector" hidden></aside></div>
 <div class="legend"><span>點選節點或路線編輯，拖曳節點調整位置</span><span><span class="mixed-key"><i class="direct-key"></i> 直送　<i></i> 轉運　</span><span class="single-key"><i></i> 運送量　</span><i class="muted"></i> 未使用</span></div></div>
`;
}
function renderResult(r) {
  const result = $("#result-container");
  const focusState = focusGraphRemember();
  const opened = new Set($$("#result-container details[open]").map((d) => d.id));
  result.classList.remove("stale");
  let deliveryDetail = `供應量 ${nfmt(r.total_supply)}`;
  if (data.mode === "mixed") {
    // Count each shipment once, at its final destination.
    const delivered = (stage) => nfmt(r.matrices[stage].flat().reduce((sum, qty) => sum + qty, 0));
    deliveryDetail = `直送 ${delivered("direct")} · 轉運 ${delivered("hub_demand")}`;
  }
  const kpis = [
    ["總運輸成本", nfmt(r.objective), planNames[data.strategy]],
    ["實際配送量", nfmt(r.total_delivered), deliveryDetail],
    ["未滿足需求", nfmt(r.total_shortage), `總需求 ${nfmt(r.total_demand)}`],
    ["需求滿足率", `${nfmt(+r.fulfillment_rate.toFixed(2))}%`, "所有需求點合計"],
  ];
  const matrices =
    graphStages().map((stage) => resultMatrix(stage, ...graphSides(stage), r.matrices)).join("");
  result.innerHTML = `<div class="results-kpis">${kpis.map(([l, v, s], i) => `<div class="kpi ${i === 0 ? "primary" : ""}"><span>${l}</span><strong>${v}</strong><small>${s}</small></div>`).join("")}</div>
 ${networkMarkup()}
 <div class="equation">總運費 Z = Σ（運送量 × 單位運費） = <b>${nfmt(r.objective)}</b>${r.budget_over == null ? "" : `　預算 ${nfmt(data.budget)} · 超支 ${nfmt(r.budget_over)}`}</div>
 <details id="compare"><summary>比較配送方案　<span class="summary-note">${planHeadline(r)}</span></summary>${planComparison(r)}</details>
 <details id="balance"><summary>流量驗算與矩陣向量乘積</summary>${balanceMarkup(r)}</details>
 <details id="model"><summary>詳細步驟與限制式</summary>
 ${modelMarkup(r.model)}
  <div class="result-columns"><div class="panel"><h3>各優先等級配送情況</h3><div class="table-wrap"><table class="data-table" style="min-width:320px"><thead><tr><th>等級</th><th>需求</th><th>已送達</th><th>缺口</th></tr></thead><tbody>${r.priorities.map((g) => `<tr><td><span class="badge ${g.priority}">${priorityLabels[g.priority]}</span></td><td>${nfmt(g.demand)}</td><td>${nfmt(g.delivered)}</td><td>${nfmt(g.shortage)}</td></tr>`).join("")}</tbody></table></div></div>
 <div class="panel"><h3>求解說明</h3><div class="result-note">${h(r.model.steps.join(" → "))}${data.strategy === "goal" ? "<br>最佳加權未達量 G = " + nfmt(r.weighted_deviation) : ""}<br/>所有數量為連續型（非負）變數；結果可能出現小數。</div><ul class="bullet-lines">${r.stages.map((s) => `<li>${s.group === "all" ? "全體需求" : priorityLabels[s.group] + "優先群組"}最小缺口：<strong>${nfmt(s.min_shortage)}</strong></li>`).join("")}</ul></div></div>
 <div class="equation">Z = ${r.cost_breakdown.map((b) => nfmt(b.quantity) + " × " + nfmt(b.unit_cost)).join(" + ") || 0} = ${nfmt(r.objective)}</div></details>
 <details id="shipments"><summary>運送表格與成本明細</summary>${matrices}
  <div class="result-columns"><div class="panel"><h3>需求點滿足情況</h3><div class="table-wrap"><table class="data-table" style="min-width:420px"><thead><tr><th>需求點</th><th>優先</th><th>已送達 / 需求</th><th>滿足率</th></tr></thead><tbody>${r.demands.map((d) => `<tr><th>${h(d.name)}</th><td><span class="badge ${d.priority}">${priorityLabels[d.priority]}</span></td><td>${nfmt(d.delivered)} / ${nfmt(d.demand)}</td><td><div class="progress"><span style="width:${Math.min(100, Math.max(0, d.rate))}%"></span></div><small>${nfmt(d.rate)}%</small></td></tr>`).join("")}</tbody></table></div></div>
 <div class="panel"><h3>運輸成本明細</h3><div class="cost-list">${r.cost_breakdown.length ? r.cost_breakdown.map((b) => `<div class="cost-line"><div><b>${h(b.from)} → ${h(b.to)}</b><small>${nfmt(b.quantity)} × ${nfmt(b.unit_cost)}</small></div><strong>${nfmt(b.cost)}</strong></div>`).join("") : '<div class="result-note">沒有實際運送路線。</div>'}</div><div style="display:flex;justify-content:space-between;padding-top:13px;font-size:13px"><b>總成本</b><strong style="color:var(--teal);font-size:20px">${nfmt(r.objective)}</strong></div></div></div>
 ${r.hubs.length ? `<div class="panel"><h3>轉運站流量守恆檢查</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>轉運站</th><th>流入量</th><th>流出量</th><th>檢查</th></tr></thead><tbody>${r.hubs.map((g) => `<tr><th>${h(g.name)}</th><td>${nfmt(g.inflow)}</td><td>${nfmt(g.outflow)}</td><td style="color:#087e73;font-weight:800">${Math.abs(g.inflow - g.outflow) < 1e-6 ? "✓ 通過" : "請檢查"}</td></tr>`).join("")}</tbody></table></div></div>` : ""}</details>
 <details id="analysis"><summary>敏感度分析與調整建議</summary>${sensitivityPanelMarkup()}</details>`;
  $$("#result-container details").forEach((d) => (d.open = opened.has(d.id)));
  $("#graph-container").appendChild(resultNetwork(r));
  bindMix(r);
  renderInspector();
  markGraphSelection();
  focusGraphRestore(focusState);
}
function changeStateInput(target) {
  const key = target.dataset.node;
  if (key) {
    const found = data[key].find((x) => x.id === target.dataset.id);
    if (!found) return;
    recordGraphUndo();
    const field = target.dataset.field;
    const value = target.value;
    found[field] =
      field === "name" || field === "priority"
        ? value
        : field === "capacity" && value === ""
          ? null
          : value === ""
            ? ""
            : Number(value);
    graphSelection = null;
    graphMutated("node");
    renderInspector();
    return;
  }
  const stage = target.dataset.cost;
  if (stage) {
    const row = data.costs[stage][Number(target.dataset.i)];
    const j = Number(target.dataset.j);
    const value = validGraphNumber(target.value);
    if (value === undefined) {
      target.value = row[j] ?? "";
      return;
    }
    recordGraphUndo();
    row[j] = value;
    graphSelection = null;
    graphMutated("cost");
    renderInspector();
  }
}
document.addEventListener("change", (e) => {
  if (e.target.id === "analysis-percent") {
    analysisPercent = Number(e.target.value);
    return;
  }
  if (e.target.id === "scenario-target") {
    const target = adjustmentTargets()[Number(e.target.value)];
    const input = $("#scenario-new-value");
    if (input) input.value = target?.original ?? 0;
    if ($("#scenario-output")) $("#scenario-output").innerHTML = "";
    scenarioPreview = null;
    return;
  }
  const el = e.target;
  if (el.dataset.graphNodeField !== undefined) {
    changeGraphNodeField(el);
    return;
  }
  if (el.dataset.graphEdgeCost !== undefined) {
    changeGraphEdgeCost(el);
    return;
  }
  if (el.dataset.graphEdgeEnabled !== undefined) {
    toggleGraphEdge(el);
    return;
  }
  if (el.dataset.graphBuilder !== undefined) {
    const field = el.dataset.graphBuilder;
    graphDraft[field] = field === "stage" ? el.value : field === "cost" ? el.value : Number(el.value);
    if (field === "stage") {
      graphDraft.i = 0;
      graphDraft.j = 0;
      graphDraft.cost =
        data.costs[graphDraft.stage]?.[0]?.[0] ??
        graphDisabledCostCache[graphRouteKey(graphDraft.stage, 0, 0)] ??
        "";
      renderInspector();
    } else if (field === "i" || field === "j") {
      const i = Number(graphDraft.i),
        j = Number(graphDraft.j);
      graphDraft.cost =
        data.costs[graphDraft.stage]?.[i]?.[j] ??
        graphDisabledCostCache[graphRouteKey(graphDraft.stage, i, j)] ??
        "";
      renderInspector();
    }
  }
});
document.addEventListener("change", (e) => {
  if (e.target.matches("[data-node], [data-cost]")) {
    changeStateInput(e.target);
  }
  if (e.target.id === "graph-add") {
    const key = e.target.value;
    e.target.value = "";
    if (key === "route") startRoute();
    else if (key) addNode(key);
  }
  if (e.target.dataset.toggleCost) {
    const target = e.target,
      stage = target.dataset.toggleCost,
      i = Number(target.dataset.i),
      j = Number(target.dataset.j);
    const key = graphRouteKey(stage, i, j);
    if (!target.checked && graphDisabledCostCache[key] == null) {
      // Keep the route disabled until the user supplies a price, including an explicit zero.
      const box = target.closest(".cost-box");
      const input = box.querySelector("[data-cost]");
      box.classList.remove("off");
      input.disabled = false;
      input.placeholder = "填運費";
      input.focus();
      input.addEventListener("blur", () => {
        if (data.costs[stage][i][j] === null) {
          input.disabled = true;
          target.checked = true;
          box.classList.add("off");
        }
      }, { once: true });
      return;
    }
    recordGraphUndo();
    if (target.checked) graphDisabledCostCache[key] = data.costs[stage][i][j];
    data.costs[stage][i][j] = target.checked ? null : graphDisabledCostCache[key];
    graphSelection = null;
    graphMutated();
    renderInspector();
    renderMatrices();
  }
});
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.analysisRun !== undefined) {
    runSensitivity();
    return;
  }
  if (btn.dataset.scenarioPreview !== undefined) {
    const target = adjustmentTargets()[Number($("#scenario-target")?.value)];
    const input = $("#scenario-new-value");
    if (
      !target ||
      !input ||
      input.value.trim() === "" ||
      !Number.isFinite(Number(input.value)) ||
      Number(input.value) < 0
    ) {
      if ($("#scenario-output"))
        $("#scenario-output").innerHTML = '<p class="analysis-invalid">請輸入大於或等於 0 的數值。</p>';
      return;
    }
    const { label, original, ...fields } = target;
    runScenarioPreview({ ...fields, value: Number(input.value) });
    return;
  }
  if (btn.dataset.scenarioApply !== undefined) {
    if (scenarioPreview?.scenario?.ok && scenarioPreviewVersion === graphSolveVersion)
      applyScenarioChange(scenarioPreview.scenario.change);
    return;
  }
  if (btn.dataset.suggestionApply !== undefined) {
    if (analysisCacheVersion === graphSolveVersion) {
      const s = analysisCache?.suggestions?.[Number(btn.dataset.suggestionApply)];
      if (s) applyScenarioChange(s.change);
    }
    return;
  }

  if (btn.dataset.graphEditOther !== undefined) {
    startRoute();
    return;
  }
  if (btn.dataset.graphUndo !== undefined) {
    graphUndo();
    return;
  }

  if (btn.dataset.graphDeleteNode !== undefined) {
    if (graphSelection?.type === "node") removeNode(graphSelection.key, graphSelection.id);
    return;
  }
  if (btn.dataset.graphSaveRoute !== undefined) {
    saveGraphRoute();
    return;
  }
  if (btn.id === "close-inspector") {
    graphSelection = null;
    renderInspector();
    markGraphSelection();
  }
  if (btn.id === "layout") {
    graphPositions[data.mode] = {};
    $("#graph-container").replaceChildren(
      resultNetwork(graphHasPendingChanges ? { matrices: {} } : lastResult),
    );
    markGraphSelection();
  }
  for (const [key, field] of Object.entries({
    mode: "mode",
    policy: "supply_policy",
  })) {
    if (btn.dataset[key] && data[field] !== btn.dataset[key]) {
      graphSelection = null;
      makeGraphChange(() => (data[field] = btn.dataset[key]));
      renderInspector();
    }
  }
  if (btn.dataset.add) addNode(btn.dataset.add);
  if (btn.dataset.remove) removeNode(btn.dataset.remove, btn.dataset.id);
});
$("#dismiss-notice").addEventListener("click", clearNotice);
$("#example").onchange = (e) => loadExample(e.target.value);
$("#budget").onchange = (e) =>
  makeGraphChange(() => (data.budget = e.target.value === "" ? null : Number(e.target.value)));
for (const [btn, id] of [
  ["settings", "setup"],
  ["costs", "prices"],
  ["route-prices", "prices"],
]) {
  $("#" + btn).onclick = () => {
    const el = $("#" + id);
    el.open = true;
    el.scrollIntoView({ block: "start" });
  };
}
function startRoute() {
  const first = graphStages()[0];
  graphDraft = {
    stage: first,
    i: 0,
    j: 0,
    cost: data.costs[first][0][0] ?? graphDisabledCostCache[graphRouteKey(first, 0, 0)] ?? "",
  };
  graphSelection = { type: "builder" };
  renderInspector();
  markGraphSelection();
}

matchMedia("(max-width: 800px)").addEventListener("change", () => {
  if (!$("#graph-container")) return;
  graphPositions[data.mode] = {};
  $("#graph-container").replaceChildren(
    resultNetwork(graphHasPendingChanges ? { matrices: {} } : lastResult),
  );
  markGraphSelection();
});
