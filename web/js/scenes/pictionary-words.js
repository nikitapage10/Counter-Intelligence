// Pictionary word list: family-friendly, party-sized. Category -> { easy, medium } (comma separated).
// Used by pictionary.js; no fetch needed so it works offline from file or server.

const RAW = {
  Holiday: {
    easy: 'Snowman, Candy cane, Christmas tree, Present, Stocking, Reindeer, Santa, Star, Bell, Wreath, Ornament, Jingle bells, Sleigh, Gingerbread man, Snowflake, Mittens, Scarf, Candle, Cookie, Chimney, Hot cocoa, Fireplace, Angel, Bow, Igloo, Penguin, Holly, Snowball',
    medium: 'Mistletoe, Nutcracker, Ugly sweater, Gift wrap, Advent calendar, Menorah, Dreidel, Eggnog, Caroling, Hot tub, Snow angel, Chestnuts roasting, North Pole, Stocking stuffer, Tinsel, Fruitcake, Sugar plum, Yule log, New Year countdown, Champagne toast, Fireworks, Party hat, Snow globe, Gingerbread house, Rudolph, Frosty, Elf on the shelf, Workshop, Wrapping paper, Ice sculpture',
  },
  // New Year's Eve mode replaces Holiday with this one (see wordsFor below).
  'New Year': {
    easy: 'Champagne, Fireworks, Party hat, Clock, Balloon, Confetti, Disco ball, Calendar, Sparkler, Kiss, Bow tie, Streamers, Cake, Crown, Glitter, Star, Moon, Bottle, Glass, Dance, Noisemaker, Cork, Bubbles, Sunrise, Taxi, Pajamas, Snowman, Snowflake',
    medium: 'Ball drop, Countdown, Midnight kiss, Champagne toast, Resolution, Hangover, Times Square, Gym membership, Dry January, Auld Lang Syne, Baby New Year, Father Time, Popping a cork, Polar bear plunge, Photo booth, Twelve grapes, Kazoo, Balloon drop, Slow dance, Fresh start, Hourglass, New Year brunch, Falling asleep on the couch, Conga line, Fireworks over a city, Vision board',
  },
  Colorado: {
    easy: 'Mountain, Skis, Snowboard, Moose, Bear, Pine tree, Tent, Campfire, River, Cowboy hat, Horse, Bike, Hot air balloon, Waterfall, Sunrise, Elk, Fly fishing, Canoe, Cabin, Ski lift, Snowshoes, Boots',
    medium: 'Red Rocks, Mile High, Fourteener, Hot springs, Gondola, Avalanche, Rocky Mountains, Ski jump, Hiking trail, Bighorn sheep, Rodeo, Gold rush, Mining cart, Aspen leaves, Sand dunes, Train ride, Whitewater rafting, Chairlift, Broncos fan, Mountain goat, Altitude sickness, Snowplow, Ice climbing, Trail map, Pikes Peak, Bison, Lift ticket, Craft beer',
  },
  Animals: {
    easy: 'Cat, Dog, Fish, Bird, Snake, Elephant, Giraffe, Lion, Monkey, Rabbit, Turtle, Spider, Butterfly, Duck, Pig, Cow, Owl, Frog, Shark, Whale, Bee, Mouse, Octopus, Crab, Snail, Chicken, Zebra, Dolphin',
    medium: 'Kangaroo, Peacock, Flamingo, Porcupine, Jellyfish, Seahorse, Hedgehog, Platypus, Polar bear, Raccoon, Squirrel, Camel, Llama, Sloth, Koala, Walrus, Skunk, Bat, Ladybug, Lobster, Gorilla, Ostrich, Beaver, Hummingbird, Chameleon, Narwhal, Starfish, Pelican',
  },
  Movies: {
    easy: 'Jaws, Frozen, Cars, Up, Finding Nemo, Toy Story, Elf, Shrek, Star Wars, Batman, Spider-Man, Superman, King Kong, Ghostbusters, The Lion King, Titanic, Moana, Coco, Zootopia, Minions',
    medium: 'Home Alone, Jurassic Park, Harry Potter, The Wizard of Oz, E.T., Back to the Future, Ratatouille, Wall-E, The Polar Express, A Christmas Story, Inside Out, Jumanji, The Matrix, Pirates of the Caribbean, Kung Fu Panda, Despicable Me, Ice Age, Twister, The Grinch, Monsters Inc, Paddington, Lord of the Rings, Indiana Jones, The Little Mermaid, Beauty and the Beast, Mary Poppins, Top Gun, Rocky',
  },
  Actions: {
    easy: 'Sleeping, Swimming, Running, Jumping, Dancing, Singing, Eating, Crying, Laughing, Fishing, Reading, Cooking, Skiing, Sledding, Sneezing, Waving, Climbing, Painting, Clapping, Driving, Flying, Kicking, Throwing, Brushing teeth',
    medium: 'Juggling, Snoring, Shoveling snow, Building a snowman, Wrapping a gift, Ice skating, Bowling, Surfing, Skydiving, Yawning, Hiccups, Doing yoga, Taking a selfie, Walking the dog, Toasting, Hula hoop, Karaoke, Bungee jumping, Making a wish, Hide and seek, Snowball fight, Tightrope walking, Baking cookies, Playing guitar, Shopping, Vacuuming, Sunbathing, Sleepwalking',
  },
  Objects: {
    easy: 'House, Car, Sun, Moon, Tree, Flower, Apple, Banana, Pizza, Cake, Clock, Phone, Key, Chair, Book, Hat, Shoe, Glasses, Umbrella, Balloon, Kite, Boat, Train, Rocket, Guitar, Lamp, Cup, Ladder, Pencil, Door, Ice cream, Donut, Rainbow',
    medium: 'Toaster, Lighthouse, Windmill, Telescope, Hourglass, Backpack, Toothbrush, Headphones, Lawn mower, Treasure chest, Roller coaster, Ferris wheel, Microwave, Wine glass, Corkscrew, Disco ball, Pinata, Traffic light, Volcano, Robot, Castle, Skateboard, Magnifying glass, Hammock, Bathtub, Popcorn, Cactus, Anchor, Parachute, Wheelbarrow',
  },
};

export const WORDS = [];
for (const [cat, d] of Object.entries(RAW)) {
  for (const diff of ['easy', 'medium']) {
    for (const w of d[diff].split(',')) {
      const word = w.trim();
      if (word) WORDS.push({ word, cat, diff });
    }
  }
}

// Word list for the current theme: New Year's Eve (default) swaps the Holiday category for New Year.
export function wordsFor(theme) {
  const nye = (theme || 'newyear') !== 'christmas';
  return WORDS.filter((w) => w.cat !== (nye ? 'Holiday' : 'New Year'));
}
