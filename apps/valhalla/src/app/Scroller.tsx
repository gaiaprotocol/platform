import { Component, createRef, type ReactNode } from "react";

/** Someone who is this close to the newest message wants to stay with the newest ones. */
const CLOSE = 60;

interface Props {
  children: ReactNode;
  /** Something moved: a finger, the wheel, or what is in here. */
  onMove: () => void;
}

interface Place {
  row: Element;
  top: number;
}

/**
 * What holds a conversation. It is upside down: its zero is at the newest message, so older ones
 * can come in above without moving anything. When something comes in or grows below, it moves along
 * for whoever reads further up. Browsers can do that by themselves, but Safari does not.
 */
export class Scroller extends Component<Props> {
  private readonly box = createRef<HTMLDivElement>();
  private moving = false;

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

  toBottom(behavior: ScrollBehavior = "auto") {
    this.box.current?.scrollTo({ top: 0, behavior });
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
  override getSnapshotBeforeUpdate(): Place | null {
    if (this.isAtBottom) return null;
    const row = this.lowest();
    return row ? { row, top: row.getBoundingClientRect().top } : null;
  }

  override componentDidUpdate(_props: Props, _state: unknown, place: Place | null) {
    const box = this.box.current;
    if (place?.row.isConnected && box) {
      const moved = place.row.getBoundingClientRect().top - place.top;
      if (moved) box.scrollTop += moved;
    }
    this.props.onMove();
  }

  override componentDidMount() {
    this.props.onMove();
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
        className="scroll relative flex flex-1 flex-col-reverse [overflow-anchor:none]"
      >
        <div className="mx-auto w-full max-w-[52rem] px-3 pt-4 pb-2.5">{this.props.children}</div>
      </div>
    );
  }
}
