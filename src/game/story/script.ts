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
  | 'relight'
  | 'investigate';

export interface SignalScript {
  incoming: string;
  reply: string;
  answer?: string;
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
  signal?: SignalScript;
  log: string;
  /** Written by itself after the keeper lifts the pen. */
  logTail?: string;
  /** The page is already full when he opens the book. */
  logPrewritten?: boolean;
  diary: string;
}

export const TASK_TITLES: Record<TaskId, string> = {
  cylinder: 'Play the cylinder in the bedroom',
  martin: 'Speak with Martin',
  store: 'Put the store in order',
  baro: 'Read the glass by the door',
  horn: 'Sound the foghorn on the gallery',
  telescope: 'Watch for ships from the gallery',
  signal: 'Answer the far light',
  lens: 'Clean the lens',
  oil: 'Fill the lamp and trim the wick',
  clock: 'Wind the clockwork',
  light: 'Light the lamp',
  log: 'Write the log',
  sleep: 'Go to bed',
  relight: 'The lamp is out',
  investigate: 'Someone is on the stair',
};

export const LAST_DAY = 14;

export const DAYS: Record<number, DayScript> = {
  1: {
    card: 'The boat has gone',
    glass: 29.8,
    glassNote: 'Falling slowly.',
    fog: 1,
    rain: 0.3,
    storm: 0.45,
    tasks: ['cylinder', 'lens', 'oil', 'clock', 'light', 'log', 'sleep'],
    log: 'Landed at noon. Took charge of the light. Lamp lit before dark, burning clear. One keeper at this station.',
    diary:
      "I counted the steps to the lamp. Seventy-two. It is a comfort to have a number.\n\nMother would say it is no work for a man who does not like the dark. But I have a lamp now that can be seen for twenty miles. I have never owned so much light.",
  },
  2: {
    card: 'Wind from the west',
    glass: 29.7,
    glassNote: 'Steady.',
    fog: 0.95,
    rain: 0.25,
    storm: 0.4,
    tasks: ['store', 'baro', 'oil', 'light', 'log', 'sleep'],
    log: 'Store put in order. Found the store door standing open. Must be a poor latch. Lamp lit at dusk.',
    diary:
      'There was water on the floor this morning. Prints, as if a man had come in from the sea and stood about.\n\nMine, I suppose. I must have walked in my sleep. I did, as a boy, after the winter we lost Daniel.\n\nThe prints went to the store. I did not find any coming back.',
  },
  3: {
    card: 'A sail to the north',
    glass: 29.9,
    glassNote: 'Rising a little.',
    fog: 0.8,
    rain: 0.12,
    storm: 0.3,
    tasks: ['baro', 'telescope', 'signal', 'lens', 'light', 'log', 'sleep'],
    signal: { incoming: 'WHO KEEPS THE LIGHT', reply: 'NEW MAN . ALL WELL', answer: 'GOOD LUCK' },
    log: 'Steamer sighted, bound north. Exchanged signals with the far light. All well.',
    diary:
      'Spoke with another man today, if lamps can be said to speak. He wished me luck.\n\nI set the chair straight before I went up, and it was turned to face my door when I came down. I am sure I set it straight.',
  },
  4: {
    card: 'Boat day',
    glass: 29.6,
    glassNote: 'Falling.',
    fog: 1,
    rain: 0.3,
    storm: 0.45,
    tasks: ['martin', 'store', 'clock', 'light', 'log', 'sleep'],
    titles: { store: 'Stow what Martin brought', clock: 'Free the clockwork and wind it' },
    log: 'Tender landed. Oil, flour, one sack of coal. Superintendent did not stay. Clockwork stuck with frost, now freed.',
    diary:
      'I had a whole speech ready for him, and then he was here and I could not find a word of it.\n\nI stood at the head of the stair until I could not see the boat, and then I stood there some time longer.',
  },
  5: {
    card: 'Low oil',
    glass: 29.4,
    glassNote: 'Falling.',
    fog: 1.1,
    rain: 0.35,
    storm: 0.55,
    tasks: ['store', 'oil', 'light', 'log', 'sleep'],
    titles: { store: 'Bring up oil from the store' },
    log: 'Oil brought up from the store. Rats in the store.',
    diary: 'It was a rat.\n\nIt was a rat. I have written it in the log, and so it is so.\n\nI have put the sea chest against the door.',
  },
  6: {
    card: 'The glass is falling',
    glass: 29.1,
    glassNote: 'Falling quickly.',
    fog: 1.05,
    rain: 0.5,
    storm: 0.7,
    tasks: ['baro', 'signal', 'lens', 'clock', 'light', 'log', 'sleep'],
    signal: { incoming: 'BIG SEA COMING', reply: 'HOLDING . ALL WELL', answer: 'SLEEP WELL' },
    log: 'Heavy sea. Cleaned the lens twice, there being a mark on the glass. The mark was on the inside.',
    diary: 'A hand, with the fingers spread. I wiped it from every side before I understood it was not on my side.',
  },
  7: {
    card: 'He came early',
    glass: 28.9,
    glassNote: 'Very low.',
    fog: 1.1,
    rain: 0.55,
    storm: 0.8,
    tasks: ['martin', 'baro', 'oil', 'clock', 'light', 'log', 'sleep'],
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
    tasks: ['horn', 'telescope', 'oil', 'light', 'log', 'sleep'],
    log: 'Thick fog. Horn sounded. No vessel seen. Saw a rock I had not marked before, on the western shore.',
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
    signal: { incoming: 'NO BOAT SAILED SINCE SEVENTH', reply: 'WHO WAS HERE' },
    log: 'Superintendent called and stayed a while. Stores received. Nothing was received.',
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
    tasks: ['lens', 'oil', 'clock', 'light', 'log', 'sleep'],
    titles: { clock: 'Free the clockwork and wind it' },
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
    tasks: ['cylinder', 'lens', 'light', 'log', 'sleep'],
    titles: { cylinder: 'Find where the sound is coming from' },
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
    tasks: ['martin', 'oil', 'clock', 'light', 'log', 'sleep'],
    titles: { martin: 'Clean the lens', log: 'Go down and look at the log' },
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
    titles: { log: 'Finish the log' },
    log: 'Lens cleaned. Lamp lit, though it is morning, so they will know where to come. Boat sighted. They are three. We will go down to meet them.',
    diary: '',
  },
};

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
      'Paraffin, 3 casks. Flour, 4 sacks. Coal, 2.\n\nAcross it, in the same hand:\n\nCounted again. It is always right in the day.\nWhatever moves the sacks at night puts them back.\nI find I am grateful for that. It is tidy, at least.\n\nA. R.',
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
  chair: 'I left that chair straight.',
  storeAjar: 'I shut that door.',
  noStores: 'There is nothing here. Nothing was brought.',
  rock: '...Only a rock.',
  handprint: "It won't come off.",
  handInside: 'It is on the inside.',
  steps: 'Seventy-three.',
  hornAnswer: '...That was not the sea.',
} as const;
