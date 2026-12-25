export type BikeStyle = 'scrambler' | 'sport' | 'cruiser' | 'hyper';

export interface BikeSpec {
  id: string;
  name: string;
  kind: string;
  blurb: string;
  style: BikeStyle;
  price: number;
  /** m/s */
  top: number;
  accel: number;
  /** lateral accel budget on asphalt, m/s2 */
  grip: number;
  offroad: number;
  hp: number;
  mass: number;
}

export const BIKES: BikeSpec[] = [
  { id: 'kestrel', name: 'Kestrel 450', kind: 'Scrambler', blurb: 'Long-travel suspension and knobby tyres. Slower on tarmac, at home everywhere else.', style: 'scrambler', price: 0, top: 57, accel: 11.5, grip: 14.5, offroad: 0.95, hp: 100, mass: 165 },
  { id: 'vantage', name: 'Vantage R7', kind: 'Sport', blurb: 'A light twin that holds a line. Hates gravel.', style: 'sport', price: 6500, top: 68, accel: 14, grip: 17.5, offroad: 0.62, hp: 95, mass: 188 },
  { id: 'ironclad', name: 'Ironclad 1800', kind: 'Cruiser', blurb: 'Heavy V-twin with real mass behind every shove. Shrugs off gunfire.', style: 'cruiser', price: 9500, top: 62, accel: 12, grip: 14, offroad: 0.75, hp: 170, mass: 320 },
  { id: 'halberd', name: 'Halberd RR', kind: 'Hyperbike', blurb: 'The fastest thing on the island. Brake early.', style: 'hyper', price: 22000, top: 82, accel: 17.5, grip: 19.5, offroad: 0.58, hp: 110, mass: 199 },
];

export const PAINTS = [
  { name: 'Signal red', hex: 0xa81712 },
  { name: 'Hazard yellow', hex: 0xd99a06 },
  { name: 'Bone', hex: 0xcfc8b8 },
  { name: 'Pass green', hex: 0x0d4d36 },
  { name: 'Harbour blue', hex: 0x123f7a },
  { name: 'Soot', hex: 0x15171a },
];

export type WeaponId = 'smg' | 'shotgun' | 'rocket' | 'mine' | 'arc';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  blurb: string;
  price: number;
  dmg: number;
  rate: number;
  range: number;
  spread: number;
  pellets: number;
  ammo: number;
}

export const WEAPONS: WeaponSpec[] = [
  { id: 'smg', name: 'Rattler SMG', blurb: 'One-handed, fast, forgiving. Locks to the nearest rider ahead.', price: 0, dmg: 9, rate: 11, range: 140, spread: 0.018, pellets: 1, ammo: 260 },
  { id: 'shotgun', name: 'Breacher 12', blurb: 'Sawn-off. Throws a rider off the road at handlebar range.', price: 2800, dmg: 11, rate: 1.5, range: 42, spread: 0.07, pellets: 9, ammo: 40 },
  { id: 'rocket', name: 'Lancet pods', blurb: 'Tail-mounted homing rockets with an eight-metre blast.', price: 7200, dmg: 120, rate: 0.95, range: 260, spread: 0, pellets: 1, ammo: 12 },
  { id: 'mine', name: 'Tarmac mines', blurb: 'Dropped behind you. Whoever is drafting regrets it.', price: 3600, dmg: 105, rate: 1.4, range: 0, spread: 0, pellets: 1, ammo: 10 },
  { id: 'arc', name: 'Arc caster', blurb: 'Lightning that jumps between four targets and stalls engines.', price: 11000, dmg: 38, rate: 0.9, range: 55, spread: 0, pellets: 1, ammo: 16 },
];

export type GearId = 'engine' | 'tyres' | 'armour' | 'nitro' | 'shield' | 'bat';

export interface GearSpec {
  id: GearId;
  name: string;
  blurb: string;
  base: number;
  max: number;
  per: string;
}

export const GEAR: GearSpec[] = [
  { id: 'engine', name: 'Engine tune', blurb: 'Top speed and pull through every gear.', base: 1400, max: 4, per: '+4% speed, +6% pull' },
  { id: 'tyres', name: 'Tyres', blurb: 'Corner speed on every surface.', base: 1100, max: 4, per: '+6% grip' },
  { id: 'armour', name: 'Armour plating', blurb: 'Steel over the tank, ceramic over you.', base: 1500, max: 4, per: '+25 armour' },
  { id: 'nitro', name: 'Nitro bottle', blurb: 'A bigger bottle that refills faster.', base: 1200, max: 4, per: '+20% burn time' },
  { id: 'shield', name: 'Deflector', blurb: 'Press R to stop all damage for a few seconds.', base: 3200, max: 3, per: '+1.2 s of cover' },
  { id: 'bat', name: 'Close combat', blurb: 'Swing with Q and E. Heavier head, bigger swing.', base: 900, max: 3, per: '+30% melee damage' },
];

export const gearCost = (g: GearSpec, level: number) => Math.round((g.base * Math.pow(1.75, level)) / 50) * 50;
export const weaponUpCost = (w: WeaponSpec, level: number) => Math.round((900 + w.price * 0.35) * level / 50) * 50;

export type SkyId = 'morning' | 'noon' | 'golden' | 'storm' | 'night';
export type EventMode = 'race' | 'hunt' | 'adventure';

export interface EventSpec {
  id: string;
  mode: EventMode;
  name: string;
  route: 'main' | 'trail';
  /** metres along the route */
  start: number;
  length: number;
  rivals: number;
  skill: number;
  sky: SkyId;
  prize: number;
  traffic: number;
  blurb: string;
  exit: string;
  need: number;
  par?: number;
}

export const EVENTS: EventSpec[] = [
  { id: 'adventure', mode: 'adventure', name: 'Take back the island', route: 'main', start: 60, length: 0, rivals: 0, skill: 0.8, sky: 'golden', prize: 0, traffic: 14, blurb: 'Open world. Clear five Scav camps, find the hidden caches, then hunt their warlord.', exit: 'A', need: 0 },
  { id: 'coast', mode: 'race', name: 'Coast Sprint', route: 'main', start: 500, length: 3600, rivals: 5, skill: 0.8, sky: 'morning', prize: 1800, traffic: 8, blurb: 'Harbour to the western cliffs. Fast, open, good for a first race.', exit: '1', need: 0 },
  { id: 'dryfork', mode: 'race', name: 'Dry Fork Trail', route: 'trail', start: 100, length: 4300, rivals: 5, skill: 0.92, sky: 'noon', prize: 2400, traffic: 0, blurb: 'Dirt, ramps and blind crests around the mountain.', exit: '2', need: 0 },
  { id: 'hunt', mode: 'hunt', name: 'Blacktop Bounty', route: 'main', start: 5200, length: 0, rivals: 4, skill: 0.85, sky: 'golden', prize: 2600, traffic: 10, blurb: 'Twelve Scavs, three and a half minutes. Take them all down.', exit: '3', need: 1, par: 210 },
  { id: 'pass', mode: 'race', name: 'Over Iron Pass', route: 'main', start: 5000, length: 4400, rivals: 6, skill: 0.9, sky: 'golden', prize: 3600, traffic: 8, blurb: 'Up through the cuttings, over the top, down into the desert.', exit: '4', need: 2 },
  { id: 'storm', mode: 'race', name: 'Storm Run', route: 'main', start: 8200, length: 3900, rivals: 7, skill: 0.95, sky: 'storm', prize: 5200, traffic: 10, blurb: 'Rain on the bay bridge and everybody armed.', exit: '5', need: 3 },
  { id: 'loop', mode: 'race', name: 'The Full Loop', route: 'main', start: 60, length: -1, rivals: 7, skill: 1.0, sky: 'night', prize: 9000, traffic: 14, blurb: 'One complete lap of the island after dark.', exit: '6', need: 4 },
];

export interface SaveData {
  cash: number;
  bike: string;
  owned: string[];
  paint: Record<string, number>;
  weapons: Partial<Record<WeaponId, number>>;
  gear: Record<GearId, number>;
  wins: Record<string, number>;
  camps: number[];
  caches: number[];
  warlord: boolean;
  quality: 'low' | 'medium' | 'high';
  volume: number;
  seenHelp: boolean;
}

const KEY = 'iron-pass-save-1';

export const freshSave = (): SaveData => ({
  cash: 1500,
  bike: 'kestrel',
  owned: ['kestrel'],
  paint: { kestrel: 0, vantage: 4, ironclad: 5, halberd: 1 },
  weapons: { smg: 1 },
  gear: { engine: 0, tyres: 0, armour: 0, nitro: 0, shield: 0, bat: 0 },
  wins: {},
  camps: [],
  caches: [],
  warlord: false,
  quality: 'high',
  volume: 0.7,
  seenHelp: false,
});

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = freshSave();
      const p = JSON.parse(raw) as Partial<SaveData>;
      return { ...d, ...p, gear: { ...d.gear, ...p.gear }, paint: { ...d.paint, ...p.paint } };
    }
  } catch {
    /* storage can be blocked; play without it */
  }
  return freshSave();
}

export function writeSave(s: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export const RIDER_NAMES = ['Voss', 'Marlow', 'Tully', 'Ibarra', 'Okafor', 'Renner', 'Sato', 'Dragan', 'Quill', 'Haas', 'Petrov', 'Lindqvist'];
export const SCAV_NAMES = ['Rust', 'Nails', 'Gristle', 'Cutter', 'Spit', 'Ox', 'Magpie', 'Ditch', 'Tar', 'Buckshot', 'Weld', 'Hook'];
