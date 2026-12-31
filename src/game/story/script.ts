/**
 * Everything Flannan Light says, day by day. No logic lives here: the director
 * reads this and stages it. In-game text is English only for now.
 */
import voiceLines from './voiceLines.json';
import voiceDurations from './voiceDurations.json';

export type VoiceId = keyof typeof voiceLines;

export interface VoiceLine {
  text: string;
  gap: number;
  dur: number;
}

export function voiceLine(id: VoiceId): VoiceLine {
  const l = voiceLines[id];
  const dur = (voiceDurations as Record<string, number>)[id] ?? 1 + l.text.length * 0.065;
  return { text: l.text, gap: l.gap, dur };
}

export type TaskId =
  | 'cylinder'
  | 'martin'
  | 'store'
  | 'below'
  | 'baro'
  | 'horn'
  | 'telescope'
  | 'signal'
  | 'lens'
  | 'oil'
  | 'clock'
  | 'light'
  | 'log'
  | 'sleep'
  | 'watch'
  | 'relight'
  | 'investigate';

export interface SignalScript {
  incoming: string;
  reply: string;
  answer?: string;
  /** Two things he might send, and what each brings back. Replaces reply and answer. */
  replies?: [SignalReply, SignalReply];
  /** What the far light adds, whatever he said. */
  then?: string;
}

export interface SignalReply {
  reply: string;
  answer: string;
}

/** What he may put in the log: first the comfortable line, then the true one. */
export interface LogChoice {
  options: [string, string];
  /** The diary for the true one, where it reads differently. */
  diary?: string;
}

export interface DayScript {
  /** Small line under the day's title. */
  card: string;
  /** Inches of mercury, as a 1900 aneroid reads. */
  glass: number;
  glassNote: string;
  fog: number;
  rain: number;
  /** 0..1 how loud the weather is. */
  storm: number;
  tasks: TaskId[];
  titles?: Partial<Record<TaskId, string>>;
  places?: Partial<Record<TaskId, string>>;
  choice?: LogChoice;
  signal?: SignalScript;
  /** The first thing he thinks. */
  waking?: string;
  log: string;
  /** Written by itself after the keeper lifts the pen. */
  logTail?: string;
  /** The page is already full when he opens the book. */
  logPrewritten?: boolean;
  diary: string;
}

/** What to do, in words nobody has to look up. */
export const TASK_TITLES: Record<TaskId, string> = {
  cylinder: 'Play the cylinder by the bed',
  martin: 'Speak with Martin',
  store: 'Fetch the oil can',
  below: 'Find out where the water comes in',
  baro: 'Tap the barometer and see what weather is coming',
  horn: 'Sound the foghorn',
  telescope: 'Look for ships through the telescope',
  signal: 'A light is calling. Answer it with the signal lamp',
  lens: 'Wipe the salt off the window',
  oil: 'Pour the oil into the lamp',
  clock: 'Wind the clockwork that turns the lens',
  light: 'Light the lamp',
  watch: 'Keep watch from the gallery',
  log: 'Write the log',
  sleep: 'Go to bed',
  relight: 'The lamp is out. Light it',
  investigate: 'Someone is on the stair',
};

/** And where. */
export const TASK_PLACES: Record<TaskId, string> = {
  cylinder: 'Bedroom, ground floor',
  martin: 'Outside, by the gate',
  store: 'In the store, down the stone stair',
  below: 'Behind the casks, in the store',
  baro: 'On the wall by the front door',
  horn: 'On the gallery, outside the lamp room',
  telescope: 'On the gallery, outside the lamp room',
  signal: 'On the gallery, outside the lamp room',
  lens: 'Lamp room, top of the tower',
  oil: 'Lamp room, top of the tower',
  clock: 'Lamp room, top of the tower',
  light: 'Lamp room, top of the tower',
  watch: 'Outside the lamp room',
  log: 'The desk on the ground floor',
  sleep: 'Bedroom, ground floor',
  relight: 'Lamp room, top of the tower',
  investigate: '',
};

export const LAST_DAY = 14;

export const DAYS: Record<number, DayScript> = {
  1: {
    card: 'One keeper at this station',
    glass: 29.8,
    glassNote: '',
    fog: 0.85,
    rain: 0.2,
    storm: 0.35,
    tasks: ['martin', 'lens', 'clock', 'light', 'watch', 'log', 'sleep'],
    titles: { martin: 'Follow Martin up to the lamp', watch: 'See Martin off, from the gallery' },
    places: { martin: '' },
    log: 'Landed at noon with the superintendent. Took charge of the light. Wound the clock, once. Lamp lit before dark. One keeper at this station.',
    diary:
      'I counted the steps to the lamp. Seventy-two. It is a comfort to have a number.\n\nI can hear the clock from my bed. As long as it ticks the lamp is turning, and there is nothing in the world I have to do.',
  },
  2: {
    card: 'Somebody wound the clock',
    glass: 28.7,
    glassNote: 'A gale, and soon.',
    fog: 0.95,
    rain: 0.25,
    storm: 0.45,
    tasks: ['baro', 'store', 'oil', 'light', 'watch', 'log', 'sleep'],
    log: 'Gale from the west. Lamp went out in the night and was lit again within the half hour.',
    choice: { options: ['Nothing else to report.', 'A lantern on the landing. No boat came.'] },
    diary:
      'It is one of ours. The same tin, the same dent in the lid. There are two lanterns at this station, and nobody had told me of the second.\n\nI made one mark on that slate. I have tried all evening to make another the same, and I cannot do it so well.',
  },
  3: {
    card: 'After the gale',
    glass: 29.4,
    glassNote: 'Rising.',
    fog: 0.75,
    rain: 0.05,
    storm: 0.3,
    waking: 'The sea was over the rocks all night. I had better see that the store is dry.',
    tasks: ['store', 'below', 'light', 'log', 'sleep'],
    titles: { store: 'There is water in the store. Move the casks out of it' },
    places: { store: 'Down the stone stair, in the back room, against the wall' },
    log: 'Gale blew itself out. Sea water in the store. Moved three casks. Lamp lit before dark.',
    choice: { options: ['It came in under the west wall.', 'There is a door behind the west wall. I have bolted it.'], diary:
      'I have written that there is a door. I have not written what is behind it, because they would send a man to look, and it would not be fair to him.\n\nIt spoke very civilly. I keep coming back to that. It never once said that it was one of them.\n\nTwo bolts. I felt them both go home.' },
    diary:
      'It is not in the log. I wrote that water came in, which is true.\n\nIt spoke very civilly. I keep coming back to that. It never once said that it was one of them.\n\nTwo bolts. I felt them both go home.',
  },
  4: {
    card: 'Boat day',
    glass: 29.6,
    glassNote: 'Falling.',
    fog: 1,
    rain: 0.3,
    storm: 0.45,
    tasks: ['martin', 'store', 'clock', 'light', 'log', 'sleep'],
    titles: { store: 'Carry the crate down to the back of the store', clock: 'The clockwork is frozen. Knock the ice off and wind it' },
    places: { store: 'It is where Martin stood, by the gate' },
    log: 'Tender landed. Oil, flour, one sack of coal. Superintendent did not stay. Clockwork stuck with frost, now freed.',
    choice: { options: ['Store in good order.', 'The door in the store was open this morning. I had bolted it.'] },
    diary:
      'It was open. I have been over it and over it. The bolts are on my side.\n\nI had a whole speech ready for him, and then he was here and I could not find a word of it.\n\nI stood at the head of the stair until I could not see the boat, and then I stood there some time longer.',
  },
  5: {
    card: 'Low oil',
    glass: 29.4,
    glassNote: 'Falling.',
    fog: 0.85,
    rain: 0.1,
    storm: 0.35,
    waking: 'I listened for the door all night. I did not hear it.',
    tasks: ['store', 'oil', 'signal', 'light', 'watch', 'log', 'sleep'],
    titles: { watch: 'The clockwork has stopped. Turn the lens by hand' },
    places: { watch: 'Lamp room' },
    signal: {
      incoming: 'IS ALL WELL',
      reply: '',
      replies: [
        { reply: 'ALL WELL', answer: 'SO SAID THE LAST MAN' },
        { reply: 'NOT ALONE', answer: 'NO BOAT HAS PASSED US' },
      ],
      then: 'STEAMER TONIGHT . KEEP HER TURNING',
    },
    log: 'Oil brought up from the store. Clockwork failed. Turned the lens by hand until the steamer was past.',
    choice: { options: ['Alone all night.', 'Somebody came up and sat behind me.'] },
    diary:
      'I carried the chair down again. The seat of it was wet, and the wet was salt.\n\nI heard it come up. I heard every step, all seventy-two, and I did not turn round, because I had the ship to think of. That is what I shall say if I am asked.\n\nI have put the sea chest against the stair door.',
  },
  6: {
    card: 'The glass is falling',
    glass: 29.1,
    glassNote: 'Falling quickly.',
    fog: 1.05,
    rain: 0.5,
    storm: 0.7,
    tasks: ['lens', 'light', 'log', 'sleep'],
    log: 'Heavy sea. Wiped the seaward pane, there being the mark of a hand on it. Could not find which side of the glass it was on.',
    diary:
      'A hand, with the fingers spread. I wiped it from within and it would not come. So I went out and wiped it from without.\n\nSomebody was standing where I had stood.',
  },
  7: {
    card: 'He came early',
    glass: 28.9,
    glassNote: 'Very low.',
    fog: 1.1,
    rain: 0.55,
    storm: 0.8,
    tasks: ['martin', 'baro', 'light', 'log', 'sleep'],
    log: 'Lamp failed in the night, relit within the hour. Superintendent called. No boat now until the relief, on the fourteenth.',
    diary:
      'I did not tell him about the knocking. I wanted to. He looked so tired.\n\nHe says nobody can land before the fourteenth. I have written it large on the wall by the bed, so that I will believe it.\n\nNOBODY BEFORE THE FOURTEENTH.',
  },
  8: {
    card: 'Fog',
    glass: 29.0,
    glassNote: 'Low. No wind.',
    fog: 1.45,
    rain: 0,
    storm: 0.12,
    tasks: ['horn', 'telescope', 'light', 'log', 'sleep'],
    log: 'Thick fog. Horn sounded. No vessel seen.',
    choice: { options: ['Saw a rock I had not marked before, on the western shore.', 'Saw a man on the western shore. He was looking at the light.'] },
    diary: 'Rocks do not turn their heads.',
  },
  9: {
    card: 'You slept late',
    glass: 28.7,
    glassNote: 'The lowest yet. A gale is blowing.',
    fog: 1,
    rain: 0.7,
    storm: 1,
    tasks: ['martin', 'store', 'signal', 'light', 'log', 'sleep'],
    titles: { store: 'Fetch what Martin left in the store' },
    places: { martin: 'In the main room' },
    signal: { incoming: 'NO BOAT SAILED SINCE SEVENTH', reply: 'WHO WAS HERE' },
    log: 'A gale, three days now.',
    choice: { options: ['Superintendent called and stayed a while.', 'Nobody has called. I gave him my cup.'] },
    diary:
      'His coat was dry.\n\nIt has rained for three days and his coat was dry, and I gave him my cup, and it is still full.',
  },
  10: {
    card: 'It has not stopped',
    glass: 28.5,
    glassNote: 'The needle rests on its pin.',
    fog: 1,
    rain: 0.8,
    storm: 1,
    tasks: ['oil', 'light', 'log', 'sleep'],
    log: 'Gale. Lamp lit. Seventy-three steps to the lamp.',
    logTail: 'One of us miscounted.',
    diary: 'I did not write the last line.',
  },
  11: {
    card: 'Listen',
    glass: 28.8,
    glassNote: 'Rising.',
    fog: 1.1,
    rain: 0.35,
    storm: 0.5,
    tasks: ['cylinder', 'light', 'log', 'sleep'],
    titles: { cylinder: 'Find where the voice is coming from' },
    places: { cylinder: 'Somewhere above' },
    log: 'Played the cylinder. It is not as I remember it.',
    logTail: 'He is only trying to frighten you.',
    diary:
      'I held the cylinder up to the window. The wax is worn quite smooth. There is nothing cut in it at all.\n\nI do not think there ever was.',
  },
  12: {
    card: 'Company',
    glass: 29.2,
    glassNote: 'Rising.',
    fog: 1.25,
    rain: 0.1,
    storm: 0.25,
    tasks: ['martin', 'light', 'log', 'sleep'],
    titles: { martin: 'See to the lamp', log: 'Go down and look at the log' },
    places: { martin: 'Lamp room, top of the tower' },
    log: 'We rose at six. We cleaned the lens. We have not been apart since the boat. We are very well.',
    logPrewritten: true,
    diary: 'We are very well.',
  },
  13: {
    card: 'Nothing moves',
    glass: 29.6,
    glassNote: 'Steady.',
    fog: 1.75,
    rain: 0,
    storm: 0,
    tasks: ['horn', 'signal', 'light', 'log', 'sleep'],
    signal: { incoming: 'WHO IS WITH YOU', reply: 'I AM ALONE', answer: 'WE SEE TWO MEN ON YOUR GALLERY' },
    log: 'Fog. Horn sounded. It was answered from inside the tower.',
    diary:
      'I should like it written somewhere that I kept the light. Every night. Whatever else they say.\n\nTomorrow there will be a boat. He says so too.',
  },
  14: {
    card: 'The relief',
    glass: 30.1,
    glassNote: 'Fair.',
    fog: 0.85,
    rain: 0,
    storm: 0.08,
    tasks: ['lens', 'light', 'log'],
    titles: { lens: 'Wipe the window. They should see it burning', log: 'Finish the log' },
    log: 'Lens cleaned. Lamp lit, though it is morning, so they will know where to come. Boat sighted. They are three. We will go down to meet them.',
    diary: '',
  },
};

/** The log as he wrote it that day. */
export function logText(day: number, choices: Record<number, 0 | 1>): string {
  const d = DAYS[day];
  const c = d.choice && choices[day] !== undefined ? `\n${d.choice.options[choices[day]]}` : '';
  if (day !== 12) return d.log + c;
  // By now somebody else has read every page
  const told = Object.values(choices).filter((x) => x === 1).length;
  const hid = Object.values(choices).length - told;
  if (told + hid === 0) return d.log;
  return `${d.log}\n${told > hid ? 'We need not write to them about the other matters. They did not come.' : 'We have nothing to report. We never do.'}`;
}

export function diaryText(day: number, choices: Record<number, 0 | 1>): string {
  const d = DAYS[day];
  return (choices[day] === 1 && d?.choice?.diary) || d?.diary || '';
}

export interface PaperDoc {
  id: string;
  title: string;
  prompt: string;
  from: number;
  body: string;
}

/** What Alasdair Rennie, the keeper before, left behind. All optional. */
export const DOCS: PaperDoc[] = [
  {
    id: 'orders',
    title: 'Standing Orders',
    prompt: 'Read the standing orders',
    from: 1,
    body:
      'NORTHERN LIGHTHOUSE BOARD\nEilean Mòr Station\n\nI. The lens to be cleaned of salt and soot.\nII. The lamp to be filled, and the wick trimmed square.\nIII. The clockwork to be wound to the stop.\nIV. The lamp to be lit before dark, without exception.\nV. The log to be written each day, and to contain only what the keeper has seen.\n\nIn pencil, underneath:\nIf there is knocking after dark, it is the wind. It is the wind. Tend the lamp.',
  },
  {
    id: 'rennie_1',
    title: 'A folded page, from the sea chest',
    prompt: 'Look in the sea chest',
    from: 1,
    body:
      "A. Rennie. His page, not the Board's.\n\nFourth day. The superintendent landed with the oil. A decent man. He told me a joke about a minister and a goat, and I laughed so long that he looked frightened.\n\nI had not known how badly I wanted somebody to say something to me.",
  },
  {
    id: 'rennie_2',
    title: 'Store manifest, written over',
    prompt: 'Read the manifest',
    from: 2,
    body:
      'Paraffin, 5 tanks. Flour, 7 sacks. Casks, 3.\n\nAcross it, in the same hand:\n\nCounted again. It is always right in the day.\nWhatever moves the sacks at night puts them back.\nI find I am grateful for that. It is tidy, at least.\n\nA. R.',
  },
  {
    id: 'rennie_3',
    title: 'Slip of paper, between two almanacs',
    prompt: 'Something between the books',
    from: 5,
    body:
      'M. came again tonight. He does not knock now. We sat. I gave him tea.\n\nI asked how he crossed in such a sea, and he said: what sea?\n\nI looked, and it was quite flat, and I was very happy.\n\nIn the morning there were two cups, and one was full.',
  },
  {
    id: 'cistern',
    title: 'Scratched into the lip of the cistern',
    prompt: 'Look into the cistern',
    from: 1,
    body:
      'Fourteen strokes, cut with a knife. The last is deeper than the others.\n\nBelow them, very small:\n\nIt only wants to be let in out of the wet.',
  },
  {
    id: 'rennie_4',
    title: 'A page under a stone, on the altar',
    prompt: 'Lift the stone',
    from: 1,
    body:
      'I came to the chapel because I thought it would not follow me here.\n\nIt did not. It waited for me at the door like a dog.\n\nIf you are the next man: it is not cruel. It is only that it has been alone for much longer than you have.\n\nAlasdair Rennie',
  },
  {
    id: 'own_hand',
    title: 'Under the pillow',
    prompt: 'There is a page under the pillow',
    from: 10,
    body:
      'This is my own writing. I do not remember it.\n\nHe is better company than none.\nHe is better company than none.\nHe is better company than none.\n\nWhen the boat comes we must go down to it together, or they will take only one of us.',
  },
];

export const THOUGHTS = {
  noStores: 'There is nothing here. Nothing was brought.',
  rock: '...Only a rock.',
  handprint: "It won't come off.",
  again: 'I have just cleaned this.',
  handOut: 'It must be on the outside.',
  steps: 'Seventy-three.',
  dark: 'Too dark. I want the lantern.',
  hornAnswer: '...That was not the sea.',
} as const;

/** Where he is, as the waymarks and his thoughts divide the place up. */
export type Zone = 'top' | 'gallery' | 'spiral' | 'cellar' | 'shed' | 'ground' | 'out';

export interface Murmur {
  at: Zone;
  text: string;
  /** Not before this is done, and not once that is. */
  after?: TaskId;
  before?: TaskId;
}

/**
 * What goes through his head. At first it is all sense: he counts, he checks, he makes small jokes with nobody. It
 * is worth hearing how plain he is, so that it can be heard when he is not.
 */
export const MURMURS: Record<number, Murmur[]> = {
  1: [
    { at: 'top', after: 'light', text: 'Six hours, and then wind her again. It is not a hard life.' },
    { at: 'gallery', after: 'watch', text: 'That is the last voice I shall hear until Thursday.' },
    { at: 'spiral', after: 'watch', text: 'Seventy-two. He was right about the steps.' },
    { at: 'ground', after: 'watch', text: 'One chair, one cup, one bed. They have thought of everything.' },
    { at: 'ground', after: 'log', text: 'It is louder with the door shut. I had not expected that.' },
  ],
  2: [
    { at: 'ground', before: 'baro', text: 'Tea first. No. The glass first, and then tea.' },
    { at: 'shed', before: 'store', text: 'Five tanks, seven sacks, three casks. There is a ring on the floor where a sixth tank stood.' },
    { at: 'cellar', after: 'store', text: 'Full, and heavier than it looks. I had better not stop on the stair.' },
    { at: 'spiral', after: 'store', text: 'I could rig a line and haul the oil up outside. In a flat calm. In June.' },
    { at: 'top', after: 'oil', text: 'She takes two gallons a night. I take rather less.' },
    { at: 'ground', after: 'light', text: 'I said good night to the lamp. There was nobody else to say it to.' },
  ],
  3: [
    { at: 'ground', before: 'store', text: 'No slates gone, no glass broken. We came through that better than I did.' },
    { at: 'shed', before: 'store', text: 'I can smell the sea from here. It ought to smell of paraffin.' },
    { at: 'cellar', before: 'store', text: 'Everything is where I left it. Only the back room is wet.' },
    { at: 'shed', after: 'below', text: 'It is still daylight. I had thought it would be night.' },
    { at: 'spiral', after: 'below', text: 'The lamp. Whatever else there is, there is the lamp.' },
    { at: 'top', after: 'light', text: 'They can hear the clock. It said that they can hear the clock.' },
    { at: 'ground', after: 'light', text: 'I shall write it down in the morning. No. I shall write it down now.' },
  ],
  4: [
    { at: 'ground', before: 'martin', text: 'It is cold for a room with no window open.' },
    { at: 'out', after: 'martin', before: 'store', text: 'He would have stayed for tea if I had asked him properly.' },
    { at: 'shed', after: 'store', text: 'The prints come out of the door, and as far as the stair. None of them go back.' },
    { at: 'spiral', after: 'store', text: 'I drew the bolts across. I remember the cold of them.' },
    { at: 'top', after: 'light', text: 'Somebody always opens it for them. That is what it said.' },
  ],
  5: [
    { at: 'ground', before: 'store', text: 'They have come up in the night, as far as my door. They stopped there.' },
    { at: 'shed', after: 'store', text: 'The tracks are dry at the edges. They were made hours ago, while I slept.' },
    { at: 'spiral', after: 'store', text: 'Bare feet. In December.' },
    { at: 'gallery', after: 'signal', text: 'So said the last man.' },
    { at: 'ground', after: 'watch', text: 'I did not look round. I should like that to be understood.' },
  ],
};
