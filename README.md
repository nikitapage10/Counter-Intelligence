# Counter Intelligence

Interactive projection for the kitchen island: a projector + Kinect turn the countertop into
winter scenes you can touch. Everything runs locally on one Windows laptop - no internet needed.

## Run it (Windows)
1. On GitHub: **Code -> Download ZIP**. Right-click the ZIP -> Properties -> tick **Unblock** -> OK, then extract.
2. Double-click **`start.bat`**. It builds the small Kinect bridge with the C# compiler built
   into Windows, starts it, and opens the app in Chrome.
3. Drag the window onto the projector and press **F** (fullscreen), then **K** to fit the image to the island.

No Kinect yet? It still works: the mouse simulates hands (drag = touch, right-click = place a cup).

## Try it without Windows
From the `web` folder run `python3 -m http.server 8080` and open http://localhost:8080.

## Keys
`1 2 3` / arrows scenes · drag touch · right-click cup · `B` fake ball bounce · `R` reset ·
`F` fullscreen · `K` fit to island · `T` tuning · `D` debug view · `M` mouse on/off · `H` help ·
`L` music mode · `S` sound effects · `O` show/hide pretend cups (demo)

The bottom bar has the same controls: ◀ scene menu ▶, Cup tool, Bounce, Cups overlay, Sound,
♪ Music (pick **Computer audio** — choose *Entire screen* and tick *Share system audio* —
Microphone, a music file, or a demo beat), reset, fullscreen, help.

## On the table (no laptop needed)
Hold the **Hold for menu** button in the middle of either long edge for a moment: a menu opens
facing you with every scene and game (photo tiles), a Music tab, sound, music on/off and reset.
Tapping outside it closes it. Pong opens an on-table keyboard to search teams and name shooters.

## Music mode
Reacts to the music: computer audio, microphone, a music file or a demo beat (the online preview
blocks the mic and computer audio; use a music file there). Visual layers you can stack or solo:
lasers, EQ bars, border spectrum, shockwaves, spotlights, warp speed, waveform, rim glow, or let
Random solo / Random mix change them. Intensity, beat colour palettes, and optional "next scene on
drops". Characters hop, lights chase and cups pulse on the beat; drops crack the frost and burst snow.

## Scenes and games
Scenes: Snow Field, Frozen Pond, Winter Village, Ski Mountain, Northern Lights, Gingerbread Bakery,
Fireside, Snow Globe, Ice Fishing, Santa's Workshop, Hot Springs, Fireworks, Stargazing, Champagne,
Après Disco, Coors Field, Mile High, Union Station, Laser Rave, Red Rocks. Several are build-and-create
(gingerbread decorating, snowmen, workshop presents, stone cairns, firework shows, constellations,
disco beat loops, filling the stadium).
Games: Mile High Pong, Kings Cup, Higher or Lower, Party Prompts, Spin the Snowflake, Drinking Dice,
Snow Hockey, Catch the Snowflake, Flip Cup Race, Colorado Trivia, Drop Pad, Present Hunt,
Cup Curling, Reaction Slam, Hot Potato.

## Look
Every scene is a hybrid: a generated photo-real image (`web/assets/bg-*.jpg`) under live GPU
effects (`web/js/backdrop.js`: ripples, lantern light, frost melt, atmosphere mist), with
code-drawn and sprite characters on top. Sound effects are synthesised live (`web/js/sfx.js`).

## Mile High Pong
Pick a college team for each end with the on-table arrows or SEARCH (all ~1,200 NCAA schools,
on-table keyboard). Line cups up on the rack template; sinking a cup = lifting it out. Rule buttons
in each corner: Island, On Fire, Re-rack (2 per game), Balls Back, Bounce, Redemption. Each team has
two shooter name pads: tap yours before you shoot (hold to rename); hits are credited to the lit
shooter, and the end-of-game screen shows cups per player, MVP and who sank the last cup.

## Project layout
```
start.bat              build + launch
bridge/Bridge.cs       local web server + Kinect depth stream (C# 5, no installs)
web/index.html         the app page
web/js/main.js         app shell: scene registry, keys, UI
web/js/input/          Kinect + mouse -> InteractionField (touch / hover / objects), cup tracking
web/js/scenes/         one file per scene
web/js/fx.js           shared effects (sparkles, snowfall, glow sprites, noise)
web/js/backdrop.js     hybrid photo + WebGL effect layer under every scene
web/js/sfx.js          synthesised sound effects
web/js/teams.js        college teams (web/data/teams.json + logo sprite sheet)
web/assets/            generated backdrops, character sprites, cups, cards, logos
tools/                 scene test runner, image generator, team fetcher
web/js/warp.js         fits the image onto the island (keystone correction)
```

## Adding a scene
Create `web/js/scenes/myscene.js`:
```js
export default class MyScene {
  static id = 'myscene';
  static title = 'My Scene';
  static kind = 'ambient';                                  // or 'game' (menu group)
  static backdrop = { image: 'bg-pond.jpg', fx: 'ripple' }; // optional hybrid backdrop
  constructor(app) { this.W = app.W; this.H = app.H; }   // canvas is the island seen from above
  reset() {}
  update(dt, field) {
    // field.touches / field.hovers / field.objects: [{x, y, area, height}] with x, y in 0..1
    // field.sample(field.touch, x, y) -> 0..1 at any point
  }
  render(ctx) {}
  onEvent(name, e) {}  // 'cupAdded', 'cupRemoved', 'bounce' with e.x, e.y in 0..1
}
```
Then import it in `web/js/main.js` and add it to `SCENES`.
