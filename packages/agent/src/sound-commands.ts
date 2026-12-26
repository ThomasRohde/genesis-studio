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

const sources = {
  path: z.string().regex(/^out\/.+\.(mp4|mov|mkv|webm)$/i).describe('A film path from renders_list.'),
  scene: scene.optional().describe('Render the current procedural mix instead of the film soundtrack.'),
  film: scene.optional().describe('Optional camera variant of the sound scene.'),
  sound: z.string().max(80).optional().describe('Isolate one procedural sound.'),
  take: z.string().max(105).optional().describe('A WAV basename from sound_takes instead of a scene.'),
};
const validSource = (i: { scene?: string | undefined; take?: string | undefined; film?: string | undefined; sound?: string | undefined }): boolean => i.scene ? !i.take : !i.film && !i.sound;
const db = z.number().min(-24).max(12).default(0);
export const soundCommands = {
  'sound.store': { on: 'host', about: 'Generate a recording with the sound model of the signed-in Codex account and save it as a WAV for sound_remix. The text goes to OpenAI, and each call uses the allowance of the account, also one that fails. The person can switch this off, or decide about each recording first.', input: z.object({ description: z.string().trim().min(3).max(1200), seconds: z.number().min(1).max(180).multipleOf(0.1) }).strict() },
  'sound.import': { on: 'host', about: 'Bring a WAV of the project folder in as a recording for sound_remix, up to 116 MB. Films with it say so.', input: z.object({ path: z.string().max(400).regex(/\.wav$/i).describe('A WAV inside the project folder') }).strict() },
  'sound.pending': { on: 'host', by: 'person', about: 'The recording that waits for an answer in this window, or the one that is being made.', input: z.object({}) },
  'sound.approve': { on: 'host', by: 'person', about: 'Accept or refuse this one recording.', input: z.object({ id: z.string().uuid(), allow: z.boolean() }).strict() },
  'sound.review': { on: 'host', about: 'Watch a timed film strip and hear its matching WAV, or listen to the WAV from mix.render. With scene or take, replace the listening source. Repeat across the duration. Never infer hearing from metadata.', input: z.object({ ...sources, path: z.union([sources.path, z.string().regex(/^out\/sound\/(mixes|auditions)\/mix-[0-9a-f]{24}\.wav$/)]).optional(), start: z.number().min(0).max(86400).default(0), seconds: z.number().min(0.1).max(10).default(6), audio: z.boolean().default(true) }).strict().refine((i) => validSource(i) && !!(i.path || i.scene || i.take), 'Choose a film, a scene or a take. Only a scene can have film or sound.') },
  'sound.takes': { on: 'host', about: 'List the imported and generated recordings in out/sound/takes.', input: z.object({}) },
  'sound.remix': { on: 'host', about: 'Make a new comparison MP4, marking imported or generated audio. Without scene or take, adjust the existing audio. With either, replace it or set originalDb to layer the original underneath. at delays the new layer in seconds. Audition the returned film with sound_review.', input: z.object({ ...sources, gainDb: db, bassDb: db, trebleDb: db, originalDb: z.number().min(-60).max(0).optional(), at: z.number().min(0).default(0), until: z.number().positive().optional().describe('End the new sound at this absolute film time in seconds with a short fade. Use originalDb: 0 to keep the original underneath.') }).strict().refine((i) => validSource(i) && (i.until === undefined || i.until >= i.at + 0.05) && (!!(i.scene || i.take) || (i.originalDb === undefined && !i.at && i.until === undefined)), 'Choose a scene or take to layer or delay.') },
  'sound.list': { on: 'host', about: 'Scenes that have sound code.', input: z.object({}) },
  'sound.state': { on: 'host', about: 'Values with their place in the code, the steps so far, what the person holds or paused and since when, notes, and the last measurement.', input: z.object({ scene }) },
  'sound.compose': { on: 'host', about: 'Start a procedural score on a silent saved scene. Use its saved name from production.read. Then adjust with sound.begin and sound.set or sound.write.', input: z.strictObject({
    scene, instrument: z.enum(['felt', 'glass', 'organ', 'bowed']), tempo: z.number().min(20).max(300).default(80),
    notes: z.array(z.strictObject({ beat: z.number().min(0).max(1e6), beats: z.number().positive().max(1024), pitch: z.number().min(0).max(127),
      level: z.number().min(0).max(1).optional(), pan: z.number().min(-1).max(1).optional() })).min(1).max(2048).optional().describe('From beat zero, pitches in semitones, 69 is A at 440 Hz. Omit for a starting melody.'),
    why,
  }) },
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
  'sound.listen': { on: 'host', about: 'Asks the person to listen and to keep or undo the round. Give a short listening cue. Put a detailed report in work_show.', input: z.object({ scene, says: z.string().min(3).max(2000) }) },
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
