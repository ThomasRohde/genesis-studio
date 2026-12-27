/** Submit just one gallery picture at a time. When the picker closes, the open
 * scene and Library should not have to wait for the rest of the gallery. */
export class Previews<T> {
  private readonly cache = new Map<string, T>();
  private next: Promise<void> = Promise.resolve();

  request(name: string, visible: () => boolean, draw: () => Promise<T>): Promise<T> {
    const ready = this.cache.get(name);
    if (ready !== undefined) return Promise.resolve(ready);
    const job = this.next.then(async () => {
      if (!visible()) throw new DOMException('The picker closed.', 'AbortError');
      const previous = this.cache.get(name);
      if (previous !== undefined) return previous;
      const picture = await draw();
      this.cache.set(name, picture);
      return picture;
    });
    this.next = job.then(() => {}, () => {});
    return job;
  }
}
