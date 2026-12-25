import { type Address, namehash, parseAbi, stringToBytes } from "viem";
import type { Contract } from "./index.ts";

/** The ENS name that .gaia names are found under in other apps. */
export const ENS_PARENT = "gaiaprotocol.eth";

/** What a .gaia name is called on ENS: athena becomes athena.gaiaprotocol.eth. */
export const ensNameOf = (name: string): string => `${name}.${ENS_PARENT}`;

/**
 * Whether apps can find a name on ENS. The contract takes any, but apps with ethers v5, of which
 * there are many, know names of up to 63 bytes: 21 Korean letters, or 15 emoji.
 */
export const fitsOnEns = (name: string): boolean => stringToBytes(name).length <= 63;

/** How the contract knows a name. */
export const ensNodeOf = (name: string) => namehash(ensNameOf(name));

/** ENS's own list of who owns a name and what answers for it. */
export const ensRegistry: Address = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";

/** What our apps use of GaiaNames.sol. The tests in contracts/ compare the two. */
export const gaiaNamesAbi = parseAbi([
  "function claim(string label, address target, uint256 deadline, bytes voucher)",
  "function point(string label, address target)",
  "function release(string label)",
  "function recordOf(bytes32 node) view returns (address holder, address target, bool live)",
  "function labelOf(address holder) view returns (string)",
  "error VoucherExpired()",
  "error WrongVoucher()",
  "error NoGod()",
  "error NameHeld(address holder)",
  "error NotYourName()",
  "error NoTarget()",
]);

export interface Claim {
  /** The name without its ending. */
  label: string;
  /** The wallet that will send the transaction. */
  holder: Address;
  /** Until when it can, in seconds since 1970. */
  deadline: bigint;
}

/** What Gaia's API signs (EIP-712) to let one wallet put one name on ENS. */
export function claimVoucher(names: Pick<Contract, "chain" | "address">, claim: Claim) {
  return {
    domain: {
      name: "Gaia Names",
      version: "1",
      chainId: names.chain.id,
      verifyingContract: names.address,
    },
    types: {
      Claim: [
        { name: "label", type: "string" },
        { name: "holder", type: "address" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Claim",
    message: claim,
  } as const;
}
