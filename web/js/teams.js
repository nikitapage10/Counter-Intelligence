// NCAA Division I teams (names, colours, logos) from web/data/teams.json + web/assets/team-logos.webp.
// Refresh with: python3 tools/fetch-teams.py

let data = null;
let loading = null;
const sheet = new Image();
sheet.src = new URL('../assets/team-logos.webp', import.meta.url).href;

export function loadTeams() {
  if (!loading) {
    loading = fetch(new URL('../data/teams.json', import.meta.url))
      .then((r) => r.json())
      .then((d) => { data = d; return d.teams; })
      .catch(() => { data = { cell: 160, cols: 20, teams: [] }; return []; });
  }
  return loading;
}

export const teams = () => (data ? data.teams : []); // A-Z by name
export const teamById = (id) => teams().find((t) => t.id === id) || null;
export const teamByName = (name) => teams().find((t) => t.name === name) || null;

// Popular picks first (Colorado schools up top), used for on-table cycling.
export const POPULAR = [
  'Colorado Buffaloes', 'Colorado State Rams', 'Denver Pioneers', 'Air Force Falcons', 'Northern Colorado Bears', 'Fort Lewis Skyhawks',
  'Wyoming Cowboys', 'Alabama Crimson Tide', 'Georgia Bulldogs', 'Michigan Wolverines', 'Ohio State Buckeyes',
  'Texas Longhorns', 'Notre Dame Fighting Irish', 'USC Trojans', 'Oregon Ducks', 'LSU Tigers', 'Florida Gators',
  'Clemson Tigers', 'Penn State Nittany Lions', 'Oklahoma Sooners', 'Tennessee Volunteers', 'Auburn Tigers',
  'Wisconsin Badgers', 'Iowa Hawkeyes', 'Nebraska Cornhuskers', 'Kansas Jayhawks', 'Kentucky Wildcats',
  'Duke Blue Devils', 'North Carolina Tar Heels', 'UCLA Bruins', 'Arizona Wildcats', 'Arizona State Sun Devils',
  'Utah Utes', 'BYU Cougars', 'Washington Huskies', 'Michigan State Spartans', 'Texas A&M Aggies',
  'Miami Hurricanes', 'Florida State Seminoles', 'Gonzaga Bulldogs', 'Villanova Wildcats', 'Purdue Boilermakers',
  'Indiana Hoosiers', 'Illinois Fighting Illini', 'Virginia Cavaliers', 'Syracuse Orange', 'UConn Huskies',
  'Baylor Bears', 'TCU Horned Frogs', 'Iowa State Cyclones', 'Kansas State Wildcats',
];

// A-Z, for the on-table arrows.
export function popularTeams() {
  return POPULAR.map(teamByName).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

// Draw a team logo centred at (x, y) with size s (px). Returns false if not available yet.
export function drawLogo(ctx, team, x, y, s) {
  if (!team || team.logo < 0 || !data || !sheet.complete || !sheet.naturalWidth) return false;
  const c = data.cell;
  const sx = (team.logo % data.cols) * c, sy = Math.floor(team.logo / data.cols) * c;
  ctx.drawImage(sheet, sx, sy, c, c, x - s / 2, y - s / 2, s, s);
  return true;
}

// CSS for a logo as a background (used by the DOM team picker).
export function logoCss(team, size) {
  if (!team || team.logo < 0 || !data) return '';
  const scale = size / data.cell;
  const x = (team.logo % data.cols) * data.cell * scale, y = Math.floor(team.logo / data.cols) * data.cell * scale;
  const rows = Math.ceil(data.teams.length / data.cols);
  return `background:url(${sheet.src}) -${x}px -${y}px / ${data.cols * data.cell * scale}px ${rows * data.cell * scale}px no-repeat`;
}

// Make sure a colour is bright enough to read on a dark projected background.
export function brighten(hex, min = 0.45) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (l < min) {
    const k = l < 0.02 ? 0 : min / l;
    if (k === 0) { r = g = b = 200; } else { r = Math.min(255, r * k + 30); g = Math.min(255, g * k + 30); b = Math.min(255, b * k + 30); }
  }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
