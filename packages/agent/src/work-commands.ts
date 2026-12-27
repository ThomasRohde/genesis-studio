import * as z from 'zod';

/**
 * Commands of the Agent view. An agent does the work and a person watches. They follow the rules of the Sound view: a pause
 * stops the agent before its next change, what the person set stays, and only the person can keep the result.
 * Commands with `by: 'person'` work only from a studio window.
 */
const says = z.string().min(3).max(600), report = z.string().min(3).max(12_000).describe('Begin with the result in one or two sentences. A longer answer or a report may follow. Headings, lists, **bold** and `code` of Markdown are shown.'), reason = z.string().min(3).max(400);
/** Field of the commands that change something. */
export const why = z.string().max(400).optional().describe('Why, in one sentence for the person who watches.');
export const aboutSchema = z.object({
  scene: z.string().max(80), sound: z.boolean().optional(), node: z.string().max(80).optional(), param: z.string().max(80).optional(), time: z.number().min(0).optional(), shot: z.string().max(80).optional(), file: z.string().max(300).optional(),
}).describe('What the words are about.');
const part = z.number().min(0).max(1), vec = z.tuple([z.number(), z.number(), z.number()]);
/** A picture that the person shows. The marks are drawn on it already. Here they stand in words, with what lies under them. */
export const pictureSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{16}$/), from: z.enum(['paste', 'file', 'link', 'studio', 'render', 'agent']), name: z.string().max(300).optional(),
  scene: z.string().max(80).optional(), time: z.number().min(0).optional(), shot: z.string().max(80).optional(), camera: z.object({ position: vec, target: vec, focalLength: z.number() }).optional(),
  marks: z.array(z.object({ kind: z.enum(['spot', 'pen', 'arrow', 'box', 'words']), at: z.tuple([part, part, part, part]), text: z.string().max(300).optional(), on: z.array(z.object({ node: z.string().max(80), label: z.string().max(200) })).max(4).optional() })).max(60).optional(),
});
const pictures = z.array(pictureSchema).max(6).optional();
const step = z.number().int().min(1);

export const workCommands = {
  'work.state': { on: 'host', about: 'The task, the steps so far, what the person holds or paused, notes, and under `sees` what the person sees now: scene, time, shot, selection and views.', input: z.object({}) },
  'work.wait': { on: 'host', about: 'Waits until the person does something, such as a task, a note, a pause or a decision. Returns at once if that happened after `since`. Call it again and again while you have nothing to do, so that the person sees that you listen.', input: z.object({ since: z.number().int().min(0).default(0).describe('`news` number of the last answer you read.'), seconds: z.number().min(0).max(50).default(30) }) },
  'work.begin': { on: 'host', about: 'Starts a round of work. The scene as it is now becomes "before". Take a task that waits by its number, or give the task in the words of the person.', input: z.object({ task: step.optional(), words: z.string().min(3).max(2000).optional() }).refine((x) => (x.task === undefined) !== (x.words === undefined), 'give either task or words') },
  'work.say': { on: 'host', about: 'Says what you do now, in one or two sentences. With a node, a time, a shot or a file, the studio goes there, so that the person sees what you mean.', input: z.object({ says, node: z.string().max(80).optional(), time: z.number().min(0).optional(), shot: z.string().max(80).optional(), file: z.string().max(300).optional() }) },
  'work.answer': { on: 'host', about: 'Answers a note of the person. Say what you did about it, or why not.', input: z.object({ note: step, text: report }) },
  'work.picture': { on: 'host', about: 'Shows a picture again that the person gave you with a task or a note.', input: z.object({ picture: z.string().max(40).describe('Its `id` under `pictures`.') }) },
  'work.reject': { on: 'host', about: 'Takes one of your own steps back. It stays in the list with your reason.', input: z.object({ step, why: reason }) },
  'work.show': { on: 'host', about: 'Asks the person to look at the result and to keep or undo it. Look at a render yourself first. Say what changed, and name what you are not sure about. A task that asks for an answer or a report gets it here.', input: z.object({ says: report, next: z.array(z.string().min(3).max(160)).max(3).default([]).describe('Two or three ideas for what the person could ask you next, each as a short request in their words, such as "Let the petals open more slowly". They become buttons.') }) },

  'work.ask': { on: 'host', by: 'person', about: 'Gives the agent a task.', input: z.object({ text: z.string().min(3).max(2000), about: aboutSchema.nullable(), pictures }) },
  'work.drop': { on: 'host', by: 'person', about: 'Takes a waiting task off the list.', input: z.object({ task: step }) },
  'work.note': { on: 'host', by: 'person', about: 'Tells the agent something during its work.', input: z.object({ text: z.string().min(1).max(2000), about: aboutSchema.nullable(), pictures }) },
  'work.pause': { on: 'host', by: 'person', about: 'Stops the agent before its next change, or lets it go on.', input: z.object({ on: z.boolean() }) },
  'work.mine': { on: 'host', by: 'person', about: 'Places that the person changed. During a round the agent leaves them alone.', input: z.object({ places: z.array(z.object({ place: z.string().max(200), name: z.string().max(200), now: z.string().max(400) })).min(1).max(500), settled: z.boolean(), scene: z.string().max(200).optional().describe('The scene that they changed. Without it, the open one.') }) },
  'work.release': { on: 'host', by: 'person', about: 'Lets the agent change a place of the person again.', input: z.object({ place: z.string().max(200) }) },
  'work.revert': { on: 'host', by: 'person', about: 'Takes one step of the agent back.', input: z.object({ step }) },
  'work.decide': { on: 'host', by: 'person', about: 'Keeps the round, or takes all changes of the agent back.', input: z.object({ keep: z.boolean() }) },
  'work.swap': { on: 'host', by: 'person', about: 'Brings a scene back into the window that made room for another one, and keeps the one that is there now.', input: z.object({ id: z.string().max(100) }) },
  'work.before': { on: 'host', by: 'person', about: 'The scene as it was before the round.', input: z.object({}) },
  'work.code': { on: 'host', by: 'person', about: 'The code of a step, before and after.', input: z.object({ step }) },
  'work.films': { on: 'host', by: 'person', about: 'Film exports from the current task.', input: z.object({ round: z.number().int() }) },
  'work.look': { on: 'host', by: 'person', about: 'A picture that the agent looked at.', input: z.object({ step }) },
} as const;
