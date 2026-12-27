"use strict";
const planNames = { cost: "總缺口優先", priority: "分級需求", goal: "各站達標" };
const keys = Object.keys(planNames);
const signed = (v) => (v > 1e-7 ? "+" : "") + nfmt(v);
const lowest = (p) => Math.min(...p.demands.map((d) => d.rate));
const percent = (x) => nfmt(+x.toFixed(2)) + "%";
const col = (arr) => "(" + arr.map(nfmt).join(", ") + ")ᵀ";
const met = (p) => p.demands.filter((d) => d.deviation <= 1e-7).length;
function table(headers, rows) {
  return `<div class="table-wrap"><table><thead><tr>${headers.map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((t) => `<td>${t}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function planHeadline(r) {
  const { goal, cost } = r.plans;
  if (goal.weighted_deviation + 1e-7 < cost.weighted_deviation)
    return `改採各站達標，與總缺口優先相比運費 ${signed(goal.objective - cost.objective)}，達標 ${met(goal)}/${goal.demands.length} 站`;
  if (
    keys.every((k) =>
      r.plans[k].demands.every((d, j) => Math.abs(d.delivered - cost.demands[j].delivered) < 1e-7),
    )
  )
    return "三種策略的各站收貨量相同";
  return "查看各站收貨量與運費差異";
}
function planComparison(r) {
  const rows = keys.map((k) => {
    const p = r.plans[k];
    return [
      `<b>${planNames[k]}</b>`,
      k === r.strategy ? '<b class="active-plan">目前方案</b>' : `<button data-use="${k}">套用</button>`,
      nfmt(p.objective),
      signed(p.objective - r.objective),
      nfmt(p.total_shortage),
      percent(lowest(p)),
      met(p) + "/" + p.demands.length,
      nfmt(p.weighted_deviation),
    ];
  });
  const sites = r.demands.map((d, j) => [
    h(d.name),
    priorityLabels[d.priority],
    nfmt(d.demand),
    nfmt(d.target),
    ...keys.map((k) => {
      const v = r.plans[k].demands[j];
      return `<strong class="${v.deviation > 1e-7 ? "warn" : "active-plan"}">${nfmt(v.delivered)}</strong> <small>${percent(v.rate)}</small>`;
    }),
  ]);
  const delta = r.plans.goal.demands
    .map((d, j) => [d.name, d.delivered - r.plans.cost.demands[j].delivered])
    .filter(([, v]) => Math.abs(v) > 1e-7);
  return `<p>供需、容量、路線與預算保持相同。「總缺口優先」先盡量多送，「分級需求」先滿足高優先站，「各站達標」先縮小各站距離目標的加權差距。最後都在各自條件下求最低運費。</p>
 <div class="tools"><label>各站目標滿足率 <input id="compare-target" type="number" min="0" max="100" step="any" value="${r.target_rate}"> %</label><button id="set-target">更新目標</button></div>
 <p>目標量 = 需求量 × ${percent(r.target_rate)}。加權未達量 G = Σ 權重 × max(目標量 − 收貨量, 0)，高、中、低權重為 3、2、1。G 越小越接近設定目標。</p>
 ${table(["策略", "選用", "總運費", "與目前差額", "總缺口", "最低滿足率", "達標站數", "G"], rows)}
 <h3>每站實際收貨量與滿足率</h3>
 ${table(["需求點", "優先", "需求量", "目標量", ...Object.values(planNames)], sites)}
 <div class="equation">${delta.length ? "從「總缺口優先」改成「各站達標」時，" + delta.map(([name, v]) => h(name) + " " + signed(v)).join("、") + "，運費差額 " + signed(r.plans.goal.objective - r.plans.cost.objective) + "。" : "這個目標下，總缺口優先與各站達標的收貨量相同。可調整目標，或載入缺口範例比較。"}</div>
 <details id="blend"><summary>試算折衷配送量（線性組合）</summary>
 <p>兩種方案來自同一組限制，運量可分割，依比例混合仍符合供需與轉運容量。折衷方案只供試算，不保證最優，也不會覆蓋上方的最佳解。</p>
 <div class="tools"><b>方案 A　${planNames[r.strategy]}</b><label>方案 B <select id="plan-b">${keys
   .filter((k) => k !== r.strategy)
   .reverse()
   .map((k) => `<option value="${k}">${planNames[k]}</option>`)
   .join("")}</select></label>
 <label>方案 B 占比 <input id="mix" type="range" min="0" max="100" value="50" step="1"></label></div>
 <div id="mix-output" aria-live="polite"></div></details>`;
}
function routeRows(plan) {
  const links = [];
  for (const stage of graphStages()) {
    const [sources, destinations] = graphSides(stage);
    data.costs[stage].forEach((row, i) =>
      row.forEach((cost, j) => {
        if (cost === null) return;
        const from = sources[i],
          to = destinations[j];
        links.push({
          from: from.id,
          to: to.id,
          label: h(from.name) + " → " + h(to.name),
          cost,
          qty: plan.matrices[stage][i][j],
        });
      }),
    );
  }
  return links;
}
function bindMix(r) {
  const slider = $("#mix"),
    select = $("#plan-b");
  const a = routeRows(r);
  function refresh() {
    const b = r.plans[select.value],
      bRoutes = routeRows(b);
    const t = Number(slider.value) / 100;
    const mix = (u, v) => (1 - t) * u + t * v;
    const flows = a.map((e, i) => mix(e.qty, bRoutes[i].qty));
    const cost = flows.reduce((s, v, i) => s + v * a[i].cost, 0);
    let g = 0;
    const sites = r.demands.map((d, i) => {
      const qty = mix(d.delivered, b.demands[i].delivered);
      g += d.weight * Math.max(0, d.target - qty);
      return [
        h(d.name),
        nfmt(d.delivered),
        nfmt(b.demands[i].delivered),
        nfmt(qty),
        nfmt(Math.max(0, d.demand - qty)),
        percent(d.demand ? (100 * qty) / d.demand : 100),
      ];
    });
    const routes = a
      .map((e, i) => [e.label, nfmt(e.qty), nfmt(bRoutes[i].qty), nfmt(flows[i]), nfmt(flows[i] * e.cost)])
      .filter((_, i) => a[i].qty || bRoutes[i].qty);
    $("#mix-output").innerHTML =
      `<div class="equation">x = ${100 - slider.value}% xᴬ + ${slider.value}% xᴮ　｜　運費 ${nfmt(cost)}　｜　總缺口 ${nfmt(mix(r.total_shortage, b.total_shortage))}　｜　G = ${nfmt(g)}</div>
  ${table(["需求點", "A", "B", "折衷收貨量", "缺口", "滿足率"], sites)}
  <h4>折衷方案的運送明細</h4>${routes.length ? table(["路線", "A", "B", "折衷運量", "運費"], routes) : "沒有運送量。"}`;
  }
  slider.oninput = select.onchange = refresh;
  refresh();
}
function balanceMarkup(r) {
  // Incidence matrix: +1 at the destination, -1 at the origin.
  const links = routeRows(r);
  const nodes = [...r.supplies, ...r.hubs, ...r.demands];
  const x = links.map((e) => e.qty);
  const A = nodes.map((n) => links.map((e) => Number(e.to === n.id) - Number(e.from === n.id)));
  const b = A.map((row) => row.reduce((v, c, j) => v + c * x[j], 0));
  const cost = links.reduce((v, e) => v + e.qty * e.cost, 0);
  const rows = nodes.map((n, i) => {
    const incoming = links.reduce((sum, e) => sum + (e.to === n.id ? e.qty : 0), 0);
    const outgoing = incoming - b[i];
    let rule, ok;
    const tol = 1e-5;
    if ("supply" in n) {
      rule = "出貨 " + (data.supply_policy === "all" ? "=" : "≤") + " " + nfmt(n.supply);
      ok = data.supply_policy === "all" ? Math.abs(outgoing - n.supply) < tol : outgoing <= n.supply + tol;
    } else if ("demand" in n) {
      rule = "收貨 + 缺口 " + nfmt(n.shortage) + " = " + nfmt(n.demand);
      ok = Math.abs(incoming + n.shortage - n.demand) < tol;
    } else {
      rule = "流入 = 流出" + (n.capacity == null ? "" : " ≤ " + nfmt(n.capacity));
      ok = Math.abs(b[i]) < tol && (n.capacity == null || incoming <= n.capacity + tol);
    }
    return [h(n.name), nfmt(incoming), nfmt(outgoing), nfmt(b[i]), rule, ok ? "符合" : "請檢查"];
  });
  return `<p>一欄代表一條可用路線，起點記 −1，終點記 +1。用節點與路線的關聯矩陣 A 乘上運量向量 x，就得到各站的淨流入量 b。轉運站的淨流入量應為 0。</p>
 <div class="equation">Ax = b = ${col(b)}　｜　cᵀx = ${nfmt(cost)}</div>
 ${table(["節點", "流入", "流出", "淨流入", "限制", "驗算"], rows)}
 ${
   links.length
     ? `<details id="incidence"><summary>查看 A 的 ${nodes.length} 列 × ${links.length} 欄與向量 x、c</summary>
 <p>運量與單位運費依欄位對齊，停用路線不列入。任一節點的淨流量是該列係數與運量的內積。</p>
 ${table(
   ["節點", ...links.map((e) => e.label)],
   [
     ...A.map((row, i) => [h(nodes[i].name), ...row]),
     ["運量 x", ...x.map(nfmt)],
     ["單位運費 c", ...links.map((e) => nfmt(e.cost))],
   ],
 )}
 <p>以 ${h(nodes[0].name)} 為例，${
   A[0]
     .map((v, i) => (v ? "(" + v + ") × " + nfmt(x[i]) : ""))
     .filter(Boolean)
     .join(" + ") || 0
 } = ${nfmt(b[0])}。</p>
 </details>`
     : "<p>沒有可用路線，所有節點的流量為 0。</p>"
 }`;
}

function jumpTo(id) {
  for (const button of $$("nav [data-jump]")) {
    if (button.dataset.jump === id) button.setAttribute("aria-current", "location");
    else button.removeAttribute("aria-current");
  }
  if (id === "transport") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  const el = $("#" + id);
  if (!el || graphHasPendingChanges) {
    graphSetStatus("請先完成計算，再查看分析。", "pending");
    window.scrollTo(0, 0);
    return;
  }
  el.open = true;
  el.scrollIntoView({ block: "start", behavior: "smooth" });
}
function setTarget(input) {
  if (!data) return;
  if (!input.value.trim() || !input.checkValidity()) {
    input.setCustomValidity("請輸入 0 到 100 的數字。");
    input.reportValidity();
    input.setCustomValidity("");
    input.value = data.target_rate ?? 85;
    return;
  }
  if (Number(input.value) !== (data.target_rate ?? 85))
    makeGraphChange(() => (data.target_rate = Number(input.value)));
}
function setStrategy(strategy, apply = false) {
  if (!data || strategy === data.strategy) return;
  graphSelection = null;
  makeGraphChange(() => (data.strategy = strategy));
  renderInspector();
  if (apply) {
    for (const b of $$("nav [data-jump]")) b.removeAttribute("aria-current");
    $('nav [data-jump="transport"]').setAttribute("aria-current", "location");
    if (!auto()) solveGraphNow();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}
for (const btn of $$("[data-jump]")) btn.onclick = () => jumpTo(btn.dataset.jump);
$("#strategy").onchange = (e) => setStrategy(e.target.value);
$("#target").onchange = (e) => setTarget(e.target);
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.use) setStrategy(btn.dataset.use, true);
  if (btn.id === "set-target") {
    const input = $("#compare-target");
    setTarget(input);
    if (!auto() && input.checkValidity() && input.value !== "") solveGraphNow();
  }
});
$("#compute").onclick = solveGraphNow;
$("#auto").onchange = () => {
  if (auto()) solveGraphNow();
  else {
    clearTimeout(graphSolveTimer);
    if (graphHasPendingChanges) graphSetStatus("已修改，請重新計算", "pending");
  }
};
bootstrap();
