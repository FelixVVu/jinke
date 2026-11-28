# Building-first Company Access (review only)

Start from a physical building, tenant register or office locator. An OSM commercial feature, POI category, hiring city or registered address is not an office. No new AMap requests are needed for this release. The economic model is a separate pipeline.

Run from the repository root with Node, Python 3, curl, GDAL's ogr2ogr (OSM and SQLite support) and pdftotext. The job takes an ignored checkpoint directory, the pinned 453-office private release, the completed outer-stage evidence directory, and the evidence date:

    npm run company-access:buildings -- offline-output/company-access/building-v1 offline-output/company-access/external-pass-20261120-final offline-output/company-access/outer-final-v1 2026-11-28

It reserves each of at most 20 fixed sources before I/O, fetches at most five per checkpoint step, checks SHA-256 before reuse, and rebuilds the four canonical review artifacts in dist-review. Replaying a completed checkpoint makes no requests. Failed or interrupted slots are retained; a changed source register or fresh evidence can be considered in a new epoch. No scheduled publication, user CSV, general-purpose proxy, or production release is involved. Raw documents stay private. The current release guard stops publication if already admitted offices disappear or change.

## Admission standards

- Verified: corporate sources explicitly identify the office, headquarters or representative office and address. Associate with the known building / corroborated location; check exact reach. A campus pin represents the campus, not an inferred suite location.
- Reliable mapped: the operator's dated non-apartment tenant rows intersect the live office tenant register, with office-use evidence; alternatively, an official professional office directory contains the specific firm and unit and a unique named geographic building anchor has separate street/number evidence. Retail, public counters, residential and ambiguous matches are held. Source type and confidence are distinct.
- Preserve the human ledger. Possible historical identity collisions veto new admissions; they never create aliases or change decisions. The build checks every original canonical feature independently. Conflicting new inputs stop the release. No tenant is inferred from commercial land use, a nearby building, or a similar name.
- Audit outputs record the office ID, source URLs and hashes, row or clause, rule, point source and reach; the 378-record prior investigation receives a separate unchanged-evidence disposition index. Do not investigate dormant rows merely because they are pending.
- The building map counts OSM objects, not unique tenanted buildings. Named complexes can contain individual building footprints. Commercial-only entries are leads. Source attribution: © OpenStreetMap contributors, ODbL. Geographic metrics use exact polygon containment of an interior representative point, then 0.01-degree bins for reporting only.
- Expansion should target unmapped tenants in the ranked empty inventory cells. Add a source adapter with a fixed capture limit, scope and negative fixtures; benefit is measured by valid, distinct offices plus newly occupied cells. A release with missing previous offices must not replace the current review version.

## Executed evidence pass, November 28, 2026

453 previous offices → 486. Of the 33 net new, 9 have corporate office verification and 24 are mapped. All 1,274 prior decisions and 284 quarantined human accepts remain unchanged. Cumulative 10/20/30/40/50 totals: 82/290/482/484/486. Four of 378 earlier POIs link to three newly admitted offices (including two provider points for one COMAC headquarters); the other 374 were not reopened.

Across the five bands, 1,589 mapped objects in 215 geographic cells: 164 office-tagged, 34 park leads and 1,391 broader commercial/name leads. This is not a complete building census. 187 cells with leads still have no admitted offices. Only four additions extend coverage past 30 minutes. Use the building evidence page to see recommendations for source work in those cells.

The old run used 48 AMap attempts for 378 candidates and 17 recommended accepts (4.5%; no automatic admission). The present run evaluated 505 source rows/claims including a citywide roster and returned 33 net additions (6.5%); 470 held, 2 anchored outside 50 minutes. German Centre: 18/92; citywide CPA directory: 8/405. These are different populations and outcomes, not a controlled precision or recall estimate. The frozen seven-company location check improved from 0/7 to 2/7 (COMAC and Mizuho). Recruiting and park sources without an anchored entity-specific office remain leads.

The current operator PDF is future dated relative to this pass. It was excluded. The operator's current Chinese tenant list and the dated December 2025 roster were intersected; different room listings do not imply two offices.
