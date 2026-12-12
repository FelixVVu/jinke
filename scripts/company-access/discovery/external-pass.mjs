// Private evidence dossiers bind a one-time research pass to immutable provider rows.
// Search outcomes never create review decisions, move a point or promote confidence.
const requireValue = (ok, code) => { if (!ok) throw Error(code); };
const text = value => typeof value === 'string' && value.trim().length > 0;
export const blockerLabels = Object.freeze({
  duplicate: '可能与另一办公室重复', point: '原始位置不足以定位办公室',
  different_address: '可靠来源所列地址与 POI 不符', mixed_use: '未能区分厂区、门店与办公室',
  non_office: 'POI 指向非办公室设施', entity: '无法对应具体公司或分支机构',
  registered_only: '仅能证实注册地址', office_use: '未证实该址用于办公或研发',
  no_corroboration: '未取得可佐证该实体在此办公的可靠资料'
});
export function validateDocket(held, pack) {
  const fresh = new Map(pack.records.map(e => [e.poi_id,e]));
  const carried = new Map(pack.carried.map(e => [e.poi_id,e]));
  requireValue(fresh.size===pack.records.length && carried.size===pack.carried.length && fresh.size+carried.size===held.length,'EXTERNAL_PASS_INCOMPLETE');
  for (const r of held) {
    const id=r.amap_poi_id, e=fresh.get(id), c=carried.get(id);
    requireValue(Boolean(e)!==Boolean(c),'EXTERNAL_PASS_PARTITION');
    const prior=r.investigation;
    if(e) {
      requireValue(!prior?.sources?.length && !prior?.research_pass && e.raw_sha256===r.raw_sha256 && text(e.query),'UNAUTHORIZED_REPEAT_OR_UNBOUND_SEARCH');
      requireValue(e.checked_at===pack.checked_at && ['recover','hold'].includes(e.outcome),'INVALID_EXTERNAL_RESULT');
    } else {
      requireValue((prior?.sources?.length || prior?.research_pass) && c.raw_sha256===r.raw_sha256 && c.checked_at===prior.checked_at,'INVALID_CARRY_FORWARD');
    }
    if(!e || e.outcome==='hold') {
      const stop=(e||c).stop;
      requireValue(stop && Object.hasOwn(blockerLabels,stop.blocker) && text(stop.detail) && text(stop.reopen_if) &&
        ['archive','await_specific_evidence'].includes(stop.followup),'MISSING_STOP_REASON');
    }
  }
}
export function passInvestigation(r,e,carried,reasons,pack) {
  const prior=r.investigation;
  const stop=e?.stop || carried?.stop;
  return {
    ...(e?{checked_at:e.checked_at,scope:e.sources.length?'external_source_search_with_evidence':'external_source_search_no_corroboration',
      query:e.query,explanation:e.explanation,sources:e.sources}:prior),
    research_pass:e?pack.checked_at:prior.research_pass||prior.checked_at,
    carry_forward:!e,prior_reasons:r.reason_codes,remaining_reasons:reasons,
    ...(stop?{stop:{...stop,label:blockerLabels[stop.blocker]}}:{})
  };
}
