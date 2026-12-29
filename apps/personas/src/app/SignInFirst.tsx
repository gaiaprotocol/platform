import { askToComeIn } from "../lib/acts.ts";
import { Empty } from "./Lines.tsx";

export const SignInFirst = () => (
  <Empty title="Come in first">
    <p>This is for people who are here with a wallet.</p>
    <button type="button" className="pill pill-white mt-5" onClick={askToComeIn}>
      Connect wallet
    </button>
  </Empty>
);
