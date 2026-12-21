import test from "node:test";
import assert from "node:assert/strict";
import {
  DOJANG_ATTESTER_IDS,
  getDojangAddresses,
  type Attestation,
  type GIWAReadClient,
} from "@giwa-io/core";
import {
  encodeAbiParameters,
  parseAbiParameters,
  zeroHash,
  zeroAddress,
  type Hex,
} from "viem";
import {
  cli,
  client,
  execute,
  failureStatus,
  json,
  methods,
  request,
  resultStatus,
  typescript,
  validField,
} from "../lib/yeonjang";
import { recordInputs, resolveRecord } from "../lib/yeonjang-record";
import { balanceInputs, matchesRecord } from "../lib/yeonjang-examples";
import { CONTRACTS, NETWORK, SCHEMAS, UPBIT_ID } from "../lib/giwa";
import { PLAYGROUND_ATTESTER_ID } from "../lib/issuer-metadata";

const uid: Hex = `0x${"11".repeat(32)}`;
const address: Hex = `0x${"12".repeat(20)}`;
const fields = {
  address,
  attesterId: PLAYGROUND_ATTESTER_ID,
  schemaUid: SCHEMAS[0].uid,
  attester: address,
  uid,
  domain: "Test Domain",
  codeHash: uid,
  coinType: "BTC",
  snapshotAt: "1791355659",
};

test("Yeonjang and Dojangscan use the same Sepolia contracts and distinct issuer IDs", () => {
  assert.equal(client.chain.id, NETWORK.chainId);
  assert.equal(client.chain.rpcUrls.default.http[0], NETWORK.rpc);
  const addresses = getDojangAddresses(client.chain)!;
  assert.equal(addresses.attestationIndexer, CONTRACTS.AttestationIndexer);
  assert.equal(addresses.dojangScroll, CONTRACTS.DojangScroll);
  assert.equal(DOJANG_ATTESTER_IDS.UPBIT_KOREA, UPBIT_ID);
  assert.equal(DOJANG_ATTESTER_IDS.TESTNET_FAUCET, PLAYGROUND_ATTESTER_ID);
  assert(!("account" in client));
});

test("only four official read commands exist and each snippet calls exactly one SDK action", () => {
  const commands: Record<string, string> = {
    isVerifiedAddress: "verify",
    getVerifiedBalance: "balance",
    isVerifiedCode: "code",
    listDojangAttesters: "attesters",
  };
  assert.equal(methods.length, 7);
  for (const method of methods) {
    const q = request(method, fields)!;
    const ts = typescript(q);
    assert(ts.includes(`await ${method}(client`));
    assert.match(ts, /createPublicClient/);
    assert.doesNotMatch(
      ts,
      /privateKey|window|walletClient|dojangScrollAddress|attestationIndexerAddress|easAddress/,
    );
    if (commands[method])
      assert(cli(q)!.includes("dojang " + commands[method]));
    else assert.equal(cli(q), null);
  }
  const a = request("isVerifiedAddress", fields)!;
  assert.deepEqual(a.params, { address, attesterId: PLAYGROUND_ATTESTER_ID });
  assert.match(cli(a)!, /--attester testnet-faucet$/);
  assert.match(
    cli(request("isVerifiedAddress", { ...fields, attesterId: UPBIT_ID })!)!,
    /--attester upbit$/,
  );
  assert.match(
    typescript(request("listDojangAttesters", {})!),
    /listDojangAttesters\(client\)/,
  );
});

test("decimal, ticker, and optional key handling preserve precision and match the CLI", () => {
  const coinType = ((1n << 256n) - 1n).toString();
  const snapshotAt = ((1n << 64n) - 1n).toString();
  const q = request("getVerifiedBalance", { ...fields, coinType, snapshotAt })!;
  assert(typescript(q).includes(coinType + "n"));
  assert(typescript(q).includes(snapshotAt + "n"));
  assert(cli(q)?.includes("--snapshot " + snapshotAt));
  assert.equal(json(BigInt(coinType)), JSON.stringify(coinType));
  assert(
    typescript(request("getVerifiedBalance", fields)!).includes(
      'coinType: "BTC"',
    ),
  );
  for (const invalid of ["-1", "1.1", "1e12", "", String(1n << 64n)])
    assert.equal(
      request("getVerifiedBalance", { ...fields, snapshotAt: invalid }),
      null,
    );
  for (const invalid of [String(1n << 256n), "A B", "한글", "Z".repeat(32)])
    assert(!validField("coinType", invalid));
  assert.equal(request("getAttestation", { uid: "0x123" }), null);
  assert.equal(request("isVerifiedAddress", { ...fields, address: uid }), null);
  assert.equal(request("isVerifiedCode", { ...fields, domain: " " }), null);
  assert.equal(request("listAttestations", { ...fields, key: "0x123" }), null);
  assert.deepEqual(request("listAttestations", fields)?.params, {
    schemaUid: fields.schemaUid,
    attester: address,
  });
  assert(
    typescript(request("listAttestations", { ...fields, key: uid })!).includes(
      uid,
    ),
  );
});

test("generated code quotes domains as data in both TypeScript and POSIX shell", () => {
  const domain = `a'b "test" $(echo text)`;
  const query = request("isVerifiedCode", { ...fields, domain })!;
  assert(typescript(query).includes(JSON.stringify(domain)));
  assert(
    cli(query)?.includes("--domain 'a'\\''b \"test\" $(echo text)' --attester"),
  );
  assert(!validField("domain", "first\nsecond"));
});

test("SDK dispatch uses the read client and canonicalizes domains without modifying user code", async () => {
  const calls: unknown[] = [];
  const reader = {
    chain: client.chain,
    publicClient: {
      readContract: async ({
        functionName,
        args,
      }: {
        functionName: string;
        args: unknown[];
      }) => {
        calls.push([functionName, ...args]);
        return false;
      },
    },
  } as unknown as GIWAReadClient;
  const query = request("isVerifiedCode", fields)!;
  assert.equal(await execute(query, reader), false);
  assert.deepEqual(calls, [
    ["isVerifiedCode", uid, "testdomain", PLAYGROUND_ATTESTER_ID],
  ]);
  assert(typescript(query).includes("Test Domain"));
});

const record: Attestation = {
  uid,
  schema: SCHEMAS[1].uid,
  time: 1n,
  expirationTime: 0n,
  revocationTime: 0n,
  refUID: zeroHash,
  recipient: zeroAddress,
  attester: address,
  revocable: true,
  data: encodeAbiParameters(parseAbiParameters(SCHEMAS[1].definition), [
    1n,
    2n,
    3n,
    4n,
    uid,
  ]),
};
test("record existence depends on UID. A zero balance and a zero recipient are valid", () => {
  assert.equal(resultStatus(record), "success");
  assert.equal(resultStatus({ ...record, uid: zeroHash }), "empty");
  assert.equal(resultStatus({ ...record, expirationTime: 1n }), "expired");
  assert.equal(resultStatus({ ...record, revocationTime: 1n }), "revoked");
  assert.equal(resultStatus([]), "empty");
  assert.equal(resultStatus(0n), "success");
  assert.equal(resultStatus(false), "unverified");
});

test("missing attestations and reverted checks stay distinct from RPC and explorer failures", () => {
  const error = (errorName: string) =>
    new Error("DOJANG_QUERY_FAILED", {
      cause: Object.assign(new Error(), {
        name: "ContractFunctionRevertedError",
        data: { errorName },
      }),
    });
  assert.equal(
    failureStatus(error("ZeroUid"), "getVerifiedAddressAttestationUid"),
    "unverified",
  );
  assert.equal(failureStatus(error("ZeroUid"), "getVerifiedBalance"), "empty");
  const limit = new Error("query failed", {
    cause: Object.assign(new Error(), { status: 429 }),
  });
  assert.equal(failureStatus(limit, "listDojangAttesters"), "limited");
  assert.equal(
    failureStatus(error("MismatchRootAttester"), "getVerifiedBalance"),
    "reverted",
  );
  assert.equal(
    failureStatus(new Error("DOJANG_QUERY_FAILED"), "getVerifiedBalance"),
    "rpc",
  );
  assert.equal(
    failureStatus(new Error("Explorer unavailable"), "listDojangAttesters"),
    "explorer",
  );
});

test("balance examples require a matching, live root from the same attester", () => {
  const balance = {
    ...record,
    refUID: uid,
    recipient: address,
    schema: SCHEMAS[2].uid,
  };
  assert.deepEqual(balanceInputs(balance, record, uid), {
    address,
    coinType: 1n,
    snapshotAt: 2n,
    attesterId: uid,
  });
  for (const change of [
    { schema: SCHEMAS[3].uid },
    { uid: zeroHash },
    { attester: zeroAddress },
    { revocationTime: 2n },
    { expirationTime: 1n },
  ]) {
    const root = { ...record, ...change };
    assert(!matchesRecord(root, uid, record.schema, record.attester));
    assert.equal(balanceInputs(balance, root, uid), null);
  }
});

test("a selected address preserves both the recipient and the UID for related lookups", () => {
  const selected = {
    ...record,
    schema: SCHEMAS[0].uid,
    recipient: address,
    revocationTime: 2n,
  };
  const { method, values } = recordInputs(selected, uid)!;
  assert.equal(method, "isVerifiedAddress");
  assert.deepEqual(
    request("getVerifiedAddressAttestationUid", values)?.params,
    { address, attesterId: uid },
  );
  assert.deepEqual(request("getAttestation", values)?.params, { uid });
  assert.deepEqual(request("listAttestations", values)?.params, {
    schemaUid: selected.schema,
    attester: selected.attester,
  });
  assert.equal(recordInputs(record, uid), null);
});

test("a linked balance uses only its own snapshot and issuer, including historical records", () => {
  const selected = {
    ...record,
    refUID: uid,
    recipient: address,
    schema: SCHEMAS[2].uid,
  };
  const { method, values } = recordInputs(selected, uid, {
    ...record,
    expirationTime: 1n,
  })!;
  assert.equal(method, "getVerifiedBalance");
  assert.deepEqual(request(method, values)?.params, {
    address,
    coinType: 1n,
    snapshotAt: 2n,
    attesterId: uid,
  });
  assert.match(values.key!, /^0x[\da-f]{64}$/);
  assert.equal(recordInputs(selected, uid), null);
  for (const change of [
    { attester: zeroAddress },
    { uid: zeroHash },
    { schema: SCHEMAS[0].uid },
  ]) {
    assert.equal(recordInputs(selected, uid, { ...record, ...change }), null);
  }
});

test("a linked Verified Code reproduces the public AttestationIndexed key", () => {
  const hash =
    "0x3a234ebaee545bca32cc6421fe75d0bd2660ac927132f001f84d2bb08edf7d3d";
  const selected = {
    ...record,
    schema: SCHEMAS[3].uid,
    data: encodeAbiParameters(parseAbiParameters(SCHEMAS[3].definition), [
      hash,
      "doctorloan",
    ]),
  };
  const { method, values } = recordInputs(selected, uid)!;
  assert.equal(method, "isVerifiedCode");
  assert.deepEqual(request(method, values)?.params, {
    codeHash: hash,
    domain: "doctorloan",
    attesterId: uid,
  });
  assert.equal(
    values.key,
    "0x6c99a67a8838830886f9f4ffe6fa08b3614328b941c0139ddb4a819176cb044f",
  );
});

test("an incomplete or invalid link never substitutes a different issuer or record", async () => {
  assert.equal(await resolveRecord(uid, null), null);
  assert.equal(await resolveRecord(uid, "upbit"), null);
  assert.equal(await resolveRecord("invalid", uid), null);
});
