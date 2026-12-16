// How to play, for the Rules button. One entry per game id: a short goal line and the rules.
// Scenes can override with `static rules = { goal, lines }`.

export const RULES = {
  kings: {
    goal: 'Take turns drawing a card from the ring and do what it says.',
    lines: [
      'A Waterfall: everyone drinks, no stopping till the person before you does',
      '2 You: pick someone to drink · 3 Me: you drink',
      '4 Floor: last to touch the floor drinks · 7 Heaven: last to point up drinks',
      '5 Guys drink · 6 Girls drink',
      '8 Mate: pick a buddy who drinks whenever you do',
      '9 Rhyme · 10 Categories: go round, first to fail drinks',
      'J Never Have I Ever · Q Questions: first to answer a question drinks',
      'K: pour some of your drink into the middle cup. The 4th King drinks it all',
    ],
  },
  higherlower: {
    goal: 'Guess whether the next card is higher or lower.',
    lines: [
      'Touch HIGHER (left half) or LOWER (right half) of the table',
      'Right: the streak grows, pass it to the next player',
      'Wrong: drink one sip for every card in the streak',
      'Same rank: everyone drinks · Aces are high',
    ],
  },
  partycards: {
    goal: 'Draw prompt cards and play the mode you picked.',
    lines: [
      'Pick a mode on the centre line: Never Have I Ever, Most Likely To, Truth or Drink, Categories',
      'Tap the deck to draw, tap the card for the next one',
      'Categories: 10 seconds each; tap the card to pass. Whoever is stuck drinks',
    ],
  },
  spinner: {
    goal: 'Spin the snowflake; the prompt it lands on, and the beam picks who.',
    lines: [
      'Hold the snowflake to wind it up, then let go (or swipe across it) to spin',
      'Do the prompt it lands on; the light beam points at the person it applies to',
    ],
  },
  dice: {
    goal: 'Roll the dice and follow the rule for the total.',
    lines: [
      'Touch the tray to roll',
      'Doubles: hand out the total in sips · 7: everyone drinks · 11: make a rule',
      'Snake eyes: you drink 2 · 4 or less: you drink · otherwise pass the dice',
    ],
  },
  pong: {
    goal: 'Beer pong: sink all the other team\'s cups first.',
    lines: [
      'Rack 10 cups on the template at each end. A sunk cup = lift it out',
      'Tap your name pad before you shoot so the hit is credited to you (hold to rename)',
      'Two in a row: heating up · three: ON FIRE (keep shooting till you miss)',
      'Re-rack: 2 per game · Island: call a lone cup for 2 · Bounce shots count 2',
      'Hover over a cup to aim at it; tap it to call your cup',
      'Balls back: both players hit, you shoot again',
      'Redemption: the losing team keeps shooting until they miss',
      'Corner buttons call the rules; SEARCH picks any college team',
    ],
  },
  hockey: {
    goal: 'Air hockey with your hands. First to 7 wins.',
    lines: [
      'Left team defends the left goal, right team the right',
      'Your hand is the paddle: move fast to hit the puck hard',
      'Slide your hand ON the ice to hit; a hovering hand hits softer and shows your aim',
    ],
  },
  flakes: {
    goal: 'Catch more snowflakes than the other half of the table in 45 seconds.',
    lines: [
      'Touch a snowflake on your half to catch it: 1 point',
      'Golden flakes: 3 points · coal: minus 2',
      'Losing team drinks',
    ],
  },
  flipcup: {
    goal: 'Relay flip cup: first team through all its players wins.',
    lines: [
      'Each player stands at their spot with a cup at the table edge',
      'On GO the first player drinks, then flips the cup from the edge until it lands upside down',
      'Put the flipped cup on your FLIP SPOT and leave it there: after 2 seconds it counts',
      'Then the next player in line goes. Losers finish their drinks',
      'No Kinect? Players can slap their FLIPPED button instead',
    ],
  },
  trivia: {
    goal: 'Answer Colorado questions faster and better than the other team. First to 7.',
    lines: [
      'Each team has A / B / C pads on its half; the first pad touched locks in your answer',
      'Right: a point · wrong or too slow: DRINK',
      'Losers finish their drinks',
    ],
  },
  launchpad: {
    goal: 'Not a competition: a giant DJ pad.',
    lines: [
      'Each pad plays a sound and throws colour across the table',
      'The round BUILD-UP pad in the middle starts a riser that ends in a drop',
    ],
  },
  presents: {
    goal: 'Dig through the snow to find the 6 hidden presents.',
    lines: [
      'Look for faint square lumps and dig with your hands',
      'Uncover most of a present and it opens with a prize or a dare for the finder',
    ],
  },
  curling: {
    goal: 'Curling with a real cup: get your stones closest to the centre.',
    lines: [
      'Teams take turns sliding a cup from the hack into the house at the other end',
      'Where a cup stops it becomes your team\'s stone',
      'Teammates: hold a hand over the ice to sweep; the skip taps in the house to place the broom target',
      'After all stones: one point for each stone closer than the other team\'s best',
      'The other team drinks a sip per point. The house swaps ends each round',
    ],
  },
  slam: {
    goal: 'Fastest hand wins. First to 5.',
    lines: [
      'Hold your pad to join (up to 4), then slap START',
      'Wait for your pad to light, then slap it first',
      'Slapping too early costs a point; the slowest player drinks',
      'Watch the variation card: colour match, double tap, fake-outs (only slap on GREEN)',
    ],
  },
  hotpotato: {
    goal: 'Don\'t be holding the bomb when it goes off.',
    lines: [
      'Tap near the bomb to fling it away from you',
      'The fuse is hidden and speeds up. When it blows, the nearest side drinks',
      'Each round may add a rule card: pass left only, two bombs, elbows only...',
    ],
  },
  stackcup: {
    goal: 'Pass your cups down the line and stack them into one tower first.',
    lines: [
      'Line your cups up in your PASS LANE',
      'On GO pass them down and stack them all in your STACK RING',
      'First team stacked wins; the losers drink',
      'Speed Stack: one player against the clock, with a leaderboard',
    ],
  },
  partytrivia: {
    goal: 'General trivia, new questions every game. Most points wins.',
    lines: [
      'Each team answers on its own pads; the first touch locks the answer',
      'Right: points · wrong or too slow: drink',
    ],
  },
  cards: {
    goal: 'Four card games: pick one from the tiles in the middle. ◀ GAMES goes back.',
    lines: [
      'Hold the top of your name plate to type your name',
      'Poker Night: deal real cards for your hand; the table runs the dealer button, blinds, bets and pot. Lay the flop, turn and river on the glowing outlines. At showdown tap the winner(s), then AWARD POT',
      'Blackjack: HIT / STAND / DOUBLE. Bust or lose: drink your stake · win: hand it out · blackjack: hand out 1.5×',
      'Ride the Bus: red or black, higher or lower, inside or outside, suit. Wrong: drink the round number and start over',
      'Beat the Dealer: guess the rank, the dealer says higher or lower, guess again. Miss twice: drink the difference. Dealer drinks 5 (first try) or 3 (second)',
    ],
  },
  snowsandbox: {
    goal: 'Not a competition: sculpt a little winter world.',
    lines: [
      'Hold a hand above the table: snow falls from it and piles up into hills',
      'Drag a finger through the snow to carve valleys and rivers; press still to pack it down',
      'Double tap: snowball! It flattens the spot',
      'Set cups down (stack them for taller peaks): they become mountains with names',
      'Meltwater runs downhill into the lakes; MELT starts over',
    ],
  },
  midnight: {
    goal: 'Count down to midnight together and ring in 2027.',
    lines: [
      'The gold clock counts the last minute; shout the big numbers from 10!',
      'At midnight: HAPPY NEW YEAR. Grab a drink, clink, kiss, cheer',
      'Tap anywhere to launch fireworks and confetti',
    ],
  },
  milehigh: {
    goal: 'Play the CPU defense, or go head to head: first to 3 touchdowns or best score after 10 minutes.',
    lines: [
      'Hover an end zone between plays to pick any NFL or college team; the chip there switches vs CPU / 2 PLAYERS',
      'Offense: touch the QB to snap, drag to aim, lift to throw; trace a route from a receiver before the snap',
      '2 players: bottom side is home, top is away. Each side secretly taps a play card; READY hides your pick',
      'Defense: drag your ringed player, tap another defender to switch, tap the ball to jump for it, tap the runner to dive',
      'Ball carrier: drag to run, quick sideways flick = juke, circle = spin, tap a tackler = stiff arm',
      'Cups are defenders: they can tip, pick off and tackle',
    ],
  },
  hotsprings: {
    goal: 'Relax by the hot springs: drop river stones, make splashes, build cairns.',
    lines: [
      'Hover a hand to pick up a stone (pebble, palm stone or the odd boulder); touch to drop it',
      'Into a pool: a big splash and waves. Drag a hand through the water to stir it',
      'Drop gently on a stone to stack a cairn; hold your hand still to keep stacking',
      'Drop hard or off-centre to knock it over; flick a flat pebble sideways to skip it',
      'Set a cup down: it becomes a bubbling jet',
    ],
  },
  balldrop: {
    goal: 'Watch the crystal ball drop from 11 PM to midnight.',
    lines: [
      'The ball slides down the pole with the real clock; the readout shows time left to 2027',
      'Hover to aim a party popper at the ball; tap to pop confetti at it and spin it faster',
      'Set a cup down to light a sparkler',
    ],
  },
  balldropshow: {
    goal: 'Ring in 2027 together: watch the ball drop at midnight.',
    lines: [
      'Tap the table for glitter, and for fireworks after midnight',
      'Set a cup down: it becomes a sparkler',
      'Send a photo or a note with the QR code; it shows up in the show',
    ],
  },
};

export function rulesFor(S) {
  return S.rules || RULES[S.id] || null;
}
