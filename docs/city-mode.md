# City mode

Menu / Game modes includes World · 40 cities. Each run asks for every city once in random order. Players place a pin, adjust it, then confirm. The reveal shows the target in gold, the guess in mint, a surface arc, the distance and the round score. Next city advances without a time limit on reviewing an answer. Skip earns zero. Stop requires confirmation and discards the unfinished score. Explore shows named cities without scoring.

## Population and target locations

`src/globe/cities.json` freezes the 40 largest urban centres by mid-2025 population from [UN DESA, World Urbanization Prospects 2025](https://population.un.org/wup/downloads?tab=Cities). The bulk source is [Cities population and surface data](https://population.un.org/wup/assets/Download/Cities/WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz). Select `Year = 2025`, sort `Pop` descending and retain the first 40 rows. `Pop` is in thousands. The snapshot stores whole inhabitants and retains the source name beside English and French display names. It runs from Jakarta to Bandung. Normal builds do not fetch or update population data.

The UN uses DEGURBA urban centres, contiguous population-grid clusters with a density threshold of 1,500 inhabitants per square kilometre and at least 50,000 inhabitants. These areas can cross municipal boundaries and exclude lower-density metropolitan suburbs. Targets use the source's population-weighted centroid, `PWCent_Longitude` and `PWCent_Latitude`, in longitude/latitude order. They represent the urban area rather than a particular landmark.

Hajipur remains at rank 34. The [UN methodology FAQ, question 14](https://population.un.org/wup/assets/Publications/undesa_pd_2025_faq_wup25.pdf), warns that its delineation appears to combine multiple distinct cities and towns because of coarse population data. Help and the mode's city list disclose this limitation.

## Scoring and persistence

`src/globe/cities.ts` calculates great-circle distance using a sphere with mean Earth radius 6,371.0088 km. Each confirmed pin earns 5,000 points within 25 km. Beyond that radius, points equal `round(5000 * exp(-(distanceKm - 25) / 1500))`. The maximum run score is 200,000. Skips earn zero. Duration breaks equal-score ties and excludes answer-review time and the touch double-tap recognition delay.

The API uses mode `cities` and rules `5`. It assigns the deck, validates coordinates and answer order, calculates points itself and deduplicates identical retries. Clients cannot submit a score. City runs use the existing run table, ownership checks, publication and Google claim routes. No database migration is needed. City runs do not change country statistics or country rankings.

Completed runs are saved under `atlas-cities-v5`, with a separate account suffix when signed in at the start. Offline games keep local history and cannot enter the public ranking. A server connection failure during play has the same effect. Publishing a nickname or claiming a score with Google requires Save. The public ranking keeps one best run per published player; private account history retains completed server runs. Incomplete runs never become scores. Local history retains up to 100 completed runs. The score dialog reads the latest 20 server runs or the device history for a guest.

## Verification

`src/globe/cities.spec.ts` checks dataset membership, spherical distances, scoring and history validation. `tests/server/cities.test.mjs` checks coordinate validation, score forgery, retries, ordering, stop, publication, account claims and ranking isolation. `tests/globe/cities.spec.ts` exercises all 40 rounds, pinning, results, publication, Explore, Stop, offline play, French and return to the country challenge on desktop, phone and tablet profiles. Browser tests use an isolated in-memory API and software WebGL. Shared web code also builds for Android; these browser checks do not prove an installed APK works.

Local verification on 2026-11-11 passed 670 unit tests, 39 API tests and 24 city/world/regional browser checks. After the final touch-timing change, 14 city browser checks passed across the three profiles. The desktop-only omission is the touch-duration check. The existing 26 legacy unit skips and two opt-in Worker-runtime skips remain. Build, type checking, scoped ESLint and source-row comparison passed. The Vite bundle-size warning remains. Evidence is in `.local/cities-verification.json`. This change has not been deployed or installed on a phone.
