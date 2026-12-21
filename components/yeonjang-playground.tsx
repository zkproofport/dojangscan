import { useEffect, useRef, useState } from "react";
import { DOJANG_ATTESTER_IDS, dojangAttesterName } from "@giwa-io/core";
import {
  ArrowUpRight,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  LoaderCircle,
  Play,
  RefreshCw,
  Settings2,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { usePreferences } from "@/lib/preferences";
import {
  cli,
  execute,
  failureStatus,
  inputs,
  install,
  json,
  methods,
  request,
  resultStatus,
  typescript,
  validField,
  type Field,
  type Method,
  type Values,
} from "@/lib/yeonjang";
import { example } from "@/lib/yeonjang-examples";
import { resolveRecord } from "@/lib/yeonjang-record";
import "./yeonjang-playground.css";

const github = "https://github.com/giwa-io/giwa-yeonjang";
const { UPBIT_KOREA, TESTNET_FAUCET } = DOJANG_ATTESTER_IDS;
const descriptions = {
  isVerifiedAddress: [
    "서비스 이용 권한을 부여하기 전에 지갑 주소의 인증 여부를 확인합니다.",
    "Check whether the selected attester verified a wallet before granting access.",
  ],
  getVerifiedAddressAttestationUid: [
    "지갑 주소로 유효한 인증 도장의 UID를 찾아 상세 화면에 연결할 수 있습니다.",
    "Find the current address attestation UID to link to its details from your app.",
  ],
  getVerifiedBalance: [
    "보상 기준일의 인증 잔액을 조회합니다. 잔액은 자산의 최소 단위로 표시됩니다.",
    "Read a verified snapshot balance in raw units to check reward eligibility.",
  ],
  getAttestation: [
    "도장 상세 화면에 표시할 발급 시각, 수신 주소, 취소 여부 등을 UID로 조회합니다.",
    "Fetch the EAS record by UID to show issue time, recipient and revocation in your app.",
  ],
  listAttestations: [
    "발급 내역에 표시할 도장 UID를 스키마와 발행자별로 조회합니다. 조회 키를 비우면 0을 사용합니다.",
    "Build an issuance history from UIDs by schema and attester. A blank key defaults to zero.",
  ],
  listDojangAttesters: [
    "서비스에서 지원할 발행자를 정할 때 등록 내역과 발급 가능한 도장 종류를 확인합니다.",
    "Check registrations and supported schemas when choosing attesters for your app.",
  ],
  isVerifiedCode: [
    "초대 코드를 받을 때 해당 사용처에서 코드 해시가 유효한지 확인합니다.",
    "Check a code hash against its domain before accepting an invitation.",
  ],
};
const labels = {
  address: ["지갑 주소", "Wallet address"],
  attesterId: ["발행자 ID", "Attester ID"],
  attester: ["발행자 주소", "Attester address"],
  uid: ["도장 UID", "Attestation UID"],
  schemaUid: ["스키마 UID", "Schema UID"],
  key: ["조회 키 (선택)", "Key (optional)"],
  codeHash: ["코드 해시", "Code hash"],
  domain: ["사용처", "Domain"],
  coinType: ["자산 (Coin Type)", "Coin type"],
  snapshotAt: ["스냅샷 시각 (Unix 초)", "Snapshot (Unix seconds)"],
};
const statuses = {
  success: ["조회 완료", "Success"],
  verified: ["인증됨", "Verified"],
  unverified: ["미인증", "Not verified"],
  revoked: ["취소됨", "Revoked"],
  expired: ["만료됨", "Expired"],
  empty: ["데이터 없음", "No data"],
  rpc: ["RPC 오류", "RPC error"],
  limited: ["RPC 요청 한도 초과", "RPC rate limit reached"],
  explorer: ["탐색기 조회 오류", "Explorer error"],
  reverted: ["컨트랙트 오류", "Contract error"],
};
type Result = {
  status: keyof typeof statuses;
  output: string;
  elapsed: number;
  error?: boolean;
};
type Notice =
  | "resolving"
  | "raw"
  | "unavailable"
  | "loading"
  | "example"
  | "record"
  | "missing"
  | "failed";
const messages = {
  loading: ["유효한 도장을 찾고 있습니다…", "Looking for a valid attestation…"],
  example: [
    "GIWA Sepolia에서 확인한 도장입니다.",
    "Example checked on GIWA Sepolia.",
  ],
  resolving: [
    "선택한 도장을 조회하고 있습니다…",
    "Reading the selected attestation…",
  ],
  record: ["선택한 도장", "Selected attestation"],
  raw: [
    "선택한 도장의 원본을 조회합니다.",
    "Read the selected attestation by UID.",
  ],
  unavailable: [
    "도장의 입력값을 불러오지 못했습니다. UID로 원본을 조회할 수 있습니다.",
    "Couldn’t load the inputs. You can still query the original UID.",
  ],
  missing: [
    "조회한 기록에서 유효한 예제를 찾지 못했습니다. 값을 직접 입력해 주세요.",
    "No valid example found in the records checked. Enter values manually.",
  ],
  failed: [
    "RPC 또는 탐색기에서 예제를 불러오지 못했습니다. 다시 시도하거나 값을 직접 입력해 주세요.",
    "Couldn’t load an example from the RPC or explorer. Retry or enter values manually.",
  ],
};

function fieldHint(field: Field, ko: boolean) {
  switch (field) {
    case "address":
    case "attester":
      return ko
        ? "0x로 시작하는 지갑 또는 컨트랙트 주소"
        : "0x-prefixed Ethereum address";
    case "domain":
      return ko ? "도장에 기록된 사용처" : "Domain recorded on the attestation";
    case "snapshotAt":
      return ko
        ? "초 단위의 Unix 타임스탬프 (uint64)"
        : "Unix timestamp in seconds (uint64)";
    case "coinType":
      return ko
        ? "자산 기호(예: ETH) 또는 uint256 정수"
        : "Ticker (e.g. ETH) or uint256 integer";
    default:
      return ko ? "0x 뒤에 16진수 64자리" : "0x followed by 64 hex digits";
  }
}

function CopyAction({
  value,
  label,
  ko,
}: {
  value: string;
  label: string;
  ko: boolean;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      className="yp-tool"
      type="button"
      disabled={!value}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          toast.error(
            ko
              ? "복사할 수 없습니다. 코드를 직접 선택해 주세요."
              : "Couldn’t copy. Select the code manually.",
          );
        }
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? (ko ? "복사 완료" : "Copied") : label}
    </button>
  );
}

// Highlight tokens as text nodes. Values supplied by the form never become HTML.
function Code({ text }: { text: string }) {
  return (
    <pre className="yp-source" tabIndex={0}>
      <code>
        {text
          .split(
            /("(?:\\.|[^"\\])*"|\b(?:import|from|type|const|await|typeof|npx)\b|\b\d+n\b)/g,
          )
          .map((token, i) =>
            i % 2 ? (
              <span
                key={i}
                className={token.startsWith('"') ? "yp-string" : "yp-keyword"}
              >
                {token}
              </span>
            ) : (
              token
            ),
          )}
      </code>
    </pre>
  );
}

export default function YeonjangPlayground() {
  const [language] = usePreferences();
  const ko = language === "ko";
  const t = (pair: string[]) => pair[ko ? 0 : 1];
  const [route] = useState(() => new URLSearchParams(location.search));
  const uid = route.get("uid");
  const directory = !uid && route.get("method") === "listDojangAttesters";
  const [context, setContext] = useState<Values | null>(null);
  const [method, setMethod] = useState<Method>(
    uid
      ? "getAttestation"
      : directory
        ? "listDojangAttesters"
        : "isVerifiedAddress",
  );
  const [values, setValues] = useState<Values>({});
  const [notice, setNotice] = useState<Notice | null>(
    uid ? "resolving" : directory ? null : "loading",
  );
  const loading = notice === "loading" || notice === "resolving";
  const [tab, setTab] = useState<"sdk" | "cli">("sdk");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const pending = useRef<AbortController | null>(null);
  const query = request(method, values);
  const source = query
    ? tab === "sdk"
      ? typescript(query)
      : cli(query)
    : null;
  const addressCheck =
    method === "isVerifiedAddress" ||
    method === "getVerifiedAddressAttestationUid";

  function reset() {
    pending.current?.abort();
    setResult(null);
    setRunning(false);
    setNotice(null);
  }

  async function load(next: Method, issuer?: string) {
    reset();
    setMethod(next);
    if (next !== method) setTab("sdk");
    setValues(
      issuer &&
        (next === "isVerifiedAddress" ||
          next === "getVerifiedAddressAttestationUid")
        ? { attesterId: issuer }
        : {},
    );
    if (next === "listDojangAttesters") {
      setTab("sdk");
      return;
    }
    const task = (pending.current = new AbortController());
    setNotice("loading");
    try {
      const fields = await example(next, task.signal, issuer);
      if (task.signal.aborted) return;
      if (fields) setValues(fields);
      setNotice(fields ? "example" : "missing");
    } catch {
      if (!task.signal.aborted) setNotice("failed");
    }
  }

  useEffect(() => {
    if (uid) {
      const task = (pending.current = new AbortController());
      resolveRecord(uid, route.get("attesterId")).then(
        (record) => {
          if (task.signal.aborted) return;
          const fields = record?.values ?? { uid };
          setContext(fields);
          setValues(fields);
          if (record && route.get("method") !== "getAttestation")
            setMethod(record.method);
          setNotice(record ? "record" : "raw");
        },
        () => {
          if (task.signal.aborted) return;
          setValues({ uid });
          setNotice("unavailable");
        },
      );
    } else if (!directory) void load("isVerifiedAddress");
    return () => pending.current?.abort();
  }, []);

  function selectMethod(next: Method) {
    const sameAddress =
      addressCheck &&
      (next === "isVerifiedAddress" ||
        next === "getVerifiedAddressAttestationUid");
    if (sameAddress && values.address) {
      reset();
      setTab("sdk");
      setMethod(next);
      if (notice === "example" || notice === "record") setNotice(notice);
    } else if (
      context &&
      next !== "listDojangAttesters" &&
      request(next, context)
    ) {
      reset();
      setTab("sdk");
      setMethod(next);
      setValues(context);
      setNotice("record");
    } else {
      void load(next);
    }
  }

  function edit(field: Field, value: string) {
    reset();
    setValues({ ...values, [field]: value });
  }

  function chooseIssuer(id: string) {
    if (notice === "example" || notice === "loading" || !values.address)
      void load(method, id);
    else edit("attesterId", id);
  }

  async function run() {
    if (!query || running || loading) return;
    pending.current?.abort();
    const task = (pending.current = new AbortController());
    setRunning(true);
    setResult(null);
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    try {
      const response = await execute(query);
      if (!task.signal.aborted)
        setResult({
          status: resultStatus(response),
          elapsed: elapsed(),
          output: json(response),
        });
    } catch (error) {
      if (!task.signal.aborted)
        setResult({
          status: failureStatus(error, query.method),
          elapsed: elapsed(),
          error: true,
          output: json(
            error instanceof Error && "code" in error
              ? { code: error.code, message: error.message }
              : { message: String(error) },
          ),
        });
    } finally {
      if (!task.signal.aborted) setRunning(false);
    }
  }

  return (
    <div className="yp">
      <div className="yp-links">
        <span>
          Powered by <strong>GIWA Yeonjang</strong>
        </span>
        <a href={github} target="_blank" rel="noopener noreferrer">
          GitHub <ArrowUpRight size={14} />
        </a>
        <a
          href={github + "/tree/main/packages/core#readme"}
          target="_blank"
          rel="noopener noreferrer"
        >
          <BookOpen size={14} />
          {ko ? "SDK 문서" : "SDK docs"}
        </a>
        <a
          href={github + "/blob/main/references/cli-commands.md"}
          target="_blank"
          rel="noopener noreferrer"
        >
          {ko ? "CLI 문서" : "CLI docs"} <ArrowUpRight size={14} />
        </a>
      </div>
      <div className="yp-grid">
        <form
          className="yp-panel yp-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <div className="yp-bar">
            <h2>
              <Settings2 size={16} />
              {ko ? "요청" : "Request"}
            </h2>
            {method !== "listDojangAttesters" && (
              <button
                className="yp-tool"
                type="button"
                disabled={loading}
                onClick={() => {
                  setContext(null);
                  void load(
                    method,
                    addressCheck ? values.attesterId : undefined,
                  );
                }}
              >
                <RefreshCw size={14} />
                {ko ? "예제 불러오기" : "Load Example"}
              </button>
            )}
          </div>
          <div className="yp-body">
            <div className="yp-picker">
              <select
                aria-label={ko ? "SDK 함수" : "SDK function"}
                value={method}
                disabled={notice === "resolving"}
                onChange={(e) => selectMethod(e.target.value as Method)}
              >
                {methods.map((name) => (
                  <option key={name} value={name}>
                    {name}()
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </div>
            <p>{t(descriptions[method])}</p>
            {inputs[method].map((field) => {
              const value = values[field] ?? "";
              const bad = !!value && !validField(field, value);
              const hint = fieldHint(field, ko);
              const issuer =
                field === "attesterId" ? dojangAttesterName(value) : null;
              return (
                <div className="yp-field" key={field}>
                  <div className="yp-label">
                    <label htmlFor={"yp-" + field}>{t(labels[field])}</label>
                    {field === "attesterId" && addressCheck && (
                      <div className="yp-issuers">
                        <button
                          type="button"
                          aria-pressed={issuer === "testnet-faucet"}
                          onClick={() => chooseIssuer(TESTNET_FAUCET)}
                        >
                          Testnet Faucet
                        </button>
                        <button
                          type="button"
                          aria-pressed={issuer === "upbit"}
                          onClick={() => chooseIssuer(UPBIT_KOREA)}
                        >
                          Upbit
                        </button>
                      </div>
                    )}
                    {field === "attesterId" && !addressCheck && issuer && (
                      <span>
                        {issuer === "upbit" ? "Upbit" : "Testnet Faucet"}
                      </span>
                    )}
                  </div>
                  <input
                    value={value}
                    title={value || hint}
                    id={"yp-" + field}
                    name={field}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={hint}
                    aria-invalid={bad}
                    aria-describedby={bad ? "yp-hint-" + field : undefined}
                    onChange={(e) => edit(field, e.target.value)}
                  />
                  {bad && (
                    <span className="yp-error" id={"yp-hint-" + field}>
                      {hint}
                    </span>
                  )}
                </div>
              );
            })}
            {method === "listDojangAttesters" && (
              <p className="yp-tip">
                {ko
                  ? "입력값 없이 실행합니다. 발행자 목록은 GIWA 탐색기와 RPC에서 함께 조회합니다."
                  : "No parameters required. This query uses both the GIWA explorer and RPC."}
              </p>
            )}
            <div className="yp-go">
              {notice && (
                <p
                  role="status"
                  className={
                    notice === "failed" || notice === "missing"
                      ? "yp-error"
                      : ""
                  }
                >
                  {t(messages[notice])}
                  {notice === "record" && uid && (
                    <code title={uid}>
                      {" "}
                      {uid.slice(0, 8)}…{uid.slice(-6)}
                    </code>
                  )}
                </p>
              )}
              <div>
                <span>GIWA Sepolia · {ko ? "읽기 전용" : "Read only"}</span>
                <button
                  className="yp-run"
                  disabled={!query || running || loading}
                >
                  {running ? (
                    <LoaderCircle className="yp-spin" size={16} />
                  ) : (
                    <Play fill="currentColor" size={14} />
                  )}
                  {running ? (ko ? "실행 중" : "Running") : ko ? "실행" : "Run"}
                </button>
              </div>
            </div>
          </div>
        </form>
        <section
          className="yp-panel yp-code"
          aria-label={ko ? "예제 코드" : "Example code"}
        >
          <div className="yp-bar">
            <div className="yp-tabs">
              <button
                aria-pressed={tab === "sdk"}
                onClick={() => setTab("sdk")}
              >
                TypeScript SDK
              </button>
              <button
                aria-pressed={tab === "cli"}
                onClick={() => setTab("cli")}
              >
                CLI
              </button>
            </div>
            <CopyAction
              key={source}
              value={source ?? ""}
              label={ko ? "코드 복사" : "Copy Code"}
              ko={ko}
            />
          </div>
          {source ? (
            <Code text={source} />
          ) : (
            <p className="yp-placeholder">
              {loading
                ? t(messages[notice])
                : !query
                  ? ko
                    ? "입력값을 모두 채우면 코드가 표시됩니다."
                    : "Complete the inputs to see the code."
                  : ko
                    ? "공식 CLI에서 지원하지 않는 함수입니다. TypeScript SDK 탭에서 코드를 확인하세요."
                    : "The official CLI has no equivalent command. Use the TypeScript SDK tab."}
            </p>
          )}
          {tab === "sdk" ? (
            <div className="yp-setup">
              <div>
                <Terminal size={15} />
                <code>{install}</code>
              </div>
              <p>
                {ko
                  ? "코드를 example.mts로 저장한 뒤"
                  : "Save as example.mts and run"}{" "}
                <code>npx tsx example.mts</code>
                {ko ? "를 실행하세요." : ""}
              </p>
            </div>
          ) : (
            <p className="yp-setup">
              {ko
                ? "실행 버튼은 브라우저에서 SDK를 호출합니다. CLI 명령어는 터미널에서 실행하세요."
                : "Run calls the SDK in the browser. Use your terminal for CLI commands."}
            </p>
          )}
        </section>
        <section className="yp-panel yp-output" aria-busy={running}>
          <div className="yp-bar">
            <h2>
              <Braces size={17} />
              {ko ? "실행 결과" : "Response"}
            </h2>
            <div className="yp-status" role="status">
              {running
                ? ko
                  ? "조회 중…"
                  : "Querying…"
                : result && (
                    <>
                      <strong className={"yp-" + result.status}>
                        {t(statuses[result.status])}
                      </strong>
                      <span>{result.elapsed} ms</span>
                    </>
                  )}
            </div>
          </div>
          {result ? (
            <pre tabIndex={0} className={result.error ? "yp-error" : ""}>
              <code>{result.output}</code>
            </pre>
          ) : (
            <p className="yp-placeholder">
              {running
                ? ko
                  ? "GIWA Sepolia에서 조회하고 있습니다."
                  : "Reading from GIWA Sepolia…"
                : ko
                  ? "실행하면 SDK가 반환한 값이 여기에 표시됩니다."
                  : "Run a query to see the SDK response here."}
            </p>
          )}
        </section>
      </div>
      {addressCheck && values.attesterId === TESTNET_FAUCET && (
        <div className="yp-next">
          {ko
            ? "테스트 도장을 발급받은 지갑으로 ZK 증명 만들기"
            : "Create a ZK proof with the wallet used for a test attestation."}
          <a href="?view=lab&source=public">
            Proof Studio <ExternalLink size={14} />
          </a>
        </div>
      )}
    </div>
  );
}
