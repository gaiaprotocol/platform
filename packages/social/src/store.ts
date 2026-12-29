import { useSyncExternalStore } from "react";

/** Something that changes, of which components can watch a part. */
export class Store<Value extends object> {
  private readonly listeners = new Set<() => void>();

  constructor(private value: Value) {}

  get = (): Value => this.value;

  set(change: Partial<Value>) {
    this.value = { ...this.value, ...change };
    for (const listener of this.listeners) listener();
  }

  watch = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** The part has to be the same object for as long as nothing in it has changed. */
  use = <Part>(part: (value: Value) => Part): Part =>
    useSyncExternalStore(this.watch, () => part(this.value));
}
