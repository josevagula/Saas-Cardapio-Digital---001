// Objects used as "key -> value" maps whose key comes from an order. Orders are
// written by visitors, so the key can be "__proto__" or "constructor": on a
// plain {} that reads/writes Object.prototype and breaks the whole page
// (tarefa 008, item 9). These have no prototype, so every key is just a key.
export function safeMap<T>(from?: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null), from);
}

// Reads only what was really put in the object — for fixed label tables and
// for maps created elsewhere as a plain {}.
export function own<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}
