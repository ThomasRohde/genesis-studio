import type { Permission } from '@genesis/agent';

/** Names and explanations for a person. The host has the short names, which an agent reads when something is off. */
export const MAY: readonly (readonly [Permission, string, string])[] = [
  ['look', 'See what the window shows', 'Open views, time, shot, selection, speed, and the messages you see.'],
  ['review', 'Send sound and film frames to the agent', 'Each review can send up to 10 seconds of audio and 12 frames. The agent can request more intervals.'],
  ['picture', 'Take the picture in the window', 'The picture only, never the rest of the window. You are told each time.'],
  ['show', 'Open views', 'It never closes or moves a view, and opens nothing while you type.'],
  ['measure', 'Measure the speed', 'Plays the scene for some seconds in the background. This uses the graphics card.'],
  ['change', 'Change scenes and sound', 'Also open and save them. You can take each step back.'],
  ['code', 'Write code', 'New generators, shaders and sound code. Each file is tried before it is written.'],
  ['film', 'Render films', 'A film can keep the graphics card busy for a long time.'],
  ['bring', 'Import audio and 3D models', 'Files that lie in the project folder. A film says when a recording is in it.'],
  ['record', 'Generate recordings', 'Sends a text to OpenAI through your Codex account and uses its allowance. A film says when a recording is in it.'],
];
