import { base58, bech32, bech32m, createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Network } from "./payments.ts";

const legacy = createBase58check(sha256);

// Published examples for local form validation. Never used as deposit targets.
// https://eips.ethereum.org/EIPS/eip-55
// https://solana.com/docs/rpc/http/getbalance
// https://bips.dev/350/
const evmExample = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
export const examples: Record<Network, string> = {
  ETH: evmExample,
  AVAX: evmExample,
  SOL: "83astBRguLMdt2h5U1Tpdq5tjFoJ6noeGwaY3mDLVcri",
  BTC: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
};

function bitcoin(text: string, signet = false) {
  if (/^[13mn2]/.test(text)) {
    const bytes = legacy.decode(text);
    const versions = signet ? [111, 196] : [0, 5];
    return bytes.length === 21 && versions.includes(bytes[0]!);
  }
  // SegWit v0 and Taproot v1 use different checksum families.
  const codec = /^(bc|tb)1q/i.test(text) ? bech32 : bech32m;
  const { prefix, words } = codec.decode(text);
  const size = codec.fromWords(words.slice(1)).length;
  return prefix === (signet ? "tb" : "bc") &&
    (words[0] === 0 ? size === 20 || size === 32 : words[0] === 1 && size === 32);
}

function ethereum(text: string) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(text)) return false;
  const body = text.slice(2);
  const lower = body.toLowerCase();
  if (body === lower || body === body.toUpperCase()) return true;
  // ERC-55 covers mixed case. The address alone cannot identify the EVM chain.
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  return body === lower.replace(/[a-f]/g, (char: string, i: number) =>
    parseInt(hash[i]!, 16) >= 8 ? char.toUpperCase() : char);
}

export function matchesNetwork(text: string, network: Network | "signet") {
  if (text.length > 90) return false;
  try {
    switch (network) {
      case "BTC": return bitcoin(text);
      case "signet": return bitcoin(text, true);
      case "SOL": return text.length >= 32 && text.length <= 44 && base58.decode(text).length === 32;
      case "AVAX":
      case "ETH": return ethereum(text);
    }
  } catch {
    // Decoders reject malformed alphabets, lengths, padding and checksums.
    return false;
  }
}
