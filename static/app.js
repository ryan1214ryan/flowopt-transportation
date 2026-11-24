/* FlowOpt 運輸／轉運最佳化計算器；不需前端 CDN，離線也可載入介面。 */
'use strict';
let examples = {};
let selectedExample = 'walsh';
let data = null;
let currentStep = 1;
let lastResult = null;
let idCounter = 100;
const priorityLabels = {high:'高', medium:'中', low:'低'};
const matrixNames = {direct:'供應點 → 需求點',source_hub:'供應點 → 轉運點',hub_demand:'轉運點 → 需求點'};
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const h = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nfmt = (v) => (typeof v === 'number' && Number.isFinite(v)) ? v.toLocaleString('zh-TW',{maximumFractionDigits:5}) : String(v ?? '—');
const deepcopy = (v) => JSON.parse(JSON.stringify(v));
function notice(message, success=false) {
  const div = $('#notice'); $('#notice-text').textContent = message;
  div.classList.toggle('success', success);div.classList.remove('hidden');window.scrollTo({top:0,behavior:'smooth'});
}
function clearNotice(){ $('#notice').classList.add('hidden'); }
async function api(path, payload) {
  let response, value;
  try { response = await fetch(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});value = await response.json(); }
  catch (_err) { throw new Error('無法連接後端，請確認執行視窗仍開啟且 Python 伺服器正常運作。'); }
  if (!response.ok || !value.ok) throw new Error(value.error || '伺服器回應錯誤。');
  return value;
}
function invalidate() {sensitivityInvalidated();clearTimeout(graphSolveTimer);graphSolveVersion++;graphHistory=[];graphSelection=null;lastResult = null; $('#result-container').innerHTML = '<div class="empty-state">題目已變更，請重新執行最佳化求解。</div>';}
function summary(){
  const supply = data.supplies.reduce((a,s)=>a+(Number(s.supply)||0),0);
  const demand = data.demands.reduce((a,d)=>a+(Number(d.demand)||0),0);
  return {supply, demand, difference:supply-demand};
}
function renderExamples(){
  $('#example-buttons').innerHTML = Object.entries(examples).map(([key,ex]) => `<button type="button" class="example-button ${selectedExample===key?'selected':''}" data-example="${h(key)}"><strong>${h(ex.title)}</strong><small>${h(ex.description)}</small></button>`).join('');
}
function loadExample(key){
  if(!examples[key]) return;
  graphHasPendingChanges=false;
  graphSelection=null;graphHistory=[];clearTimeout(graphSolveTimer);graphSolveVersion++;graphPositions.transport={};graphPositions.transshipment={};
  selectedExample=key;
  data=deepcopy(examples[key].problem);
  invalidate();clearNotice();renderExamples();renderSettings();renderNodeEditors();renderMatrices();renderSummary();go(1);
}
function renderSettings(){
  $$('[data-mode]').forEach(b=>b.classList.toggle('selected',b.dataset.mode===data.mode));
  $$('[data-strategy]').forEach(b=>b.classList.toggle('selected',b.dataset.strategy===data.strategy));
  $$('[data-policy]').forEach(b=>b.classList.toggle('selected',b.dataset.policy===data.supply_policy));
  $('#strategy-tip').textContent = data.strategy === 'priority'
    ? '需求優先：先依序降低高、中、低優先等級的缺口，最後在相同服務水準下最小化運輸成本。'
    : '成本優先：先使總配送量最大，再最小化運費；各需求點的高、中、低等級不影響分配順序。';
}
function renderNodeEditors(){
  const configs=[['supplies','供應點','工廠／倉庫','▣'],['hubs','轉運點','物流中心／加工廠','◇'],['demands','需求點','商店／配銷中心','◎']];
  $('#node-editors').innerHTML=configs.map(([key,title,sub,icon])=>{
    const rows = data[key].map((node,index)=>{
      const label = `<div><label class="field-label">節點名稱</label><input class="node-input" maxlength="40" data-node="${key}" data-id="${h(node.id)}" data-field="name" value="${h(node.name)}" /></div>`;
      let details='';
      if (key==='supplies') details=`<div><label class="field-label">供應量</label><input type="number" min="0" step="any" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="supply" value="${h(node.supply)}" /></div>`;
      if (key==='hubs') details=`<div><label class="field-label">轉運容量（空白＝不限）</label><input type="number" min="0" step="any" placeholder="不限制" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="capacity" value="${h(node.capacity ?? '')}" /></div>`;
      if (key==='demands') details=`<div><label class="field-label">需求量</label><input type="number" min="0" step="any" class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="demand" value="${h(node.demand)}" /></div><div><label class="field-label">優先順序</label><select class="node-input" data-node="${key}" data-id="${h(node.id)}" data-field="priority">${['high','medium','low'].map(p=>`<option value="${p}" ${node.priority===p?'selected':''}>${priorityLabels[p]}優先</option>`).join('')}</select></div>`;
      return `<div class="node-row"><div class="node-top"><span class="node-index">NODE ${String(index+1).padStart(2,'0')}</span><button class="icon-button" type="button" data-remove="${key}" data-id="${h(node.id)}" title="刪除節點" aria-label="刪除 ${h(node.name)}">×</button></div>${label}<div class="node-fields" style="grid-template-columns:${key==='demands'?'1fr 1fr':'1fr'}">${details}</div></div>`;
    }).join('');
    return `<div class="panel node-panel ${key==='hubs' && data.mode!=='transshipment'?'disabled':''}"><div class="node-panel-header"><div><span class="node-icon">${icon}</span><div class="node-title">${title} <span style="color:#98aeac">${data[key].length}</span></div><small>${sub}</small></div></div>${rows}<button type="button" class="add-node" data-add="${key}">＋ 新增${title}</button></div>`;
  }).join('');
}
function renderSummary(){
 const s=summary();
 $('#input-summary').innerHTML=[['供應點',`${data.supplies.length} 個`],['需求點',`${data.demands.length} 個`],['總供應量',nfmt(s.supply)],['總需求量',nfmt(s.demand)]].map(([a,b])=>`<div class="summary-cell"><span>${a}</span><strong>${b}</strong></div>`).join('');
}
function costMatrix(stage, rows, cols){
 const matrix=data.costs[stage];
 const head=cols.map(col=>`<th>${h(col.name)}</th>`).join('');
 const body=rows.map((row,i)=>`<tr><th>${h(row.name)}</th>${cols.map((col,j)=>{
   const value=matrix[i]?.[j]; const disabled=value===null;
   return `<td><div class="cost-box ${disabled?'off':''}"><input type="number" min="0" step="any" class="cost-input" value="${h(disabled?0:value)}" data-cost="${stage}" data-i="${i}" data-j="${j}" ${disabled?'disabled':''} aria-label="${h(row.name)} 到 ${h(col.name)} 的成本"/><label><input type="checkbox" data-toggle-cost="${stage}" data-i="${i}" data-j="${j}" ${disabled?'checked':''}/>停用</label></div></td>`;
 }).join('')}</tr>`).join('');
 return `<div class="panel"><div class="matrix-title"><h3>${matrixNames[stage]}</h3><small>單位成本 · 可小數</small></div><div class="table-wrap"><table class="data-table"><thead><tr><th>出發 / 到達</th>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}
function renderMatrices(){
 $('#matrix-panels').innerHTML = data.mode==='transport'
  ? costMatrix('direct',data.supplies,data.demands)
  : costMatrix('source_hub',data.supplies,data.hubs)+costMatrix('hub_demand',data.hubs,data.demands);
}
function addNode(key,fromGraph=false){
 const limit={supplies:12,hubs:8,demands:12}[key];
 if(data[key].length>=limit){notice(`最多只能建立 ${limit} 個${{supplies:'供應點',hubs:'轉運點',demands:'需求點'}[key]}。`);return;}
 if(fromGraph)recordGraphUndo();
 const id = `${key[0]}${++idCounter}`;
 if (key==='supplies'){
  data.supplies.push({id,name:`新供應點 ${data.supplies.length+1}`,supply:20});
  data.costs.direct.push(data.demands.map(()=>fromGraph?null:0));
  data.costs.source_hub.push(data.hubs.map(()=>fromGraph?null:0));
 }else if(key==='hubs'){
  data.hubs.push({id,name:`新轉運點 ${data.hubs.length+1}`,capacity:null});
  data.costs.source_hub.forEach(line=>line.push(fromGraph?null:0));
  data.costs.hub_demand.push(data.demands.map(()=>fromGraph?null:0));
 }else{
  data.demands.push({id,name:`新需求點 ${data.demands.length+1}`,demand:20,priority:'medium'});
  data.costs.direct.forEach(line=>line.push(fromGraph?null:0));
  data.costs.hub_demand.forEach(line=>line.push(fromGraph?null:0));
 }
 if(fromGraph){graphSelection={type:'node',key,id};graphMutated();renderInspector();}
 else{selectedExample='';invalidate();renderExamples();renderNodeEditors();renderMatrices();renderSummary();}
}
function removeNode(key,id,fromGraph=false){
 if(data[key].length<=1){notice('每一種使用中的節點至少要保留 1 個。');return;}
 const i=data[key].findIndex(n=>n.id===id);
 if(i<0)return;
 if(fromGraph)recordGraphUndo();
 data[key].splice(i,1);
 if(key==='supplies'){data.costs.direct.splice(i,1);data.costs.source_hub.splice(i,1);}
 else if(key==='hubs'){data.costs.source_hub.forEach(row=>row.splice(i,1));data.costs.hub_demand.splice(i,1);}
 else{data.costs.direct.forEach(row=>row.splice(i,1));data.costs.hub_demand.forEach(row=>row.splice(i,1));}
 if(fromGraph){graphSelection=null;Object.values(graphPositions).forEach(p=>delete p[id]);graphMutated();renderInspector();}
 else{selectedExample='';invalidate();renderExamples();renderNodeEditors();renderMatrices();renderSummary();}
}
function modelMarkup(model){
 const groups={};model.constraints.forEach(c=>(groups[c.group]??=[]).push(c));
 return `<div class="model-intro"><div class="tag">OBJECTIVE FUNCTION</div><pre>${h(model.objective)}</pre><div style="color:#9fbcb9;font-size:11px">最佳化階段：${h(model.steps.join(' → '))}</div></div>
 <div class="model-grid"><div class="panel"><h3>限制式 · Subject to</h3>${Object.entries(groups).map(([group,arr])=>`<div class="formula-group"><h4>${h(group)}</h4>${arr.map(c=>`<div class="formula-line"><small>${h(c.label)}</small><span class="math-box">${h(c.formula)}</span></div>`).join('')}</div>`).join('')}</div>
 <div class="panel"><h3>模型說明</h3><ul class="bullet-lines">${model.variable_descriptions.map(x=>`<li>${h(x)}</li>`).join('')}</ul><div class="tip">優先最佳化不是在運費公式裡直接乘上等級，而是依次求解並固定各優先群組的最佳服務水準。</div><div style="margin-top:17px;color:#789093;font-size:11px">運送與缺口變數：${nfmt(model.number_of_variables)} 個<br/>基礎限制式：${nfmt(model.number_of_constraints)} 條（不含變數界限）</div></div></div>`;
}
async function showModel(){
 try{const value=await api('/api/model',data);$('#model-container').innerHTML=modelMarkup(value.model);return true;}
 catch(e){notice(e.message);return false;}
}
async function go(step){
 if(!data)return;
 step=Number(step);
 if(currentStep===4 && step!==4 && graphHasPendingChanges){graphHasPendingChanges=false;invalidate();}
 if(step===3 && !(await showModel()))return;
 if(step===4 && !lastResult){notice('請先在步驟 3 點選「開始最佳化求解」。');return;}
 currentStep=step;
 if(step===2){renderMatrices();renderSummary();}
 $$('.screen').forEach(el=>el.classList.toggle('hidden',Number(el.dataset.screen)!==step));
 $$('.step').forEach(el=>el.classList.toggle('current',Number(el.dataset.step)===step));
 clearNotice();window.scrollTo({top:0,behavior:'smooth'});
}
async function runSolver(){
 sensitivityInvalidated();
 const button=$('#solve-button');button.disabled=true;button.textContent='運算中…';
 try{const value=await api('/api/solve',data);lastResult=value.result;renderResult(value.result);await go(4);}
 catch(e){notice(e.message);}
 finally{button.disabled=false;button.innerHTML='開始最佳化求解 <span>↗</span>';}
}
function resultMatrix(stage,rows,cols,matrices){
 const m=matrices[stage];
 return `<div class="panel"><div class="matrix-title"><h3>${matrixNames[stage]}</h3><span class="badge">最佳運送量</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>出發 / 到達</th>${cols.map(c=>`<th>${h(c.name)}</th>`).join('')}<th>總出貨</th></tr></thead><tbody>${rows.map((row,i)=>`<tr><th>${h(row.name)}</th>${m[i].map(v=>`<td style="${v>0?'font-weight:850;color:#087e73':'color:#acbdbb'}">${nfmt(v)}</td>`).join('')}<td><strong>${nfmt(m[i].reduce((a,b)=>a+b,0))}</strong></td></tr>`).join('')}<tr><th>總收貨</th>${cols.map((_,j)=>`<td><strong>${nfmt(m.reduce((a,line)=>a+line[j],0))}</strong></td>`).join('')}<td>—</td></tr></tbody></table></div></div>`;
}
/* ===== v2: 結果頁直接編輯網路圖 ===== */
let graphSelection = null;
let graphHistory = [];
let graphSolveTimer = null;
let graphSolveVersion = 0;
let graphHasPendingChanges = false;
let graphDraft = {stage:'direct',i:0,j:0,cost:0};
const graphDisabledCostCache = {};
const graphPositions = {transport:{},transshipment:{}};
const graphNodeTypes = {supplies:'供應點',hubs:'轉運點',demands:'需求點'};
const graphNodeLimits = {supplies:12,hubs:8,demands:12};
const graphStages = () => data.mode === 'transport' ? ['direct'] : ['source_hub','hub_demand'];
const graphSides = (stage) => stage==='direct' ? [data.supplies,data.demands] : stage==='source_hub' ? [data.supplies,data.hubs] : [data.hubs,data.demands];
const graphRouteKey = (stage,i,j) => {const [rows,cols]=graphSides(stage);return `${data.mode}:${stage}:${rows[i]?.id}:${cols[j]?.id}`;};
function recordGraphUndo(){graphHistory.push(deepcopy(data));if(graphHistory.length>25)graphHistory.shift();}
function graphSetStatus(message,kind='ready'){
 const status=$('#graph-live-status'), banner=$('#graph-live-alert');
 if(status){status.textContent=message;status.className=`graph-live-status ${kind}`;}
 if(banner){banner.classList.toggle('hidden',kind!=='error');if(kind==='error')banner.textContent='目前修改尚未成功求解；圖與數值仍是上次成功的結果。'+message+'。請修正條件或按「復原」。';}
}
function refreshGraphInputs(){ selectedExample='';renderExamples();renderNodeEditors();renderMatrices();renderSummary(); }
function graphMutated(){
 sensitivityInvalidated();
 graphHasPendingChanges=true;
 const undo=$('[data-graph-undo]');if(undo)undo.disabled=graphHistory.length===0;
 refreshGraphInputs(); graphSetStatus('資料已修改，正在準備重新計算…','pending');
 clearTimeout(graphSolveTimer); const version=++graphSolveVersion;
 graphSolveTimer=setTimeout(()=>solveGraphVersion(version),380);
}
async function solveGraphVersion(version){
 if(version!==graphSolveVersion)return;
 graphSetStatus('重新求解中…','pending');
 try{
  const payload=deepcopy(data);
  const response=await api('/api/solve',payload);
  if(version!==graphSolveVersion || currentStep!==4)return;
  lastResult=response.result;graphHasPendingChanges=false;renderResult(lastResult);
  graphSetStatus('已套用修改，最佳解已更新','ready');
 }catch(e){if(version===graphSolveVersion){graphSetStatus(e.message,'error');}}
}
function solveGraphNow(){clearTimeout(graphSolveTimer);solveGraphVersion(++graphSolveVersion);}
function graphUndo(){
 if(!graphHistory.length)return;
 data=graphHistory.pop();graphSelection=null;
 const ids=new Set([...data.supplies,...data.hubs,...data.demands].map(n=>n.id));
 Object.values(graphPositions).forEach(positions=>Object.keys(positions).forEach(id=>{if(!ids.has(id))delete positions[id];}));
 graphMutated();renderInspector();
}
function makeGraphChange(update){recordGraphUndo();update();graphMutated();}
function selectGraphNode(key,id){graphSelection={type:'node',key,id};renderInspector();markGraphSelection();}
function selectGraphEdge(stage,i,j){graphSelection={type:'edge',stage,i,j};renderInspector();markGraphSelection();}
function markGraphSelection(){
 const svg=$('#graph-container svg');if(!svg)return;
 svg.querySelectorAll('[data-graph-node]').forEach(el=>el.classList.toggle('selected-graph-item',graphSelection?.type==='node'&&el.dataset.graphNode===graphSelection.id));
 svg.querySelectorAll('[data-graph-edge]').forEach(el=>el.classList.toggle('selected-graph-item',graphSelection?.type==='edge'&&el.dataset.graphEdge===`${graphSelection.stage}:${graphSelection.i}:${graphSelection.j}`));
}
function graphInspectorNode(item,key){
 const numeric=key==='supplies'?'supply':key==='demands'?'demand':'capacity';
 const lkey=key==='supplies'?'供應量':key==='demands'?'需求量':'轉運容量（空白＝不限）';
 return `<div class="inspector-eyebrow">編輯${graphNodeTypes[key]}</div><h4>${h(item.name)}</h4>
 <label class="inspector-field">節點名稱<input type="text" maxlength="40" data-graph-node-field="name" value="${h(item.name)}"/></label>
 <label class="inspector-field">${lkey}<input type="number" min="0" step="any" data-graph-node-field="${numeric}" value="${h(item[numeric]??'')}" placeholder="${numeric==='capacity'?'不限':'0'}"/></label>
 ${key==='demands'?`<label class="inspector-field">需求優先順序<select data-graph-node-field="priority">${['high','medium','low'].map(x=>`<option value="${x}" ${item.priority===x?'selected':''}>${priorityLabels[x]}優先</option>`).join('')}</select></label>`:''}
 <div class="graph-inspector-actions"><button type="button" class="button button-ghost button-small danger-action" data-graph-delete-node>刪除此節點</button></div>
 <p class="inspector-help">修改後會自動重新求解；拖曳圖上的節點只會調整顯示位置，不改變運送條件。</p>`;
}
function graphInspectorEdge(stage,i,j){
 const [rows,cols]=graphSides(stage),cost=data.costs[stage]?.[i]?.[j];
 if(!rows?.[i]||!cols?.[j])return '';
 const used=lastResult?.matrices?.[stage]?.[i]?.[j]??0;
 return `<div class="inspector-eyebrow">編輯運輸路線</div><h4>${h(rows[i].name)} → ${h(cols[j].name)}</h4>
 <div class="inspector-stats"><span>目前運送量 <strong>${nfmt(used)}</strong></span><span>單位成本 <strong>${cost===null?'已停用':nfmt(cost)}</strong></span></div>
 <label class="inspector-field">單位運輸成本<input type="number" min="0" step="any" data-graph-edge-cost value="${h(cost??0)}" ${cost===null?'disabled':''}/></label>
 <label class="graph-check"><input type="checkbox" data-graph-edge-enabled ${cost!==null?'checked':''}/> 啟用此路線</label>
 <button type="button" class="button button-ghost button-small" data-graph-edit-other>選擇其他路線</button>
 <p class="inspector-help">路線數量由線性規劃求解器決定，不能直接指定最佳運送量。你可以修改成本或禁止路線，讓系統重新求出最佳解。</p>`;
}
function graphInspectorBuilder(){
 let stage=graphStages().includes(graphDraft.stage)?graphDraft.stage:graphStages()[0];
 let [rows,cols]=graphSides(stage);
 const i=Math.min(rows.length-1,Math.max(0,graphDraft.i));
 const j=Math.min(cols.length-1,Math.max(0,graphDraft.j));
 const existing=data.costs[stage][i][j];
 const cost=(graphDraft.cost===null||graphDraft.cost===undefined)?(existing??0):graphDraft.cost;
 return `<div class="inspector-eyebrow">新增或重新啟用路線</div><h4>設定連線</h4>
 <label class="inspector-field">運輸階段<select data-graph-builder="stage">${graphStages().map(k=>`<option value="${k}" ${stage===k?'selected':''}>${matrixNames[k]}</option>`).join('')}</select></label>
 <label class="inspector-field">起點<select data-graph-builder="i">${rows.map((x,k)=>`<option value="${k}" ${i===k?'selected':''}>${h(x.name)}</option>`).join('')}</select></label>
 <label class="inspector-field">終點<select data-graph-builder="j">${cols.map((x,k)=>`<option value="${k}" ${j===k?'selected':''}>${h(x.name)}</option>`).join('')}</select></label>
 <label class="inspector-field">單位成本<input type="number" min="0" step="any" data-graph-builder="cost" value="${h(cost)}"/></label>
 <p class="inspector-help">目前路線：${existing===null?'已停用':'已啟用，成本 '+nfmt(existing)}。建立連線後會直接重新求解。</p>
 <button type="button" class="button button-primary" data-graph-save-route>儲存／啟用路線 ↗</button>`;
}
function renderInspector(){
 const root=$('#graph-inspector');if(!root)return;
 const selection=graphSelection;
 if(!selection){root.innerHTML=`<div class="inspector-eyebrow">網路圖編輯器</div><h4>選擇節點或路線</h4><p class="inspector-help">點選圖中的節點，編輯名稱、供應量、需求量、優先順序或轉運容量；點選線條可修改單位運費、啟用或停用路線。</p><p class="inspector-help">也可以拖曳節點安排位置，或使用上方按鈕新增節點／路線。</p>`;return;}
 if(selection.type==='node'){
  const item=data[selection.key]?.find(n=>n.id===selection.id);
  if(!item){graphSelection=null;return renderInspector();}
  root.innerHTML=graphInspectorNode(item,selection.key);
 }else if(selection.type==='edge'){
  const markup=graphInspectorEdge(selection.stage,selection.i,selection.j);
  if(!markup){graphSelection=null;return renderInspector();}
  root.innerHTML=markup;
 }else if(selection.type==='builder')root.innerHTML=graphInspectorBuilder();
}
function focusGraphRemember(){
 const el=document.activeElement;
 if(!el||!$('#graph-inspector')?.contains(el))return null;
 const key=['graphNodeField','graphEdgeCost','graphEdgeEnabled','graphBuilder'].find(k=>el.dataset[k]!==undefined);
 if(!key)return null;
 const out={key,value:el.dataset[key]};
 if(el.type==='text' && el.selectionStart!==null){out.start=el.selectionStart;out.end=el.selectionEnd;}
 return out;
}
function focusGraphRestore(memory){
 if(!memory)return;
 const el=[...$('#graph-inspector').querySelectorAll('input,select')].find(x=>x.dataset[memory.key]===memory.value);
 if(!el)return;el.focus({preventScroll:true});
 if(memory.start!==undefined && el.setSelectionRange)el.setSelectionRange(memory.start,memory.end);
}
function validGraphNumber(raw,nullable=false){
 if(raw.trim()===''&&nullable)return null;
 if(raw.trim()===''||!Number.isFinite(Number(raw))||Number(raw)<0)return undefined;
 return Number(raw);
}
function changeGraphNodeField(target){
 if(graphSelection?.type!=='node')return;
 const item=data[graphSelection.key]?.find(n=>n.id===graphSelection.id),field=target.dataset.graphNodeField;
 if(!item)return;
 let value=target.value;
 if(field==='name'){
  value=value.trim();if(!value||value.length>40){graphSetStatus('名稱不可空白、最多 40 字。','error');target.value=item.name;return;}
  if(data[graphSelection.key].some(n=>n!==item&&n.name===value)){graphSetStatus('節點名稱不可與同類節點重複。','error');target.value=item.name;return;}
 }else if(field==='priority'){if(!priorityLabels[value])return;}
 else{value=validGraphNumber(value,field==='capacity');if(value===undefined){graphSetStatus('數量或成本必須是非負數。','error');target.value=item[field]??'';return;}}
 if(item[field]===value)return;
 makeGraphChange(()=>{item[field]=value;});
 // 名稱／優先順序變更後，更新右側標題並保留選取狀態；求解完成會重畫整個網路圖。
 renderInspector();markGraphSelection();
}
function changeGraphEdgeCost(target){
 if(graphSelection?.type!=='edge')return;
 const {stage,i,j}=graphSelection,number=validGraphNumber(target.value);
 if(number===undefined){graphSetStatus('運輸成本必須是大於或等於零的數字。','error');target.value=data.costs[stage][i][j]??0;return;}
 if(data.costs[stage][i][j]===number)return;
 makeGraphChange(()=>{data.costs[stage][i][j]=number;});
}
function toggleGraphEdge(target){
 if(graphSelection?.type!=='edge')return;
 const {stage,i,j}=graphSelection,prior=data.costs[stage][i][j];
 if(target.checked===(prior!==null))return;
 makeGraphChange(()=>{const key=graphRouteKey(stage,i,j);if(!target.checked)graphDisabledCostCache[key]=prior;data.costs[stage][i][j]=target.checked?(graphDisabledCostCache[key]??0):null;});
 renderInspector();
}
function saveGraphRoute(){
 if(graphSelection?.type!=='builder')return;
 const stage=graphStages().includes(graphDraft.stage)?graphDraft.stage:graphStages()[0], [rows,cols]=graphSides(stage);
 const i=Number(graphDraft.i),j=Number(graphDraft.j);
 const cost=validGraphNumber(String(graphDraft.cost));
 if(!Number.isInteger(i)||!Number.isInteger(j)||i<0||j<0||i>=rows.length||j>=cols.length || cost===undefined){graphSetStatus('請選擇有效的起點、終點與非負運輸成本。','error');return;}
 makeGraphChange(()=>{data.costs[stage][i][j]=cost;});
 graphSelection={type:'edge',stage,i,j};renderInspector();
}
function resultNetwork(result){
 const groups=data.mode==='transport'?[data.supplies,data.demands]:[data.supplies,data.hubs,data.demands];
 const kinds=data.mode==='transport'?['supplies','demands']:['supplies','hubs','demands'];
 const xs=groups.length===2?[175,905]:[145,540,935];
 const maxNum=Math.max(...groups.map(g=>g.length));
 const height=Math.max(340,maxNum*95+90),width=1080;
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.setAttribute('class','network-graph');
 svg.setAttribute('role','group');svg.setAttribute('aria-label','可編輯的運輸網路圖：點選節點或路線修改，拖曳節點調整顯示位置');
 const make=(tag,attrs={},text)=>{let e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));if(text!==undefined)e.textContent=String(text);return e;};
 const defs=make('defs'),marker=make('marker',{id:'flowArrow',markerWidth:9,markerHeight:9,refX:8,refY:3,orient:'auto',markerUnits:'userSpaceOnUse'});
 marker.appendChild(make('path',{d:'M0,0 L8,3 L0,6 Z',fill:'#0a9080'}));defs.appendChild(marker);svg.appendChild(defs);
 const cache=graphPositions[data.mode],points={};
 groups.forEach((group,gi)=>group.forEach((item,i)=>{
  const base={x:xs[gi],y:height*(i+1)/(group.length+1)};
  const old=cache[item.id];points[item.id]=old?{x:Math.min(xs[gi]+95,Math.max(xs[gi]-95,old.x)),y:Math.min(height-46,Math.max(70,old.y))}:base;
 }));
 const edgeInfo=data.mode==='transport'?[{key:'direct',from:0,to:1}]:[{key:'source_hub',from:0,to:1},{key:'hub_demand',from:1,to:2}];
 let maxValue=0, active=0;
 edgeInfo.forEach(({key})=>result.matrices[key]?.forEach(row=>row.forEach(v=>{maxValue=Math.max(maxValue,v);if(v>1e-8)active++;})));
 function curve(a,b){
  const sx=a.x+78,ex=b.x-78,d=Math.max(45,(ex-sx)*.42);
  return `M${sx},${a.y} C${sx+d},${a.y} ${ex-d},${b.y} ${ex},${b.y}`;
 }
 const linkParts=[];
 for(const {key,from,to} of edgeInfo){
  data.costs[key].forEach((row,i)=>row.forEach((cost,j)=>{
   if(cost===null)return;
   const s=groups[from][i],t=groups[to][j];if(!s||!t)return;
   const amount=result.matrices[key]?.[i]?.[j]||0,isActive=amount>1e-8,fromP=points[s.id],toP=points[t.id];
   const g=make('g',{'class':`graph-link ${isActive?'active':'inactive'}`,'data-graph-edge':`${key}:${i}:${j}`});
   const shape=curve(fromP,toP);
   const path=make('path',{d:shape,'class':'network-edge-visible','fill':'none',stroke:isActive?'#0a9080':'#d8e5e2','stroke-width':isActive?2.5+Math.sqrt(amount/(maxValue||1))*5:1.7,'stroke-linecap':'round', 'marker-end':isActive?'url(#flowArrow)':'none'});
   const hit=make('path',{d:shape,'class':'network-edge-hit',fill:'none',stroke:'transparent','stroke-width':20,tabindex:0,role:'button','aria-label':`${s.name} 到 ${t.name}：成本 ${nfmt(cost)}，目前運送 ${nfmt(amount)}。按下可編輯`});
   g.appendChild(path);g.appendChild(hit);
   g.appendChild(make('title',{},`${s.name} → ${t.name}；運送 ${nfmt(amount)}；單位成本 ${nfmt(cost)}`));
   const open=()=>selectGraphEdge(key,i,j);
   hit.addEventListener('click',open);
   hit.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}});
   svg.appendChild(g);linkParts.push({g,fromId:s.id,toId:t.id});
   if(isActive&&active<=12){
    const labelG=make('g',{'class':'network-quantity-label'}),tx=(fromP.x+toP.x)/2,ty=(fromP.y+toP.y)/2;
    labelG.appendChild(make('rect',{x:-26,y:-13,width:52,height:24,rx:11,fill:'#e6f7f2',stroke:'#b7e5d8'}));
    labelG.appendChild(make('text',{x:0,y:3,'text-anchor':'middle',fill:'#066f62','font-size':12,'font-weight':800},nfmt(amount)));
    labelG.setAttribute('transform',`translate(${tx},${ty})`);svg.appendChild(labelG);
    linkParts[linkParts.length-1].labelG=labelG;
   }
  }));
 }
 function updateLinks(){linkParts.forEach(part=>{
  const d=curve(points[part.fromId],points[part.toId]);part.g.querySelectorAll('path').forEach(el=>el.setAttribute('d',d));
  if(part.labelG){const a=points[part.fromId],b=points[part.toId];part.labelG.setAttribute('transform',`translate(${(a.x+b.x)/2},${(a.y+b.y)/2})`);}
 });}
 const toSVG=e=>{let p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());};
 groups.forEach((group,gi)=>{
  svg.appendChild(make('text',{x:xs[gi],y:27,'text-anchor':'middle','font-size':14,fill:'#678480','font-weight':800},graphNodeTypes[kinds[gi]]));
  group.forEach(item=>{
   const p=points[item.id],g=make('g',{'class':'graph-node','data-graph-node':item.id,tabindex:0,role:'button','aria-label':`編輯${graphNodeTypes[kinds[gi]]}${item.name}`,'transform':`translate(${p.x},${p.y})`});
   g.appendChild(make('rect',{x:-78,y:-32,width:156,height:64,rx:12,fill:'#ffffff',stroke:gi===0?'#abd4c3':gi===groups.length-1?'#c3d8e3':'#b2dacf','stroke-width':2}));
   const truncated=item.name.length>17?item.name.slice(0,16)+'…':item.name;
   g.appendChild(make('text',{x:0,y:-6,'text-anchor':'middle','font-size':13,fill:'#243d3e','font-weight':800},truncated));
   const sub=kinds[gi]==='supplies'?`供應 ${nfmt(item.supply)}`:kinds[gi]==='demands'?`需求 ${nfmt(item.demand)}`:`容量 ${item.capacity===null?'不限':nfmt(item.capacity)}`;
   g.appendChild(make('text',{x:0,y:15,'text-anchor':'middle','font-size':11,fill:'#859e9c'},sub));
   g.appendChild(make('title',{},`點選編輯 ${item.name}；拖曳調整位置`));
   g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectGraphNode(kinds[gi],item.id);}});
   let drag=null;
   g.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const at=toSVG(e);drag={id:e.pointerId,x:at.x,y:at.y,originalX:points[item.id].x,originalY:points[item.id].y,moved:false};
    g.setPointerCapture(e.pointerId);
   });
   g.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const at=toSVG(e),dx=at.x-drag.x,dy=at.y-drag.y;
    if(Math.hypot(dx,dy)>5)drag.moved=true;
    if(!drag.moved)return;
    points[item.id]={x:Math.max(xs[gi]-95,Math.min(xs[gi]+95,drag.originalX+dx)),y:Math.max(70,Math.min(height-46,drag.originalY+dy))};
    cache[item.id]={...points[item.id]};g.setAttribute('transform',`translate(${points[item.id].x},${points[item.id].y})`);updateLinks();
   });
   g.addEventListener('pointerup',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const wasMoved=drag.moved;drag=null;
    if(g.hasPointerCapture(e.pointerId))g.releasePointerCapture(e.pointerId);
    if(!wasMoved)selectGraphNode(kinds[gi],item.id);
   });
   g.addEventListener('pointercancel',()=>{drag=null;});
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
  coverage_better:'需求服務改善',cost_better:'成本降低',
  coverage_worse:'服務水準下降',cost_worse:'成本增加',same:'指標不變'
};
function sensitivityInvalidated(){
  analysisCache=null;analysisCacheVersion=-1;scenarioPreview=null;scenarioPreviewVersion=-1;
  if($('#analysis-output'))$('#analysis-output').innerHTML='<p class="analysis-explain">資料已修改，分析結果已失效。請等候重新求解後，再執行敏感度分析。</p>';
  if($('#scenario-output'))$('#scenario-output').innerHTML='';
}
function adjustmentTargets(){
  const targets=[];
  for(const s of data.supplies)targets.push({label:`供應量｜${s.name}`,kind:'supply',id:s.id,original:s.supply});
  for(const d of data.demands)targets.push({label:`需求量｜${d.name}`,kind:'demand',id:d.id,original:d.demand});
  if(data.mode==='transshipment')for(const t of data.hubs){targets.push({label:`轉運容量｜${t.name}`,kind:'capacity',id:t.id,original:t.capacity});}
  for(const stage of graphStages()){
    const [src,dst]=graphSides(stage);
    data.costs[stage].forEach((line,i)=>line.forEach((cost,j)=>targets.push({
      label:`路線運費｜${src[i].name} → ${dst[j].name}${cost===null?'（目前停用）':''}`,
      kind:'route_cost',stage,source_id:src[i].id,target_id:dst[j].id,original:cost
    })));
  }
  return targets;
}
function analysisMetricChange(delta){return `${delta>0?'+':''}${nfmt(delta)}`;}
function analysisScenarioSummary(item){
  if(!item.ok)return `<span class="analysis-invalid">不可行：${h(item.error)}</span>`;
  return `<span class="${item.quality==='coverage_better'||item.quality==='cost_better'?'analysis-positive':''}">成本 ${nfmt(item.after.cost)}（${analysisMetricChange(item.cost_change)}）<br>缺口 ${nfmt(item.after.shortage)}（${analysisMetricChange(item.shortage_change)}）</span>`;
}
function sensitivityReportMarkup(a){
  const diffLabel=(x)=>x>0?'增加':x<0?'降低':'沒有變化';
  return `<div class="analysis-explain">已將每個條件獨立調整約 ±${nfmt(a.percent)}%，並完整重新求解。供應量或成本從 0 起算時，正向測試使用 +1 單位。</div>
   <div class="analysis-mini-kpis"><span>基準總運費 <b>${nfmt(a.baseline.cost)}</b></span><span>基準總缺口 <b>${nfmt(a.baseline.shortage)}</b></span><span>分析參數 <b>${a.rows.length} 項</b></span></div>
   <h4 class="analysis-subheading">系統找到的調整方向</h4>
   ${a.suggestions.length?`<div class="advice-list">${a.suggestions.map((s,i)=>`<div class="advice-row"><div class="advice-rank">${i+1}</div><div class="advice-body"><div class="advice-name">${h(s.label)}</div><div class="advice-tags"><span class="analysis-tag">${s.category==='negotiation'?'議價假設':'供需／容量調整'}</span><span class="analysis-tag">${analysisQualityLabels[s.quality]||''}</span></div><p>新缺口 <b>${nfmt(s.after.shortage)}</b>（變動 ${analysisMetricChange(s.shortage_change)}）；新運費 <b>${nfmt(s.after.cost)}</b>（變動 ${analysisMetricChange(s.cost_change)}）。</p><p class="analysis-caveat">${h(s.note)}</p></div><button type="button" class="button button-ghost button-small" data-suggestion-apply="${i}">套用情境</button></div>`).join('')}</div>`:
   '<p class="analysis-explain">測試幅度內沒有找到能改善目前服務目標或運費的單一條件調整；原模型本身已是最優解。你仍可透過下方情境試算探索其他條件。</p>'}
   <details class="analysis-details"><summary>查看逐項敏感度測試表（${a.rows.length} 個條件）</summary><div class="table-wrap"><table class="data-table analysis-table"><thead><tr><th>測試項目</th><th>原始值</th><th>增加情境</th><th>減少情境</th></tr></thead><tbody>${a.rows.map(row=>`<tr><th>${h(row.label)}</th><td>${nfmt(row.original)}</td><td>${analysisScenarioSummary(row.plus)}</td><td>${analysisScenarioSummary(row.minus)}</td></tr>`).join('')}</tbody></table></div></details>
   <p class="analysis-caveat">${h(a.note)} 各情境一次只調整一個輸入，並未計算追加貨源、擴建設備或談判取得折扣的實際費用。</p>`;
}
function scenarioPreviewMarkup(p){
  const c=p.scenario;
  if(!c.ok)return `<p class="analysis-invalid">${h(c.label)}：${h(c.error)}</p>`;
  const old=p.baseline,now=c.after;
  const levels=Object.keys(priorityLabels).map(k=>`${priorityLabels[k]}優先缺口 ${nfmt(old.priority_shortage[k])} → ${nfmt(now.priority_shortage[k])}`).join(' · ');
  return `<div class="scenario-preview"><p><strong>${h(c.label)}</strong></p><div class="analysis-mini-kpis"><span>運費 <b>${nfmt(old.cost)} → ${nfmt(now.cost)}</b></span><span>缺口 <b>${nfmt(old.shortage)} → ${nfmt(now.shortage)}</b></span></div><p class="analysis-caveat">${levels}</p><p>${h(analysisQualityLabels[c.quality])}。這是重新求解的假設結果，尚未修改原始題目。</p><button type="button" class="button button-primary button-small" data-scenario-apply>確認套用到網路圖</button></div>`;
}
function sensitivityPanelMarkup(){
  const targets=adjustmentTargets();
  return `<div class="panel analysis-panel" id="sensitivity-panel"><div class="matrix-title"><div><h3>敏感度分析與改善建議 <span class="graph-version">NEW · v3</span></h3><p class="graph-subtitle">逐項變更供需、容量及運費，完整重新求解，找出有幫助的調整方向。</p></div></div>
  <div class="analysis-toolbar"><label>分析變動幅度 <select id="analysis-percent">${[5,10,20,30].map(v=>`<option value="${v}" ${analysisPercent===v?'selected':''}>±${v}%</option>`).join('')}</select></label><button type="button" class="button button-primary button-small" data-analysis-run>產生敏感度分析與建議</button></div>
  <div id="analysis-output">${analysisCache&&analysisCacheVersion===graphSolveVersion?sensitivityReportMarkup(analysisCache):'<p class="analysis-explain">按下「產生敏感度分析與建議」，比較目前最佳解與不同條件變更後的新最佳解。</p>'}</div>
  <div class="scenario-builder"><h4>自己模擬一項調整</h4><p class="analysis-explain">試填新的供應量、需求量、轉運容量或單位運費；先預覽效果，再決定是否修改題目。停用的路線可填新運價重新啟用。</p><div class="scenario-controls"><label>想要調整的條件<select id="scenario-target">${targets.map((x,i)=>`<option value="${i}">${h(x.label)}</option>`).join('')}</select></label><label>新數值<input type="number" id="scenario-new-value" min="0" step="any" value="${h(targets[0]?.original??0)}"/></label><button type="button" class="button button-ghost button-small" data-scenario-preview>試算新方案</button></div><div id="scenario-output"></div></div></div>`;
}
async function runSensitivity(){
  if(!lastResult||analysisPending||graphHasPendingChanges)return;
  const beforeVersion=graphSolveVersion;
  const btn=$('[data-analysis-run]'),output=$('#analysis-output');
  analysisPercent=Number($('#analysis-percent')?.value||10);
  if(btn){btn.disabled=true;btn.textContent='分析計算中…';}
  if(output)output.innerHTML='<p class="analysis-explain">正在逐一重新求解各項情境…</p>';
  analysisPending=true;
  try{
    const resp=await api('/api/analyze',{problem:deepcopy(data),percent:analysisPercent});
    if(beforeVersion!==graphSolveVersion||currentStep!==4)return;
    analysisCache=resp.analysis;analysisCacheVersion=beforeVersion;
    if($('#analysis-output'))$('#analysis-output').innerHTML=sensitivityReportMarkup(resp.analysis);
  }catch(e){if(beforeVersion===graphSolveVersion&&$('#analysis-output'))$('#analysis-output').innerHTML=`<p class="analysis-invalid">${h(e.message)}</p>`;}
  finally{analysisPending=false;if(btn){btn.disabled=false;btn.textContent='產生敏感度分析與建議';}}
}
async function runScenarioPreview(change){
  if(!lastResult||graphHasPendingChanges)return;
  const beforeVersion=graphSolveVersion;
  const out=$('#scenario-output');if(out)out.innerHTML='<p class="analysis-explain">正在重新求解新情境…</p>';
  try{
    const r=await api('/api/scenario',{problem:deepcopy(data),change});
    if(beforeVersion!==graphSolveVersion||currentStep!==4)return;
    scenarioPreview=r.preview;scenarioPreviewVersion=beforeVersion;
    if($('#scenario-output'))$('#scenario-output').innerHTML=scenarioPreviewMarkup(r.preview);
  }catch(e){if(beforeVersion===graphSolveVersion&&out)out.innerHTML=`<p class="analysis-invalid">${h(e.message)}</p>`;}
}
function applyScenarioChange(change){
  if(!change||graphHasPendingChanges)return;
  makeGraphChange(()=>{
    if(change.kind==='route_cost'){
      const [src,dst]=graphSides(change.stage);
      const i=src.findIndex(x=>x.id===change.source_id),j=dst.findIndex(x=>x.id===change.target_id);
      if(i!==-1&&j!==-1)data.costs[change.stage][i][j]=Number(change.value);
    }else{
      const mapping={supply:['supplies','supply'],demand:['demands','demand'],capacity:['hubs','capacity']};
      const [key,field]=mapping[change.kind]||[];
      const obj=data[key]?.find(x=>x.id===change.id);
      if(obj)obj[field]=Number(change.value);
    }
  });
}

function renderResult(r){
 const result=$('#result-container');
 const focusState=focusGraphRemember();
 const kpis=[['總運輸成本',nfmt(r.objective),'本次求解最佳值'],['實際配送量',nfmt(r.total_delivered),`供應量 ${nfmt(r.total_supply)}`],['未滿足需求',nfmt(r.total_shortage),`總需求 ${nfmt(r.total_demand)}`],['需求滿足率',`${nfmt(r.fulfillment_rate)}%`,'所有需求點合計']];
 const matrices=data.mode==='transport'?resultMatrix('direct',data.supplies,data.demands,r.matrices):
  resultMatrix('source_hub',data.supplies,data.hubs,r.matrices)+resultMatrix('hub_demand',data.hubs,data.demands,r.matrices);
 result.innerHTML=`<div class="results-kpis">${kpis.map(([l,v,s],i)=>`<div class="kpi ${i===0?'primary':''}"><span>${l}</span><strong>${v}</strong><small>${s}</small></div>`).join('')}</div>
 <div class="result-columns"><div class="panel"><h3>各優先等級配送情況</h3><div class="table-wrap"><table class="data-table" style="min-width:320px"><thead><tr><th>等級</th><th>需求</th><th>已送達</th><th>缺口</th></tr></thead><tbody>${r.priorities.map(g=>`<tr><td><span class="badge ${g.priority}">${priorityLabels[g.priority]}</span></td><td>${nfmt(g.demand)}</td><td>${nfmt(g.delivered)}</td><td>${nfmt(g.shortage)}</td></tr>`).join('')}</tbody></table></div></div>
 <div class="panel"><h3>求解說明</h3><div class="result-note">${data.strategy==='priority'?'採字典序最佳化，依高 → 中 → 低優先等級最小化缺口，再求最低運費。':'先最大化總配送量，再於相同配送量條件下最小化運費。'}<br/>所有數量為連續型（非負）變數；結果可能出現小數。</div><ul class="bullet-lines">${r.stages.map(s=>`<li>${s.group==='all'?'全體需求':priorityLabels[s.group]+'優先群組'}最小缺口：<strong>${nfmt(s.min_shortage)}</strong></li>`).join('')}</ul></div></div>
 <div class="panel graph-editor-panel"><div class="matrix-title graph-panel-heading"><div><h3>可編輯運輸網路圖 <span class="graph-version">NEW · v2</span></h3><p class="graph-subtitle">點選圖中節點或路線修改條件；資料變更後會自動重新求解。</p></div><div class="graph-toolbar"><button type="button" class="button button-ghost button-small" data-graph-add="supplies">＋供應點</button>${data.mode==='transshipment'?'<button type="button" class="button button-ghost button-small" data-graph-add="hubs">＋轉運點</button>':''}<button type="button" class="button button-ghost button-small" data-graph-add="demands">＋需求點</button><button type="button" class="button button-ghost button-small" data-graph-new-route>＋新增路線</button><button type="button" class="button button-ghost button-small" data-graph-undo ${graphHistory.length?'':'disabled'}>↶ 復原</button><button type="button" class="button button-primary button-small" data-graph-recalc>重新計算 ↻</button></div></div><div class="graph-status-line"><span id="graph-live-status" class="graph-live-status ready" role="status">最新最佳解</span><div class="graph-legend"><span><i class="legend-line"></i>有運送量</span><span><i class="legend-line muted"></i>啟用但未使用</span></div></div><div id="graph-live-alert" class="graph-live-alert hidden" role="alert"></div><div class="graph-workspace"><div class="graph-canvas"><div id="graph-container"></div><div class="graph-canvas-hint">操作提示：點選線條修改運費｜點選節點修改數值｜拖曳節點調整位置</div></div><aside class="graph-inspector" id="graph-inspector" aria-label="節點及路線編輯"></aside></div><p class="graph-footer-note">圖上的運送量由最佳化求解器決定；要調整配置，請修改供需、優先順序、運費或路線可用性。在圖上新增的節點初始沒有連線，請使用「＋新增路線」設定運費後啟用。</p></div>
 ${sensitivityPanelMarkup()}
 <div class="section-heading" style="margin-top:24px"><div><h2>詳細運送配置</h2><p>各路線的運送量會自動整理成矩陣。</p></div></div>${matrices}
 <div class="result-columns"><div class="panel"><h3>需求點滿足情況</h3><div class="table-wrap"><table class="data-table" style="min-width:420px"><thead><tr><th>需求點</th><th>優先</th><th>已送達 / 需求</th><th>滿足率</th></tr></thead><tbody>${r.demands.map(d=>`<tr><th>${h(d.name)}</th><td><span class="badge ${d.priority}">${priorityLabels[d.priority]}</span></td><td>${nfmt(d.delivered)} / ${nfmt(d.demand)}</td><td><div class="progress"><span style="width:${Math.min(100,Math.max(0,d.rate))}%"></span></div><small>${nfmt(d.rate)}%</small></td></tr>`).join('')}</tbody></table></div></div>
 <div class="panel"><h3>運輸成本明細</h3><div class="cost-list">${r.cost_breakdown.length?r.cost_breakdown.map(b=>`<div class="cost-line"><div><b>${h(b.from)} → ${h(b.to)}</b><small>${nfmt(b.quantity)} × ${nfmt(b.unit_cost)}</small></div><strong>${nfmt(b.cost)}</strong></div>`).join(''):'<div class="result-note">沒有實際運送路線。</div>'}</div><div style="display:flex;justify-content:space-between;padding-top:13px;font-size:13px"><b>總成本</b><strong style="color:var(--teal);font-size:20px">${nfmt(r.objective)}</strong></div></div></div>
 ${r.hubs.length?`<div class="panel"><h3>轉運站流量守恆檢查</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>轉運站</th><th>流入量</th><th>流出量</th><th>檢查</th></tr></thead><tbody>${r.hubs.map(g=>`<tr><th>${h(g.name)}</th><td>${nfmt(g.inflow)}</td><td>${nfmt(g.outflow)}</td><td style="color:#087e73;font-weight:800">${Math.abs(g.inflow-g.outflow)<1e-6?'✓ 通過':'請檢查'}</td></tr>`).join('')}</tbody></table></div></div>`:''}`;
 $('#graph-container').appendChild(resultNetwork(r));
 renderInspector();markGraphSelection();focusGraphRestore(focusState);
}
function changeStateInput(target){
 const key=target.dataset.node;
 if(key){
  const found=data[key].find(x=>x.id===target.dataset.id);if(!found)return;
  const field=target.dataset.field;const value=target.value;
  found[field]=(field==='name'||field==='priority')?value:(field==='capacity'&&value==='')?null:(value===''?'':Number(value));
  selectedExample='';invalidate();return;
 }
 const stage=target.dataset.cost;
 if(stage){data.costs[stage][Number(target.dataset.i)][Number(target.dataset.j)] = target.value===''?'':Number(target.value);selectedExample='';invalidate();}
}
document.addEventListener('change',e=>{
 if(e.target.id==='analysis-percent'){analysisPercent=Number(e.target.value);return;}
 if(e.target.id==='scenario-target'){
  const target=adjustmentTargets()[Number(e.target.value)];const input=$('#scenario-new-value');
  if(input)input.value=target?.original??0;
  if($('#scenario-output'))$('#scenario-output').innerHTML='';
  scenarioPreview=null;
  return;
 }
 const el=e.target;
 if(el.dataset.graphNodeField!==undefined){changeGraphNodeField(el);return;}
 if(el.dataset.graphEdgeCost!==undefined){changeGraphEdgeCost(el);return;}
 if(el.dataset.graphEdgeEnabled!==undefined){toggleGraphEdge(el);return;}
 if(el.dataset.graphBuilder!==undefined){
  const field=el.dataset.graphBuilder;
  graphDraft[field]=(field==='stage'?el.value:field==='cost'?el.value:Number(el.value));
  if(field==='stage'){graphDraft.i=0;graphDraft.j=0;graphDraft.cost=data.costs[graphDraft.stage]?.[0]?.[0]??graphDisabledCostCache[graphRouteKey(graphDraft.stage,0,0)]??0;renderInspector();}
  else if(field==='i'||field==='j'){const i=Number(graphDraft.i),j=Number(graphDraft.j);graphDraft.cost=data.costs[graphDraft.stage]?.[i]?.[j]??graphDisabledCostCache[graphRouteKey(graphDraft.stage,i,j)]??0;renderInspector();}
 }
});
document.addEventListener('input',e=>{if(e.target.matches('[data-node], [data-cost]'))changeStateInput(e.target);});
document.addEventListener('change',e=>{
 if(e.target.matches('[data-node], [data-cost]'))changeStateInput(e.target);
 if(e.target.dataset.toggleCost){
  const target=e.target,stage=target.dataset.toggleCost,i=Number(target.dataset.i),j=Number(target.dataset.j);
  data.costs[stage][i][j]=target.checked?null:0;
  selectedExample='';invalidate();renderMatrices();
 }
});
document.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn)return;
 if(btn.dataset.analysisRun!==undefined){runSensitivity();return;}
 if(btn.dataset.scenarioPreview!==undefined){
  const target=adjustmentTargets()[Number($('#scenario-target')?.value)];
  const input=$('#scenario-new-value');
  if(!target||!input||input.value.trim()===''||!Number.isFinite(Number(input.value))||Number(input.value)<0){
    if($('#scenario-output'))$('#scenario-output').innerHTML='<p class="analysis-invalid">請輸入大於或等於 0 的數值。</p>';
    return;
  }
  const {label,original,...fields}=target;
  runScenarioPreview({...fields,value:Number(input.value)});return;
 }
 if(btn.dataset.scenarioApply!==undefined){
  if(scenarioPreview?.scenario?.ok&&scenarioPreviewVersion===graphSolveVersion)applyScenarioChange(scenarioPreview.scenario.change);
  return;
 }
 if(btn.dataset.suggestionApply!==undefined){
  if(analysisCacheVersion===graphSolveVersion){const s=analysisCache?.suggestions?.[Number(btn.dataset.suggestionApply)];if(s)applyScenarioChange(s.change);}
  return;
 }
 if(btn.dataset.graphAdd){addNode(btn.dataset.graphAdd,true);return;}
 if(btn.dataset.graphNewRoute!==undefined || btn.dataset.graphEditOther!==undefined){
  const first=graphStages()[0];graphDraft={stage:first,i:0,j:0,cost:data.costs[first][0][0]??graphDisabledCostCache[graphRouteKey(first,0,0)]??0};
  graphSelection={type:'builder'};renderInspector();markGraphSelection();return;
 }
 if(btn.dataset.graphUndo!==undefined){graphUndo();return;}
 if(btn.dataset.graphRecalc!==undefined){solveGraphNow();return;}
 if(btn.dataset.graphDeleteNode!==undefined){if(graphSelection?.type==='node')removeNode(graphSelection.key,graphSelection.id,true);return;}
 if(btn.dataset.graphSaveRoute!==undefined){saveGraphRoute();return;}
 if(btn.dataset.step)go(btn.dataset.step);
 else if(btn.dataset.next)go(btn.dataset.next);
 else if(btn.dataset.example)loadExample(btn.dataset.example);
 else if(btn.dataset.mode){data.mode=btn.dataset.mode;invalidate();selectedExample='';renderSettings();renderNodeEditors();renderMatrices();}
 else if(btn.dataset.strategy){data.strategy=btn.dataset.strategy;invalidate();selectedExample='';renderSettings();}
 else if(btn.dataset.policy){data.supply_policy=btn.dataset.policy;invalidate();selectedExample='';renderSettings();}
 else if(btn.dataset.add)addNode(btn.dataset.add);
 else if(btn.dataset.remove)removeNode(btn.dataset.remove,btn.dataset.id);
});
$('#dismiss-notice').addEventListener('click',clearNotice);
$('#reset-example').addEventListener('click',()=>loadExample('walsh'));
$('#solve-button').addEventListener('click',runSolver);
$('#print-button').addEventListener('click',()=>window.print());
async function bootstrap(){
 try{
  const response=await fetch('/api/examples');if(!response.ok)throw new Error('範例讀取失敗');
  examples=await response.json();loadExample('walsh');
 }catch(e){notice('讀取範例資料失敗，請重新整理頁面並確認後端伺服器正在執行。');}
}
bootstrap();
