import {
  canonicalizeDomain,
  getAttestation,
  type Attestation,
} from "@giwa-io/core";
import {
  decodeAbiParameters,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  zeroHash,
  type Hex,
} from "viem";
import { SCHEMAS } from "./giwa";
import { client, validField, type Method, type Values } from "./yeonjang";
import { bookEntries, displayCoin } from "./yeonjang-examples";

const [addressSchema, rootSchema, balanceSchema, codeSchema] = SCHEMAS;
type Context = { method: Method; values: Values };

// Keep the selected record even if it has expired or been revoked. Run checks
// the current contract state, whereas getAttestation returns the original UID.
export function recordInputs(
  a: Attestation,
  attesterId: Hex,
  root?: Attestation,
): Context | null {
  const values = {
    uid: a.uid,
    schemaUid: a.schema,
    attester: a.attester,
    attesterId,
  };
  if (a.schema === addressSchema.uid) {
    return {
      method: "isVerifiedAddress",
      values: { ...values, address: a.recipient },
    };
  }
  if (a.schema === codeSchema.uid) {
    const [codeHash, domain] = decodeAbiParameters(
      parseAbiParameters(codeSchema.definition),
      a.data,
    );
    const key = keccak256(
      encodeAbiParameters(parseAbiParameters("bytes32,string"), [
        codeHash,
        canonicalizeDomain(domain),
      ]),
    );
    return {
      method: "isVerifiedCode",
      values: { ...values, codeHash, domain, key },
    };
  }
  if (a.schema === balanceSchema.uid) {
    if (
      !root ||
      a.refUID === zeroHash ||
      root.uid !== a.refUID ||
      root.schema !== rootSchema.uid ||
      root.attester.toLowerCase() !== a.attester.toLowerCase()
    )
      return null;
    const [coin, snapshot] = decodeAbiParameters(
      parseAbiParameters(rootSchema.definition),
      root.data,
    );
    const key = keccak256(
      encodeAbiParameters(parseAbiParameters("uint256,uint64"), [
        coin,
        snapshot,
      ]),
    );
    return {
      method: "getVerifiedBalance",
      values: {
        ...values,
        address: a.recipient,
        coinType: displayCoin(coin),
        snapshotAt: String(snapshot),
        key,
      },
    };
  }
  return null;
}

// Only the UID and a candidate issuer ID travel in the URL. Resolve the rest
// from EAS and verify the registration before constructing a specialized query.
export async function resolveRecord(
  uid: string,
  id: string | null,
): Promise<Context | null> {
  if (!validField("uid", uid) || !id || !validField("attesterId", id))
    return null;
  const attesterId = id.trim().toLowerCase() as Hex;
  const a = await getAttestation(client, { uid: uid.trim() as Hex });
  if (a.uid === zeroHash || a.uid !== uid.trim().toLowerCase()) return null;
  const schema = SCHEMAS.find((s) => s.uid === a.schema);
  if (!schema || schema.key === "root") return null;
  const [book, root] = await Promise.all([
    bookEntries(schema, attesterId),
    schema.key === "balance" && a.refUID !== zeroHash
      ? getAttestation(client, { uid: a.refUID })
      : undefined,
  ]);
  if (book?.attester.toLowerCase() !== a.attester.toLowerCase()) return null;
  return recordInputs(a, attesterId, root);
}
