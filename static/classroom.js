"use strict";
const range = (n) => Array.from({ length: n }, (_, i) => i);
const option = (v, t, current) => `<option value="${v}" ${v === current ? "selected" : ""}>${h(t)}</option>`;
const countSelect = (id, label, value, max, min = 1) =>
  `<label>${label} <select id="${id}">${range(max - min + 1)
    .map((i) => option(i + min, i + min, value))
    .join("")}</select></label>`;
const detailed = (body) => `<details class="worked"><summary>詳細步驟</summary>${body}</details>`;
const matrixView = (rows) =>
  rows.length
    ? `<div class="math"><table>${rows.map((r) => `<tr>${r.map((v) => `<td>${h(v)}</td>`).join("")}</tr>`).join("")}</table></div>`
    : "";
const outputs = {};
const handlers = { transport: solveGraphNow };
function queue(id, force = false) {
  const state = (outputs[id] ??= { version: 0 });
  clearTimeout(state.timer);
  const version = ++state.version;
  const out = $("#" + id + "-out");
  if (!out) return;
  state.open = out.querySelector(".worked")?.open ?? state.open;
  out.innerHTML = auto() || force ? "<p>計算中…</p>" : "<p>已修改，請按「重新計算」。</p>";
  if (!auto() && !force) return;
  state.timer = setTimeout(
    async () => {
      try {
        const html = await handlers[id]();
        if (state.version !== version) return;
        out.innerHTML = html;
        if (state.open && out.querySelector(".worked")) out.querySelector(".worked").open = true;
      } catch (e) {
        if (state.version === version)
          out.innerHTML = `<div class="notice" role="alert">${h(e.message)}</div>`;
      }
    },
    force ? 0 : 230,
  );
}
function compute() {
  if (page === "transport") solveGraphNow();
  else if (page === "vector") drawVectors(true);
  else queue(page, true);
}
$("#compute").onclick = compute;
$("#auto").onchange = () => {
  if (auto()) compute();
  else {
    clearTimeout(graphSolveTimer);
    if (graphHasPendingChanges) graphSetStatus("尚未計算", "pending");
    for (const key of Object.keys(outputs)) {
      const state = outputs[key];
      clearTimeout(state.timer);
      if ($("#" + key + "-out")?.textContent === "計算中…") queue(key);
    }
  }
};
for (const btn of $$("[data-page]"))
  btn.onclick = () => {
    page = btn.dataset.page;
    for (const el of $$("main>section")) el.hidden = el.id !== page;
    for (const b of $$("[data-page]")) b.removeAttribute("aria-current");
    btn.setAttribute("aria-current", "page");
    $("#title").textContent = btn.textContent;
    if (page === "goals" && !$("#goals").children.length) renderGoals();
    if (page === "matrix" && !$("#matrix").children.length) renderMatrix();
    if (page === "vector" && !$("#vector").children.length) renderVectors();
    if (auto() && page === "transport" && graphHasPendingChanges) solveGraphNow();
    if (auto() && page !== "transport") compute();
    window.scrollTo(0, 0);
  };

// For positive overtime ceiling t, max(0, d1+ − t) = max(0, hours − 40 − t).
const pottery = {
  names: ["碗", "杯子"],
  integer: false,
  rows: [
    ["工時", [1, 2], ">=", 40, 1],
    ["利潤", [40, 50], ">=", 1600, 2],
    ["陶土", [4, 3], "<=", 120, 3],
    ["含加班工時", [1, 2], "<=", 50, 4],
    ["碗銷量", [1, 0], ">=", 30, 5, 4],
    ["杯銷量", [0, 1], ">=", 20, 5, 5],
    ["碗上限", [1, 0], "<=", 30, 0],
    ["杯上限", [0, 1], "<=", 20, 0],
  ],
};
const bay = {
  names: ["體育館", "運動場", "網球場", "泳池"],
  integer: true,
  rows: [
    ["經費上限", [80, 24, 15, 40], "<=", 600, 0],
    ["用足經費", [80, 24, 15, 40], ">=", 600, 1],
    ["每週人次", [1500, 3000, 500, 1000], ">=", 20000, 2],
    ["土地", [4, 8, 3, 5], "<=", 50, 3],
    ...[7, 10, 8, 12].map((v, i) => [
      "設施 " + (i + 1),
      range(4).map((j) => +(i === j)),
      "=",
      v,
      4,
      [1500, 3000, 500, 1000][i],
    ]),
  ],
};
let goal = deepcopy(pottery),
  exampleGoal = "pottery";
const field = (value, key, label, type = "number") =>
  `<input aria-label="${h(label)}" data-g="${key}" type="${type}" ${type === "number" ? 'step="any"' : 'maxlength="20"'} value="${h(value)}">`;
function renderGoals() {
  const root = $("#goals");
  root.innerHTML = `<div class="bar"><select id="goalcase" aria-label="目標規劃範例">${option("pottery", "W10 · 陶器公司", exampleGoal)}${option("bay", "Bay City · 公共設施", exampleGoal)}${option("custom", "自訂題目", exampleGoal)}</select>
 ${countSelect("variables", "變數", goal.names.length, 10)}
 <label><input type="checkbox" id="integer" ${goal.integer ? "checked" : ""}> 非負整數</label><button id="add-goal">＋ 新增條件</button></div>
 <div class="paper"><h2>目標與硬限制</h2>
 <p>P1 優先，同級按權重加總。≥ 只罰不足，≤ 只罰超額，＝ 兩者都罰。所有變數皆非負。</p>
 <div class="table-wrap"><table class="goaltable"><thead><tr><th>項目</th>${goal.names.map((v, j) => `<th>${field(v, "name:" + j, "變數 " + (j + 1), "text")}</th>`).join("")}<th>方向</th><th>目標值</th><th>優先序</th><th>權重</th><th></th></tr></thead>
 <tbody>${goal.rows
   .map(
     (
       [name, a, rel, b, p, w = 1],
       i,
     ) => `<tr><td>${field(name, i + ":0", "條件名稱", "text")}</td>${a.map((v, j) => `<td>${field(v, i + ":1:" + j, name + " " + goal.names[j])}</td>`).join("")}
 <td><select aria-label="方向" data-g="${i}:2">${[">=", "<=", "="].map((v, j) => option(v, ["≥", "≤", "="][j], rel)).join("")}</select></td>
 <td>${field(b, i + ":3", name + "目標")}</td><td><select data-g="${i}:4" aria-label="優先序">${range(13)
   .map((k) => option(k, k ? "P" + k : "硬限制", p))
   .join("")}</select></td>
 <td>${p ? field(w, i + ":5", name + "權重") : "—"}</td><td><button aria-label="刪除條件" data-del="${i}" ${goal.rows.length === 1 ? "disabled" : ""}>×</button></td></tr>`,
   )
   .join("")}</tbody></table></div>
 ${exampleGoal === "pottery" ? "<p>W10 第 39 頁的加班目標換算為總工時上限 40 + 10。銷量目標只有不足變數，因此另列兩項硬上限。</p>" : ""}</div>
 <div id="goals-out" aria-live="polite"></div>`;
  $("#goalcase").onchange = (e) => {
    exampleGoal = e.target.value;
    goal = deepcopy(
      exampleGoal === "bay"
        ? bay
        : exampleGoal === "pottery"
          ? pottery
          : { names: ["x1", "x2"], integer: false, rows: [["目標", [1, 1], ">=", 10, 1]] },
    );
    renderGoals();
  };
  $("#variables").onchange = (e) => {
    const n = +e.target.value;
    goal.names = range(n).map((i) => goal.names[i] ?? "x" + (i + 1));
    goal.rows.forEach((r) => (r[1] = range(n).map((i) => r[1][i] ?? 0)));
    renderGoals();
  };
  $("#integer").onchange = (e) => {
    goal.integer = e.target.checked;
    queue("goals");
  };
  $("#add-goal").disabled = goal.rows.length >= 24;
  $("#add-goal").onclick = () => {
    goal.rows.push(["新條件", goal.names.map(() => 0), "<=", 0, 1]);
    renderGoals();
  };
  for (const btn of $$("[data-del]"))
    btn.onclick = () => {
      goal.rows.splice(+btn.dataset.del, 1);
      renderGoals();
    };
  for (const el of $$("[data-g]"))
    el.oninput = () => {
      const [i, k, j] = el.dataset.g.split(":");
      if (exampleGoal !== "custom") {
        exampleGoal = "custom";
        $("#goalcase").value = "custom";
        root.querySelector(".paper>p:last-child")?.remove();
      }
      const value =
        el.type === "number" || (k === "4" && i !== "name") ? (el.value === "" ? null : +el.value) : el.value;
      if (i === "name") goal.names[k] = value;
      else if (k === "1") goal.rows[i][1][j] = value;
      else goal.rows[i][k] = value;
      if (k === "4" && i !== "name") renderGoals();
      else queue("goals");
    };
  queue("goals");
}
handlers.goals = async () => {
  const rows = goal.rows.map(([name, a, rel, b, p, weight = 1]) => ({ name, a, rel, b, p, weight }));
  const { result: r } = await api("/api/goals", { rows, n: goal.names.length, integer: goal.integer });
  const variables = (x) => x.map((v, j) => h(goal.names[j]) + " = " + nfmt(v)).join("　");
  const objective = (p) =>
    rows
      .map(({ p: level, weight, rel }, i) =>
        level !== p
          ? ""
          : weight +
            " × " +
            (rel === "=" ? `(d${i + 1}⁻ + d${i + 1}⁺)` : `d${i + 1}${rel === ">=" ? "⁻" : "⁺"}`),
      )
      .filter(Boolean)
      .join(" + ");
  return `<div class="paper"><h2>最佳方案</h2><div class="equation">${variables(r.x)}</div>
 <p>最小化各級加權偏差　${r.stages.map((s) => "P" + s.p + " = " + nfmt(s.value)).join(" → ")}</p>
 <div class="table-wrap"><table><thead><tr><th>項目</th><th>實際值</th><th>目標</th><th>不足 d⁻</th><th>超額 d⁺</th><th>加權偏差</th></tr></thead>
 <tbody>${r.values
   .map(({ actual, under, over }, i) => {
     const { name, rel, b, p, weight } = rows[i];
     const penalty = weight * ((rel !== "<=" ? under : 0) + (rel !== ">=" ? over : 0));
     return `<tr><th>${h(name)}</th><td>${nfmt(actual)}</td><td>${h(rel)} ${nfmt(b)}</td><td>${nfmt(under)}</td><td>${nfmt(over)}</td><td class="${p && penalty ? "warn" : ""}">${p ? nfmt(penalty) : "符合"}</td></tr>`;
   })
   .join("")}</tbody></table></div>
 <p>目標式　Σ aᵢⱼ xⱼ + dᵢ⁻ − dᵢ⁺ = bᵢ</p></div>
 ${detailed(
   rows
     .map(
       ({ a, p, rel, b }, i) =>
         `<p>${i + 1}. ${a.map((v, j) => v + " x" + (j + 1)).join(" + ")} ${p ? `+ d${i + 1}⁻ − d${i + 1}⁺ =` : h(rel)} ${b}</p>`,
     )
     .join("") +
     r.stages
       .map(
         (s) =>
           `<div class="step"><b>P${s.p}　min ${objective(s.p)} = ${nfmt(s.value)}</b><p>${variables(s.x)}</p>後續只固定本級最佳加權偏差，變數仍可調整。</div>`,
       )
       .join(""),
 )}`;
};

const ops = {
  rref: ["高斯消去與秩", "A → RREF(A)"],
  solve: ["解聯立方程式", "[ A | b ] → [ R | c ]，求 Ax = b"],
  span: ["張成空間與線性獨立", "b ∈ Span(a₁, …, aₙ) ⇔ Ax = b 有解"],
  inv: ["反矩陣", "[ A | I ] → [ I | A⁻¹ ]"],
  inverseB: ["計算 A⁻¹B", "[ A | B ] → [ I | A⁻¹B ]"],
  det: ["行列式", "det(A) = (−1)ˢ × 主元乘積，s 為交換列次數"],
  add: ["矩陣加法", "C = A + B"],
  sub: ["矩陣減法", "C = A − B"],
  mul: ["矩陣乘法", "C = AB，cᵢⱼ = Σ aᵢₖ bₖⱼ"],
  transpose: ["轉置", "(Aᵀ)ᵢⱼ = Aⱼᵢ"],
  power: ["矩陣冪次", "Aᵏ"],
  diag: ["對角化驗算與冪次", "A = PDP⁻¹，Aᵏ = PDᵏP⁻¹"],
};
let op = "rref",
  rowsA = 3,
  colsA = 3,
  colsB = 2,
  kPower = 3;
let mats = {
  A: [
    [1, 2, 3],
    [2, 5, 6],
    [3, 4, 8],
  ],
  B: [
    [4, 0],
    [7, 1],
    [2, 0],
  ],
  P: [
    [1, 1],
    [1, -1],
  ],
  D: [
    [3, 0],
    [0, 1],
  ],
};
function renderMatrix() {
  const square = ["inv", "inverseB", "power", "diag", "det"].includes(op);
  if (square) colsA = rowsA;
  const extra = ["solve", "span"].includes(op)
    ? 1
    : ["add", "sub"].includes(op)
      ? colsA
      : ["mul", "inverseB"].includes(op)
        ? colsB
        : 0;
  function grid(key, m, n) {
    const a = (mats[key] = range(m).map((i) => range(n).map((j) => mats[key][i]?.[j] ?? (i === j ? 1 : 0))));
    return `<div><h3>${key === "B" && ["solve", "span"].includes(op) ? "b" : key}</h3><div class="math"><table>${a.map((r, i) => `<tr>${r.map((v, j) => `<td><input data-m="${key}:${i}:${j}" aria-label="${key} 第${i + 1}列第${j + 1}欄" maxlength="14" value="${h(v)}"></td>`).join("")}</tr>`).join("")}</table></div></div>`;
  }
  $("#matrix").innerHTML = `<div class="bar"><select id="operation" aria-label="矩陣運算">${Object.entries(
    ops,
  )
    .map(([v, [label]]) => option(v, label, op))
    .join("")}</select>
 ${countSelect("am", square ? "階數" : "A 列", rowsA, 8)}${square ? "" : countSelect("an", "A 欄", colsA, 8)}
 ${["mul", "inverseB"].includes(op) ? countSelect("bn", "B 欄", colsB, 8) : ""}
 ${["power", "diag"].includes(op) ? countSelect("power", "次方 k", kPower, 12, -12) : ""}
 <button id="mreset">載入例題</button></div>
 <div class="paper"><div class="grids">${grid("A", rowsA, colsA)}${extra ? grid("B", op === "mul" ? colsA : rowsA, extra) : ""}${op === "diag" ? grid("P", rowsA, rowsA) + grid("D", rowsA, rowsA) : ""}</div>
 <p>可直接填入分數，例如 1/3。${op === "diag" ? "請輸入已知的 P 與 D，系統會驗證 AP = PD。" : ""}</p></div>
 <div id="matrix-out" aria-live="polite"></div>`;
  $("#operation").onchange = (e) => {
    op = e.target.value;
    if (op === "diag" && mats.A.length === 3 && JSON.stringify(mats.A) === "[[1,2,3],[2,5,6],[3,4,8]]")
      $("#mreset").click();
    else renderMatrix();
  };
  $("#mreset").onclick = () => {
    rowsA = colsA = ["diag", "power", "solve", "mul", "add", "sub", "inverseB"].includes(op) ? 2 : 3;
    mats.A =
      op === "diag" || op === "power"
        ? [
            [2, 1],
            [1, 2],
          ]
        : rowsA === 2
          ? [
              [1, 2],
              [3, 5],
            ]
          : [
              [1, 2, 3],
              [2, 5, 6],
              [3, 4, 8],
            ];
    mats.B = [
      [4, 0],
      [7, 1],
      [2, 0],
    ];
    mats.P = [
      [1, 1],
      [1, -1],
    ];
    mats.D = [
      [3, 0],
      [0, 1],
    ];
    colsB = 2;
    kPower = 3;
    renderMatrix();
  };
  for (const [id, fn] of Object.entries({
    am: (v) => (rowsA = v),
    an: (v) => (colsA = v),
    bn: (v) => (colsB = v),
    power: (v) => (kPower = v),
  })) {
    const el = $("#" + id);
    if (el)
      el.onchange = () => {
        fn(+el.value);
        renderMatrix();
      };
  }
  for (const input of $$("[data-m]"))
    input.oninput = () => {
      const [key, i, j] = input.dataset.m.split(":");
      mats[key][i][j] = input.value;
      queue("matrix");
    };
  queue("matrix");
}
handlers.matrix = async () => {
  const { result: r } = await api("/api/algebra", { op, ...mats, k: kPower });
  return `<div class="paper"><h2>計算結果</h2><div class="equation">${h(ops[op][1])}</div>${matrixView(r.answer)}${r.notes.map((v) => `<p>${h(v)}</p>`).join("")}</div>${detailed(r.steps.map(({ title, matrix }, i) => `<div class="step"><b>${i + 1}. ${h(title)}</b>${matrixView(matrix)}</div>`).join(""))}`;
};
