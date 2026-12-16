// Builds web/manual.html (the Bomb Defusal manual for phones) from the rule data in
// web/js/scenes/bomb-rules.js, so the tables always match the game.
// Usage: node tools/build-manual.mjs        (then check with: node tools/test-bomb.js)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as R from '../web/js/scenes/bomb-rules.js';

const out = fileURLToPath(new URL('../web/manual.html', import.meta.url));
const outDocs = fileURLToPath(new URL('../docs/manual.html', import.meta.url)); // the copy phones open online
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const sym = (s, size = 44, color = '#3a1d12') => s.stroke
  ? `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><path d="${s.stroke}" fill="none" stroke="${color}" stroke-width="${s.id === 'CANDY CANE' ? 13 : 7}" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  : `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><path d="${s.fill}" fill="${color}"/></svg>`;
const chip = (name, hex) => `<span class="chip" style="--c:${hex}">${name}</span>`;

// worked examples, computed with the real rules
const exWires = { serial: 'FROST-2M7', wires: ['BLUE', 'RED', 'GOLD', 'WHITE'] };
const exSum = exWires.wires.reduce((s, c) => s + R.WIRE_VALUES[c], 0);
const exCut = R.wireToCut(exWires) + 1;
const exDial = { serial: 'PINE-5T3', bells: 2, ribbon: 'GOLD', dial: { reading: -9 } };
const exDialT = R.dialTarget(exDial);

const symbolRows = [...R.SYMBOLS].sort((a, b) => a.id.localeCompare(b.id)).map((s) =>
  `<tr data-symbol="${s.id}"><td class="sym">${sym(s)}</td><td class="name">${s.id}</td><td class="warm">${s.v[0]}</td><td class="cool">${s.v[1]}</td></tr>`).join('\n');
const lightCols = Object.keys(R.LIGHT_COLORS);
const lightRows = R.LIGHT_MAP.map((m, i) =>
  `<tr data-bells="${i}"><th>${i === 3 ? '3 or more' : i}</th>${lightCols.map((c) => `<td data-flash="${c}">${chip(m[c], R.LIGHT_COLORS[m[c]])}</td>`).join('')}</tr>`).join('\n');
const wireRows = Object.entries(R.WIRE_VALUES).map(([c, v]) => `<tr><td>${chip(c, R.WIRE_COLORS[c])}</td><td data-color="${c}">${v}</td></tr>`).join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1a0d0a">
<title>Cracker Bomb Field Manual</title>
<style>
  :root { --bg: #160b09; --card: #fbf4e6; --ink: #2b1810; --muted: #7b5b48; --red: #c8243a; --gold: #e9b13c; --green: #1f8a45; }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; }
  body { margin: 0; background: radial-gradient(circle at 50% -10%, #4a1414 0, var(--bg) 60%) fixed; color: var(--ink);
    font: 17px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; padding: 0 0 60px; }
  header { color: #fff3dc; text-align: center; padding: 28px 18px 10px; }
  header .kicker { letter-spacing: .25em; font-size: 12px; color: var(--gold); font-weight: 800; }
  header h1 { margin: 6px 0 4px; font-size: 30px; line-height: 1.1; }
  header p { margin: 0 auto; max-width: 520px; color: #e8cfb5; font-size: 15px; }
  nav { position: sticky; top: 0; z-index: 5; display: flex; gap: 8px; overflow-x: auto; padding: 10px 12px; background: rgba(22,11,9,.92);
    backdrop-filter: blur(6px); border-bottom: 1px solid #3a1f18; }
  nav a { flex: none; color: #ffe7c2; text-decoration: none; font-weight: 800; font-size: 14px; padding: 8px 12px; border-radius: 999px; background: #3a1d17; border: 1px solid #6b3a26; }
  main { max-width: 760px; margin: 0 auto; padding: 0 12px; }
  section { background: var(--card); border-radius: 18px; padding: 18px 18px 16px; margin: 16px 0; box-shadow: 0 8px 28px rgba(0,0,0,.45);
    border-top: 8px solid var(--red); scroll-margin-top: 64px; }
  section:nth-of-type(even) { border-top-color: var(--green); }
  h2 { margin: 0 0 4px; font-size: 24px; }
  h2 small { display: block; font-size: 13px; color: var(--muted); letter-spacing: .12em; text-transform: uppercase; }
  h3 { margin: 18px 0 6px; font-size: 18px; }
  ol, ul { padding-left: 22px; margin: 8px 0; }
  li { margin: 6px 0; }
  .step { counter-increment: step; }
  .box { background: #fff; border: 2px dashed #d9bf98; border-radius: 12px; padding: 10px 12px; margin: 12px 0; font-size: 15px; }
  .box b:first-child { color: var(--red); }
  .note { background: #fff1d0; border-left: 5px solid var(--gold); padding: 8px 12px; border-radius: 8px; margin: 10px 0; font-size: 15px; }
  table { border-collapse: collapse; width: 100%; margin: 10px 0; font-size: 16px; }
  th, td { padding: 7px 6px; border-bottom: 1px solid #e4d3b6; text-align: center; vertical-align: middle; }
  th { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
  td.name { text-align: left; font-weight: 800; }
  td.sym { width: 56px; }
  td.warm, td.cool { font-weight: 900; font-size: 20px; }
  .chip { display: inline-block; min-width: 64px; padding: 3px 8px; border-radius: 999px; font-weight: 900; font-size: 13px; letter-spacing: .04em;
    background: var(--c); color: #111; border: 2px solid rgba(0,0,0,.25); }
  #light-map .chip { min-width: 0; padding: 3px 6px; font-size: 12px; }
  #light-map th, #light-map td { padding: 6px 2px; }
  .diagram { display: block; width: 100%; height: auto; margin: 8px 0; }
  .big { font-size: 20px; font-weight: 900; }
  .tag { font-weight: 900; font-family: ui-monospace, Menlo, Consolas, monospace; background: #f1e6cf; padding: 1px 6px; border-radius: 6px; }
  footer { text-align: center; color: #b99a83; font-size: 13px; margin-top: 24px; }
  @media (min-width: 700px) { body { font-size: 18px; } header h1 { font-size: 38px; } }
</style>
</head>
<body>
<header>
  <div class="kicker">TOP SECRET · EXPERTS ONLY</div>
  <h1>Cracker Bomb Field Manual</h1>
  <p>Somebody booby-trapped the Christmas cracker. You can't see it; the defusers can. Ask them what they see, find the rule here, and tell them exactly what to do.</p>
</header>
<nav>
  <a href="#basics">Basics</a><a href="#wires">Tinsel Wires</a><a href="#keypad">Ornament Keypad</a><a href="#lights">Fairy Lights</a><a href="#dial">Frosted Dial</a>
</nav>
<main>

<section id="basics">
  <h2><small>Start here</small>Know your bomb</h2>
  <p>Every bomb is different, but every rule in this manual uses only three things printed on the cracker. Get these from the defusers first.</p>
  <svg class="diagram" viewBox="0 0 640 270" role="img" aria-label="Diagram of the cracker bomb">
    <defs><linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b51d33"/><stop offset=".5" stop-color="#8e1426"/><stop offset="1" stop-color="#b51d33"/></linearGradient></defs>
    <path d="M70 90 L20 40 L28 70 L12 100 L26 135 L12 170 L28 200 L20 230 L70 180 Z" fill="#a51c30" stroke="#e9b13c" stroke-width="3"/>
    <path d="M570 90 L620 40 L612 70 L628 100 L614 135 L628 170 L612 200 L620 230 L570 180 Z" fill="#a51c30" stroke="#e9b13c" stroke-width="3"/>
    <rect x="70" y="40" width="500" height="190" rx="34" fill="url(#cb)" stroke="#e9b13c" stroke-width="4"/>
    <rect x="62" y="96" width="16" height="78" fill="#1fae4b"/><path d="M70 135 C40 95 25 125 70 135 C40 150 40 170 70 135" fill="#1fae4b"/>
    <rect x="562" y="96" width="16" height="78" fill="#1fae4b"/><path d="M570 135 C600 95 615 125 570 135 C600 150 600 170 570 135" fill="#1fae4b"/>
    <path d="M100 56 H230 V92 H100 L90 74 Z" fill="#f7f0dc"/><text x="108" y="80" font-size="11" font-weight="800" fill="#7a2a2a" font-family="system-ui,Arial">SERIAL</text>
    <text x="152" y="82" font-size="17" font-weight="900" fill="#111" font-family="system-ui,Arial">SNOW-4K7</text>
    <rect x="270" y="54" width="100" height="40" rx="8" fill="#0b0b0d" stroke="#e9b13c" stroke-width="2"/><text x="320" y="82" font-size="22" font-weight="800" fill="#ff3b2f" text-anchor="middle" font-family="system-ui,Arial">3:41</text>
    <g fill="#ffcc3a" stroke="#7a5410" stroke-width="2"><path d="M470 62 c7 0 9 6 9 12 l3 8 h-24 l3 -8 c0 -6 2 -12 9 -12z"/><path d="M500 62 c7 0 9 6 9 12 l3 8 h-24 l3 -8 c0 -6 2 -12 9 -12z"/></g>
    <g fill="#2a1414" stroke="#e9b13c" stroke-width="2"><rect x="90" y="110" width="140" height="105" rx="10"/><rect x="240" y="110" width="100" height="105" rx="10"/><rect x="350" y="110" width="100" height="105" rx="10"/><rect x="460" y="110" width="95" height="105" rx="10"/></g>
    <g font-family="system-ui,Arial" font-size="11" font-weight="800" fill="#ffe3a8" text-anchor="middle"><text x="160" y="166">WIRES</text><text x="290" y="166">KEYPAD</text><text x="400" y="166">LIGHTS</text><text x="507" y="166">DIAL</text></g>
    <g font-family="system-ui,Arial" font-size="15" font-weight="900" fill="#2b1810">
      <text x="100" y="22">① serial number</text><text x="430" y="22">② golden bells</text><text x="250" y="262">③ ribbon bows (both ends)</text></g>
    <g stroke="#2b1810" stroke-width="2" fill="none"><path d="M150 26 L160 54"/><path d="M480 26 L485 58"/><path d="M250 254 L85 180"/><path d="M430 254 L560 180"/></g>
  </svg>
  <ol>
    <li><b>Serial number</b> on the paper tag, like <span class="tag">SNOW-4K7</span>: a word, a dash, then <i>digit · letter · digit</i>. The <b>first digit</b> is the one right after the dash (4); the <b>last digit</b> is the very last character (7).</li>
    <li><b>Golden bells</b> hanging on the holly at the top right: count them. There can be <b>none</b>, or up to 3.</li>
    <li><b>Ribbon colour</b>: the bows tied at both ends of the cracker. <b>RED</b> or <b>GOLD</b> ribbon is <b>warm</b>; <b>GREEN</b> or <b>SILVER</b> ribbon is <b>cool</b>.</li>
  </ol>
  <div class="note"><b>Strikes:</b> every wrong cut or press is a strike (the red lights by the timer). Three strikes, or the clock reaching 0:00, and it goes BOOM. Every module must show <b>SAFE</b> to win.</div>
  <div class="note"><b>Touching:</b> defusers <b>hold</b> a finger on a wire or button for a moment to use it, and lift it off before the next press. The dial's centre needs a longer hold.</div>
</section>

<section id="wires">
  <h2><small>Module</small>Tinsel Wires</h2>
  <p>Between 3 and 6 coloured wires, numbered <b>1, 2, 3…</b> from the defusers' left. Cut <b>exactly one</b>.</p>
  <svg class="diagram" viewBox="0 0 320 150" role="img" aria-label="Wires numbered from the left">
    <rect x="4" y="4" width="312" height="142" rx="14" fill="#1a1214"/>
    <g stroke-width="9" fill="none" stroke-linecap="round">
      <path d="M60 22 q10 25 0 50 q-10 25 0 50" stroke="#3d8bff"/><path d="M125 22 q10 25 0 50 q-10 25 0 50" stroke="#ff3344"/>
      <path d="M190 22 q10 25 0 50 q-10 25 0 50" stroke="#ffc933"/><path d="M255 22 q10 25 0 50 q-10 25 0 50" stroke="#f4f6ff"/></g>
    <g font-family="system-ui,Arial" font-size="16" font-weight="900" fill="#fff" text-anchor="middle"><text x="60" y="142">1</text><text x="125" y="142">2</text><text x="190" y="142">3</text><text x="255" y="142">4</text></g>
  </svg>
  <ol>
    <li><b>Twins first.</b> If two wires <i>next to each other</i> are the same colour, cut the <b>second</b> wire of the first such pair (reading from wire 1). Done.</li>
    <li>Otherwise, <b>add up</b> the value of every wire using the table below, then add the serial's <b>last digit</b>.</li>
    <li><b>Divide</b> that total by the number of wires and keep the <b>remainder</b> (0 if it divides exactly).</li>
    <li>Cut wire number <b>remainder + 1</b>.</li>
  </ol>
  <table id="wire-values"><tr><th>Wire colour</th><th>Value</th></tr>
${wireRows}
  </table>
  <div class="box"><b>Example:</b> serial <span class="tag">${exWires.serial}</span>, wires ${exWires.wires.map((c) => chip(c, R.WIRE_COLORS[c])).join(' ')}. No twins. Values ${exWires.wires.map((c) => R.WIRE_VALUES[c]).join(' + ')} = ${exSum - 7}, plus last digit 7 = ${exSum}. ${exSum} ÷ 4 leaves ${exSum % 4}. Cut wire <b>${exCut}</b>.</div>
</section>

<section id="keypad">
  <h2><small>Module</small>Ornament Keypad</h2>
  <p>Four buttons, each with a festive symbol. Press <b>all four</b> in the right order.</p>
  <ol>
    <li>Find each of the four symbols in the table. Use the <b>warm</b> column for a RED or GOLD ribbon, the <b>cool</b> column for GREEN or SILVER.</li>
    <li>Press them from the <b>lowest number to the highest</b>.</li>
    <li>A wrong button is a strike, but buttons already pressed correctly stay done: carry on from where you were.</li>
  </ol>
  <table id="symbol-values"><tr><th></th><th style="text-align:left">Symbol</th><th>Warm<br>red · gold</th><th>Cool<br>green · silver</th></tr>
${symbolRows}
  </table>
  <div class="note">Not sure which symbol it is? Ask the defusers to describe the shape: "a crescent" is the MOON, "a hook" is the CANDY CANE, "two leaves and berries" is the HOLLY, "two stacked balls" is the SNOWMAN.</div>
</section>

<section id="lights">
  <h2><small>Module</small>Fairy Lights</h2>
  <p>Four bulbs on a string: <b>red, green, blue and gold</b> (in any arrangement). The bulbs flash a short pattern, over and over.</p>
  <ol>
    <li>The defusers read out the colours that flash, in order.</li>
    <li>Swap each flashed colour using the row for the number of <b>golden bells</b>.</li>
    <li>The defusers press the swapped colours, in the same order.</li>
    <li>There are <b>3 stages</b>: the pattern is 2 flashes, then 3, then 4 (each stage repeats the earlier flashes and adds one). The dots under the bulbs show the stage.</li>
    <li>A wrong press is a strike and that stage starts again from its first press.</li>
  </ol>
  <table id="light-map"><tr><th>Bells</th>${lightCols.map((c) => `<th>${chip(c, R.LIGHT_COLORS[c])} flashes</th>`).join('')}</tr>
${lightRows}
  </table>
  <div class="box"><b>Example:</b> 1 bell, the bulbs flash ${chip('RED', R.LIGHT_COLORS.RED)} then ${chip('GOLD', R.LIGHT_COLORS.GOLD)}. Press ${chip(R.LIGHT_MAP[1].RED, R.LIGHT_COLORS[R.LIGHT_MAP[1].RED])} then ${chip(R.LIGHT_MAP[1].GOLD, R.LIGHT_COLORS[R.LIGHT_MAP[1].GOLD])}.</div>
</section>

<section id="dial">
  <h2><small>Module</small>Frosted Dial</h2>
  <p>A frosty display shows a temperature, like <b>-12°</b>. Below it is a dial numbered <b>1 to 8</b>, with arrow buttons to turn it and <b>SET</b> in the middle.</p>
  <svg class="diagram" viewBox="0 0 320 170" role="img" aria-label="The frosted dial">
    <rect x="4" y="4" width="312" height="162" rx="14" fill="#1a1214"/>
    <rect x="110" y="12" width="100" height="34" rx="8" fill="#cfe9fb"/><text x="160" y="37" text-anchor="middle" font-size="22" font-weight="900" fill="#0d2c4a" font-family="system-ui,Arial">-12°</text>
    <circle cx="160" cy="104" r="40" fill="#20232c" stroke="#c8d6e6" stroke-width="3"/><circle cx="160" cy="104" r="18" fill="#dbe9f5"/>
    <text x="160" y="108" text-anchor="middle" font-size="10" font-weight="900" fill="#0d2c4a" font-family="system-ui,Arial">SET</text>
    <g font-family="system-ui,Arial" font-size="12" font-weight="900" fill="#cfe0f0" text-anchor="middle">
      <text x="160" y="59">1</text><text x="197" y="74">2</text><text x="212" y="108">3</text><text x="197" y="142">4</text><text x="160" y="160">5</text><text x="123" y="142">6</text><text x="108" y="108">7</text><text x="123" y="74">8</text></g>
    <circle cx="50" cy="120" r="22" fill="#5a7aa0"/><path d="M40 120 l14 -10 v20z" fill="#fff"/><circle cx="270" cy="120" r="22" fill="#5a7aa0"/><path d="M280 120 l-14 -10 v20z" fill="#fff"/>
  </svg>
  <ol>
    <li>Start with the temperature's number, <b>ignoring any minus sign</b>.</li>
    <li>Add <b>3 for every golden bell</b>.</li>
    <li>If the temperature is <b>below zero</b>, add the serial's <b>first digit</b>. Otherwise, <b>subtract</b> the serial's <b>last digit</b>.</li>
    <li>If the ribbon is <b>SILVER</b>, add 4.</li>
    <li>While the result is bigger than 8, take away 8. While it is less than 1, add 8.</li>
    <li>Turn the dial to that number and <b>hold SET</b>. Setting the wrong number is a strike.</li>
  </ol>
  <div class="box"><b>Example:</b> serial <span class="tag">${exDial.serial}</span>, 2 bells, gold ribbon, display -9°. 9 + 6 = 15. Below zero, so add the first digit 5: 20. Not silver. 20 − 8 − 8 = <b>${exDialT}</b>. Set the dial to ${exDialT}.</div>
</section>

<footer>Cracker Bomb Field Manual · works offline · keep this page open on your phone</footer>
</main>
</body>
</html>
`;
writeFileSync(out, html);
writeFileSync(outDocs, html);
console.log('wrote', out, html.length, 'bytes');
