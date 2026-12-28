import { Component, createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";

/** Someone who is this close to the newest message wants to stay with the newest ones. */
const CLOSE = 60;

/** How long it takes to glide to the newest message, in milliseconds. */
const GLIDE = 320;

interface Props {
  children: ReactNode;
  /** Something moved: a finger, the wheel, or what is in here. */
  onMove: () => void;
}

interface State {
  shown: ReactNode;
}

interface Place {
  row: Element;
  top: number;
}

/**
 * What holds a conversation. It is upside down: its zero is at the newest message, so older ones
 * can come in above without moving anything. When something comes in or grows below, it moves along
 * for whoever reads further up. Browsers can do that by themselves, but Safari does not.
 *
 * What is in here changes only when a frame begins. Chrome scrolls on a thread of its own, and
 * counts from the top there. When the height changes between two frames while someone scrolls, the
 * next frame is off by as much, and the conversation jumps.
 */
export class Scroller extends Component<Props, State> {
  override state: State = { shown: this.props.children };
  private readonly box = createRef<HTMLDivElement>();
  private moving = false;
  private frame: number | undefined;
  /** Browsers round where they scroll to. What is left over is made up for the next time. */
  private rest = { at: 0, by: 0 };
  /** The next step on the way to the newest message. */
  private glide: number | undefined;

  /** Another screen can lie over it. */
  get isInSight() {
    return document.visibilityState === "visible" && !this.box.current?.closest("[inert]");
  }

  get isAtBottom() {
    return (this.box.current?.scrollTop ?? 0) > -CLOSE;
  }

  /** How far it is to the oldest message that is here. */
  get above() {
    const box = this.box.current;
    return box ? box.scrollHeight - box.clientHeight + box.scrollTop : 0;
  }

  get below() {
    return -(this.box.current?.scrollTop ?? 0);
  }

  toBottom() {
    this.box.current?.scrollTo({ top: 0 });
  }

  /** Browsers can glide too, but stop half way when something comes in meanwhile. */
  glideToBottom() {
    const box = this.box.current;
    if (!box || this.glide !== undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return this.toBottom();
    const from = box.scrollTop;
    const start = performance.now();
    const step = (now: number) => {
      const left = Math.max(0, 1 - Math.max(0, now - start) / GLIDE) ** 3;
      box.scrollTop = from * left;
      this.glide = left ? requestAnimationFrame(step) : undefined;
    };
    this.glide = requestAnimationFrame(step);
  }

  rowOf(seq: number): Element | null | undefined {
    return this.box.current?.querySelector(`[data-seq="${seq}"]`);
  }

  /** The newest message that is in sight. */
  lowest(): HTMLElement | undefined {
    const box = this.box.current;
    if (!box) return;
    const { bottom } = box.getBoundingClientRect();
    const rows = [...box.querySelectorAll<HTMLElement>("[data-seq]")];
    return rows.findLast((row) => row.getBoundingClientRect().top < bottom - 8);
  }

  // The one moment to look at where things are before React changes them. Hooks do not have it.
  override getSnapshotBeforeUpdate(_props: Props, { shown }: State): Place | null {
    if (shown === this.state.shown || this.isAtBottom || this.glide !== undefined) return null;
    const row = this.lowest();
    const rest = this.box.current?.scrollTop === this.rest.at ? this.rest.by : 0;
    return row ? { row, top: row.getBoundingClientRect().top - rest } : null;
  }

  override componentDidUpdate(_props: Props, { shown }: State, place: Place | null) {
    if (this.props.children !== this.state.shown)
      this.frame ??= requestAnimationFrame(() => {
        this.frame = undefined;
        flushSync(() => this.setState({ shown: this.props.children }));
      });
    if (shown === this.state.shown) return;
    const box = this.box.current;
    if (box && place?.row.isConnected) {
      const moved = () => place.row.getBoundingClientRect().top - place.top;
      if (moved()) box.scrollTop += moved();
      this.rest = { at: box.scrollTop, by: moved() };
    }
    this.props.onMove();
  }

  override componentDidMount() {
    this.props.onMove();
  }

  override componentWillUnmount() {
    for (const next of [this.frame, this.glide]) if (next) cancelAnimationFrame(next);
  }

  private readonly scrolled = () => {
    if (this.moving) return;
    this.moving = true;
    requestAnimationFrame(() => {
      this.moving = false;
      this.props.onMove();
    });
  };

  override render() {
    return (
      <div
        ref={this.box}
        onScroll={this.scrolled}
        className="scroll gutter relative flex flex-1 flex-col-reverse [overflow-anchor:none]"
      >
        <div className="mx-auto w-full max-w-[52rem] px-3 pt-4 pb-2.5">{this.state.shown}</div>
      </div>
    );
  }
}
