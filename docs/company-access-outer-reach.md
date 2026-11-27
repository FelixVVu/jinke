# Outer reach acquisition — review branch only

**Final checkpoint: REQUEST_BUDGET, 48/48. Do not dispatch this campaign again.** The existing Review Console opens directly on the investigated outer batch. Enter your reviewer name, choose 可信候选, spot-check the group, then use 批量确认接受 and explicitly confirm. Export the human session for independent validation. The following launch instructions are historical.

Open the existing [manual workflow](https://github.com/FelixVVu/jinke/actions/workflows/company-access-amap-pilot.yml), select **Run workflow**, choose **review/company-access-scaffold**, then **Run workflow**. The default branch may display the original Pilot 1 title. Do not choose main or Re-run jobs. There are no editable acquisition parameters. No production release or automatic import is part of this job.

The v22 checkpoint for the **inventory** is 453 approved offices, 1,274 locked decisions and 284 quarantined Accepts. Its fingerprints are distinct from this stage's **request** checkpoint. Existing provider IDs cannot be reopened. An additional POI sharing a historical name or address/name must pass duplicate review; no fuzzy merging. Use the private v22 release to reproduce the digest manifest with outer-baseline.mjs. Do not commit raw records, snapshots or decisions.

| Stream | Selection and acceptance into the pending queue |
|---|---|
| 30–40 / 40–50 | Eight clipped 0.01° cells per band. Rank in-band density samples with a spatial separation preference. A geographic hit must be inside both the selected cell and the exact reach band after GCJ-02 → WGS84. Density ranks sampling, never assigns membership. |
| Within 30 | Query the 23 previously identified cells with quarantined records and no approved office. Seek **new** entities; do not reconsider the held records. |
| Company searches | Seven fixed official-company / park-directory leads; record source title, URL and address limitations. Qualified hits outside chosen cells are eligible in the outer bands; inside 30 minutes only the selected gap cells qualify. An affiliate, campus, gate or a matching street number is not proof of an office. |

All 46 first pages precede second pages. The limits are 25 POIs/page, 2 pages only when justified by a full previous page, 1.5 s pacing, 3 s before a single retry, 12 attempts per dispatch and 48 **including retries** over the entire campaign. Therefore some full cells will remain incomplete. Separate artifacts bind the stage to its immutable plan, geometry, historical digests, lead set, request ledger and cached responses. Reserve quota before I/O. Do not replay success, uncertain calls or exhausted retries. Repeated network failures across cells stop the stage. If a previous started run has lost its checkpoint, refuse a new budget.

Only EXECUTION_BUDGET calls for another fresh manual dispatch on the same branch. On network/auth/quota or missing-checkpoint stops, retain the artifact and investigate before continuing. At PLAN_COMPLETE, PLAN_COMPLETE_WITH_GAPS or the lifetime budget, stop. Use the final cumulative artifact once. In the existing Review Console choose **追加待审候选** and open **review/review-bundle.json**. Sample the credible group, then inspect priority exceptions; every candidate stays pending until an explicit human decision. Export the human session for independent validation before any map update. Discovery never upgrades location confidence or estimates employment.

The artifact includes the sanitized provider snapshot, normalized candidates, exclusions, per-query coverage GeoJSON, source-lead hits, pending counts and an acquisition report. Unqueried, failed, partial, full-page and saturated are distinct. A zero response does not establish zero offices. The denominator of source-backed name hits is seven discovery leads, not every company in Shanghai. The Console's published initial view is the launch plan; loading an artifact shows that run's actual coverage.


## Reproduce the offline review overlay

Keep the six files from the final Actions artifact and the private investigation.json in one offline folder. The latter binds each search dossier and cited conclusion to the input snapshot hash and exact POI ID, company name and address. Set JINKE_OUTER_REVIEW_INPUT to that folder when running the explicit company-access review build against the private 453-office release. The builder recomputes reach, exclusions, candidates, bundle and QA from the cached responses. It refuses incomplete/changed artifacts and mismatched evidence. The default build does not include the private bundle.

The source review distinguishes a corporate office or research team at the specific location from company identity, registration, an older lease, a group-level address, or a named production site. Negative and inconclusive searches do not imply absence. Each dossier records its search terms; the Console publishes compact findings and selected source links, not downloaded source text or the raw POI cache. All third-party data stay out of Git. Screening suggests decisions only. Reopening the original pre-investigation bundle cannot downgrade the active evidence pass.
