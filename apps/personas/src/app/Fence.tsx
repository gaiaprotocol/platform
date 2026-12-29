import { Component, type ReactNode } from "react";

/** When something in it breaks, the rest of the app goes on without it. */
export class Fence extends Component<
  { children: ReactNode; instead: ReactNode; onBreak?: () => void },
  { isBroken: boolean }
> {
  override state = { isBroken: false };

  static getDerivedStateFromError = () => ({ isBroken: true });

  override componentDidCatch() {
    this.props.onBreak?.();
  }

  override render() {
    return this.state.isBroken ? this.props.instead : this.props.children;
  }
}
