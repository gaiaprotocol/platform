# Contracts

Gaia's smart contracts, built with [Foundry](https://getfoundry.sh) and [OpenZeppelin](https://docs.openzeppelin.com/contracts). The addresses of deployed contracts are in [`packages/chains`](../packages/chains/src/index.ts).

## Gaia Names

`src/GaiaNames.sol` is the ENS resolver of gaiaprotocol.eth. Wallets and apps that know ENS ask it for the names under gaiaprotocol.eth, so `athena.gaia` can be used there as `athena.gaiaprotocol.eth`.

A `.gaia` name is registered for free in [apps/api](../apps/api/README.md#names). Putting it on ENS is up to its holder and takes a transaction:

- A wallet with a god claims the name, with a voucher that the API signed for this name and this wallet. A wallet has one name here.
- Only that wallet can change where the name points, or take it off again. It says which name it means each time, so its owner sees that before signing.
- The name answers for as long as that wallet has a god. The contract asks The Gods every time, so a sale counts at once.
- Once it has none, another wallet with a god and a voucher can claim the name. A moment is enough, as in a trade that takes the only god before it gives another.
- A name that points to a contract answers for Ethereum only. The same address on another chain may not be the holder's.

### For apps

Look a name up right before you send something, and send nothing when it has no address for that chain. The answer is always the current one.

A copy of the names that follows this contract's events, which are those of ENS's own resolver, misses two changes. Neither of them is a call to this contract:

- The holder sells their last god, and the name stops answering. Follow the transfers of The Gods as well.
- A contract comes to the address that a name points to, such as a smart wallet that was not set up yet, or goes from it. The name keeps its address on Ethereum. For other EVM chains it answers with the same address, but only while there is no contract.

The other way around, an event does not mean that the name answers. A wallet that sold its last god can still change where its name points, until another wallet claims it. The name answers with the new address once that wallet has a god again.

### Who can do what

| Who                           | Can                                                                                      | Cannot                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| The holder of a name          | point it somewhere, take it off, or claim another name in its place                      |                                                |
| The API, with its key         | let a wallet with a god claim a name that no other wallet with a god has                 | change or remove a name whose holder has a god |
| The owner of the contract     | give the API another key, or stop new claims                                             | change or remove a name whose holder has a god |
| The owner of gaiaprotocol.eth | have another contract answer for every name, or for one, and for gaiaprotocol.eth itself |                                                |

ENS gives the last one that power, and no contract of ours can take it away. Whoever gets hold of that wallet can send money meant for any of the names elsewhere, so keep its key in a hardware wallet.

Nobody outside Gaia has audited this contract.

### Putting it on Ethereum

`deploy/names.ts` makes the transactions. A maintainer reads and signs them.

1. Decide which wallet keeps gaiaprotocol.eth, and move the name there first. The contract gets the same owner, and does not follow when the name moves later.
2. Make a key for the API and store it as its secret `NAMES_SIGNER_KEY`. Only the address of the key is needed from here on.
3. Run `pnpm exec forge build`. `deployNames(client, signer)` then gives the first transaction and the address that the contract will have. That address follows from the code, the signer, and who owns gaiaprotocol.eth and what answers for it now, so change none of them in between.
4. Enter the address in `packages/chains`, run `pnpm check` and `pnpm test:fork`, and send the transaction. Any wallet can. Nothing uses the contract yet.
5. Read `gods`, `rootNode`, `rootResolver`, `signer` and `owner` back from the contract.
6. Send `answerWith(address)` from the wallet that owns gaiaprotocol.eth. From then on, names answer.
7. Deploy the API, then the site.

To undo it, send `answerWith` with the resolver from before, which the contract keeps as `rootResolver`. The names stop answering, and their records stay in the contract.

### Keeping it working

- **Do not upgrade gaiaprotocol.eth to ENSv2 without a plan.** With another resolver than this contract, every name stops answering, and `answerWith` no longer works. With this contract as the resolver the names stay, but apps that use ethers v5 find neither them nor gaiaprotocol.eth.
- **Change the records of gaiaprotocol.eth itself in the resolver from before.** They are still there, and this contract only passes them on. Its `rootResolver` is the address to write to, as the owner of gaiaprotocol.eth, for example with `setText` on Etherscan. This contract takes no records. If an app offers to switch gaiaprotocol.eth to another resolver because of that, decline: no name answers after that, until the owner sends `answerWith(address)` with the address of this contract again.
- Renew gaiaprotocol.eth, which is paid for until 3 August 2033. The names end with it.
- When gaiaprotocol.eth moves to another wallet, move the contract too: `transferOwnership` from the old wallet, then `acceptOwnership` from the new one. Until then the old wallet can still change whose vouchers count.

### When the API's key gets out

Whoever has it can put names on ENS that are not there yet, or whose holder has no god at that moment, with a wallet that has one. They cannot touch the others.

1. Send `setSigner` from the wallet that owns the contract, with the address of a new key. The zero address stops all new claims until there is one.
2. Store the new key as `NAMES_SIGNER_KEY`.
3. A name that they claimed stays theirs until that wallet has no god. The owner of gaiaprotocol.eth can turn off a single name: `setSubnodeRecord` in the ENS registry, with the resolver from before, has that one answer for the name instead of this contract. It has nothing to say about it.

## Working on it

```bash
pnpm test        # Foundry's tests, then the calls our apps make, on an empty chain
pnpm test:fork   # deploys to a copy of Ethereum and looks names up through the real ENS
pnpm format
```

`pnpm install` brings Foundry, and the first build downloads the compiler. `test:fork` reads Ethereum from a public node, or from the one in `ETHEREUM_RPC_URL`. CI leaves it out, because public nodes do not always answer. Run it before you deploy.
