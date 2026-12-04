# Review map: three location tiers

The v29 ledger remains a 679-office historical inventory. Its four frontend artifacts, review decisions and economic data are unchanged. v30 is a display projection: verified and mapped are office layers; candidate is a separate class and never contributes to the office total. None of these counts is employment.

Use the three checkboxes in Company Access. Verified and mapped start on; candidates start off. Counts beside the switches are available in the selected reach. Search uses the full review directory independently of reach and layer switches. Results distinguish entity names/aliases, relationships and addresses. Locked exclusions and quarantines keep their status and are never added to a clustered source. Switching basemaps restores three independent clustered sources. The Review Console remains the place to inspect records excluded from the map.

**Admission.** Existing verified offices retain their classification. Existing mapped/building/address records stay mapped. Open map records can qualify directly if they specify office use, identifiable operator, recent source information and usable coordinates. No second source, legal suffix or footprint is universally required. Older or less explicit sources can supply candidate pins. Obvious non-office sites, generic buildings, ambiguous brand outlets, closed sites and historical overlaps are excluded. Multiple names or related entities are never merged by fuzzy similarity. Conservative historical overlap checks may withhold real second offices. New mapped pins are source claims, not occupancy verification.

**Sources.** Offline replay uses sealed Shanghai OSM nodes/areas, the prior Overture November 2026 regional snapshot, and references to already displayed private AMap candidates. It makes no network requests. Only existing non-rejected pending/needs-review rows are eligible for private candidate references. No new AMap payload, retention extension or public export. OSM and Overture outputs are separate; per-row provider, ID, category, date, source and licenses travel with open records. The Review Site includes the ODbL component download, attribution, Foursquare NOTICE, Apache 2.0 and CDLA text. No historic ledger is promoted, relocated or reopened.

**v30 baseline.** 9 verified, 697 mapped (670 historical plus 27 additional), 780 candidates (686 private references and 94 open records). At 50 minutes, the office layers cover 80 cells versus 68 before; including candidates covers 134. In the four historical Zhangjiang target rectangles: 196 office pins, unchanged, plus 146 candidates. These rectangles are not the administrative boundary. Of five target companies (SMIC, 华虹, USI, AMD and 豪威), the office layers identify one (豪威); including candidates identifies two (+USI). Name/alias matching excludes address-only and park mentions. This benchmark counts identifiable companies, not individual legal subsidiaries or verified-occupancy recall. See the adjacent benchmark JSON for all cumulative bands.

**v31.** Review Explore uses the attributed OpenFreeMap vector basemap without a key. AMD’s [corporate locations directory](https://www.amd.com/en/corporate/locations.html) lists three Pudong addresses. The Boyun Road office is mapped at doorplate precision using consistent existing points at No. 2, Puruan Building; the other official addresses are searchable without a pin. Current layers: 9 verified, 698 mapped and 780 candidates. All 1,199 historical candidate search records remain accessible in their original review context.

From the repo root run (packaging requires Python Playwright, Chromium and curl; `JINKE_CHROMIUM` optionally selects the browser):

    node scripts/company-access/tiers/build.mjs CACHE REVIEW_DATA HISTORICAL_LEDGERS OUTPUT
    node scripts/company-access/tiers/package.mjs EXISTING_REVIEW_CHECKOUT OUTPUT
    node --test tests/company-access-tiers.test.mjs

Private source inputs are the same sealed v29 cache and existing review package. Only aggregate counts, licenses, code and output hashes are tracked in this PR.
