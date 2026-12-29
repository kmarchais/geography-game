# Atlas practice designer

Open Game modes and choose Create a game. Players can try European capitals without signing in. The creator saves one game per Atlas account on this device. Existing drafts stay in the guest profile. Copy game JSON lets another player import the same rules. Clear draft removes it. Replaying a game uses no credits and never submits a ranked score.

Signed-in players can describe a game or ask for changes to the current draft. Atlas sends the request and tool exchanges to OpenAI. The manual option produces a prompt for the player to copy into ChatGPT. Paste the resulting JSON into the creator to validate and play it. This option does not link an account. Direct subscription usage requires [hosted app access](https://developers.openai.com/siwc/token-sharing-open-source).

Build the catalog with `practiceCatalog(world, regional)` using the existing world and regional snapshots. Only the 195 world IDs can be answers. The regional snapshot supplies membership, including overlaps. Atlas uses [GeoNames country data](https://download.geonames.org/export/dump/countryInfo.txt) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), cross-checked against [Countries](https://github.com/mledoze/countries). Atlas adds French names, spelling corrections and one answer per country. The quiz uses Astana for Kazakhstan and Ngerulmud for Palau.

For countries with multiple seats, Atlas uses Sucre for Bolivia, Pretoria for South Africa, Mbabane for Eswatini and Sri Jayawardenepura Kotte for Sri Lanka. Yaren is the de facto seat for Nauru. Jerusalem and East Jerusalem represent the respective Israeli and Palestinian claims. These choices do not settle disputed status.

## Example

For “Help me revise European capitals”, call `search_geography` with Europe, then `set_stage` with these arguments.

```json
{
  "number": 1,
  "rule": {
    "region": "europe",
    "ids": [],
    "prompt": "country",
    "answer": "capital",
    "choices": 4,
    "rounds": 10,
    "points": 1,
    "reviewMisses": true
  }
}
```

Add a second stage with capital prompts, globe answers and zero choices to practice locating those countries. Each stage draws its own targets. Use explicit IDs in both stages to cover the same set. Use `remove_stage` to drop a stage. Call `simulate_game` to see the first question, possible points and maximum turns. The simulation skips every question, including each unscored retry. Call `export_game` with a title to obtain the versioned definition.

## Host integration

The shared Node and Worker API exposes GET and POST at `/atlas-api/practice`. GET reports availability and remaining requests. POST requires a confirmed Atlas session and accepts a prompt plus an optional initial game. The server calls GPT-4.1 mini through Responses with storage disabled. It resends tool history within the current request and discards it afterwards. The server keeps usage counts by Atlas account and UTC day.

Atlas reserves one attempt before contacting the provider. Provider failures and timeouts restore the player allowance. They still count toward the shared daily limit. Unsupported requests and design limits count against both. Each provider call has 25 seconds within a 60-second overall deadline. Invalid drafts and unauthenticated requests do not. Each message can make up to eight model requests with 2,048 output tokens each and dispatch up to 20 tools. A request limit does not guarantee a fixed dollar cost.

After player acceptance, call `startPractice(catalog, definition)`. Render the current question from `state()`. Flag values are bundled flag codes. Submit the turn number and selected country ID with `submit(turn, id)`, or pass null to skip. The result gives the solution for feedback. A null question ends play. Replaying a definition draws a fresh shuffle.
