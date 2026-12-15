# Kinect day one: checklist

About 45 minutes the day the Kinect arrives. Do it with the lights set the way they'll be at the party.
Print this or keep it open on your phone.

## 1. Hardware (10 min)
- [ ] Kinect v2 + its **Kinect Adapter for Windows** (the power brick + USB 3 box). The Kinect does not work without it.
- [ ] Plug the adapter into a **USB 3** port on the Surface (blue / SS port, or a USB-C hub with USB 3). Not through a cheap USB 2 hub.
- [ ] Install **Kinect for Windows SDK 2.0** (free, from Microsoft). Reboot.
- [ ] Open **Kinect Studio** or "SDK Browser → Kinect Configuration Verifier" once: everything green (USB controller warnings in yellow are usually fine).
- [ ] Mount: the Kinect looks down at the island from the same side as the projector, **1.0 to 1.6 m above the counter** (its depth range starts at 0.5 m; best accuracy below 2 m). The whole island must be in view: check with the live view in step 3 of the wizard.
- [ ] Keep it steady: a bumped Kinect means redoing step 3.

## 2. Start the app (2 min)
- [ ] Run `start.bat`. The black bridge window should end with **kinect connected**.
      - "not compiled in … mouse mode only" = the SDK wasn't found: reinstall the SDK, then rerun start.bat.
      - "kinect NOT available" = check the adapter's power and that it's in a USB 3 port.
- [ ] The status line at the bottom-left of the app should show `Kinect 30 fps`.

## 3. Setup wizard (10 min) · press **U** (or Party tab → Kinect setup)
1. **Fit**: drag the 4 corners so the white border sits exactly on the island's edges. Done.
2. **Empty table**: clear everything off and step back. It counts down and learns the surface.
3. **Line up**: hold a fingertip on each glowing dot for a second. Aim for **Great** or **Good** on the check dot; redo if it says Poor.
4. **Hands & cups**: put one of your party cups in the circle, lift it, then lay a hand flat. Save.
5. **Test**: wipe your hand around: gold dots should follow your fingers closely; put down 3 cups: each gets a green ring and a number.

## 4. Game checks (15 min) · press **D** for the debug view while testing
Debug view shows what the Kinect sees: gold = touches, green rings = cups (with id), blue = other objects.

| Game | Do this | It works if | If not |
|---|---|---|---|
| Snow Field | drag your hand through the snow | trails follow your hand, no ghost trails when you lift it | T panel → raise *Touch: max height* a little |
| Mile High Pong | rack 10 cups on the template, lift one | each cup gets a ring; lifting one = HIT! within ~1 s | cups merging: space them 1 cm apart; T → *Cup: diameter* |
| Flip Cup | put a cup **upside down** on a PUT IT HERE spot | the ring fills and it counts after 2.5 s | if it never fills, the flipped cup isn't seen as a cup: redo wizard step 4 with a cup upside down |
| Stack Cup | stack 3, then 6 cups in a ring | the count goes up ~1.5 s after each cup; STACKED! at the end | D shows stack height under the ring; tall stacks fall back to "object" tracking |
| Cup Curling | slide a cup into the house | it becomes a stone where it stops | slide slower / let it settle 1 s |
| Hot Potato / Reaction Slam | tap fast | taps register on the first try | T → lower *Touch: min height* |
| Any menu | hold "Hold for menu" for 1 s | menu opens facing you | hands too high: hold flatter |

## 5. Speed (5 min)
- [ ] Press **V** (speed check): any scene under 45 fps switches to lite mode automatically.
- [ ] Press **Y** (rehearsal, ~10 min): plays everything and saves `rehearsal-report-….html` to Downloads.
      Film a minute or two of it on your phone from each long side, and send the report + video to Claude.

## If something goes wrong at the party
- **P** = calm mode (quiet scene, music off). Press again to go back.
- Kinect unplugged or frozen: scenes keep running; touches just stop. Replug it; it reconnects by itself.
- Anything weird: close the app window and run `start.bat` again (settings are saved).
