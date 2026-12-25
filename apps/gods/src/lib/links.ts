import { contracts } from "@gaiaprotocol/chains";

const contract = contracts.gods.address.toLowerCase();

export const links = {
  gaia: "https://gaiaprotocol.com",
  names: "https://names.gaia.cc",
  github: "https://github.com/gaiaprotocol/platform",
  x: "https://x.com/gaia_protocol",
  opensea: "https://opensea.io/collection/gaia-protocol-gods",
  contract: `https://etherscan.io/address/${contracts.gods.address}`,
  privacy: "https://gaiaprotocol.com/privacy",
} as const;

export const openseaItem = (id: number) => `https://opensea.io/item/ethereum/${contract}/${id}`;
export const openseaAccount = (address: string) => `https://opensea.io/${address}`;
