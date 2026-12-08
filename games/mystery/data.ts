/** Authored pools for Alibi. Everything here is original to this project. */

export interface SuspectDef {
  name: string;
  emoji: string;
  trait: string;
}

/** 30 suspects: distinct name, distinct emoji, one-word trait. */
export const SUSPECTS: readonly SuspectDef[] = [
  { name: 'Mara', emoji: '🦊', trait: 'nervous' },
  { name: 'Otto', emoji: '🐻', trait: 'gruff' },
  { name: 'Ines', emoji: '🐼', trait: 'cheerful' },
  { name: 'Felix', emoji: '🦉', trait: 'forgetful' },
  { name: 'Greta', emoji: '🐸', trait: 'stern' },
  { name: 'Hugo', emoji: '🐙', trait: 'charming' },
  { name: 'Ivy', emoji: '🦁', trait: 'boastful' },
  { name: 'Jonas', emoji: '🐯', trait: 'clumsy' },
  { name: 'Kira', emoji: '🐰', trait: 'curious' },
  { name: 'Leo', emoji: '🐨', trait: 'sleepy' },
  { name: 'Nora', emoji: '🦄', trait: 'dreamy' },
  { name: 'Oscar', emoji: '🐧', trait: 'polite' },
  { name: 'Priya', emoji: '🦋', trait: 'witty' },
  { name: 'Quinn', emoji: '🐢', trait: 'patient' },
  { name: 'Rosa', emoji: '🐳', trait: 'gloomy' },
  { name: 'Silas', emoji: '🦒', trait: 'sly' },
  { name: 'Tilda', emoji: '🐘', trait: 'stubborn' },
  { name: 'Uma', emoji: '🦔', trait: 'shy' },
  { name: 'Viktor', emoji: '🐝', trait: 'brisk' },
  { name: 'Wren', emoji: '🐞', trait: 'fussy' },
  { name: 'Xavi', emoji: '🦆', trait: 'restless' },
  { name: 'Yara', emoji: '🐺', trait: 'bold' },
  { name: 'Zane', emoji: '🦩', trait: 'flighty' },
  { name: 'Alba', emoji: '🦦', trait: 'gentle' },
  { name: 'Bruno', emoji: '🦥', trait: 'grumpy' },
  { name: 'Clara', emoji: '🐮', trait: 'earnest' },
  { name: 'Dmitri', emoji: '🐷', trait: 'proud' },
  { name: 'Elsa', emoji: '🐵', trait: 'tidy' },
  { name: 'Farid', emoji: '🦀', trait: 'chatty' },
  { name: 'Gwen', emoji: '🦜', trait: 'calm' },
];

export interface PlaceDef {
  name: string;
  short: string;
  emoji: string;
  /** Preposition for a room: "in the Library", "on the Terrace". Omitted for items. */
  prep?: 'in' | 'on';
}

/** 16 rooms. Texts say "the Library", so every name reads after "the". */
export const ROOMS: readonly PlaceDef[] = [
  { name: 'Library', short: 'Library', emoji: '📚' },
  { name: 'Study', short: 'Study', emoji: '📜' },
  { name: 'Parlour', short: 'Parlour', emoji: '🛋️' },
  { name: 'Ballroom', short: 'Ballroom', emoji: '💃' },
  { name: 'Kitchen', short: 'Kitchen', emoji: '🍳' },
  { name: 'Pantry', short: 'Pantry', emoji: '🥫' },
  { name: 'Cellar', short: 'Cellar', emoji: '🍷' },
  { name: 'Attic', short: 'Attic', emoji: '🧳' },
  { name: 'Gallery', short: 'Gallery', emoji: '🖼️' },
  { name: 'Terrace', short: 'Terrace', emoji: '🌿', prep: 'on' },
  { name: 'Stables', short: 'Stables', emoji: '🐴' },
  { name: 'Chapel', short: 'Chapel', emoji: '⛪' },
  { name: 'Orangery', short: 'Orangery', emoji: '🍊' },
  { name: 'Boathouse', short: 'Boathouse', emoji: '⛵' },
  { name: 'Armoury', short: 'Armoury', emoji: '🛡️' },
  { name: 'Cloakroom', short: 'Cloakroom', emoji: '🧥' },
];

/** 16 carried items. Texts use the lower-case name: "the lantern". */
export const ITEMS: readonly PlaceDef[] = [
  { name: 'Lantern', short: 'Lantern', emoji: '🏮' },
  { name: 'Rope', short: 'Rope', emoji: '🪢' },
  { name: 'Umbrella', short: 'Umbrella', emoji: '☂️' },
  { name: 'Map', short: 'Map', emoji: '🗺️' },
  { name: 'Candle', short: 'Candle', emoji: '🕯️' },
  { name: 'Telescope', short: 'Telescope', emoji: '🔭' },
  { name: 'Violin', short: 'Violin', emoji: '🎻' },
  { name: 'Camera', short: 'Camera', emoji: '📷' },
  { name: 'Ledger', short: 'Ledger', emoji: '📒' },
  { name: 'Compass', short: 'Compass', emoji: '🧭' },
  { name: 'Hammer', short: 'Hammer', emoji: '🔨' },
  { name: 'Teapot', short: 'Teapot', emoji: '🫖' },
  { name: 'Trumpet', short: 'Trumpet', emoji: '🎺' },
  { name: 'Satchel', short: 'Satchel', emoji: '🎒' },
  { name: 'Bell', short: 'Bell', emoji: '🔔' },
  { name: 'Scissors', short: 'Scissors', emoji: '✂️' },
];

export interface SettingDef {
  id: string;
  title: string;
  emoji: string;
  scene: string;
  /** The stolen thing, with its article: "the Blackwood emerald". */
  loot: string;
  /** True when the loot is a plural noun ("the bride's pearls were taken"). */
  plural?: boolean;
  /** Rooms that do not fit this setting. */
  noRooms: string[];
  /** Possible first hours (24 h clock) for the run of times. */
  hours: number[];
  /** Closing sentence of the epilogue. */
  coda: string;
}

export const SETTINGS: readonly SettingDef[] = [
  { id: 'manor', title: 'Blackwood Manor', emoji: '🏰', scene: 'A dinner party at Blackwood Manor ends with a gasp.', loot: 'the Blackwood emerald', noRooms: [], hours: [18, 19], coda: 'The port was left untouched, and the butler finally exhaled.' },
  { id: 'hotel', title: 'The Seaview Hotel', emoji: '🏨', scene: 'A wedding reception at the Seaview Hotel is cut short.', loot: "the bride's pearls", plural: true, noRooms: ['Stables', 'Armoury', 'Chapel'], hours: [17, 18, 19], coda: 'The band played on, a little out of tune.' },
  { id: 'lodge', title: 'Pinecrest Lodge', emoji: '🏔️', scene: 'Snow has closed the road to Pinecrest Lodge, and something is missing.', loot: "the founder's trophy", noRooms: ['Ballroom', 'Orangery', 'Armoury'], hours: [16, 17, 18], coda: 'By morning the plough had come, and so had the constable.' },
  { id: 'theatre', title: 'The Larkspur Theatre', emoji: '🎭', scene: 'On opening night at the Larkspur Theatre, the lights flicker out.', loot: "the leading lady's tiara", noRooms: ['Stables', 'Boathouse', 'Pantry', 'Chapel'], hours: [18, 19, 20], coda: 'The curtain came down to the loudest applause of the season.' },
  { id: 'museum', title: 'Harwick Museum', emoji: '🏛️', scene: 'A late gala at Harwick Museum is interrupted by an alarm.', loot: 'the jade idol', noRooms: ['Stables', 'Pantry', 'Boathouse', 'Attic'], hours: [19, 20, 21], coda: 'The exhibit was returned to its case before the doors reopened.' },
  { id: 'fete', title: 'Elmbrook Village Fete', emoji: '🎪', scene: 'The Elmbrook Village Fete is in full swing when the cash box goes missing.', loot: "the fete's cash box", noRooms: ['Armoury', 'Cellar', 'Attic', 'Chapel'], hours: [11, 12, 13], coda: 'The tombola carried on as if nothing had happened.' },
  { id: 'liner', title: 'The Silver Meridian', emoji: '🚢', scene: 'Halfway across the Atlantic, the Silver Meridian has a thief aboard.', loot: "the captain's chronometer", noRooms: ['Stables', 'Orangery', 'Chapel', 'Boathouse', 'Attic', 'Armoury'], hours: [19, 20, 21], coda: "The ship docked on time, with one passenger in the captain's company." },
  { id: 'school', title: 'Thornfield School', emoji: '🎓', scene: 'The Thornfield School reunion turns unexpectedly serious.', loot: "the school's founding charter", noRooms: ['Armoury', 'Boathouse', 'Orangery'], hours: [15, 16, 17], coda: 'The old headmaster pretended he had known all along.' },
  { id: 'castle', title: 'Castle Dunmoor', emoji: '🏯', scene: 'A winter banquet at Castle Dunmoor ends in a hush.', loot: 'the Dunmoor crown', noRooms: ['Boathouse', 'Orangery'], hours: [18, 19, 20], coda: 'The fires burned down low, and the steward locked every door.' },
];
