import { randomBytes, timingSafeEqual } from 'node:crypto';
import { GenesisError } from '@genesis/sdk';

/** Compares two secrets in constant time. */
export function sameSecret(given: string | null | undefined, secret: string): boolean {
  const a = Buffer.from(given ?? ''), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
export interface Socket { send(text: string): void }
/** Who sent a call. A person speaks from a studio window, and an agent has a name of its own. */
export type Caller<S extends Socket = Socket> = { readonly person: true; readonly window: S } | { readonly person: false; readonly agent: string };
export interface WindowState { readonly scene: string; readonly title: string; readonly unsaved: boolean }
interface Seat { readonly id: string; readonly ticket: string; state: WindowState | null; /** Counts up. The window with the highest number is in front. */ front: number }
const WINDOW = /^[a-f0-9]{8}$/;
const fail = (code: string, message: string, hint: string): GenesisError => new GenesisError({ severity: 'error', code, message, hint });
/** A window that reloads comes back within this time, and the work of an agent waits for it. */
const RELOAD_MS = 6000;

/**
 * The open studio windows, and the place where each agent works. An agent stays with the window in which it began, also when
 * another window opens or comes to the front. Without a window it works beside them, on a scene of its own in the render page.
 *
 * Each connection gets a ticket of its own, which ends with the connection. A call that shows one comes
 * from a person's window. It keeps honest agents from doing by mistake what is the person's to do: pausing, holding a
 * value, keeping a result. It is no wall, because a program with a shell can write any file without asking this host.
 * So nothing else may depend on it, and it must never appear in an address, a log or an error message.
 */
export class Windows<S extends Socket = Socket> {
  private readonly seats = new Map<S, Seat>();
  /** Window of an agent, or null for an agent that chose to work beside the windows. */
  private readonly places = new Map<string, string | null>();
  /** Agents with unsaved edits in the render page. */
  private readonly busy = new Set<string>();
  private readonly left = new Map<string, number>();
  private turns = 0;
  get size(): number { return this.seats.size; }

  /** `wanted` is the id that the window had before it reloaded. A copy of a tab brings the id of another window and gets a new one. */
  open(ws: S, wanted?: string | null): string {
    const taken = [...this.seats].some(([other, s]) => other !== ws && s.id === wanted), id = wanted && WINDOW.test(wanted) && !taken ? wanted : randomBytes(4).toString('hex');
    const ticket = randomBytes(32).toString('hex');
    this.seats.set(ws, { id, ticket, state: null, front: ++this.turns });
    this.left.delete(id);
    ws.send(JSON.stringify({ event: 'window', data: id }));
    ws.send(JSON.stringify({ event: 'ticket', data: ticket }));
    return id;
  }
  close(ws: S): void { const s = this.seats.get(ws); if (s) this.left.set(s.id, Date.now()); this.seats.delete(ws); }
  stateOf(ws: S): WindowState | null { return this.seats.get(ws)?.state ?? null; }
  idOf(ws: S): string | null { return this.seats.get(ws)?.id ?? null; }
  byId(id: string): S | null { for (const [ws, s] of this.seats) if (s.id === id) return ws; return null; }
  toFront(ws: S): void { const s = this.seats.get(ws); if (s) s.front = ++this.turns; }
  tellState(ws: S, state: WindowState): void { const s = this.seats.get(ws); if (s) s.state = state; }
  /** The window that a person used last. */
  get front(): S | null { let best: S | null = null, turn = 0; for (const [ws, s] of this.seats) if (s.front > turn) { best = ws; turn = s.front; } return best; }
  /** The window that holds the ticket. */
  holder(ticket: string | string[] | undefined): S | null {
    let found: S | null = null;
    if (typeof ticket === 'string') for (const [ws, s] of this.seats) if (sameSecret(ticket, s.ticket)) found = ws;
    return found;
  }
  tell(event: string, data: unknown): void { for (const ws of this.seats.keys()) ws.send(JSON.stringify({ event, data })); }
  connections(): readonly S[] { return [...this.seats.keys()]; }
  list(): object[] {
    const front = this.front;
    return [...this.seats].map(([ws, s]) => ({ id: s.id, ...s.state, front: ws === front, agents: [...this.places].filter(([, w]) => w === s.id).map(([a]) => a) }));
  }

  /** Remembers whether an agent has unsaved edits beside the windows. */
  working(agent: string, unsaved: boolean): void { if (unsaved) this.busy.add(agent); else this.busy.delete(agent); }
  /** Sends an agent to a window, or with null to a scene of its own beside them. */
  use(agent: string, id: string | null): void {
    if (id !== null && !this.byId(id)) throw fail('window.unknown', `there is no studio window "${id}"`, 'host.status lists the open windows');
    this.places.set(agent, id);
  }
  /** The window of an agent that has one now. Asking changes nothing. */
  seatOf(agent: string): S | null { const id = this.places.get(agent); return id ? this.byId(id) : null; }
  /** Where a call belongs: a window, or null for the render page. `changes` is true for calls that change the open scene. */
  async place(who: Caller<S>, changes: boolean): Promise<S | null> {
    if (who.person) return who.window;
    const at = this.places.get(who.agent);
    if (at === null) return null;
    if (at === undefined) {
      const ws = this.front;
      if (!ws) return null;
      const id = this.idOf(ws)!;
      if (this.busy.has(who.agent)) throw fail('window.choose', `a studio window is open now, and you have unsaved edits in a scene of your own beside it`, `scene.use --window beside goes on with your scene. scene.use --window ${id} moves you to the window, and --bring true takes your scene along`);
      this.places.set(who.agent, id);
      return ws;
    }
    for (const began = Date.now(); ;) {
      const ws = this.byId(at);
      if (ws) return ws;
      if (Date.now() - Math.max(this.left.get(at) ?? 0, began - RELOAD_MS) > RELOAD_MS) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    this.places.delete(who.agent);
    // Without this, a change meant for the closed window would land in another one.
    if (changes) throw fail('window.closed', 'the studio window in which you worked was closed', 'nothing was changed. scene.get shows the scene that you would work on now, and scene.kept lists unsaved scenes of closed windows');
    return this.place(who, changes);
  }
}
