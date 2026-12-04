(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const rows = window.DELIVERY_DATA;
  if (!Array.isArray(rows) || !rows.length) { $("data-error").hidden = false; return; }
  const stateNames = {
    AC:"Acre", AL:"Alagoas", AM:"Amazonas", AP:"Amapá", BA:"Bahia", CE:"Ceará",
    DF:"Federal District", ES:"Espírito Santo", GO:"Goiás", MA:"Maranhão", MG:"Minas Gerais",
    MS:"Mato Grosso do Sul", MT:"Mato Grosso", PA:"Pará", PB:"Paraíba", PE:"Pernambuco",
    PI:"Piauí", PR:"Paraná", RJ:"Rio de Janeiro", RN:"Rio Grande do Norte", RO:"Rondônia",
    RR:"Roraima", RS:"Rio Grande do Sul", SC:"Santa Catarina", SE:"Sergipe", SP:"São Paulo", TO:"Tocantins"
  };
  const stateText = (code) => stateNames[code] || code;
  const monthFormat = new Intl.DateTimeFormat("en", {month:"short", year:"numeric", timeZone:"UTC"});
  const monthText = (value) => monthFormat.format(new Date(value + "-01T00:00:00Z"));
  const number = new Intl.NumberFormat("en-US");
  const count = (n) => number.format(n);
  const rate = (n, d) => d ? (100*n/d).toFixed(2) + "%" : "—";
  const states = [...new Set(rows.map((row) => row[0]))].sort((a,b) => stateText(a).localeCompare(stateText(b)));
  const months = [...new Set(rows.map((row) => row[1]).filter(Boolean))].sort();
  const state = $("state"), month = $("month"), rank = $("rank"), more = $("more");
  for (const s of states) state.add(new Option(stateText(s),s));
  for (const m of months) month.add(new Option(monthText(m),m));
  let expanded = false;
  const empty = () => [0,0,0,0];
  function accumulate(bucket,row) { for (let i=0; i<4; i++) bucket[i] += row[i+2]; }
  function add(map,key,row) {
    if (!map.has(key)) map.set(key,empty());
    accumulate(map.get(key),row);
  }
  function appendRow(tbody,values,highlight=false) {
    const tr = document.createElement("tr");
    if(highlight) tr.dataset.rio = "true";
    values.forEach((value,i) => {
      const cell = document.createElement(i === 0 ? "th" : "td");
      if(i === 0) cell.scope = "row";
      cell.textContent = value;
      tr.append(cell);
    });
    tbody.append(tr);
  }
  function note(parent,text) {
    const p = document.createElement("p");
    p.className = "note"; p.textContent=text; parent.append(p);
  }
  function draw(series) {
    const container = $("trend");
    const tbody = $("trend-table").tBodies[0];
    container.replaceChildren();
    tbody.replaceChildren();
    if(!series.length) { note(container,"No eligible deliveries for this selection."); return; }
    const ns="http://www.w3.org/2000/svg";
    function el(tag,attrs={},s="") {
      const node=document.createElementNS(ns,tag);
      for(const [name,val] of Object.entries(attrs)) node.setAttribute(name,val);
      if(s) node.textContent=s;
      return node;
    }
    const w=550,h=245,left=48,right=15,top=20,bottom=41,base=h-bottom;
    const svg=el("svg",{class:"chart",viewBox:"0 0 "+w+" "+h,role:"img","aria-label":"Monthly late rate line chart; full counts are available below"});
    const maxRaw=Math.max(...series.map(([,a])=>100*a[1]/a[0]));
    const step=maxRaw>40?20:maxRaw>20?10:maxRaw>8?5:maxRaw>4?2:1;
    const max=Math.max(step,Math.ceil(maxRaw/step)*step);
    for(let k=0;k<=max;k+=step) {
      const y=base-(base-top)*k/max;
      svg.append(el("line",{class:"grid",x1:left,y1:y,x2:w-right,y2:y}),
                 el("text",{x:left-8,y:y+4,"text-anchor":"end"},k+"%"));
    }
    const gap=(w-left-right)/(Math.max(1,series.length-1));
    const points=series.map(([m,a],i)=>{
      appendRow(tbody,[monthText(m),count(a[0]),rate(a[1],a[0])]);
      return [series.length===1?(left+w-right)/2:left+gap*i,base-(base-top)*(100*a[1]/a[0])/max];
    });
    if(points.length>1) {
      const plotted=points.map((point)=>point.join(",")).join(" ");
      svg.append(el("polygon",{class:"area",points:points[0][0]+","+base+" "+plotted+" "+points.at(-1)[0]+","+base}),
                 el("polyline",{class:"line",points:plotted}));
    }
    const labelIndexes=new Set(series.length<5?series.map((_,i)=>i):[1,Math.floor(series.length/2),series.length-2]);
    points.forEach(([x,y],i)=>{
      const [m,a]=series[i],dot=el("circle",{cx:x,cy:y,r:series.length===1?5:3.6});
      dot.append(el("title",{},monthText(m)+": "+rate(a[1],a[0])+" · "+count(a[0])+" eligible"));
      svg.append(dot);
      if(labelIndexes.has(i)) svg.append(el("text",{x,y:h-12,"text-anchor":"middle"},monthText(m)));
    });
    container.append(svg);
  }
  function render() {
    const stats=empty(), monthMap=new Map(), stateMap=new Map();
    for(const row of rows) {
      if ((state.value && row[0]!==state.value) || (month.value && row[1]!==month.value)) continue;
      accumulate(stats,row); add(stateMap,row[0],row);
      if(row[1]) add(monthMap,row[1],row);
    }
    const [eligible,late,undelivered,badDates]=stats;
    $("eligible").textContent=count(eligible);
    $("late").textContent=count(late);
    $("rate").textContent=rate(late,eligible);
    $("excluded").textContent=count(undelivered+badDates);
    $("excluded-note").textContent=count(undelivered)+" not delivered · "+count(badDates)+" dates unusable";
    $("selection").textContent=(state.value?stateText(state.value):"All states")+", "+
      (month.value?monthText(month.value):"all months")+": "+count(eligible)+" eligible, "+count(late)+" late.";
    const order=[...stateMap].filter(([,a])=>a[0])
      .sort(([sa,a],[sb,b])=>(rank.value==="rate" ? b[1]/b[0]-a[1]/a[0] : b[1]-a[1]) || b[0]-a[0] || sa.localeCompare(sb));
    const dest=$("ranking").tBodies[0];
    dest.replaceChildren();
    for(const [s,a] of expanded?order:order.slice(0,7)) appendRow(dest,[stateText(s),count(a[1]),rate(a[1],a[0]),count(a[0])],s==="RJ");
    if(!order.length) appendRow(dest,["No data","—","—","—"]);
    more.hidden=order.length<=7;
    more.setAttribute("aria-expanded",String(expanded));
    more.textContent=expanded?"Show top seven":"Show all states";
    draw([...monthMap].filter(([,a])=>a[0]).sort(([a],[b])=>a.localeCompare(b)));
  }
  for(const filter of [state,month,rank]) filter.addEventListener("change",render);
  $("reset").addEventListener("click",()=>{state.value="";month.value="";rank.value="late";expanded=false;render();});
  more.addEventListener("click",()=>{expanded=!expanded;render();});
  $("focus-rio").addEventListener("click",()=>{state.value="RJ";month.value="";expanded=false;render();state.focus();});
  render();
})();