import * as z from 'zod';

/**
 * Commands of the Sound view. An agent does the work and a person watches. The rules come from the design that the
 * project's owner approved: a pause stops the agent before its next change, a value that the person set stays, and only the person can keep
 * a result. Commands with `by: 'person'` therefore work only from a studio window.
 */
const scene = z.string().regex(/^[a-z0-9-]+$/).describe('Scene with a folder under scenes/sound.');
const id = z.string().regex(/^[a-z][a-z0-9-]*\.[a-z]+$/).describe('Value such as teeth.hardness. sound.state lists them.');
const why = z.string().min(3).max(400).describe('Reason in one plain sentence. The person reads it.');
export const goalSchema = z.object({
  measure: z.enum(['brightness', 'loudness', 'peak', 'pitch']), sound: z.string().optional().describe('One sound. Leave it out for everything together.'),
  min: z.number().optional(), max: z.number().optional(),
}).refine((g) => g.min !== undefined || g.max !== undefined, 'give min, max or both').describe('What should be measured in the end: brightness and pitch in hertz, loudness in LUFS, peak in dB.');

export const soundCommands = {
  'sound.list': { on: 'host', about: 'Scenes that have sound code.', input: z.object({}) },
  'sound.state': { on: 'host', about: 'Values with their place in the code, the steps so far, what the person holds or paused and since when, notes, and the last measurement.', input: z.object({ scene }) },
  'sound.begin': { on: 'host', about: 'Starts a round of work on the sound of a scene. The state now becomes "before". Give the task in the words of the person.', input: z.object({ scene, task: z.string().min(3).max(600), goal: goalSchema.optional() }) },
  'sound.work': { on: 'host', about: 'Says which part you work on and what you are doing, so that the network and the code follow you.', input: z.object({ scene, part: z.string().max(80).describe('Part or value, such as teeth or plate.ring.'), says: z.string().min(3).max(300) }) },
  'sound.set': { on: 'host', about: 'Changes one number in the sound code and measures before and after. Refused while the person has paused you, and for values that the person holds.', input: z.object({ scene, id, to: z.number(), why }) },
  'sound.write': {
    on: 'host', about: 'Replaces a file of the sound code, checks its types, runs it and measures. Same refusals as sound.set. A text that fails is taken back.', destroys: true,
    input: z.object({ scene, path: z.string().max(300), text: z.string().max(524_288), base: z.string().nullable().describe('Hash from source.read. Null for a new file.'), why }),
  },
  'sound.undo': { on: 'host', about: 'Takes one step back. It stays in the list as rejected, with your reason.', input: z.object({ scene, step: z.number().int().min(1), why }) },
  'sound.measure': { on: 'host', about: 'Peak, loudness, brightness, pitch and octaves of the mix and of each sound. Numbers do not say whether it sounds good.', input: z.object({ scene }) },
  'sound.render': { on: 'host', about: 'Writes the sound of the whole scene as a 24-bit WAV file.', input: z.object({ scene, sound: z.string().optional().describe('Only this sound.'), before: z.boolean().default(false).describe('The state before this round of work.'), film: z.string().regex(/^[a-z0-9-]+$/).optional().describe('Scene with the same mechanisms and other cameras, such as perpetual-machine-vertical. The camera is the ear, so each film needs its own sound.'), out: z.string().regex(/\.wav$/).optional().describe('WAV path inside the project.') }) },
  'sound.listen': { on: 'host', about: 'Asks the person to listen and to keep or undo the round. You cannot judge the sound yourself, so say what changed and what to listen for.', input: z.object({ scene, says: z.string().min(3).max(600) }) },
  'sound.wait': { on: 'host', about: 'Waits until the person does something, such as a note, a pause or a decision. Returns at once if that happened after `since`.', input: z.object({ scene, since: z.number().int().min(0).describe('`news` number of the last answer you read.'), seconds: z.number().min(0).max(50).default(30) }) },
  'sound.answer': { on: 'host', about: 'Answers a note of the person. Say what you did about it, or why not.', input: z.object({ scene, note: z.number().int().min(1), text: z.string().min(2).max(600) }) },

  'sound.before': { on: 'host', by: 'person', about: 'The plan as it was before this round of work, for the player of the studio.', input: z.object({ scene }) },
  'sound.pause': { on: 'host', by: 'person', about: 'Stops the agent before its next change, or lets it go on.', input: z.object({ scene, on: z.boolean() }) },
  'sound.hold': { on: 'host', by: 'person', about: 'Sets a value for good. The agent cannot change it until it is released.', input: z.object({ scene, id, from: z.number().describe('Value that the window showed. If the code says something else now, nothing is written.'), to: z.number() }) },
  'sound.release': { on: 'host', by: 'person', about: 'Lets the agent change a held value again.', input: z.object({ scene, id, back: z.boolean().default(false).describe('Also puts the number back that stood there before the person set it.') }) },
  'sound.note': { on: 'host', by: 'person', about: 'Tells the agent something about a part.', input: z.object({ scene, part: z.string().max(80).nullable(), text: z.string().min(1).max(1000) }) },
  'sound.revert': { on: 'host', by: 'person', about: 'Takes one step of the agent back.', input: z.object({ scene, step: z.number().int().min(1) }) },
  'sound.decide': { on: 'host', by: 'person', about: 'Keeps the round, or takes all of its changes back.', input: z.object({ scene, keep: z.boolean() }) },
} as const;
