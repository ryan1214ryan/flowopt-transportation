"use strict";
const colors = ["#13796a", "#6955ae", "#2867ab", "#9a6912", "#bf4821"];
const vectors = [
  [2, 1, 1],
  [-1, 2, 1],
  [1, 0, 2],
  [0, -2, 1],
];
const weights = [2, 1, 1, 1];
let dimension = 2,
  count = 2,
  angle = -0.42,
  tilt = 0.62,
  scale = 1,
  drag = null;
const coord = (v) => "(" + v.map(nfmt).join(", ") + ")";
function renderVectors() {
  $("#vector").innerHTML =
    `<div class="bar"><button data-dim="2" class="${dimension === 2 ? "selected" : ""}">2D</button><button data-dim="3" class="${dimension === 3 ? "selected" : ""}">3D</button>
 ${countSelect("nv", "向量數", count, 4, 1)}<button id="vreset">重設視角</button>
 <label>縮放 <input type="range" id="vzoom" min=".2" max="2" step=".05" value="${scale}"></label></div>
 <div class="vgrid paper"><div><div id="plot"></div><p>拖曳圓點改變向量。${dimension === 3 ? "拖曳空白處旋轉視角，拖曳圓點保留 z，從數值欄調整高度。" : ""}</p></div>
 <div class="vector-fields">${range(count)
   .map(
     (i) => `<div class="step"><b style="color:${colors[i]}">a${i + 1}</b>　${range(dimension)
       .map(
         (j) =>
           `<label>${"xyz"[j]} <input aria-label="a${i + 1} ${"xyz"[j]}" data-v="${i}:${j}" type="number" step="any" value="${vectors[i][j]}"></label>`,
       )
       .join(" ")}
 <div class="tools"><label>係數 <input aria-label="係數 ${i + 1}" type="number" data-w="${i}" value="${weights[i]}" step="any"></label><input aria-label="滑動調整係數 ${i + 1}" data-slide="${i}" type="range" min="-5" max="5" step=".1" value="${weights[i]}"></div></div>`,
   )
   .join("")}
 <p>向量是 A 的各欄，係數組成 x。橘色箭頭是 Ax。</p></div></div><div id="vout" aria-live="polite"></div>`;
  for (const btn of $$("[data-dim]"))
    btn.onclick = () => {
      dimension = +btn.dataset.dim;
      renderVectors();
    };
  $("#nv").onchange = (e) => {
    count = +e.target.value;
    renderVectors();
  };
  $("#vreset").onclick = () => {
    angle = -0.42;
    tilt = 0.62;
    scale = 1;
    $("#vzoom").value = 1;
    drawVectors(auto() || !!$("#vout .equation"));
  };
  $("#vzoom").oninput = (e) => {
    scale = +e.target.value;
    drawVectors(auto() || !!$("#vout .equation"));
  };
  for (const input of $$("[data-v],[data-w],[data-slide]"))
    input.oninput = () => {
      const val = input.value === "" ? NaN : Number(input.value);
      if (input.dataset.v) {
        const [i, j] = input.dataset.v.split(":");
        vectors[i][j] = val;
      } else {
        const i = input.dataset.w ?? input.dataset.slide;
        weights[i] = val;
        if (input.dataset.w) $('[data-slide="' + i + '"]').value = val;
        else $('[data-w="' + i + '"]').value = val;
      }
      drawVectors(auto());
    };
  const plot = $("#plot");
  const point = (e) => {
    const r = plot.querySelector("svg").getBoundingClientRect();
    return [((e.clientX - r.left) * 660) / r.width - 330, ((e.clientY - r.top) * 460) / r.height - 230];
  };
  plot.onpointerdown = (e) => {
    if (!plot.querySelector("svg") || e.button !== 0) return;
    const idx = e.target.dataset.tip;
    if (idx === undefined && dimension === 2) return;
    drag = { idx, start: point(e), angle, tilt };
    plot.setPointerCapture(e.pointerId);
  };
  plot.onpointermove = (e) => {
    if (!drag) return;
    const [x, y] = point(e);
    if (drag.idx === undefined) {
      angle = drag.angle + (x - drag.start[0]) / 130;
      tilt = Math.max(0.22, Math.min(1.4, drag.tilt + (y - drag.start[1]) / 160));
      drawVectors(auto() || !!$("#vout .equation"));
      return;
    }
    const v = vectors[drag.idx],
      s = 36 * scale;
    const u = x / s,
      w = dimension === 2 ? -y / s : (-y / s - v[2] * Math.cos(tilt)) / Math.sin(tilt);
    const a = dimension === 2 ? 0 : angle;
    [u * Math.cos(a) + w * Math.sin(a), -u * Math.sin(a) + w * Math.cos(a)].forEach((val, j) => {
      v[j] = Math.round(val * 10) / 10;
      $('[data-v="' + drag.idx + ":" + j + '"]').value = v[j];
    });
    drawVectors(auto());
  };
  plot.onlostpointercapture = () => (drag = null);
  drawVectors(auto());
}
function drawVectors(solve) {
  const all = vectors.slice(0, count).map((v) => v.slice(0, dimension));
  const out = $("#vout"),
    plot = $("#plot");
  if ([...all.flat(), ...weights.slice(0, count)].some((v) => !Number.isFinite(v) || Math.abs(v) > 1e6)) {
    plot.innerHTML = "";
    out.innerHTML = '<p class="notice">請填妥所有向量與係數，絕對值上限為一百萬。</p>';
    return;
  }
  const parts = all.map((v, i) => v.map((x) => x * weights[i]));
  const sum = range(dimension).map((j) => parts.reduce((s, v) => s + v[j], 0));
  const a = dimension === 2 ? 0 : angle,
    t = dimension === 2 ? Math.PI / 2 : tilt;
  const project = ([x, y, z = 0]) => [
    330 + 36 * scale * (x * Math.cos(a) - y * Math.sin(a)),
    230 - 36 * scale * ((x * Math.sin(a) + y * Math.cos(a)) * Math.sin(t) + z * Math.cos(t)),
  ];
  const line = (u, v, stroke, width = 1, attrs = "") => {
    const [x, y] = project(u),
      [X, Y] = project(v);
    return `<line x1="${x}" y1="${y}" x2="${X}" y2="${Y}" stroke="${stroke}" stroke-width="${width}" ${attrs}/>`;
  };
  let svg = `<svg viewBox="0 0 660 460" role="img" aria-label="向量與線性組合"><defs>${colors.map((c, i) => `<marker id="arrow${i}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5 0 10Z" fill="${c}"/></marker>`).join("")}</defs>`;
  const size = Math.ceil(12 / scale);
  for (let i = -size; i <= size; i++) {
    svg +=
      line([i, -size], [i, size], i ? "#eae3db" : "#867b70", i ? 1 : 1.8) +
      line([-size, i], [size, i], i ? "#eae3db" : "#867b70", i ? 1 : 1.8);
    if (i && dimension === 2 && i % Math.ceil(0.6 / scale) === 0)
      svg += `<g fill="#796c61" font-size="12"><text x="${project([i, 0])[0]}" y="248">${i}</text><text x="310" y="${project([0, i])[1]}">${i}</text></g>`;
  }
  if (dimension === 3) svg += line([0, 0, -60], [0, 0, 60], "#867b70", 2);
  for (let i = 0; i < dimension; i++) {
    const [x, y] = project(range(dimension).map((j) => (i === j ? 5.5 / scale : 0)));
    svg += `<text x="${x + 6}" y="${y - 6}" fill="#514437" font-size="17">${"xyz"[i]}</text>`;
  }
  if (solve) {
    let from = range(dimension).map(() => 0);
    parts.forEach((v, i) => {
      const to = v.map((x, j) => x + from[j]);
      svg += line(from, to, colors[i], 2, 'stroke-dasharray="6 5"');
      from = to;
    });
    const [x, y] = project(sum);
    svg +=
      line([0, 0], sum, colors[4], 4, 'marker-end="url(#arrow4)"') +
      `<text x="${x + 10}" y="${y + 20}" font-size="18" fill="${colors[4]}">Ax</text>`;
  }
  all.forEach((v, i) => {
    const [x, y] = project(v);
    svg +=
      line([0, 0], v, colors[i], 3, `marker-end="url(#arrow${i})"`) +
      `<circle data-tip="${i}" cx="${x}" cy="${y}" r="8" fill="white" stroke="${colors[i]}" stroke-width="3"/><text x="${x + 11}" y="${y - 10}" fill="${colors[i]}" font-size="18">a${i + 1}</text>`;
  });
  plot.innerHTML = svg + "</svg>";
  const expanded = out.querySelector("details")?.open;
  const off = [...all, sum].some((v) => {
    const [x, y] = project(v);
    return x < 10 || x > 650 || y < 10 || y > 450;
  });
  out.innerHTML = solve
    ? `<div class="equation">Ax = ${all.map((v, i) => nfmt(weights[i]) + " × " + coord(v)).join(" + ")} = <b>${coord(sum)}</b>${off ? "　部分向量超出畫面，請縮小視角或調整數值。" : ""}</div>` +
      detailed(
        `<div class="grids">${matrixView(range(dimension).map((j) => all.map((v) => v[j])))} × ${matrixView(weights.slice(0, count).map((x) => [x]))} = ${matrixView(sum.map((x) => [nfmt(x)]))}</div>` +
          sum
            .map(
              (x, j) =>
                `<p>第 ${j + 1} 列　${all.map((v, i) => "(" + v[j] + ") × (" + weights[i] + ")").join(" + ")} = ${nfmt(x)}</p>`,
            )
            .join(""),
      )
    : "<p>已修改，請按「重新計算」。</p>";
  if (expanded && solve) out.querySelector("details").open = true;
}
