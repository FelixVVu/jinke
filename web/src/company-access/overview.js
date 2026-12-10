// Presentation only. Inventory, reach membership and economic estimates are never rewritten.
export const minutes = [10, 20, 30, 40, 50];
const isOffice = r => r.tier === 'verified' || r.tier === 'mapped';
export function industryLabel(r) {
  if (r.sector) return r.sector;
  let url;
  try { url = new URL(r.source_url); } catch { return null; }
  // These specific published directories describe their members' activity.
  // A generic POI category or a word in a company name is not an industry.
  if (url.hostname === 'credit.lawyers.org.cn' && url.pathname === '/lawFirm-list.jsp') return 'Legal services';
  if (url.hostname === 'english.shanghai.gov.cn' && url.pathname === '/en-Accounting/20260410/db5626cd228a466987bec9169d26c0cd.html') return 'Accounting';
  if (url.hostname === 'www.csrc.gov.cn' && /^\/shanghai\/c103856\/c(7671465|7671468)\/|^\/shanghai\/c103862\/c7669071\//.test(url.pathname)) return 'Financial services';
  return null;
}
function tally(rows, label) {
  const names = new Map();
  for (const row of rows) { const name = label(row); if (name) names.set(name, (names.get(name) || 0) + 1); }
  return [...names].sort(([a,x],[b,y]) => y-x || a.localeCompare(b, 'zh-CN'));
}
export function reachOverview(rows, limit, hubs = []) {
  const limitMinutes = limit === 'all' ? 50 : Number(limit);
  const comparisons = minutes.map(n => {
    const members = rows.filter(r => r.reach_minutes.includes(n));
    return {minutes:n, offices:members.filter(isOffice).length, workplaces:members.filter(r=>r.tier==='workplace').length, candidates:members.filter(r=>r.tier==='candidate').length};
  });
  const ix = minutes.indexOf(limitMinutes), current = comparisons[ix], offices = rows.filter(r => isOffice(r) && r.reach_minutes.includes(limitMinutes));
  const named = new Map(hubs.filter(h => ['building','physical_building','named_campus'].includes(h.properties.hub_kind)).map(h => [h.properties.hub_id,h.properties.hub_name]));
  const buildings = tally(offices, r => r.building_name || named.get(r.hub_id));
  const industries = tally(offices, industryLabel);
  return {current, comparisons, delta:current.offices-(comparisons[ix-1]?.offices||0), buildings, industries, unclassified:current.offices-industries.reduce((n,[,v])=>n+v,0)};
}
const escape = s => String(s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ranking = list => list.length ? '<dl>'+list.slice(0,5).map(([label,n])=>'<div><dt>'+escape(label)+'</dt><dd>'+n+'</dd></div>').join('')+'</dl>' : '<p>No named locations in this reach.</p>';
export function renderOverview(doc, rows, limit, hubs) {
  const el = doc.querySelector('#companyAccessAnalytics'), stamp = String(limit);
  if (el.dataset.reach === stamp) return;
  const open=new Set([...el.querySelectorAll('details[open]')].map(d=>d.dataset.section));
  const {current:c,comparisons,delta,buildings,industries,unclassified}=reachOverview(rows,limit,hubs);
  const status=doc.querySelector('#companyAccessStatus');
  status.innerHTML='<strong>'+c.offices+'</strong> identified offices <span>within '+c.minutes+' min</span>';
  const gains= c.minutes===10 ? 'in the first 10 minutes' : 'since '+(c.minutes-10)+' min';
  const section=(key,title,body)=>'<details data-section="'+key+'"'+(open.has(key)?' open':'')+'><summary>'+title+'</summary>'+body+'</details>';
  el.innerHTML='<p class="company-gain">+'+delta+' offices '+gains+'</p>'+
    section('reach','Compare reach times','<table><caption>Cumulative locations by travel time</caption><thead><tr><th>Min</th><th>Offices</th><th>Workplaces¹</th><th>Candidates</th></tr></thead><tbody>'+comparisons.map(r=>'<tr'+(r.minutes===c.minutes?' aria-current="true"':'')+'><th scope="row">'+r.minutes+'</th><td>'+r.offices+'</td><td>'+r.workplaces+'</td><td>'+r.candidates+'</td></tr>').join('')+'</tbody></table><p>¹ Supported workplaces counted separately from offices. Filters change map visibility only.</p>')+
    section('profile','Buildings & industries','<h4>Top named buildings & campuses</h4>'+ranking(buildings)+'<h4>Industry of identified offices</h4>'+(industries.length?ranking(industries):'')+'<p>'+unclassified+' of '+c.offices+' offices have no reported industry.</p>');
  el.dataset.reach=stamp;
}
