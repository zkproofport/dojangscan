import {
  dojangAttesterName,
  getAttestation,
  getVerifiedAddressAttestationUid,
  getVerifiedBalance,
  isVerifiedAddress,
  isVerifiedCode,
  listAttestations,
  listDojangAttesters,
  type GIWAReadClient,
} from "@giwa-io/core";
import { createPublicClient, http, isAddress, zeroHash, type Hex, type Chain } from "viem";
import { giwaSepolia } from "viem/chains";

const chain: Chain = giwaSepolia;
export const client: GIWAReadClient = {
  chain,
  publicClient: createPublicClient({
    chain,
    // Batch concurrent book reads from listDojangAttesters on the public RPC.
    transport: http(undefined, {
      batch: { batchSize: 3, wait: 10 },
      timeout: 12000,
      retryCount: 2,
      retryDelay: 1000,
    }),
  }),
};

export const inputs = {
  isVerifiedAddress: ["address", "attesterId"],
  getVerifiedAddressAttestationUid: ["address", "attesterId"],
  getVerifiedBalance: ["address", "attesterId", "coinType", "snapshotAt"],
  isVerifiedCode: ["codeHash", "domain", "attesterId"],
  getAttestation: ["uid"],
  listAttestations: ["schemaUid", "attester", "key"],
  listDojangAttesters: [],
} as const;
export type Method = keyof typeof inputs;
export type Field = (typeof inputs)[Method][number];
export type Values = Partial<Record<Field, string>>;
export const methods = Object.keys(inputs) as Method[];

function uint(value: string, bits: number) {
  return /^\d+$/.test(value) && value.length <= 78 && BigInt(value) < 1n << BigInt(bits);
}

export function validField(name: Field, raw = "") {
  const value = raw.trim();
  switch (name) {
    case "address":
    case "attester":
      return isAddress(value);
    case "coinType":
      return /^\d+$/.test(value) ? uint(value, 256) : /^[!-~]{1,31}$/.test(value);
    case "snapshotAt":
      return uint(value, 64);
    case "domain":
      return !!value && !/[\u0000-\u001f\u007f]/.test(raw);
    default:
      return (name === "key" && !value) || /^0x[\da-fA-F]{64}$/.test(value);
  }
}

// Project only documented arguments. Both the renderer and the dispatcher
// consume this normalized request. No generated source is ever evaluated.
export function request(method: Method, values: Values) {
  for (const field of inputs[method]) {
    if (!validField(field, values[field])) return null;
  }
  const hex = (field: Field) => values[field]!.trim() as Hex;
  switch (method) {
    case "isVerifiedAddress":
    case "getVerifiedAddressAttestationUid":
      return { method, params: { address: hex("address"), attesterId: hex("attesterId") } };
    case "getVerifiedBalance": {
      const coin = values.coinType!.trim();
      return {
        method,
        params: {
          address: hex("address"),
          coinType: /^\d+$/.test(coin) ? BigInt(coin) : coin,
          snapshotAt: BigInt(values.snapshotAt!),
          attesterId: hex("attesterId"),
        },
      };
    }
    case "isVerifiedCode":
      return {
        method,
        params: {
          codeHash: hex("codeHash"),
          domain: values.domain!,
          attesterId: hex("attesterId"),
        },
      };
    case "getAttestation":
      return { method, params: { uid: hex("uid") } };
    case "listAttestations":
      return {
        method,
        params: {
          schemaUid: hex("schemaUid"),
          attester: hex("attester"),
          ...(values.key?.trim() ? { key: hex("key") } : {}),
        },
      };
    case "listDojangAttesters":
      return { method, params: {} };
  }
}
export type Query = NonNullable<ReturnType<typeof request>>;

export async function execute(query: Query, reader = client) {
  switch (query.method) {
    case "isVerifiedAddress":
      return isVerifiedAddress(reader, query.params);
    case "getVerifiedAddressAttestationUid":
      return getVerifiedAddressAttestationUid(reader, query.params);
    case "getVerifiedBalance":
      return getVerifiedBalance(reader, query.params);
    case "isVerifiedCode":
      return isVerifiedCode(reader, query.params);
    case "getAttestation":
      return getAttestation(reader, query.params);
    case "listAttestations":
      return listAttestations(reader, query.params);
    case "listDojangAttesters":
      return listDojangAttesters(reader);
  }
}

export function json(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v), 2);
}

export function resultStatus(value: Awaited<ReturnType<typeof execute>>) {
  if (value === false) return "unverified";
  if (value === true) return "verified";
  if (value === zeroHash || (Array.isArray(value) && !value.length)) return "empty";
  if (typeof value === "object" && "uid" in value) {
    if (value.uid === zeroHash) return "empty";
    if (value.revocationTime) return "revoked";
    if (value.expirationTime && value.expirationTime <= BigInt(Math.floor(Date.now() / 1000)))
      return "expired";
  }
  return "success";
}

// The SDK uses DOJANG_QUERY_FAILED for transport errors and contract reverts.
// Inspect viem's decoded error name, never infer absence from a failed request.
export function failureStatus(error: unknown, method: Method) {
  let current = error;
  let rpc = method !== "listDojangAttesters";
  while (current instanceof Error) {
    if (
      ("status" in current && current.status === 429) ||
      ("code" in current && (current.code === 429 || current.code === -32005))
    )
      return "limited";
    if (current.name === "ContractFunctionRevertedError" && "data" in current) {
      switch ((current.data as { errorName?: string } | undefined)?.errorName) {
        case "NotVerifiedAddress":
          return "unverified";
        case "ZeroUid":
          return method === "getVerifiedAddressAttestationUid" ? "unverified" : "empty";
        case "BalanceRootNotFound":
        case "NotVerifiedBalance":
          return "empty";
        case "ExpiredAttestation":
          return "expired";
        case "RevokedAttestation":
          return "revoked";
        default:
          return "reverted";
      }
    }
    if (
      current.name === "HttpRequestError" ||
      current.name === "TimeoutError" ||
      current.name === "RpcRequestError"
    )
      rpc = true;
    current = current.cause;
  }
  return rpc ? "rpc" : "explorer";
}

export const install = "npm i @giwa-io/core@0.1.0 viem@2.58.10";

export function typescript(query: Query) {
  const lines = Object.entries(query.params).map(
    ([name, value]) =>
      `  ${name}: ${typeof value === "bigint" ? value + "n" : JSON.stringify(value)},`,
  );
  const args = lines.length ? `, {\n${lines.join("\n")}\n}` : "";
  return `import { ${query.method} } from "@giwa-io/core";
import { createPublicClient, http, type Chain } from "viem";
import { giwaSepolia } from "viem/chains";

const chain: Chain = giwaSepolia;
const client = {
  chain,
  publicClient: createPublicClient({ chain, transport: http() }),
};

const result = await ${query.method}(client${args});
console.log(JSON.stringify(result, (_, v) =>
  typeof v === "bigint" ? String(v) : v, 2));`;
}

// One POSIX shell word even for quoted domains, substitutions and tickers.
function word(value: string | bigint) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}
function attester(id: Hex) {
  return dojangAttesterName(id) ?? id;
}
export function cli(query: Query) {
  const prefix = "npx @giwa-io/cli@0.1.0 --json dojang ";
  switch (query.method) {
    case "isVerifiedAddress":
      return (
        prefix + `verify ${query.params.address} --attester ${attester(query.params.attesterId)}`
      );
    case "getVerifiedBalance":
      return (
        prefix +
        `balance ${query.params.address} --coin ${word(query.params.coinType)} --snapshot ${query.params.snapshotAt} --attester ${attester(query.params.attesterId)}`
      );
    case "isVerifiedCode":
      return (
        prefix +
        `code --hash ${query.params.codeHash} --domain ${word(query.params.domain)} --attester ${attester(query.params.attesterId)}`
      );
    case "listDojangAttesters":
      return prefix + "attesters";
    default:
      return null;
  }
}
