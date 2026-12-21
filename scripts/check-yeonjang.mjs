// Run with node --import tsx scripts/check-yeonjang.mjs. No wallet or test fixtures.
import assert from "node:assert/strict";
import { toCoinType } from "@giwa-io/core";
import { Interface } from "ethers";
import { verifyCode } from "../lib/code-records.ts";
import { CONTRACTS } from "../lib/giwa.ts";
import { checkPlaygroundAttestation } from "../lib/playground.ts";
import { catalog, attestation, rpc } from "../lib/scan-data.ts";
import { execute, request } from "../lib/yeonjang.ts";
import { resolveRecord } from "../lib/yeonjang-record.ts";
import { example } from "../lib/yeonjang-examples.ts";

const signal = AbortSignal.timeout(90_000);
async function run(method, fields) {
  const values = fields ?? (await example(method, signal));
  assert(values, `No valid Sepolia example for ${method}`);
  const query = request(method, values);
  assert(query, `Invalid input for ${method}`);
  return { values, result: await execute(query) };
}

const { issuers, issuerDiscoveryComplete, block } = await catalog();
assert(issuerDiscoveryComplete);
const { result: registered } = await run("listDojangAttesters");
const active = registered.filter((row) => row.address);
assert.deepEqual(
  active.map((row) => [row.attesterId, row.address.toLowerCase()]).sort(),
  issuers.map((row) => [row.id, row.address.toLowerCase()]).sort(),
);

const { values: address, result: verified } = await run("isVerifiedAddress");
const { result: uid } = await run("getVerifiedAddressAttestationUid", address);
const existing = await checkPlaygroundAttestation(address.address);
assert.equal(existing.status, "confirmed");
assert.equal(verified, true);
assert.equal(uid, existing.uid);
const { result: record } = await run("getAttestation", { uid });
const detail = await attestation(uid);
assert(detail);
const linked = await resolveRecord(detail.uid, detail.issuerId);
assert.equal(linked?.method, "isVerifiedAddress");
assert.equal(linked.values.address, address.address);
assert.equal(linked.values.attesterId, address.attesterId);
for (const [key, value] of Object.entries(record))
  assert.equal(String(value), String(detail[key]), key);

const { values: balance, result: amount } = await run("getVerifiedBalance");
const { values: list, result: uids } = await run("listAttestations");
assert(uids.length);
const indexed = await attestation(uids[0]);
assert(indexed);
const linkedCode = await resolveRecord(indexed.uid, indexed.issuerId);
assert.equal(linkedCode?.method, "isVerifiedCode");
assert.deepEqual(request("listAttestations", linkedCode.values).params, list);
const { values: code, result: valid } = await run("isVerifiedCode");
const issuer = issuers.find((row) => row.id === code.attesterId);
assert(issuer);
const check = await verifyCode({ ...code, expectedIssuer: issuer.address });
assert.equal(valid, true);
assert.equal(valid, check.valid);

// The explorer has no generic wrapper for these two reads. Compare the
// decoded ABI values using Dojangscan's existing ethers/RPC transport.
async function read(contract, signature, args) {
  const abi = new Interface(["function " + signature]);
  const name = signature.split("(")[0];
  const result = await rpc("eth_call", [
    { to: contract, data: abi.encodeFunctionData(name, args) },
    "latest",
  ]);
  return abi.decodeFunctionResult(name, result)[0];
}
const rawCoin = /^\d+$/.test(balance.coinType)
  ? BigInt(balance.coinType)
  : toCoinType(balance.coinType);
assert.equal(
  amount,
  await read(
    CONTRACTS.DojangScroll,
    "getVerifiedBalance(address,uint256,uint64,bytes32) view returns(uint256)",
    [balance.address, rawCoin, balance.snapshotAt, balance.attesterId],
  ),
);
assert.deepEqual(
  uids,
  Array.from(
    await read(
      CONTRACTS.AttestationIndexer,
      "getAttestationUids(bytes32,address,bytes32) view returns(bytes32[])",
      [list.schemaUid, list.attester, list.key],
    ),
  ),
);
console.log({ catalogBlock: block, issuers: active.length, sdkReads: 7, matched: true });
