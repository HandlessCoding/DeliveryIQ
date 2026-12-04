(() => {
  "use strict";
  const $=id=>document.getElementById(id), lag=window.DELIVERY_LAG;
  if(!lag || !lag.simulated) { $("lag-unavailable").hidden=false; return; }
  const number=new Intl.NumberFormat("en-US"), percent=n=>(100*n).toFixed(1)+"%";
  const dateLabel=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
  const date=(s)=>dateLabel.format(new Date(s+"T00:00:00Z"));
  const state={"RJ":"Rio de Janeiro"}[lag.state]||lag.state;
  const text=(id,value)=>{$(id).textContent=value;};
  let revealed=false;
  function render(){
    const first=lag.issued, fixed=lag.revised, next=lag.current;
    text("lag-description",state+" · "+date(first.operating_day)+" · "+lag.delayed_scans+" simulated late delivery confirmations.");
    text("lag-issue-date","Issued at end of "+date(first.knowledge_day));
    text("lag-issued",number.format(first.overdue)+" overdue");
    text("lag-issue-detail",first.overdue+" of "+first.due+" due ("+percent(first.rate)+") · "+(first.meets_rule?"alert rule met":"alert rule not met"));
    text("lag-issue-id",first.digest.slice(0,12));
    text("lag-revision-date",revealed?"Revised with scans received "+date(fixed.knowledge_day):"Waiting for late confirmations");
    text("lag-revised",revealed?number.format(fixed.overdue)+" overdue":"Not yet available");
    text("lag-revision-detail",revealed
      ? fixed.overdue+" of "+fixed.due+" due ("+percent(fixed.rate)+") · "+(fixed.meets_rule?"alert rule still met":"alert rule no longer met")
      : "Advance the information cutoff to see the revised count for the same operating day.");
    $("lag-revision-id-wrap").hidden=!revealed;
    if(revealed) text("lag-revision-id",fixed.digest.slice(0,12));
    $("lag-separate-day").hidden=!revealed;
    if(revealed) text("lag-next-detail",date(next.operating_day)+" is a different operating day with its own cohort: "+next.overdue+" of "+next.due+" due remained overdue. It is not a revision of "+date(first.operating_day)+".");
    $("lag-toggle").textContent=revealed?"Reset scan simulation":"Reveal late scans";
    $("lag-toggle").setAttribute("aria-pressed",String(revealed));
    text("lag-status",revealed?"Revised overdue count: "+fixed.overdue+". Original "+first.overdue+" overdue and its edition ID are unchanged.":"Original snapshot shown. Late confirmations have not been revealed.");
  }
  $("lag-toggle").addEventListener("click",()=>{revealed=!revealed;render();});
  render();
})();