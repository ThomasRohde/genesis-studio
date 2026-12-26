import * as z from 'zod';

/**
 * Models from files. A person brings one in through the window, or on the command line, where the file is read with the rights of
 * the one who types. An agent names a file inside the project folder and nothing else, so it cannot reach other files of the person.
 */
const id = z.string().max(80).describe('Name of a model, as model.list gives it.');
export const modelCommands = {
  'model.list': { on: 'host', about: 'The 3D models of the project, with their parts, triangles, proportions and the scenes that use them, and how to put one into a scene.', input: z.object({}) },
  'model.import': { on: 'host', by: 'terminal', about: 'Brings a .glb, .gltf, .obj or .stl file into the project. Shape and materials come in, with the images that lie in the file. A .bin or .mtl file of the same name next to it comes along. Name image files that lie beside it in the list.', input: z.object({ file: z.union([z.string(), z.array(z.string())]).describe('Path of the file. A list for several files of one model.') }) },
  'model.bring': { on: 'host', about: 'Imports a .glb, .gltf, .obj or .stl file that lies in the project folder. Shape and materials come in, with the images that lie in the file. A .bin or .mtl file of the same name next to it comes along. Name image files that lie beside it in the list.', input: z.object({ path: z.union([z.string().max(400), z.array(z.string().max(400)).min(1).max(64)]).describe('Path inside the project folder. A list for several files of one model.') }).strict() },
  'model.remove': { on: 'host', by: 'person', about: 'Moves a model to models/.removed. Nothing is deleted. Refused while a saved scene uses it.', input: z.object({ id, anyway: z.boolean().default(false).describe('Although scenes use it. They cannot show then until it is back.') }) },
} as const;
