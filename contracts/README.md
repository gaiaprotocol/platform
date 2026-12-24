# Contracts

Gaia's smart contracts, built with [Foundry](https://getfoundry.sh) and [OpenZeppelin](https://docs.openzeppelin.com/contracts). The addresses of deployed contracts are in [`packages/chains`](../packages/chains/src/index.ts).

## Gaia Names

`src/GaiaNames.sol` is the ENS resolver of gaiaprotocol.eth. Wallets and apps that know ENS ask it for the names under gaiaprotocol.eth, so `athena.gaia` can be used there as `athena.gaiaprotocol.eth`.

A `.gaia` name is registered for free in [apps/api](../apps/api/README.md#names). Putting it on ENS is up to its holder and takes a transaction:

- A wallet with a god claims the name, with a voucher that the API signed for this name and this wallet. A wallet has one name here.
- Only that wallet can change where the name points, or take it off again.
- The name answers for as long as that wallet has a god. The contract asks The Gods every time, so a sale counts at once.
- Once it has none, another wallet with a god and a voucher can claim the name.

### Who can do what

| Who                           | Can                                                                          | Cannot                                         |
| ----------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| The holder of a name          | point it somewhere, take it off, or claim another name in its place          |                                                |
| The API, with its key         | let a wallet with a god claim a name that no other wallet with a god has     | change or remove a name whose holder has a god |
| The owner of the contract     | give the API another key, or stop new claims                                 | change or remove any name                      |
| The owner of gaiaprotocol.eth | have another contract answer for every name, and for gaiaprotocol.eth itself |                                                |

ENS gives the last one that power, and no contract of ours can take it away. Whoever gets hold of that wallet can send money meant for any of the names elsewhere, so keep its key in a hardware wallet.

Nobody outside Gaia has audited this contract.

### Putting it on Ethereum

`deploy/names.ts` makes the transactions. A maintainer reads and signs them.

1. Make a key for the API and store it as its secret `NAMES_SIGNER_KEY`. Only the address of the key is needed from here on.
2. `deployNames(client, signer)` gives the first transaction and the address that the contract will have. That address follows from the code, the signer, and who owns gaiaprotocol.eth and what answers for it now, so change none of them in between.
3. Enter the address in `packages/chains`, run `pnpm check` and `pnpm test:fork`, and send the transaction. Any wallet can. Nothing uses the contract yet.
4. Read `gods`, `rootNode`, `rootResolver`, `signer` and `owner` back from the contract.
5. Send `answerWith(address)` from the wallet that owns gaiaprotocol.eth. From then on, names answer.
6. Deploy the API, then the site.

To undo it, send `answerWith` with the resolver from before, which the contract keeps as `rootResolver`. The names stop answering, and their records stay in the contract.

### When the API's key gets out

Whoever has it can put names on ENS that are not there yet, or whose holder has no god, with a wallet that has one. They cannot touch the others.

1. Send `setSigner` from the wallet that owns the contract, with the address of a new key. The zero address stops all new claims until there is one.
2. Store the new key as `NAMES_SIGNER_KEY`.

A name that they claimed stays theirs until that wallet has no god.

## Working on it

```bash
pnpm test        # Foundry's tests, then the calls our apps make, on an empty chain
pnpm test:fork   # deploys to a copy of Ethereum and looks names up through the real ENS
pnpm format
```

`pnpm install` brings Foundry, and the first build downloads the compiler. `test:fork` reads Ethereum from a public node, or from the one in `ETHEREUM_RPC_URL`. CI leaves it out, because public nodes do not always answer. Run it before you deploy.
