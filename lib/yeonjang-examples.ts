import {
  DOJANG_ATTESTER_IDS,
  dojangAttesterBookAbi,
  getAttestation,
  getVerifiedAddressAttestationUid,
  getVerifiedBalance,
  isVerifiedCode,
  listAttestations,
  schemaBookAbi,
  toTicker,
  type Attestation,
} from "@giwa-io/core";
import {
  toEventSelector,
  decodeAbiParameters,
  parseAbiParameters,
  zeroAddress,
  zeroHash,
  type Hex,
} from "viem";
import { CONTRACTS, NETWORK, SCHEMAS } from "./giwa";
import { schemaHistoryEvents, schemaHistoryRequest } from "./history";
import { client, failureStatus, resultStatus, type Method, type Values } from "./yeonjang";

const [addressSchema, rootSchema, balanceSchema, codeSchema] = SCHEMAS;
const { UPBIT_KOREA, TESTNET_FAUCET } = DOJANG_ATTESTER_IDS;

// Public Sepolia references only. Resolve the current address from the book,
// and check each candidate on-chain before using it as input.
const codeIssuer = "0xea91a39653d7f636e1feea86b9711dd494c8c02fc63d2ad38c9618ca39888ba9";
const indexed = toEventSelector("AttestationIndexed(bytes32,address,address,bytes32,bytes32)");
const balanceUids: Hex[] = [
  "0xbf898f07f2a40a55403fb47b18b2caa29481cd31a220331d93ba943f0077f261",
  "0x0f4931025af860d0cac4fda664f07c4f2980e65677a743dff5817813f172362a",
  "0xa4faa93f7297e9483a36eb0f9253a11cf9b1bd45a21dcdc284aec76a7b07a1ba",
];

export async function bookEntries(schema: (typeof SCHEMAS)[number], attesterId: Hex) {
  const [schemaUid, attester] = await Promise.all([
    client.publicClient.readContract({
      address: CONTRACTS.SchemaBook,
      abi: schemaBookAbi,
      functionName: "getSchemaUid",
      args: [schema.id],
    }),
    client.publicClient.readContract({
      address: CONTRACTS.DojangAttesterBook,
      abi: dojangAttesterBookAbi,
      functionName: "getAttester",
      args: [attesterId],
    }),
  ]);
  // Never decode data from a replacement schema using an old ABI.
  if (schemaUid !== schema.uid || attester === zeroAddress) return null;
  return { schemaUid, attester };
}

export function matchesRecord(a: Attestation, uid: Hex, schema: Hex, attester: Hex) {
  return (
    a.uid === uid &&
    a.schema === schema &&
    a.attester.toLowerCase() === attester.toLowerCase() &&
    resultStatus(a) === "success"
  );
}

export function balanceInputs(a: Attestation, root: Attestation, attesterId: Hex) {
  if (!matchesRecord(root, a.refUID, rootSchema.uid, a.attester)) return null;
  const [coinType, snapshotAt] = decodeAbiParameters(
    parseAbiParameters(rootSchema.definition),
    root.data,
  );
  return { address: a.recipient, coinType, snapshotAt, attesterId };
}

async function recent(schema: Hex, attester: Hex, signal: AbortSignal) {
  const response = await fetch(schemaHistoryRequest(schema), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
  });
  if (!response.ok) throw new Error(`Explorer HTTP ${response.status}`);
  const { items } = await response.json();
  return schemaHistoryEvents(items, schema, Infinity)
    .filter(
      (row) =>
        row.topics[2]?.toLowerCase() === "0x" + attester.slice(2).toLowerCase().padStart(64, "0"),
    )
    .map((row) => row.data as Hex)
    .slice(0, 4);
}

// The unfiltered Faucet list can exceed public RPC limits. Use its recent
// issuance logs instead. Upbit issues less frequently and has a smaller index.
async function addressExample(method: Method, id: Hex, signal: AbortSignal) {
  const book = await bookEntries(addressSchema, id);
  if (!book) return null;
  const candidates =
    id === UPBIT_KOREA
      ? (await listAttestations(client, book)).slice(-6).reverse()
      : await recent(book.schemaUid, book.attester, signal);
  for (const uid of candidates) {
    signal.throwIfAborted();
    const a = await getAttestation(client, { uid });
    if (!matchesRecord(a, uid, book.schemaUid, book.attester) || !/^0x0{63}1$/.test(a.data))
      continue;
    const params = { address: a.recipient, attesterId: id };
    try {
      if ((await getVerifiedAddressAttestationUid(client, params)) === uid)
        return method === "getAttestation" ? { uid } : params;
    } catch (e) {
      if (
        !["unverified", "expired", "revoked"].includes(
          failureStatus(e, "getVerifiedAddressAttestationUid"),
        )
      )
        throw e;
    }
  }
  return null;
}

// Numeric tickers would be interpreted as a raw uint256 by the CLI.
export function displayCoin(coin: bigint) {
  try {
    const ticker = toTicker(coin);
    if (!/^\d+$/.test(ticker)) return ticker;
  } catch {
    // A raw on-chain coin type need not encode a ticker.
  }
  return String(coin);
}

async function balanceExample(signal: AbortSignal) {
  const book = await bookEntries(balanceSchema, UPBIT_KOREA);
  if (!book) return null;
  // Sparse balance history can time out on Blockscout. Check known public
  // UIDs first, then look for later issuances if none are still usable.
  for (const source of [() => balanceUids, () => recent(book.schemaUid, book.attester, signal)]) {
    for (const uid of await source()) {
      signal.throwIfAborted();
      const a = await getAttestation(client, { uid });
      if (!matchesRecord(a, uid, book.schemaUid, book.attester) || a.refUID === zeroHash) continue;
      const root = await getAttestation(client, { uid: a.refUID });
      const params = balanceInputs(a, root, UPBIT_KOREA);
      if (!params) continue;
      try {
        const [amount] = decodeAbiParameters(parseAbiParameters(balanceSchema.definition), a.data);
        if ((await getVerifiedBalance(client, params)) === amount)
          return {
            ...params,
            coinType: displayCoin(params.coinType),
            snapshotAt: String(params.snapshotAt),
          };
      } catch (e) {
        if (!["empty", "expired", "revoked"].includes(failureStatus(e, "getVerifiedBalance")))
          throw e;
      }
    }
  }
  return null;
}

async function codeExample(method: Method, signal: AbortSignal) {
  const book = await bookEntries(codeSchema, codeIssuer);
  if (!book) return null;
  const response = await fetch(
    `${NETWORK.explorer}/api/v2/addresses/${book.attester}/internal-transactions`,
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
    },
  );
  if (!response.ok) throw new Error(`Explorer HTTP ${response.status}`);
  const { items } = (await response.json()) as { items: { transaction_hash: Hex }[] };
  for (const hash of [...new Set(items.map((row) => row.transaction_hash))].slice(0, 4)) {
    signal.throwIfAborted();
    if (!/^0x[\da-f]{64}$/i.test(hash)) continue;
    const receipt = await client.publicClient.getTransactionReceipt({ hash });
    // An indexed code uses a non-zero key. Read it from AttestationIndexed
    // instead of treating the SDK's default zero key as a wildcard.
    for (const log of receipt.logs) {
      if (
        log.address.toLowerCase() !== CONTRACTS.AttestationIndexer.toLowerCase() ||
        log.topics[0] !== indexed ||
        log.topics[1] !== book.schemaUid ||
        log.data.length !== 130
      )
        continue;
      const [key, uid] = decodeAbiParameters(parseAbiParameters("bytes32,bytes32"), log.data);
      const a = await getAttestation(client, { uid });
      if (!matchesRecord(a, uid, book.schemaUid, book.attester)) continue;
      const [codeHash, domain] = decodeAbiParameters(
        parseAbiParameters(codeSchema.definition),
        a.data,
      );
      const params = { codeHash, domain, attesterId: codeIssuer } as const;
      if (!(await isVerifiedCode(client, params))) continue;
      if (method === "isVerifiedCode") return params;
      if ((await listAttestations(client, { ...book, key })).includes(uid)) return { ...book, key };
    }
  }
  return null;
}

export async function example(
  method: Method,
  signal: AbortSignal,
  issuer?: string,
): Promise<Values | null> {
  signal.throwIfAborted();
  switch (method) {
    case "listDojangAttesters":
      return {};
    case "listAttestations":
    case "isVerifiedCode":
      return codeExample(method, signal);
    case "getVerifiedBalance":
      return balanceExample(signal);
    default:
      return addressExample(method, issuer === UPBIT_KOREA ? UPBIT_KOREA : TESTNET_FAUCET, signal);
  }
}
