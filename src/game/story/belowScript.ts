/**
 * What is said under the light. The one in the tunnel is civil, and tired, and always speaks of the others as "them":
 * it has never once counted itself among them, and it does not say why.
 */
export interface Turn {
  says: string[];
  replies?: [string, string];
  /** What it answers to each. */
  back?: [string[], string[]];
}

export const FIRST_TALK: Turn[] = [
  {
    says: ['Good evening.', 'You have brought your own light. That is considerate.'],
    replies: ['Who are you?', 'What is this place?'],
    back: [
      ['I am the one who sits here.', 'There was another word for it. It has worn off.'],
      ['This is my sleeping place. This is where I usually sleep.', 'I do not remember when I started sleeping here.'],
    ],
  },
  {
    says: ['You look different from the other people I see down here.', 'You are dry. And your face is still all on one side.'],
    replies: ['What other people?', 'I am the keeper of this light.'],
    back: [
      ['They come past when the water is low.', 'They do not stop to talk. They have so little left to say it with.'],
      ['Yes.', 'Some of them used to say that as well.'],
    ],
  },
  {
    says: [
      'I ought to tell you that some of them are still hungry.',
      'They are tired of the drowned. They are tired of fish. It is all so very salt.',
      'I think they would like something fresh. Something red, that is still warm in the middle.',
      'Meat like yours.',
    ],
    replies: ['Do they know that I am here?', 'And you? Are you hungry?'],
    back: [
      ['They can hear your clock through the rock. They lie and count it.', 'When you wind it, they know you are awake. When you sleep, they know that too.'],
      ['No. I only sit.', 'They were kind enough to stop asking me.'],
    ],
  },
  {
    says: ['There is a door behind you, with two bolts.', 'A careful man put them on the outside. Do shut it well when you go.'],
    replies: ['Can they open it?', 'I will shut it.'],
    back: [
      ['No. They have never needed to.', 'Somebody always opens it for them.'],
      ['Yes.', 'That is what he said.'],
    ],
  },
  { says: ['Good night, keeper.', 'Walk, when you go. They notice running.'] },
];

export const NO_MORE = ['I have nothing else to tell you tonight.', 'Go up. Your lamp is getting late.'];
export const PASSED_BY = 'You did not say good evening.';
export const PASSED_BACK = 'It is all right. Most of them did not, the first time.';

/** Every line it says, for whoever has to check them. */
export function everyLine(): string[] {
  return [...FIRST_TALK.flatMap((t) => [...t.says, ...(t.back?.flat() ?? [])]), ...NO_MORE, PASSED_BY, PASSED_BACK];
}
