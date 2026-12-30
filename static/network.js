// Layouts live on a conversation, outside the problem sent to Gemini and the LP.
const diagram = (() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const coords = (p) => `${p.x},${p.y}`;
  const translate = (p) => `translate(${coords(p)})`;
  function make(tag, attrs = {}, text) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // Follow the rendered path itself, including when a drag changes its geometry.
  function addFlowDots(link, color, index) {
    link.path.id = `flow-route-${index}`;
    const phase = (index * 0.73) % 2.5;
    for (const delay of [phase, phase + 2.5]) {
      const dot = make("circle", {
        class: "flow-dot",
        r: 4.3,
        fill: "#fffdf6",
        stroke: color,
        "stroke-width": 2.2,
        "pointer-events": "none",
        "aria-hidden": "true",
      });
      const motion = make("animateMotion", {
        begin: `-${delay}s`,
        dur: "5s",
        repeatCount: "indefinite",
        calcMode: "paced",
      });
      motion.append(make("mpath", { href: "#" + link.path.id }));
      dot.append(motion);
      link.g.append(dot);
    }
  }

  // Spread connections along the side facing the next waypoint. Ports always
  // belong to the original station even after the two stations switch sides.
  function ports(nodes, links) {
    const faces = new Map();
    function add(link, end, node, toward) {
      const dx = toward.x - node.x,
        dy = toward.y - node.y;
      const xSide = link.gutter || Math.abs(dx) >= Math.abs(dy) * 0.83;
      const sign = (xSide ? dx : dy) < 0 ? -1 : 1;
      const id = `${node.id}:${xSide}:${sign}`;
      if (!faces.has(id)) faces.set(id, []);
      faces.get(id).push({ link, end, node, xSide, sign, order: xSide ? toward.y : toward.x });
    }
    for (const link of links) {
      const a = nodes.get(link.from),
        b = nodes.get(link.to);
      add(link, "start", a, link.via[0] || b);
      add(link, "finish", b, link.via.at(-1) || a);
    }
    for (const face of faces.values()) {
      face.sort((a, b) => a.order - b.order);
      face.forEach(({ link, end, node, xSide, sign }, i) => {
        const spread = Math.min(xSide ? 44 : 128, (face.length - 1) * 21);
        const offset = face.length < 2 ? 0 : (i / (face.length - 1) - 0.5) * spread;
        link[end] = {
          x: node.x + (xSide ? 78 * sign : offset),
          y: node.y + (xSide ? offset : 32 * sign),
          dx: xSide ? sign : 0,
          dy: xSide ? 0 : sign,
        };
      });
    }
  }

  function rounded(points) {
    let d = "M" + coords(points[0]);
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i],
        a = points[i - 1],
        b = points[i + 1];
      const r = Math.min(24, distance(p, a) * 0.32, distance(p, b) * 0.32);
      if (!r) continue;
      d += ` L${coords(mix(p, a, r / distance(p, a)))} Q${coords(p)} ${coords(mix(p, b, r / distance(p, b)))}`;
    }
    return d + " L" + coords(points.at(-1));
  }

  // Sample paths independently of the DOM, including while the SVG is detached.
  function sample(points, step = 14) {
    const all = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const count = Math.max(1, Math.ceil(distance(a, b) / step));
      for (let j = 0; j < count; j++) all.push(mix(a, b, j / count));
    }
    all.push(points.at(-1));
    return all;
  }
  function curve(a, b, offset) {
    const length = Math.max(1, distance(a, b));
    const reach = clamp(length * 0.42, 12, 156);
    const control = (p) => ({
      x: p.x + p.dx * reach - (offset * (b.y - a.y)) / length,
      y: p.y + p.dy * reach + (offset * (b.x - a.x)) / length,
    });
    const u = control(a),
      v = control(b);
    const dots = [];
    const n = Math.ceil((length + Math.abs(offset)) / 14) + 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const q = mix(u, v, t);
      dots.push(mix(mix(mix(a, u, t), q, t), mix(q, mix(v, b, t), t), t));
    }
    return { d: `M${coords(a)} C${coords(u)} ${coords(v)} ${coords(b)}`, dots };
  }

  function route(nodes, links, layout) {
    const list = [...nodes.values()];
    const upper = Math.min(...list.map((p) => p.y)) - 84;
    const lower = Math.max(...list.map((p) => p.y)) + 84;
    const lanes = [0, 0];
    for (const e of links) {
      const a = nodes.get(e.from),
        b = nodes.get(e.to);
      e.via = layout.bends[e.key] || [];
      e.gutter = false;
      // Give direct links that span the transfer layer separate bypass lanes.
      if (e.bypass && !e.via.length && Math.abs(a.x - b.x) > 320) {
        const side = a.y + b.y - upper - lower + (lanes[0] - lanes[1]) * 32 > 0 ? 1 : 0;
        const n = lanes[side]++;
        const gap = n < 7 ? n * 32 : 224 + (n - 7) * 9;
        const y = side ? lower + gap : upper - gap;
        // Exit into a corridor beside the column, never up through a sibling.
        e.gutter = list.some(
          (p) => p.id !== a.id && p.id !== b.id && (Math.abs(p.x - a.x) < 95 || Math.abs(p.x - b.x) < 95),
        );
        // Use distinct corridors in the gap between columns. For dense
        // graphs, narrow the spacing rather than crossing the hub column.
        const space = Math.max(0, Math.abs(a.x - b.x) / 2 - 196);
        const dx = e.gutter
          ? Math.sign(b.x - a.x) * (98 + space * (1 - Math.exp((-16 * n) / (space || 1))))
          : 0;
        e.via = [
          { x: a.x + dx, y },
          { x: b.x - dx, y },
        ];
      }
    }
    ports(nodes, links);
    const occupied = new Set();
    const cell = (p) => Math.round(p.x / 17) + "," + Math.round(p.y / 17);
    for (const e of links) {
      const a = e.start,
        b = e.finish;
      let path;
      if (e.via.length) {
        const points = e.gutter
          ? [a, { x: e.via[0].x, y: a.y }, ...e.via, { x: e.via[1].x, y: b.y }, b]
          : [a, ...e.via, b];
        path = { d: rounded(points), dots: sample(points) };
      } else {
        // Favor short curves. Penalize cutting through other stations and
        // running alongside previously routed links more than isolated crossings.
        const obstacles = list.filter((n) => n.id !== e.from && n.id !== e.to);
        let best = Infinity;
        const tryPath = (test, penalty) => {
          let cost = penalty,
            run = 0;
          for (const p of test.dots) {
            if (obstacles.some((n) => Math.abs(n.x - p.x) < 88 && Math.abs(n.y - p.y) < 43)) cost += 500;
            run = occupied.has(cell(p)) ? run + 1 : 0;
            if (run > 1) cost += run;
            if (cost >= best) return;
          }
          best = cost;
          path = test;
        };
        for (const offset of [0, -36, 36, -78, 78, -144, 144]) {
          tryPath(curve(a, b, offset), Math.abs(offset) / 24);
          if (best <= 1) break;
        }
        if (best >= 500) {
          // A node can be moved between the endpoints. Route around the row
          // or column if none of the local curves has enough clearance.
          const horizontal = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y);
          const bounds = horizontal
            ? [upper, lower]
            : [Math.min(...list.map((p) => p.x)) - 118, Math.max(...list.map((p) => p.x)) + 118];
          for (const edge of bounds) {
            const around = (p) =>
              horizontal ? { x: p.x + p.dx * 26, y: edge } : { x: edge, y: p.y + p.dy * 26 };
            const points = [a, around(a), around(b), b];
            const dots = sample(points);
            tryPath({ d: rounded(points), dots }, dots.length / 6);
          }
        }
      }
      e.dots = path.dots;
      for (const p of e.dots) occupied.add(cell(p));
      if (e.halo) e.halo.setAttribute("d", path.d);
      e.path.setAttribute("d", path.d);
      e.hit.setAttribute("d", path.d);
    }
  }

  function placeLabels(nodes, links) {
    const placed = [];
    for (const e of links) {
      if (!e.label) continue;
      let best = Infinity,
        pos;
      for (const fraction of [0.5, 0.39, 0.61, 0.28, 0.72, 0.18, 0.82, 0.1, 0.9]) {
        const p = e.dots[Math.round((e.dots.length - 1) * fraction)];
        const near = (n, w, h) => Math.abs(n.x - p.x) < w + e.half && Math.abs(n.y - p.y) < h;
        let score = nodes.some((n) => near(n, 85, 51)) ? 500 : 0;
        if (placed.some((n) => near(n, n.half + 5, 30))) score += 200;
        if (links.some((l) => l !== e && l.dots.some((q) => near(q, 5, 16)))) score += 10;
        if (score < best) {
          best = score;
          pos = p;
        }
        if (!score) break;
      }
      e.label.setAttribute("transform", translate(pos));
      placed.push({ ...pos, half: e.half });
    }
    return placed;
  }

  let currentView;
  function disconnect() {
    currentView?.destroy();
    currentView = null;
  }
  function persist() {
    if (graphOwner) save(graphOwner);
    const undo = $("[data-graph-undo]");
    if (undo) undo.disabled = graphHistory.length === 0;
  }
  function refresh() {
    persist();
    draw(graphHasPendingChanges ? { matrices: {} } : lastResult);
    renderInspector();
    markGraphSelection();
  }
  function removeNode(id) {
    for (const l of Object.values(graphOwner.layouts || {})) {
      delete l.nodes[id];
      for (const k of Object.keys(l.bends)) {
        if (k.split(":").slice(1).includes(id)) delete l.bends[k];
      }
    }
  }

  function draw(result) {
    disconnect();
    graphOwner.layouts ??= {};
    const layout = (graphOwner.layouts[data.mode] ??= { nodes: {}, bends: {} });
    const network = $(".network");
    const area = $("#graph-container");
    const outer = $(".network-scroll");
    const hint = $("#canvas-hint");
    const defaultHint = "點選編輯，拖曳方塊或連線調整位置，拉右下角改大小";
    const small = matchMedia("(max-width: 800px)").matches;
    const baseWidth = layout.baseWidth || (small ? 660 : 980);
    const kinds = data.mode === "transport" ? ["supplies", "demands"] : ["supplies", "hubs", "demands"];
    const baseHeight = Math.max(340, 72 + 105 * Math.max(...kinds.map((k) => data[k].length)));
    const svg = make("svg", { class: "network-graph", role: "group", "aria-label": "可編輯的配送路線圖" });
    const defs = make("defs");
    const colors = { regular: "#bd532b", direct: "#207460" };
    for (const [key, color] of Object.entries(colors)) {
      const marker = make("marker", {
        id: key + "Arrow",
        markerWidth: 13,
        markerHeight: 12,
        refX: 12,
        refY: 6,
        orient: "auto",
        markerUnits: "userSpaceOnUse",
      });
      marker.append(make("path", { d: "M0,0 L12,6 L0,12 L3,6 Z", fill: color }));
      defs.append(marker);
    }
    const edges = make("g"),
      labels = make("g"),
      handles = make("g"),
      boxes = make("g");
    svg.append(defs, edges, labels, handles, boxes);
    area.replaceChildren(svg);
    hint.textContent = defaultHint;
    const nodes = new Map(),
      links = [];
    const palette = {
      supplies: ["#e2f1eb", "#71a592"],
      hubs: ["#f1e9fd", "#af96cc"],
      demands: ["#fff0de", "#e0a36b"],
    };
    kinds.forEach((kind, col) => {
      const items = data[kind];
      const inset = baseWidth < 750 ? 99 : 124;
      items.forEach((item, i) => {
        const { id, name } = item;
        const old = layout.nodes[id];
        const g = make("g", {
          class: "graph-node",
          "data-graph-node": id,
          role: "button",
          tabindex: 0,
          "aria-label": `編輯${graphNodeTypes[kind]}${name}`,
        });
        nodes.set(id, {
          id,
          kind,
          g,
          x: old?.x ?? inset + ((baseWidth - inset * 2) * col) / (kinds.length - 1),
          y: old?.y ?? baseHeight / 2 + (i - (items.length - 1) / 2) * 105,
        });
        const sub =
          kind === "supplies"
            ? `供應 ${nfmt(item.supply)}`
            : kind === "demands"
              ? `需求 ${nfmt(item.demand)}`
              : `轉運容量 ${item.capacity === null ? "不限" : nfmt(item.capacity)}`;
        const length = /[一-龥]/.test(name) ? 8 : 13;
        g.append(
          make("rect", {
            x: -78,
            y: -32,
            width: 156,
            height: 64,
            rx: 12,
            fill: palette[kind][0],
            stroke: palette[kind][1],
            "stroke-width": 2,
          }),
          make(
            "text",
            { y: -5, "text-anchor": "middle", "font-size": 16, "font-weight": 800, fill: "#382d25" },
            name.length > length ? name.slice(0, length - 1) + "…" : name,
          ),
          make("text", { y: 16, "text-anchor": "middle", "font-size": 14, fill: "#60554d" }, sub),
          make("title", {}, `${name} · ${sub}`),
        );
        boxes.append(g);
      });
    });
    const usedOnly = layout.usedOnly && !graphHasPendingChanges;
    $("#used-only").setAttribute("aria-pressed", String(!!usedOnly));
    $("#used-only").disabled = graphHasPendingChanges;
    for (const stage of graphStages()) {
      const [origins, destinations] = graphSides(stage);
      data.costs[stage].forEach((row, i) =>
        row.forEach((cost, j) => {
          if (cost === null) return;
          const amount = result.matrices[stage]?.[i]?.[j] || 0;
          const active = amount > 1e-8;
          if (usedOnly && !active) return;
          const from = origins[i],
            to = destinations[j];
          const key = graphRouteKey(stage, i, j);
          const text = `${from.name} → ${to.name}　單位運費 ${nfmt(cost)} · 運量 ${graphHasPendingChanges ? "待計算" : nfmt(amount)}`;
          links.push({
            key,
            stage,
            i,
            j,
            active,
            amount,
            text,
            from: from.id,
            to: to.id,
            bypass: data.mode === "mixed" && stage === "direct",
          });
        }),
      );
    }
    links.sort((a, b) => Number(b.active) - Number(a.active));
    const max = Math.max(1, ...links.map((e) => e.amount));
    const activeCount = links.filter((e) => e.active).length;
    for (const [index, e] of links.entries()) {
      const color = e.bypass ? "direct" : "regular";
      e.g = make("g", {
        class: "graph-link " + (e.active ? "active" : "inactive"),
        "data-graph-edge": `${e.stage}:${e.i}:${e.j}`,
        "data-from": e.from,
        "data-to": e.to,
      });
      e.path = make("path", {
        class: "network-edge-visible",
        fill: "none",
        stroke: e.active ? colors[color] : "#cbbeb0",
        "stroke-width": e.active ? 2 + Math.sqrt(e.amount / max) * 4 : 1.6,
        "marker-end": e.active ? `url(#${color}Arrow)` : "none",
      });
      e.hit = make("path", {
        class: "network-edge-hit",
        fill: "none",
        stroke: "transparent",
        "stroke-width": 16,
        tabindex: 0,
        role: "button",
        "aria-label": e.text,
      });
      if (e.active) {
        e.halo = make("path", {
          fill: "none",
          stroke: "#fffefa",
          "pointer-events": "none",
          "stroke-width": Number(e.path.getAttribute("stroke-width")) + 4,
        });
        e.g.append(e.halo);
      }
      e.g.append(e.path);
      if (e.active) addFlowDots(e, colors[color], index);
      e.g.append(e.hit, make("title", {}, e.text));
      if (e.active) edges.append(e.g);
      else edges.prepend(e.g);
      if (e.active && activeCount <= 24) {
        const value = nfmt(+e.amount.toFixed(2));
        e.half = Math.max(24, value.length * 5 + 6);
        e.label = make("g", { class: "network-quantity-label" });
        e.label.append(
          make("rect", {
            x: -e.half,
            y: -13,
            width: e.half * 2,
            height: 26,
            rx: 13,
            stroke: e.bypass ? "#79b5a3" : "#e4b395",
            fill: "#fffdfa",
          }),
          make(
            "text",
            { y: 5, "text-anchor": "middle", fill: colors[color], "font-size": 15, "font-weight": 800 },
            value,
          ),
          make("title", {}, e.text),
        );
        labels.append(e.label);
      }
      for (const el of [e.g, e.label].filter(Boolean)) {
        el.addEventListener("pointerenter", () => {
          hint.textContent = e.text;
          e.g.classList.add("pointed");
          nodes.get(e.from).g.classList.add("endpoint");
          nodes.get(e.to).g.classList.add("endpoint");
        });
        el.addEventListener("pointerleave", () => {
          hint.textContent = defaultHint;
          e.g.classList.remove("pointed");
          nodes.get(e.from).g.classList.remove("endpoint");
          nodes.get(e.to).g.classList.remove("endpoint");
        });
      }
    }

    let drag = null,
      selected = null,
      scale = 1,
      bounds,
      box;
    const stations = [...nodes.values()];
    function highlight(edited) {
      selected =
        edited ||
        (graphSelection?.type === "edge" &&
          links.find(
            (l) => l.stage === graphSelection.stage && l.i === graphSelection.i && l.j === graphSelection.j,
          ));
      const reset = $("[data-auto-route]");
      if (reset) reset.disabled = !layout.bends[selected?.key];
      handles.replaceChildren();
      if (!selected) return;
      (layout.bends[selected.key] || []).forEach((p, i) => {
        const knob = make("circle", {
          class: "bend-handle",
          "data-bend": i,
          cx: p.x,
          cy: p.y,
          r: 7,
          fill: "white",
          stroke: "#763b99",
          "stroke-width": 3,
          tabindex: 0,
          role: "button",
          "aria-label": `轉折點 ${i + 1}，方向鍵移動，Delete 移除`,
        });
        knob.append(make("title", {}, "拖曳調整，雙擊移除"));
        handles.append(knob);
      });
    }
    function geometry() {
      for (const p of stations) p.g.setAttribute("transform", translate(p));
      route(nodes, links, layout);
      const placed = placeLabels(stations, links);
      bounds = { left: 0, top: 0, right: baseWidth, bottom: baseHeight };
      const extend = (p, w, h) => {
        bounds.left = Math.min(bounds.left, p.x - w);
        bounds.top = Math.min(bounds.top, p.y - h);
        bounds.right = Math.max(bounds.right, p.x + w);
        bounds.bottom = Math.max(bounds.bottom, p.y + h);
      };
      for (const p of stations) extend(p, 100, 56);
      for (const e of links) for (const p of e.dots) extend(p, 22, 24);
      for (const p of placed) extend(p, p.half + 16, 30);
      for (const knob of handles.children) {
        const p = layout.bends[selected.key]?.[knob.dataset.bend];
        if (p) {
          knob.setAttribute("cx", p.x);
          knob.setAttribute("cy", p.y);
        }
      }
    }

    // The viewport and SVG use different units. Keep SVG positions in world
    // coordinates, including negative ones, and only scale the view.
    function size() {
      if (!outer.clientWidth) return;
      const w = bounds.right - bounds.left,
        h = bounds.bottom - bounds.top;
      const pane = area.parentElement;
      const inspector = $("#graph-inspector");
      const side =
        !inspector.hidden && getComputedStyle(pane.parentElement).flexDirection === "row"
          ? inspector.offsetWidth
          : 0;
      const available = Math.max(200, outer.clientWidth - 2 - side);
      const normal = Math.min(1.2, available / baseWidth);
      const autoWidth = Math.max(outer.clientWidth, Math.round(w * normal) + 2 + side);
      network.style.width = (layout.width || (layout.zoom ? outer.clientWidth : autoWidth)) + "px";
      const minHeight = small ? 230 : 305;
      const naturalHeight = Math.max(minHeight, Math.ceil(h * normal));
      const height =
        layout.height ||
        (layout.zoom ? Math.min(naturalHeight, Math.max(minHeight, innerHeight * 0.68)) : naturalHeight);
      pane.style.height = height + "px";
      const vw = area.clientWidth,
        vh = area.clientHeight;
      if (!vw || !vh) return;
      scale = layout.zoom || normal;
      const width = Math.max(vw / scale, w),
        viewHeight = Math.max(vh / scale, h);
      const x = bounds.left - (width - w) / 2,
        y = bounds.top - (viewHeight - h) / 2;
      const before = box;
      box = { x, y, scale };
      svg.setAttribute("viewBox", `${x} ${y} ${width} ${viewHeight}`);
      svg.style.width = width * scale + "px";
      svg.style.height = viewHeight * scale + "px";
      if (before && before.scale === scale && drag?.type !== "resize") {
        area.scrollLeft += (before.x - x) * scale;
        area.scrollTop += (before.y - y) * scale;
      }
      $("#zoom-level").textContent = Math.round(scale * 100) + "%";
      $("#zoom-in").disabled = scale >= 3;
      $("#zoom-out").disabled = scale <= 0.15;
    }
    function zoom(next, px = area.clientWidth / 2, py = area.clientHeight / 2) {
      if (!box) return;
      const x = box.x + (area.scrollLeft + px) / scale;
      const y = box.y + (area.scrollTop + py) / scale;
      layout.zoom = clamp(next, 0.15, 3);
      size();
      area.scrollLeft = (x - box.x) * scale - px;
      area.scrollTop = (y - box.y) * scale - py;
      persist();
    }
    function fit() {
      outer.scrollLeft = 0;
      if (layout.width > outer.clientWidth) layout.width = outer.clientWidth;
      layout.zoom = 1;
      size();
      layout.zoom = Math.min(
        (area.clientWidth - 3) / (bounds.right - bounds.left),
        (area.clientHeight - 3) / (bounds.bottom - bounds.top),
        1.5,
      );
      size();
      area.scrollTo(0, 0);
      persist();
    }
    const events = new AbortController();
    const on = (el, type, handler, opts = {}) =>
      el.addEventListener(type, handler, { ...opts, signal: events.signal });
    on($("#zoom-in"), "click", () => zoom(scale * 1.2));
    on($("#zoom-out"), "click", () => zoom(scale / 1.2));
    on($("#zoom-level"), "click", () => zoom(1));
    on($("#fit-graph"), "click", fit);
    on(
      area,
      "wheel",
      (ev) => {
        if (!ev.ctrlKey && !ev.metaKey) return;
        ev.preventDefault();
        const r = area.getBoundingClientRect();
        zoom(scale * (ev.deltaY < 0 ? 1.12 : 1 / 1.12), ev.clientX - r.left, ev.clientY - r.top);
      },
      { passive: false },
    );
    on($("#layout"), "click", () => {
      recordGraphUndo(true);
      delete graphOwner.layouts[data.mode];
      graphSelection = null;
      outer.scrollLeft = 0;
      refresh();
    });
    on($("#used-only"), "click", () => {
      layout.usedOnly = !layout.usedOnly;
      graphSelection = null;
      refresh();
    });
    function resetBends(e, index) {
      if (!layout.bends[e.key]) return;
      recordGraphUndo(true);
      if (index != null) layout.bends[e.key].splice(index, 1);
      if (index == null || !layout.bends[e.key].length) delete layout.bends[e.key];
      refresh();
    }
    on(network, "click", (ev) => {
      if (ev.target.closest("[data-auto-route]") && selected) resetBends(selected);
    });
    on(handles, "dblclick", (ev) => {
      const knob = ev.target.closest("[data-bend]");
      if (knob && selected) resetBends(selected, Number(knob.dataset.bend));
    });

    // One pointer gesture makes one undo entry, independently of solver edits.
    function begin(ev, type, target, index) {
      if (drag || ev.button !== 0 || !ev.isPrimary) return;
      const el = type === "resize" ? ev.currentTarget : type === "bend" ? ev.target : svg;
      el.setPointerCapture(ev.pointerId);
      const at = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
      drag = {
        type,
        target,
        index,
        id: ev.pointerId,
        x: ev.clientX,
        y: ev.clientY,
        scale,
        at,
        start:
          type === "node"
            ? { x: target.x, y: target.y }
            : type === "bend"
              ? { ...layout.bends[target.key][index] }
              : at,
        width: network.offsetWidth,
        height: area.parentElement.offsetHeight,
        left: area.scrollLeft,
        top: area.scrollTop,
        outerLeft: outer.scrollLeft,
      };
    }
    function insertIndex(e, at) {
      const path = [e.start, ...(layout.bends[e.key] || []), e.finish];
      let min = Infinity,
        index = 0;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i],
          b = path[i + 1];
        const t = ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / (distance(a, b) ** 2 || 1);
        const d = distance(at, mix(a, b, clamp(t, 0, 1)));
        if (d < min) {
          index = i;
          min = d;
        }
      }
      return index;
    }
    function resize(w, h) {
      layout.width = Math.max(Math.min(outer.clientWidth, 365), Math.round(w));
      layout.height = Math.max(220, Math.round(h));
      size();
    }
    function move(ev) {
      if (!drag || drag.id !== ev.pointerId) return;
      const d = drag,
        dx = ev.clientX - d.x,
        dy = ev.clientY - d.y;
      if (!d.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        d.moved = true;
        if (d.type !== "pan") recordGraphUndo(true);
        if (d.type === "edge") {
          d.index = insertIndex(d.target, d.at);
          (layout.bends[d.target.key] ??= []).splice(d.index, 0, { x: d.at.x, y: d.at.y });
        }
        svg.classList.add("dragging");
      }
      if (d.type === "resize") return resize(d.width + dx, d.height + dy);
      if (d.type === "pan") {
        const left = d.left - dx;
        area.scrollLeft = left;
        outer.scrollLeft = d.outerLeft + left - area.scrollLeft;
        area.scrollTop = d.top - dy;
        return;
      }
      layout.baseWidth = baseWidth;
      const p = { x: d.start.x + dx / d.scale, y: d.start.y + dy / d.scale };
      if (d.type === "node") {
        Object.assign(d.target, p);
        layout.nodes[d.target.id] = p;
      } else {
        layout.bends[d.target.key][d.index] = p;
      }
      geometry();
      if (bounds.right > box.x + svg.clientWidth / scale || bounds.bottom > box.y + svg.clientHeight / scale)
        size();
    }
    function end(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      svg.classList.remove("dragging");
      if (!d.moved) {
        if (ev.type !== "pointerup") return;
        if (d.type === "node") selectGraphNode(d.target.kind, d.target.id);
        if (d.type === "edge") selectGraphEdge(d.target.stage, d.target.i, d.target.j);
        return;
      }
      if (d.type === "pan") return;
      if (d.type === "edge" || d.type === "bend") {
        const { stage, i, j } = d.target;
        if (graphSelection) {
          graphSelection = { type: "edge", stage, i, j };
          renderInspector();
          markGraphSelection();
        } else {
          highlight(d.target);
        }
      }
      size();
      persist();
    }
    const grip = $("#resize-graph");
    on(grip, "pointerdown", (ev) => begin(ev, "resize"));
    on(grip, "dblclick", () => {
      recordGraphUndo(true);
      delete layout.width;
      delete layout.height;
      delete layout.zoom;
      outer.scrollLeft = 0;
      size();
      persist();
    });
    for (const el of [grip, svg]) {
      on(el, "pointermove", move);
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) on(el, type, end);
    }
    on(svg, "pointerdown", (ev) => {
      if (ev.target === svg) begin(ev, "pan");
    });
    on(handles, "pointerdown", (ev) => {
      const knob = ev.target.closest("[data-bend]");
      if (knob && selected) begin(ev, "bend", selected, Number(knob.dataset.bend));
    });
    function keyStep(ev) {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!dir) return;
      ev.preventDefault();
      recordGraphUndo(true);
      return dir.map((v) => v * (ev.shiftKey ? 20 : 5));
    }
    on(grip, "keydown", (ev) => {
      const delta = keyStep(ev);
      if (!delta) return;
      resize(network.offsetWidth + delta[0], area.parentElement.offsetHeight + delta[1]);
      persist();
    });
    on(handles, "keydown", (ev) => {
      if (!selected) return;
      const i = Number(ev.target.dataset.bend);
      if (ev.key === "Delete" || ev.key === "Backspace") {
        ev.preventDefault();
        return resetBends(selected, i);
      }
      const delta = keyStep(ev);
      if (!delta) return;
      const p = layout.bends[selected.key][i];
      p.x += delta[0];
      p.y += delta[1];
      geometry();
      size();
      persist();
    });
    for (const n of stations) {
      on(n.g, "pointerdown", (ev) => begin(ev, "node", n));
      on(n.g, "keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          return selectGraphNode(n.kind, n.id);
        }
        const delta = keyStep(ev);
        if (!delta) return;
        layout.baseWidth = baseWidth;
        n.x += delta[0];
        n.y += delta[1];
        layout.nodes[n.id] = { x: n.x, y: n.y };
        geometry();
        size();
        persist();
      });
    }
    for (const e of links) {
      for (const el of [e.g, e.label].filter(Boolean)) on(el, "pointerdown", (ev) => begin(ev, "edge", e));
      on(e.hit, "keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectGraphEdge(e.stage, e.i, e.j);
        }
      });
    }
    const observer = new ResizeObserver(() => {
      if (!drag && svg.isConnected) size();
    });
    currentView = {
      highlight,
      destroy() {
        observer.disconnect();
        events.abort();
      },
    };
    geometry();
    size();
    observer.observe(outer);
    observer.observe(area);
  }
  return { draw, refresh, removeNode, disconnect, highlight: () => currentView?.highlight() };
})();
