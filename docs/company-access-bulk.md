# Bulk directory screening on PR #20

Routine screening is code, not a research session. No schedule, AI calls, AMap key, paid search, annual-report lookup or company-by-company fallback. The acquisition unit is an edition of a structured directory. The workflow is read-only and cannot deploy or promote an office. For the current review inventory and measured corporate-source yield, see [the corporate benchmark](company-access-corporate-sources.md).

## What can enter staging

| Source adapter | Operating-location evidence | What is held |
| --- | --- | --- |
| Single-site operator | Dated numbered tenant PDF and independently parsed operator HTML agree on the tenant name; the specific site has its own sealed interior point. | Residential tenants, public outlets, unsupported office use, missing identities, wrong editions. A legal name or affiliation on its own does not establish occupancy. |
| Municipal professional directory | Numbered practicing-office rows, explicit firm and civic address in the published table. | Unparseable fields, vague addresses, conflicting districts and unbound towers. |
| CSRC fund manager register | Edition-specific worksheet with explicitly labeled office-address column, not registered address. | Layout drift, registration-only columns, nonsequential or ambiguous rows. |

The Python adapters return source row locators, normalized fields and reasons. Civic matching requires a unique street-number footprint and preserves building and unit qualifiers. The precomputed index has 1,328 civic addresses plus the single operator-site anchor. It is derived from a pinned [OpenStreetMap](https://www.openstreetmap.org/copyright) extract (© OpenStreetMap contributors, ODbL); use `export_anchors.py PBF GDAL_CACHE OUTPUT` to rebuild it. The ordinary screening job does not download OSM or install GDAL. The shared Jinke JS code computes actual polygon membership. Exact or possible historical identity matches veto staging rather than merging identities. The private mode verifies the digests of the 676-office baseline, historical decision ledger and outer pending bundle first. Without those inputs, Actions emits **locators requiring private validation**, never approved offices. A missing footprint is a matching gap, not an empty area.

## Running and cost controls

From repository root, use Python 3.10+, openpyxl 3.1.5, Node 22+, curl and pdftotext. On the existing review branch a push changing `scripts/company-access/bulk/editions.json` starts the workflow. There is also a branch-guarded manual entry point if registered in Actions. There is no cron. Add a dated edition with an explicit host, provenance and digest; use an adapter only for its documented layout and location semantics. Only the two fixed single-site operator URLs can be captured for a newly dated month. Do not use Work to iterate over rows.

    python scripts/company-access/bulk/run.py offline-output/bulk-action --current-operator --carry-benchmark

For reproducible private replay, start a separate state directory, pass `--as-of 2026-12-01 --cached-dir PATH_TO_NAMED_DOCUMENTS --private-root PATH_TO_COMPANY_ACCESS`, and omit `--carry-benchmark`. The optional private root must contain the v27 and historical ledgers named in `check.mjs`. Never mix private and public checkpoints. Detailed source copies and disposition rows stay offline; artifacts contain only receipt, aggregate results and candidate locators.

The runner reserves attempts atomically before HTTP. It permits six sequential requests of at most 3 MB / 18 seconds each, up to 1,000 rows per edition, no retries or redirects, with a five-minute job limit. A family stops before the next edition when zero usable rows remain, or fewer than 1% of at least 50 rows are usable. In public mode that yield is provisional because private vetoes have not run. Unreadable sources, changed pinned bytes and interrupted reservations halt processing. Sealed editions never re-open automatically. The checked-in starting receipt closes the benchmark editions and pauses the two unproductive families. Changed parser/geometry policy requires an explicit receipt migration. Actions restores the preceding branch run by workflow ID and retains receipts for 90 days; a lost, expired or unsuccessful predecessor requires recovery, never an automatic fresh crawl.

## Measured on real directories, 2026-12-01

| Private replay of sealed source bytes | Rows | Matched within 50 min | Historical or existing overlaps | New staged |
| --- | ---: | ---: | ---: | ---: |
| German Centre operator | 81 | 20 | 18 | 2 |
| Shanghai municipal accounting directory | 405 | 14 | 14 | 0 |
| CSRC fund manager workbook | 68 | 4 | 4 | 0 |
| Total | 554 | 38 | 36 | 2 |

The two locators are at an already-covered site in the 20-minute band. Neither was admitted or classified as a verified physical office. Most address failures were concrete: 398 rows across the two civic directories had no unique addressed footprint, and 20 had unresolved building/unit qualifiers. Improve shared building anchors or select a different high-volume operator directory before spending another request on these families.

A cold local replay screened all 554 rows in about one second, excluding environment setup and the one-time OSM index build. Resuming the same checkpoint read zero source rows and made zero publisher requests. A separate live CSRC run made one GET (17,512 bytes), screened 68 rows, identified four overlaps, and stopped before the next workbook. A live operator check made two GETs: the PDF matched, but the companion page's digest differed. The runner halted rather than promoting either staged result. These are extraction and staging benchmarks, not an estimate of Work credits saved. For comparison, v27's issuer pass reserved 64 issuers, captured 40 reports and admitted one office. This screening run contributed **zero** approved offices and **zero** newly covered cells. Current cumulative counts remain 82 / 290 / 573 / 626 / 676.

## Shanghai address resolver and same-row benchmark

The directory runner now uses `bulk/address.py`. It retains road and house number, lane number, child building/tower and floor/suite as separate evidence. It normalizes Unicode, selected traditional characters and Chinese numbers. Only attested building names/aliases may resolve a tower; an unresolved park, conflicting address, multiple buildings, or an unconfirmed street number stays out of staging. Coordinates are WGS84 interior points. Adjacent streets nominate candidates; road proximity alone cannot confirm a number.

Rebuild the compact index with `python scripts/company-access/bulk/build_address_index.py RECOVERED_V26 CACHE SEALED_LEDGERS scripts/company-access/bulk/address-index.json.gz`. Inputs include the same 1,589 mapped building/park leads, citywide OSM polygons, address nodes, the Pudong register, hashed directory bytes and cached AMap pins converted using Jinke's shared implementation. Pins never act as proof of occupancy. Office geometry passed for 1,465 of the lead objects; this does not establish their tenants. Cross-directory support is allowed only from a different publisher family. The derived index includes OSM data (© OpenStreetMap contributors, ODbL). No online geocoder is required.

Run `python scripts/company-access/bulk/benchmark_address.py` on the branch or in the **Company Access address replay** Actions job. Its input contains public directory addresses and dispositions only, without company identities; reference IDs come from earlier sealed matches. For the identity veto, append `--private BULK_V1_ROWS_DIR SEALED_LEDGERS`. For the full private extraction run, use the original three editions and fresh replay state; leave all original acquisition checkpoints intact.

On the unchanged 554-row cohort, civic building bindings rose 20 → 25; exact in-reach matches including operator rows rose 38 → 43. Civic matches spanned 10 → 13 reporting cells. Four matches recovered the original 398-record bucket; one recovered an unresolved building/unit. All five hit prior identities. New approved offices / newly occupied inventory cells: 0 / 0. Two earlier operator candidates remain staged. Of 41 civic rows with prior reference footprint IDs, agreement increased from 18 to 23 with no conflicting ID returned. This is a known-answer regression set, not an independent estimate of citywide accuracy. A further 14 named footprints lack civic-number corroboration and remain held. The full private replay processed 554 rows in 0.81 s against 0.98 s previously (single local observations, excluding index construction); both used zero new source or paid API calls. No Work or Actions timer.

### Premises register: building, civic address and campus

This second pass reuses the 1,589-lead footprint index, its cached provider cross-checks and the exact WGS84 reach geometry. The separate address layer indexes 2,821 Shanghai OSM address nodes at 2,536 civic keys. A single operator directory adds 11 named premises at nine addresses. The [property owner](https://www.swireproperties.com/zh-cn/portfolio/current-developments/hkri-taikoo-hui/hkri-centre-two/) supplies the short tower alias for 香港兴业中心二座. Source URLs and edition digests are in `bulk/property_editions.json`. OSM-derived data © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright).

* **Building:** independently corroborated named footprint, retained as a mapped office.
* **Address:** the regulator or practicing-office directory supplies the operating address; an independent civic point or operator tower entry supplies coordinates. Specific tower qualifiers must agree. Operator coordinate pairs must agree with Jinke’s GCJ inverse, agree with the named district, and pass the register’s independent datum controls. Registration alone, a shop, a nearby building, or a shared number with an unresolved tower cannot qualify. Do not interpret an address coordinate as a verified visit, entrance or suite coordinate.
* **Campus:** a matched campus without a resolved office building stays in offline holds and never contributes to precise office counts. Unknowns are not empty areas.

From the repository root, the ordinary public replay needs no private inputs, API keys, GIS package or HTTP requests:

    python scripts/company-access/bulk/benchmark_address.py

Private rebuild (the first two commands are unnecessary for ordinary replay; compiling geometry requires Shapely):

    python scripts/company-access/bulk/property_capture.py offline-output/register
    python scripts/company-access/bulk/premises.py offline-output/recovered offline-output/register/operator.html offline-output/register/hkri.html
    python scripts/company-access/bulk/premises_batch.py offline-output/address-private-run offline-output/ledgers offline-output/register/replay

The batch ranks unresolved civic keys by demand, retains district, tower and suite qualifiers, and writes an address-demand queue and reason-coded holds. The sources are sealed; stop on a changed edition. At most two fixed HTTPS downloads, no pagination, retries or individual company searches. Live AMap geocoding has a **zero-request budget**: no confirmed free entitlement and durable register-use permission have been supplied. The cache-only resolver does not need the credential. Reopen capture only for a new edition or address register with evidenced coverage of demanded keys.

The reviewed replay uses the original 554 rows. Compared with the preceding matcher, non-operator address matches rise from 25 to 27 and in-reach directory rows from 43 to 45. Both additional rows previously lacked a bound tower; no additional rows from the original 398 missing-footprint bucket were resolved in this batch. On 41 historical footprint references, both versions return 23 exact IDs, zero conflicting IDs and 18 unmatched. Those references do not measure population accuracy for the new address tier. Three control towers have operator-to-OSM offsets of 4.9, 22.6 and 25.5 m; each new office has a regulator-listed suite and a corroborated tower but no independent suite-coordinate survey.

A sealed private replay independently checks historical and pending identities, the 35 m reach-boundary margin and all baseline features, then runs the canonical ingestion and reconciliation. Two address-level additions (676 → 678), at one previously covered cell; cumulative counts 82/290/573/628/678. The public CI uses only the address projection; it cannot publish offices from the private ledgers. The release seal pins this batch specifically; other datasets require their own source and historical seals.
