const add=(root,tag,value)=>{const e=document.createElement(tag);e.textContent=value;root.append(e);return e;};
const statuses={unsampled:'尚未查询',failed_incomplete:'失败／未完成',sampled_partial:'已取样，非完整清单',saturated_incomplete:'满页到上限，仍有遗漏',pagination_incomplete:'满页，等待续页'};
export function renderTargetedPanel(root,report,onCell){
  if(report.campaign==='outer-reach-v1')return renderOuter(root,report,onCell);
  root.replaceChildren();add(root,'h3','截图缺口优先 · 30 分钟定向发现');
  if(report.review_import)add(root,'p',`审核已导入：净新增 ${report.review_import.net_new_offices??report.review_import.human_accepts} 家，总计 ${report.review_import.canonical_offices} 家办公室。下方原始采集统计保留作审计；已导入决定在历史中锁定，排除和待核实记录不进入公司地图。`);
  if(!report.continuation?.execution_enabled)add(root,'p',`16 个细格 / 四个红框 + 中芯国际、华虹、环旭名称搜索。${report.api_requests_total||0} 次新请求，${report.candidate_review_count||0} 条本轮新待审。原有 145 家办公室、442 条决定及 291 条恢复线索不变。`);
  if(!report.continuation?.execution_enabled)add(root,'p','当前重点是发现覆盖率，无需现在审核 291 条恢复线索。每次最多 24 次、累计最多 48 次请求（含重试），独立检查点，不重跑 Pilot 3。');
  if(report.acquisition_complete){
    const r=report.review_ready;
    add(root,'p',`采集完成：${report.stop_reason}，${report.api_requests_total}/48 次。不要重新运行。原有183家办公室、480条历史决定、553条早期待审全部保留。`);
    if(report.review_import?.review_dispositions){
      const d=report.review_import.review_dispositions;
      add(root,'p',`本轮人工决定已导入：接受 ${d.accept}、排除 ${d.reject}、待核实 ${d.needs_review}。全部历史决定 ${report.review_import.historical_decisions} 条；只有通过规范校验的接受记录显示在地图。`);
      add(root,'p','本轮无需重复审核。可在「历史决定」查看决定及备注；早期553条待审仍保留。新增办公室均为人工审核的地图办公室，没有自动升级为已核实实体办公室。');
    }else{
      add(root,'p',`241 条新增候选已载入：可信 ${r.groups.trusted}、重点核实 ${r.groups.exception}（关键例外 ${r.priority_exceptions}）、建议排除 ${r.groups.exclude}。全部仍为待审；可信不等于已批准或已核实实体办公室。`);
      add(root,'p','只需：填写审核人 →「可信候选」→「抽查本组」→ 确认后「批量确认本组」。再点「重点核实」→「只看关键例外」。其余不确定记录可保留待审，无需逐条处理241条。完成后「导出决定与历史」，用于独立校验导入。');
    }
  }else if(report.continuation?.execution_enabled){
    const c=report.continuation;
    add(root,'p',`安全续采已就绪：保留 ${report.approved_preserved} 家已批准办公室、${report.historical_preserved} 条历史决定和 ${c.preserved_pending} 条既有待审。原始与续采合计 ${c.attempts_spent}/48 次，剩余 ${c.attempts_remaining} 次；每次手动执行最多 12 次。`);
    add(root,'p',`本次新增待审 ${c.new_pending} 条（含原缓存溢出）；可信 ${c.groups.trusted}、例外 ${c.groups.exception}、建议排除 ${c.groups.exclude}。300 个活跃审核名额已占 ${c.active_review_used}，其他线索完整保留待审，不自动排除或批准。`);
    const launch=add(root,'a','启动安全续采 → Run workflow → review/company-access-scaffold');launch.href='https://github.com/FelixVVu/jinke/actions/workflows/company-access-amap-pilot.yml';launch.target='_blank';launch.rel='noopener noreferrer';
    add(root,'p','下载续采产物，点「追加待审候选」打开 review/review-bundle.json，即可加载证据与建议分组。优先「可信候选 → 抽查」，再看「重点核实 → 只看关键例外」。无需逐条处理全部线索；未知仍待审，最终决定须人工确认。不要用 Re-run jobs。');
    for(const l of report.source_leads||[]){const d=add(root,'details','');add(d,'summary',`${l.company_name} · ${l.use} · 新命中 ${l.matched_pending.length}`);add(d,'p',l.addresses.join(' / ')||'园区历史名单，仅供发现；不证明当前在驻');for(const source of l.sources){const a=add(d,'a',source.title+' ↗');a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';}}
  }else if(report.continuation){
    const c=report.continuation;add(root,'p',`已分析 ${report.triage.analyzed} 条：可信候选 ${report.triage.groups.trusted||0}，重点核实 ${report.triage.groups.exception||0}，建议排除 ${report.triage.groups.exclude||0}。全部仍待人工决定。`);
    add(root,'p',`采集暂停：${report.stop_reason}。已用 ${c.attempts_spent}/48 次，剩余 ${c.attempts_remaining} 次；${c.next_pages.filter(q=>q.kind==='geographic').length} 个地理细格等待续页，另 ${c.cached_overflow_ids.length} 条保留在离线上限审计中。不要重跑当前工作流；建议分组不释放候选上限。续页计划保留全部缓存与请求历史，尚未启用。`);
    add(root,'p','本轮 300 条已在下方独立批次中；批量操作只作用于所选批次。原 291 条恢复线索无需现在处理。');
  }else{
    const launch=add(root,'a','打开现有 GitHub Actions → Run workflow → 选择 review/company-access-scaffold');launch.href='https://github.com/FelixVVu/jinke/actions/workflows/company-access-amap-pilot.yml';launch.target='_blank';launch.rel='noopener noreferrer';
    add(root,'p',`状态：${report.stop_reason||'READY_NOT_DISPATCHED'}。再次运行须用新的 Run workflow，不要 Re-run jobs。`);
  }
  const label=add(root,'label','定位截图优先细格'),select=document.createElement('select');label.append(select);select.add(new Option('全部优先区域',''));
  for(const f of report.coverage.features){const p=f.properties;select.add(new Option(`${p.cell_id} · ${statuses[p.status]||p.status}`,p.cell_id));}
  select.onchange=()=>onCell(report.coverage.features.find(f=>f.properties.cell_id===select.value)||null);
  const table=document.createElement('table'),head=document.createElement('tr');for(const s of ['区域','已批准 / 已知待审','本轮采样'])add(head,'th',s);table.append(head);
  for(const r of report.baseline_regions||[]){const cells=report.coverage.features.filter(f=>f.properties.region_id===r.id),sampled=cells.filter(f=>f.properties.pages?.length).length,incomplete=cells.filter(f=>f.properties.status==='pagination_incomplete').length;const tr=document.createElement('tr');for(const s of [r.label,`${r.approved} / ${r.pending_recovery}`,`${sampled}/4 已查询 · ${incomplete} 满页待续`])add(tr,'td',s);table.append(tr);}root.append(table);
  add(root,'p',`本轮代表名称命中：${report.discovery_name_hit_rate.numerator}/${report.discovery_name_hit_rate.denominator}（名称线索，不是已核实实体召回率）。未定位公司不当作空间召回的零值；任何空结果都不等于区域没有公司。`);
  if(report.previous_summary){const s=report.previous_summary;add(root,'p',`原缓存代表公司基准：${s.benchmark_total} 个目标，${s.benchmark_located} 个已绑定范围内 POI，其中 ${s.benchmark_approved} 已批准、${s.benchmark_recovered} 恢复待审；余下未定位。中芯国际原缓存未返回，华虹曾被 10 分钟裁剪排除，环旭曾被多类别过滤排除。`);}
  for(const b of report.benchmark){const row=add(root,'details','');add(row,'summary',`${b.company_name} · ${b.recall_status}`);add(row,'p',b.address_lead||'');add(row,'p',b.limitations);for(const s of b.sources){try{const u=new URL(s.url);if(u.protocol!=='https:'||u.username||u.password)continue;const a=add(row,'a',s.title+' ↗');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';}catch{}}}
  if(report.benchmark_findings?.length){add(root,'h3','代表公司：POI 命中与办公室确认分开');for(const b of report.benchmark_findings){const row=add(root,'details','');add(row,'summary',`${b.name} · ${b.status}`);add(row,'p',b.detail);add(row,'p',`本轮新增人工确认办公室：${b.confirmed_offices}。关联 POI：${b.poi_ids.join(' / ')||'尚未定位'}`);for(const s of b.sources){const u=new URL(s.url);if(u.protocol==='https:'){const a=add(row,'a',s.title+' ↗');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';}}}}
  add(root,'p','矩形范围由截图地铁站锚点近似对齐，仅决定查询优先级。最终候选仍使用原有 GCJ02→WGS84 转换及精确 30 分钟多边形裁剪。历史图和园区孵化名单不证明当前在驻。');
}

function renderOuter(root,r,onCell){
  root.replaceChildren();add(root,'h3','30–50 分钟办公室发现 · 补查内圈缺口');
  add(root,'p',r.stop_reason==='READY_NOT_DISPATCHED'?'计划就绪，尚未启动采集。':`本检查点：${r.stop_reason} · 累计 ${r.api_requests_total}/48 次请求 · ${r.new_pending} 个新增待审地点。`);
  add(root,'p',`基线：${r.approved_preserved} 家已批准办公室，${r.history_preserved} 条锁定决定，${r.quarantine_preserved} 条隔离。此批次只产生候选，不重开隔离记录。`);
  const table=document.createElement('table'),head=document.createElement('tr');
  for(const v of ['范围','计划格','已采样','满页／待续','新待审'])add(head,'th',v);table.append(head);
  for(const n of [30,40,50]){
    const cells=r.coverage.features.map(f=>f.properties).filter(c=>c.band===n),tr=document.createElement('tr');
    for(const v of [n===30?'≤30 分钟缺口':(n-10)+'–'+n+' 分钟',cells.length,cells.filter(c=>c.pages.length).length,cells.filter(c=>['pagination_incomplete','saturated_incomplete'].includes(c.status)).length,r.pending_by_band[n]||0])add(tr,'td',v);
    table.append(tr);
  }root.append(table);
  add(root,'p',`外圈根据已有密度网格和空间间距选格：30–40 分钟有 ${r.eligible_outer_hint_cells[40]} 个可排序格，40–50 分钟有 ${r.eligible_outer_hint_cells[50]} 个。未选区域和零返回均不能视为没有办公室。`);
  const label=add(root,'label','在地图定位采样格 '),select=document.createElement('select');label.append(select);select.add(new Option('全部计划区域',''));
  for(const f of r.coverage.features)select.add(new Option(f.properties.cell_id+' · '+(statuses[f.properties.status]||f.properties.status),f.properties.cell_id));
  select.onchange=()=>onCell(r.coverage.features.find(f=>f.properties.cell_id===select.value)||null);
  add(root,'p',`代表公司名称线索：${r.benchmark.filter(l=>l.discovered_ids.length).length}/${r.benchmark.length} 个名称在缓存命中。名称、园区租户名单和地址均不是当前办公室确认。`);
  for(const l of r.benchmark){const d=add(root,'details','');add(d,'summary',l.name+' · '+l.pending_ids.length+' 条范围内待审');for(const s of l.sources){try{const u=new URL(s.url);if(u.protocol!=='https:'||u.username||u.password)continue;add(d,'p',s.fact);const a=add(d,'a',s.title+' ↗');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';}catch{}}}
  if(['READY_NOT_DISPATCHED','EXECUTION_BUDGET'].includes(r.stop_reason)){const a=add(root,'a','GitHub Actions → Run workflow → review/company-access-scaffold');a.href='https://github.com/FelixVVu/jinke/actions/workflows/company-access-amap-pilot.yml';a.target='_blank';a.rel='noopener noreferrer';}
  if(r.external_pass){
    const p=r.external_pass;
    add(root,'h3','采集已结束 · 本轮证据审核');
    add(root,'p',`已检索 ${p.searched} 条，其中 ${p.records_with_sources} 条附可审计来源。可信候选 ${r.groups.trusted} 条均有独立办公地址依据；建议排除 ${r.groups.exclude} 条。${r.groups.exception} 条留待核实，其中仅 ${r.priority_exceptions} 条列为关键例外。`);
    add(root,'p','已自动载入本批。填写审核人 → 可信候选 → 抽查本组 → 批量确认接受。其余可保持待审，无需逐条操作。完成后导出决定与历史。不要再次采集。');
    return;
  }
  add(root,'p',`每次上限 12 次，累计上限 48 次（含重试）。采集结束后下载最后一份产物，在「追加待审候选」打开 review/review-bundle.json。可信候选 ${r.groups.trusted||0} 条可抽查后批量确认；先看 ${r.priority_exceptions} 条关键例外，其余可留待审。未经人工确认与独立校验，不上公司地图。`);
}
