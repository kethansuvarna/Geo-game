# Geo Describe

A team party game for one phone. A country is highlighted on a zoomable map. The
player describes it to their team without saying its name or anything that rhymes
with it. Every country the team gets earns a point. When the timer runs out, the
phone passes to the next team.

## Put it on your phone

1. Create a GitHub repository and upload everything in this folder.
2. In the repository, open **Settings → Pages**, choose the `main` branch and the
   `/ (root)` folder, and save.
3. Open the Pages address on your phone (it looks like `https://yourname.github.io/repo-name/`).
4. Add it to your Home Screen (iPhone: Share → Add to Home Screen. Android: menu → Install app).

After the first visit it opens and plays with no signal.

## The map

The game needs world map data. Two ways to provide it:

- **Do nothing.** The first time you open the game online it downloads the map
  and keeps a copy on the phone for offline play.
- **Bundle it in the repo (recommended).** Run `./get-map.sh` once on a computer,
  then commit the new `data/world.js`. Now the game works even on the very first
  visit with no internet. On Windows PowerShell:

  ```
  $j = (Invoke-WebRequest "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json").Content
  Set-Content data/world.js "window.WORLD_TOPO=$j;"
  ```

The map comes from [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth, public domain).
The setup screen shows "Map ready · N countries" once it has loaded.

## How a game works

- Setup: teams (2 to 8), players, optional player and team names, a target score
  (10 up to 150, or **All countries**) and the time per turn (30 seconds to 3 minutes).
- Players are shuffled into teams. Shuffle again if you don't like the split.
- Each turn: pass the phone, tap **Start turn**, describe, tap **Got it** for each correct country.
- Play ends after the round in which a team reaches the target (a tie at the top gets an extra round).
  With **All countries** it ends when every country has been used.
- **Give up** (top left) pauses the clock and asks before ending the game.
- **Skip** swaps the country for another one at no cost (a skipped country comes back later).
- **Hint** (top left of the map) reveals one clue at a time: where it is, its neighbours, what it is famous for, then its capital and language.
- Each country shows its flag next to its name (flag emoji: fine on iPhone and Android, but Windows desktop browsers show two letters instead).
- Map: drag to pan, pinch or double-tap to zoom, **Reset** re-centres on the country.

## Files

- `index.html`, `style.css`, `app.js`: the game
- `hints.js`: the clues for each country; `flags.js`: country codes for the flag emoji
- `data/world.js`: map data (placeholder until you run `get-map.sh`)
- `sw.js`, `manifest.webmanifest`, `icons/`: offline support and the Home Screen app
- After changing any file, bump `CACHE` in `sw.js` (for example to `geo-describe-v2`).
