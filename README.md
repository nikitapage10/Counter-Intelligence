# Counter Intelligence

Interactive projection for the kitchen island: a projector + Kinect turn the countertop into
winter and New Year's Eve scenes you can touch. Everything runs on one Windows laptop with no internet,
except the phone features (guest wall, photos, phone remote), which need it.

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
`L` music mode · `S` sound effects · `O` show/hide pretend cups (demo) ·
`A` autopilot · `P` calm mode · `W` welcome screen · `G` border · `X` transition · `V` speed check ·
`U` Kinect setup

The bottom bar has the same controls: ◀ scene menu ▶, Cup tool, Bounce, Cups overlay, Sound,
♪ Music (pick **Computer audio** — choose *Entire screen* and tick *Share system audio* —
Microphone, a music file, or a demo beat), reset, fullscreen, help.

## On the table (no laptop needed)
Hold the **Hold for menu** button in the middle of either long edge for a moment: a menu opens
facing you with every scene and game (photo tiles), a Music tab, sound, music on/off and reset.
Tapping outside it closes it. Pong opens an on-table keyboard to search teams and name shooters.

## Party mode (runs by itself)
Everything here is also on the on-table menu's **Party** tab.
- **Theme**: **New Year's Eve** (the default) or **Christmas**, on the Party tab. New Year's changes the
  welcome, gold and silver string lights, the cards, words and prizes in the games, and the autopilot
  skips the Christmas-only scenes (Santa, Gingerbread Bakery); they're still in the menu.
- **Ball Drop show (New Year's Eve)**: from **11:00 PM** a small "BALL DROP IN mm:ss" pill sits on
  both sides over whatever is playing; from 11:30 a reminder pops up every few minutes, and in the last
  minute a big "TABLE LOCKS IN 0:43 · WRAP UP YOUR GAME!" banner. At **11:45 the table locks** into the
  Ball Drop show, filmed by a moving 3D camera: the crystal ball on its pole over a packed plaza, with
  shots that change on the music (straight down the pole, orbiting the ball, a tunnel of the night's
  photos and notes, a glowing city grid). Guests' photos and notes fly in and orbit the ball, one at a
  time swooping to the front for each side. In the last minute the ball really comes down the pole,
  then the last 10 seconds rush it up to fill the table; at 0:00 it lands, bursts into sparks and
  2027 + HAPPY NEW YEAR with fireworks (tap the table for more). The menu and the remote's scene buttons are locked until
  ~12:06, then the party stats come up and the night goes on.
  - **Unlock early**: the phone remote's **Unlock table** button, or Shift+U on the laptop.
  - **Try it any time**: Party tab → **Preview** (jumps to 70 s before the 11:45 lock, so you see the
    warning banner, the lock and the show) or **Last 90 s** (straight to the final countdown and
    midnight). **End preview** puts everything back. The phone remote has the same buttons.
  - **Midnight auto** turns the whole thing off. Check the laptop's clock is right on the day.
- **Welcome screen**: "HAPPY NEW YEAR / from Nikita" (or "HAPPY HOLIDAYS" in the Christmas theme)
  spelled in twinkling lights, readable from both sides; touch to start. The message and the
  signature can be edited on the table; it shows at start unless you turn that off.
- **Autopilot** (`A`): a new ambient scene every 2, 4 or 8 minutes, only when nobody has touched the
  table for 20 s; it never interrupts a game, and an untouched game returns to scenes after 10 minutes.
- **Transitions** (`X`): dissolve, frost wipe, blizzard, random, or a plain cut.
- **Borders** (`G`): edge glow (takes the scene's colours), string lights (chase the beat in music
  mode), frost, gold frame, neon.
- **Cup buddies**: in scenes that don't use cups, a penguin or snowman keeps each cup company and
  waves goodbye when it's picked up.
- **Touch FX** (`web/js/touchfx.js`): in every scene, fingers leave short glowing trails, a touch sends a
  soft ring of light, and resting cups get a warm breathing halo. Games with precise controls turn it
  off or skip the cup glow (`static touchFx` on a scene); `touchFx: false` in the config turns it off.
- **Ambient sound**: a quiet bed per scene (wind, fire crackle, water, crowd, station, chimes,
  crickets) while music mode is off.
- **Speed check** (`V`): plays each scene for 4 s and shows its frame rate; scenes under 45 fps
  switch to a lite mode (lower-resolution photo layer). During the party, a scene that drops below
  32 fps for 6 s goes lite by itself.
- **Fail-safes**: a scene that keeps throwing errors is skipped; the frame loop always keeps going;
  if the Kinect stops sending, scenes keep playing. **Calm mode** (`P`) jumps to Northern Lights with
  music off; press again to go back.
- **Offline check**: `node tools/check-offline.js` (with the local server running) opens every
  scene with the internet blocked and reports anything that tried to reach out.

## Music mode
Reacts to the music: computer audio, microphone, a music file or a demo beat (the online preview
blocks the mic and computer audio; use a music file there). Visual layers you can stack or solo:
lasers, EQ bars, border spectrum, shockwaves, spotlights, warp speed, waveform, rim glow, or let
Random solo / Random mix change them. Intensity, beat colour palettes, and optional "next scene on
drops". Characters hop, lights chase and cups pulse on the beat; drops crack the frost and burst snow.

## Scenes and games
Scenes: Snow Field, Frozen Pond, Winter Village, Ski Mountain, Northern Lights, Gingerbread Bakery,
Fireside, Snow Globe, Ice Fishing, Santa's Workshop, Hot Springs, Fireworks, Stargazing, Champagne,
Ball Drop (a crystal ball that drops with the real clock from 11 PM to midnight), Midnight Countdown
(the last minute of the year, then HAPPY NEW YEAR 2027), Après Disco, Coors Field, Mile High, Union Station, Laser Rave, Red Rocks. Several are build-and-create
(gingerbread decorating, snowmen, workshop presents, stone cairns, firework shows, constellations,
disco beat loops, filling the stadium).
Games: Hit Midnight (tap your pad at exactly 0:00 after the clock vanishes; closest scores, furthest
drinks), Mile High Pong, Kings, Card Table (Poker Night, Blackjack, Ride the Bus, Beat the Dealer), Stack Cup, Party Trivia, Higher or Lower, Party Prompts, Spin the Snowflake, Drinking Dice,
Snow Hockey, Catch the Snowflake, Flip Cup Race, Colorado Trivia, Drop Pad, Present Hunt,
Cup Curling, Reaction Slam, Hot Potato, Hand Twister (keep a hand on every dot the spinner calls),
Heads Up (describe / act / hum the word for your guesser, 8 decks).
Cup Shuffle (follow the gold disco ball, or the ornament in the Christmas theme: the table shuffles the cup spots, or a Shuffle Master slides the
real cups), Pictionary (draw with a finger on the table, 327 words, a gallery of the night's drawings).
Bomb Defusal (co-op: the defusers touch the cracker bomb, the experts read the manual on their phones
by scanning the code on the table, or open `manual.html` on the laptop; you can also print it).
Guest scenes: Memory Lane (notes + photos), Party Stats.

## Look
Every scene is a hybrid: a generated photo-real image (`web/assets/bg-*.jpg`) under live GPU
effects (`web/js/backdrop.js`: ripples, lantern light, frost melt, atmosphere mist), with
code-drawn and sprite characters on top. Sound effects are synthesised live (`web/js/sfx.js`).

## Flip Cup Race
Red lines up along one long side, Green along the other. Each player has a station in front of
them: FLIP HERE at the table edge, a TAP IF FLIPPED backup button, and a PUT IT HERE spot. Flip,
then slide the flipped cup onto your spot: after 2.5 seconds it counts and your next teammate's
station lights up. 2-6 players per team.

## Kinect setup (U, or Party tab → Kinect setup)
A five-step wizard: fit the picture to the island, learn the empty table, line up the Kinect with
four fingertip touches (plus an accuracy check), measure a hand and a cup to set the touch / cup
heights, then a live test with swipe speeds. Without a Kinect it runs as mouse practice and saves
nothing. If the Kinect stops sending, touches and cups are dropped instead of freezing.

## Phones: guest wall, photos and the remote
Guests scan the QR code on the table and send a message or a photo from their phone. It works on the
Wi-Fi or on mobile data. Nothing to install and no Wi-Fi setup, but the laptop needs internet.

- **One-time setup (2 minutes):** on GitHub open the Counter-Intelligence repo → Settings → Pages →
  "Deploy from a branch" → branch `main`, folder `/docs` → Save. After a minute the phone pages are at
  https://nikitapage10.github.io/Counter-Intelligence/ . That's it.
- **Memory Lane** (guest notes + party photos in one scene): photos (with an optional caption written on
  the polaroid strip) and notes (handwritten-style cards) circle the table on two slow carousels, each
  appearing a few times so the table stays full. Nothing enlarges by itself: hover a hand over one to
  make it grow, tap it to expand it, tap again to close. In party mode (autopilot on) new notes slide
  along the edge for a moment, and between games Memory Lane comes up by itself for about a minute.
  With no internet the corner says so; posts sent meanwhile arrive when it's back (notes within 12 h,
  photos within 3 h).
- **Party Stats:** the night in numbers: time partied, games played, cups sunk, table taps, most
  played scenes, champions, MVPs (named Pong shooters), best moments and the guest book. It comes up
  by itself after 3 hours of party mode (every ~30 min), or open it any time (Party tab → Stats, or
  the remote's Stats button). Stats start fresh each party night; Party tab → Clear stats (tap twice)
  wipes them by hand. The rehearsal and speed check don't count.
- **Phone remote:** menu → Party → **Phone remote**, scan that code with your phone and bookmark it.
  Change scenes, start the midnight countdown, music, autopilot, calm mode, theme and more, and on the
  Guests tab hide anything that shouldn't be on the table. Keep that link to yourself: it controls the
  table. Rude words are masked automatically.
- **How it works / privacy:** posts travel through ntfy.sh, a free public message relay, protected by
  the long random code in the QR link (anyone with the guest link can post, and could read posts).
  ntfy deletes messages after 12 h and photos after 3 h; the laptop keeps its own copy for the night.
  ntfy allows about 250 posts a day per home internet connection (guest messages, photos and remote
  taps together). If it runs out, the guest page tells people to send on mobile data instead.

## Rehearsal (Y, or Party tab → Rehearsal)
A ~10 minute dress rehearsal: every scene plays for 15 s with fake fingers and cups, the demo beat
runs for part of it, and borders change along the way. A yellow caption bottom-left shows the time,
scene and fps, so you can film it. At the end it puts back what you had and downloads
`rehearsal-report-….html` (fps per scene, slowest frames, any errors, a picture of each scene).
Press Y again to stop early. Send the report (and the video) to Claude.

When the Kinect arrives, follow [KINECT-DAY-ONE.md](KINECT-DAY-ONE.md) step by step.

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
