# Source-backed quarantine recheck — 2026-11-15

All 339 human-accepted quarantine records were reconstructed from five original acquisition snapshots. The recheck verifies provider assertions and source hashes, exact coordinate conversion, five reach polygons, parent/name duplicate flags and unchanged human decisions. No provider calls or geocoding occur.

55 records received targeted public-source investigation. 25 recoveries pass source-bound identity, physical office/R&D use and address evidence: final inventory **423**, with **314** still quarantined. The remaining 284 records received snapshot/geometry/deduplication investigation, not individual external verification. Absence of public evidence does not establish closure or nonexistence.

Reach totals 10/20/30/40/50: **81 / 252 / 423 / 423 / 423** (previously 80/234/398/398/398). Two fixed diagnostic cells gain their first approved office; cells are not a completeness estimate. Every original 398 feature remains byte-equivalent under stable JSON. All 1,274 decisions and original session/history remain retained. New points retain reviewed mapped-office confidence, raw coordinates, canonical names and unknown industry; no automatic upgrade to verified physical office.

Official evidence supports technology offices including Aura, Univista, CIQTEK, GMD, ifm, UnionPay Data, ASM, Tebis and Tokyo Electron, and R&D offices including Elpiscience, Hutchmed, Zai Lab, Unchained Labs, Mabgeek, Harbour BioMed, Abbisko, MicuRx, Frontage, Innostar, Puyi and Desano. Exact evidence URLs, facts, retrieval limitations and raw hashes are retained in the private release, not real-company records in git.

SMIC gate/SO8 remain held: original parent relation and near-coincident coordinates do not independently locate an office. Huahong group has official Bibo177 A4 evidence but its intersection POI remains unaligned. Hongli duplicate factory points, Huali/ICRD entity ambiguity, and USI factory1558 versus headquarters169 remain unresolved. SAP, Pilz and Garrett potential duplicates are not additional offices. Human Accept remains separate from import disposition.

## Reproduction

`node scripts/company-access/discovery/recheck-quarantine.mjs BASE EVIDENCE_PACK FRESH_OUTPUT`

Output must be under `offline-output/company-access`. Evidence binds baseline inventory, complete ledger and each immutable source hash. Only explicitly supported soft address/identity/provider issues can be resolved. Gates, factories, duplicate and coordinate conflicts cannot be bypassed by generic contact evidence. Unchanged Phase 2 performs canonical validation/dedupe; incoming duplicates remain held. Any baseline conflict aborts release.

Use `node scripts/company-access/build-review.mjs FRESH_OUTPUT` only for the existing review site. Default build excludes real data. No production deployment or merge. The Console shows source explanations and links without reopening locked decisions.

## Subsequent external evidence pass — 2026-11-20 (PR #20 review only)

Starting from 423 approved offices, 284 previously uninvestigated records each received a name/location search. 184 dossiers retain relevant citations; the other 100 document unsuccessful corroboration, not an empty site. The 30 previously investigated holds retain their original dates and sources. No acquisition ran.

30 physical-office records passed validation as reviewed mapped offices, for **453** total. Cumulative counts: **82 / 272 / 453 / 453 / 453**. All 423 prior features and 1,274 human decisions were preserved. 284 human Accepts remain quarantined (254 from the new searches and 30 carried). Of these, 139 are archived and 145 await a stated piece of evidence. Neither group is a manual review queue. Two cells with no previously identified offices gained their first; 23 observed cells still contain held records and no approved office. This is not a citywide survey, nor did the pass sample beyond 30 minutes.

Use the same offline recheck command with an `external-evidence-pass-v2` pack and a fresh output path. Supply exactly one new search dossier or one carried finding per held source ID, with its original raw hash. Empty source lists can only support holds. Every unresolved record has one primary blocker, its detailed finding, and the particular evidence that would justify reopening. A completed or unproductive search cannot be resubmitted through the first-pass path. A later investigation should explicitly identify changed evidence; do not loop this pass against the same queue. Prior audit generations are retained under the baseline inventory hash. The real dossiers, decision trail, and original snapshots remain outside Git.
