import { randomBytes, timingSafeEqual } from 'node:crypto';

/** Compares two secrets in constant time. */
export function sameSecret(given: string | null | undefined, secret: string): boolean {
  const a = Buffer.from(given ?? ''), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
export interface Socket { send(text: string): void }

/**
 * The open studio windows. Each connection gets a ticket of its own, which ends with the connection. A call that shows one comes
 * from a person's window. It keeps honest agents from doing by mistake what is the person's to do: pausing, holding a
 * value, keeping a result. It is no wall, because a program with a shell can write any file without asking this host.
 * So nothing else may depend on it, and it must never appear in an address, a log or an error message.
 */
export class Windows {
  private readonly tickets = new Map<Socket, string>();
  open(ws: Socket): void {
    const ticket = randomBytes(32).toString('hex');
    this.tickets.set(ws, ticket);
    ws.send(JSON.stringify({ event: 'ticket', data: ticket }));
  }
  close(ws: Socket): void { this.tickets.delete(ws); }
  person(ticket: string | string[] | undefined): boolean {
    let found = false;
    if (typeof ticket === 'string') for (const t of this.tickets.values()) if (sameSecret(ticket, t)) found = true;
    return found;
  }
  tell(event: string, data: unknown): void { for (const ws of this.tickets.keys()) ws.send(JSON.stringify({ event, data })); }
}
