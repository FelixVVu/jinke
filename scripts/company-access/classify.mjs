import { normalizeText } from './normalize.mjs';
export const CORE_PLUS_CODES = Object.freeze(['I', 'J', 'M', '721', '723', '724', '725']);

export function classifyLocation(raw) {
  const evidence = raw.source_evidence;
  if (evidence.reviewed && evidence.kind === 'office_building' && raw.source_type === 'government' && raw.source_namespace === 'building-evidence-v1') {
    return {location_confidence:'building',reason:'OFFICIAL_SERVICE_DIRECTORY_MAPPED_BUILDING',evidence_kind:evidence.kind};
  }
  if (['directory-batch-v1','directory-batch-v2'].includes(raw.source_namespace) && evidence.reviewed && evidence.kind === 'office_building' && ['government','other','company_website'].includes(raw.source_type)) {
    return {location_confidence:'building',reason:'OPERATING_DIRECTORY_AND_INDEPENDENT_BUILDING',evidence_kind:evidence.kind};
  }
  if (raw.source_namespace === 'premises-register-v1' && raw.source_type === 'government' && evidence.reviewed && ['operating_address','office_building'].includes(evidence.kind)) {
    return {location_confidence:evidence.kind === 'operating_address' ? 'address' : 'building',
      reason:'OPERATING_DIRECTORY_AND_INDEPENDENT_PREMISES_REGISTER',evidence_kind:evidence.kind};
  }
  const strongTypes = { official_office: 'company_website', official_recruitment: 'company_website',
    tenant_directory: 'building_directory', government_office: 'government' };
  if (evidence.reviewed && strongTypes[evidence.kind] === raw.source_type && raw.verified_at) {
    return { location_confidence: 'verified', reason: 'REVIEWED_PHYSICAL_OFFICE_EVIDENCE', evidence_kind: evidence.kind };
  }
  if (evidence.reviewed && ((evidence.kind === 'map_poi' && ['licensed_poi', 'osm'].includes(raw.source_type)) ||
      (evidence.kind === 'office_building' && raw.source_type === 'building_directory'))) {
    return { location_confidence: 'building', reason: 'REVIEWED_MAPPED_OFFICE_EVIDENCE', evidence_kind: evidence.kind };
  }
  return { location_confidence: 'approximate', reason: evidence.kind === 'registered_address' ? 'REGISTERED_ADDRESS_ONLY' : 'WEAK_OR_UNREVIEWED_LOCATION', evidence_kind: evidence.kind };
}

export function classifyIndustry(raw) {
  const evidence = raw.classification_evidence;
  if (!raw.industry_code || !evidence?.reviewed || evidence.scheme !== 'GB/T 4754-2017') return {
    industry_code: null, sector: null, core_plus_code: null, classification_source: null,
    classification_confidence: 'unknown', reason: 'NO_REVIEWED_INDUSTRY_CLASSIFICATION',
  };
  const code = normalizeText(raw.industry_code).toUpperCase();
  // Numeric descendants are admitted only for the explicitly approved groups.
  const core = CORE_PLUS_CODES.find(group => code === group || (/^\d{3}$/.test(group) && new RegExp(`^${group}\\d$`).test(code))) || null;
  return { industry_code: code, sector: normalizeText(raw.sector), core_plus_code: core,
    classification_source: evidence.source_url, classification_confidence: evidence.kind,
    reason: core ? 'REVIEWED_CORE_PLUS_CODE' : 'REVIEWED_CODE_OUTSIDE_EXPLICIT_CORE_PLUS_MAPPING' };
}
