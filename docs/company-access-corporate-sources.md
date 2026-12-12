# Corporate-source benchmark · 3 December 2026

Review release: 678 → 679. One previously uncovered 0.01° cell in Yangpu (30–40 min); no Zhangjiang addition. All 678 earlier features are preserved. The one addition is a **mapped** company office, not a verified visit. It has no evidenced GB/T industry code. No law/accounting additions. No new manual queue, AMap requests or company-by-company searches. This batch did not identify a scalable high-yield tenant directory.

| Edition and availability | Location evidence / reuse decision | Observed yield and disposition |
|---|---|---|
| [Overture Places](https://docs.overturemaps.org/guides/places/), 2026-11-18, public GeoParquet | Feature-level provider, license, source ID, name, address, exact WKB point, status and taxonomy. Respect row license; publish no rows from this edition. | Five range reads, 10,329,628 bytes plus the STAC index. 11,650 points in the sample rectangle; 99 office/technical-category leads, 86 inside reach, 69 in the outer bands. **Zero offices.** Category, brand and city alone do not establish a named operating office. Stop spatial expansion. |
| [Shanghai OSM extract](https://download.geofabrik.de/asia/china/shanghai.html), cached, ODbL | Named office node or small polygon, recent edit, exact civic address and unambiguous company. Mapped confidence only. | 1,301 named office-tagged features → 6 eligible citywide → 1 in reach. Others were outside. No new PBF download. |
| [GLEIF](https://www.gleif.org/en/lei-data/access-and-use-lei-data), free CC0 | Separate headquarters and legal-address fields. Require current corroborated entity and do not use duplicated registered address. | 169 full-text matches for 张江, 24 Shanghai. Zero admissible. Not a region-wide company count. Stop this query. |
| Shanghai municipal [August](https://rsj.sh.gov.cn/dzb/rsj/2026-08-06/aid/03-03.html) and [September](https://rsj.sh.gov.cn/dzb/rsj/2026-09-10/aid/03-02.html) recruitment editions | Explicit employer, position and worksite; reject dispatched, ambiguous and noncorporate roles. No contact fields published. Public access is not a blanket redistribution license. | 7 entries, zero admissions. Do not paginate low-volume job pages. |
| [China Quality Certification Centre laboratory directory](https://www.cqc.com.cn/www/upload/file/2026-09/1788429051323.pdf) | Structured operator and actual lab premises, better evidence than a registered address. Testing-only operations are not necessarily R&D. No open bulk redistribution established; publish counts only. | 467 rows extracted once: 37 Shanghai-related; 19 ambiguous operators, 4 ambiguous/multiple premises, 14 unlocated. Zero admissions. |
| [Shanghai park register](https://stcsm.sh.gov.cn/cmsres/58/58de7611412c4c3483b430341c995e37/36fce2f5baa93269840088c29f20b991.pdf), tech-company open-data schema, [park REIT disclosure](https://www.sse.com.cn/disclosure/fund/announcement/c/new/2026-06-26/508000_20260626_RB0A.pdf) | Park addresses/recognition lists do not identify occupants. The sampled rent roll anonymizes tenants; archive recruitment is stale. No republication. | 54 park operators were not counted as tenants. Do not expand these sources without a current named roster. |

The regional rectangle is a sample, not the whole reach. An examined cell is not an occupied or empty cell. Of the 99 Overture targets, 2/2/13/35/34 first enter at 10/20/30/40/50 minutes, respectively; 13 are outside. The 86 inside span 44 cells. This does not estimate recall. The one OSM addition brings approved occupied cells from 67 to 68. Cumulative approved counts: **82/290/573/629/679**.

## Replay and stop rules

Run from repository root. The regional job uses Python, PyArrow and lxml; the laboratory adapter additionally uses pdfplumber 0.11.9. GDAL is only needed for the cached OSM extract. Index and range reservations precede downloads; edition drift, incomplete receipts, size limits and inconsistent outputs stop the batch. No retries, keys, recurring jobs or live geocoding. The CI transfer is limited to one pinned regional edition; it never promotes records or changes the Site.

    python scripts/company-access/bulk/corporate/replay.py offline-output/source-batch
    python scripts/company-access/bulk/corporate/assess.py offline-output/source-batch
    python scripts/company-access/bulk/corporate/survey.py offline-output/source-batch --osm offline-output/recovered/building-v1/shanghai.osm.pbf
    node scripts/company-access/bulk/corporate/release.mjs offline-output/register/replay/release offline-output/source-batch/release offline-output/source-batch/screen.json offline-output/ledgers

The private release checks both historical ledgers, exact district/reach, a 35 m boundary exclusion, the sealed 678-office baseline and the entire canonical reconciliation. Research holds never enter the Review Console or change human decisions. Raw evidence stays offline. See the machine-readable benchmark alongside the scripts.

Advance only a **new, reusable edition** whose sample supplies named tenants, current occupancy, precise operating addresses and clear usage terms. Require a positive measured net yield in Zhangjiang or the 30–50-minute bands before scaling. Do not buy access, rerun these editions, infer legal entities from brands, or assign missing GB/T sectors.
