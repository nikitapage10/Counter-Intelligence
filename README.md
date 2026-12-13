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
`F` fullscreen · `K` fit to island · `T` tuning · `D` debug view · `M` mouse on/off · `H` help

## Project layout
```
start.bat              build + launch
bridge/Bridge.cs       local web server + Kinect depth stream (C# 5, no installs)
web/index.html         the app page
web/js/main.js         app shell: scene registry, keys, UI
web/js/input/          Kinect + mouse -> InteractionField (touch / hover / objects), cup tracking
web/js/scenes/         one file per scene
web/js/fx.js           shared effects (sparkles, snowfall, glow sprites, noise)
web/js/warp.js         fits the image onto the island (keystone correction)
```

## Adding a scene
Create `web/js/scenes/myscene.js`:
```js
export default class MyScene {
  static id = 'myscene';
  static title = 'My Scene';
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
