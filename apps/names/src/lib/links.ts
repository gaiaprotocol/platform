export const links = {
  gaia: "https://gaiaprotocol.com",
  gods: "https://gods.gaia.cc",
  github: "https://github.com/gaiaprotocol/platform",
  opensea: "https://opensea.io/collection/gaia-protocol-gods",
  privacy: "https://gaiaprotocol.com/privacy",
} as const;

export const godPage = (id: number) => `${links.gods}/god/${id}`;
/** The gallery of The Gods, showing one holder's. */
export const godsOf = (address: string) => `${links.gods}/?q=${address}#gallery`;
export const etherscan = (address: string) => `https://etherscan.io/address/${address}`;
export const transactionPage = (hash: string) => `https://etherscan.io/tx/${hash}`;
