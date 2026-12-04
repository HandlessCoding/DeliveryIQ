(() => {
  "use strict";
  const $=id=>document.getElementById(id), data=window.DELIVERY_OPS;
  if(!data?.daily){ $("missing").hidden=false; return; }
  const names={AC:"Acre",AL:"Alagoas",AM:"Amazonas",AP:"Amapá",BA:"Bahia",CE:"Ceará",
    DF:"Federal District",ES:"Espírito Santo",GO:"Goiás",MA:"Maranhão",MG:"Minas Gerais",
    MS:"Mato Grosso do Sul",MT:"Mato Grosso",PA:"Pará",PB:"Paraíba",PE:"Pernambuco",
    PI:"Piauí",PR:"Paraná",RJ:"Rio de Janeiro",RN:"Rio Grande do Norte",RO:"Rondônia",
    RR:"Roraima",RS:"Rio Grande do Sul",SC:"Santa Catarina",SE:"Sergipe",SP:"São Paulo",TO:"Tocantins"};
  const dates=Object.keys(data.daily).sort(), states=[...new Set(dates.flatMap(d=>data.daily[d].map(x=>x[0])))];
  const day=$("day"), selected=$("state"), all=$("all");
  const fmt=new Intl.NumberFormat("en-US"), pct=v=>v==null?"—":(v*100).toFixed(1)+"%";
  const num=v=>v==null?"—":fmt.format(v), excess=v=>v==null?"—":(v>0?"+":"")+v.toFixed(1);
  const nice=new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
  const dateLabel=d=>nice.format(new Date(d+"T00:00:00Z"));
  function node(tag,text,className){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(className)n.className=className;return n;}
  const put=(id,txt)=>{$(id).textContent=txt;};
  function row(target,cols, active=false){
    const tr=node("tr",null,active?"active":null);
    cols.forEach((v,i)=>{const cell=node(i===0?"th":"td");
      if(i===0)cell.scope="row";
      if(v instanceof Node)cell.append(v);else cell.textContent=v; tr.append(cell);});
    $(target).append(tr);
  }
  function stateButton(s) {
    const button=node("button",names[s]||s,"state-button");button.type="button";
    button.addEventListener("click",()=>{selected.value=s;clearAlertCheck();render();selected.focus();});
    return button;
  }
  for(const s of states.sort((a,b)=>(names[a]||a).localeCompare(names[b]||b)))selected.add(new Option(names[s]||s,s));
  day.min=dates[0];day.max=dates.at(-1);
  let position=Math.max(0,dates.indexOf(data.focus[0])-1);
  selected.value=data.focus[1];
  function clearAlertCheck(){ $("alert-check").replaceChildren(); }
  function setDate(i){
    position=Math.max(0,Math.min(dates.length-1,i));
    clearAlertCheck(); render();
  }
  function checkAlert(){
    const d=dates[position], s=selected.value, dest=names[s]||s, box=$("alert-check");
    const r=data.daily[d].find(x=>x[0]===s);
    let message, type="neutral";
    if(!s){
      message="Select a destination to check for an alert.";
    } else if(r?.[8]){
      type="found";
      message="Alert found for "+dest+" on "+dateLabel(d)+": "+num(r[2])+
        " of "+num(r[1])+" recently due orders were overdue ("+pct(r[2]/r[1])+").";
    } else {
      message="No alert for "+dest+" on "+dateLabel(d)+".";
      if(!r) message+=" No orders due in the replay window.";
      else if(r[7]) message+=" The state was flagged, but its seven-day cooldown suppressed a repeat alert.";
      else if(r[1]<80||r[10]<240||r[11]!==4) message+=" There wasn’t enough comparison data to flag this state.";
    }
    box.replaceChildren(node("p",message,"alert-result alert-"+type));
  }
  function status(r){
    if(r[8])return node("span","New alert","status-new");
    if(r[7])return node("span","Flagged","status-flag");
    if(r[1]<80||r[10]<240||r[11]!==4)return "Low sample";
    return "No flag";
  }
  function detail(current,rows){
    const r=rows.find(x=>x[0]===selected.value);
    const selectedState=names[selected.value]||selected.value;
    $("history").replaceChildren();
    $("triage-alert").hidden = !r?.[8];
    $("stage").hidden=!r; $("trend").hidden=!r;
    if(!r){
      put("detail-title",selectedState||"Select a destination");
      put("detail-summary",selectedState?"No recent deliveries due for this date.":"Choose a state or click a destination in the queue.");
      put("recommendation","");put("reference","");return;
    }
    put("detail-title",names[r[0]]||r[0]);
    const badge=status(r);
    const label=typeof badge==="string"?badge:badge.textContent;
    put("detail-summary",label+" · "+num(r[2])+" of "+num(r[1])+" recently due orders still overdue ("+pct(r[2]/r[1])+").");
    put("pre",num(r[3]));put("post",num(r[4]));
    put("recommendation",r[9]||"The state did not meet the alert rule on this date. Review the baseline and recent rates before escalating.");
    put("reference","Baseline: "+pct(r[5])+" from "+num(r[10])+" recently due orders across "+r[11]+" reference windows. Estimated excess: "+excess(r[6])+" orders.");
    for(const d of dates.slice(Math.max(0,position-6),position+1).reverse()){
      const match=data.daily[d].find(x=>x[0]===selected.value);
      row("history",[dateLabel(d),match?num(match[1]):"—",match?pct(match[2]/match[1]):"—"],d===current);
    }
  }
  function render(){
    const current=dates[position],rows=data.daily[current];
    day.value=current;$("previous").disabled=position===0;$("next").disabled=position===dates.length-1;
    const due=rows.reduce((a,r)=>a+r[1],0),overdue=rows.reduce((a,r)=>a+r[2],0),flags=rows.filter(r=>r[7]).length;
    put("due",num(due));put("overdue",num(overdue));put("rate",pct(due?overdue/due:null));put("flagged",num(flags));
    put("announcement",dateLabel(current)+": "+flags+" destinations flagged.");
    $("queue").replaceChildren();
    const queue=rows.filter(r=>r[7]||all.checked).sort((a,b)=>Number(b[7])-Number(a[7])||(b[6]??-Infinity)-(a[6]??-Infinity)||a[0].localeCompare(b[0]));
    if(!queue.length) row("queue",["No states flagged","—","—","—","View all states to inspect"]);
    for(const r of queue)row("queue",[stateButton(r[0]),num(r[2]),pct(r[2]/r[1]),excess(r[6]),status(r)],r[0]===selected.value);
    detail(current,rows);
    document.dispatchEvent(new CustomEvent("deliveryiq:replay"));
  }
  $("previous").addEventListener("click",()=>setDate(position-1));
  $("next").addEventListener("click",()=>setDate(position+1));
  day.addEventListener("change",()=>{const i=dates.indexOf(day.value);if(i>=0)setDate(i);else render();});
  selected.addEventListener("change",()=>{clearAlertCheck();render();});
  all.addEventListener("change",render);
  $("check-alert").addEventListener("click",checkAlert);
  $("triage-alert").addEventListener("click", event => {
    const date = dates[position], state = selected.value;
    if (!data.daily[date].some(row => row[0] === state && row[8])) return;
    event.preventDefault();
    window.location.hash = "incidents";
    document.dispatchEvent(new CustomEvent("deliveryiq:triage", {detail:{date,state}}));
  });
  for(const [key,label] of [["relative","Adaptive state baseline"],["fixed","Fixed rate threshold"]]){
    const e=data.evaluation[key].holdout;
    row("comparison",[label,e.detected+" / "+e.planted,e.historical_notifications+" ("+e.notifications_per_week+"/week)",
      e.median_days_to_alert==null?"—":e.median_days_to_alert+" days"]);
  }
  $("check-toggle").addEventListener("click",()=>{
    const open=$("audit").hidden;$("audit").hidden=!open;
    $("check-toggle").setAttribute("aria-expanded",String(open));
    $("check-toggle").textContent=open?"Hide recorded refresh evidence":"Show recorded refresh evidence";
  });
  const latest=data.refresh[0], published=data.refresh.filter(r=>r[0]==="published");
  const audit=$("audit-metrics");
  audit.append(node("p",latest?.[0]==="rejected"?"Latest attempt: REJECTED":("Latest attempt: "+(latest?.[0]||"unknown"))));
  if(published.length){
    audit.append(node("p",num(published[0][1])+" state-day rows retained from the last successful replay."));
    const line=node("p","Published fingerprint: ");
    line.append(node("code",published[0][2]));audit.append(line);
    if(published.length>=2&&published[0][2]===published[1][2])audit.append(node("p","Two successful refreshes matched byte for byte for the exported snapshot records."));
  }
  const rule=data.evaluation.relative.holdout.rule;
  $("scope").textContent+=" Alerts require at least "+(100*rule.threshold).toFixed(0)+" percentage points above baseline and "+rule.min_excess+" excess orders.";
  render();
})();