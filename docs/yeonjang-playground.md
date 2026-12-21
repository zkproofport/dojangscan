# Yeonjang Playground

[Yeonjang Playground](https://dojangscan.com/?view=playground)에서 **실행**을 누르면 브라우저가 GIWA Sepolia의 공개 데이터를 조회합니다. 지갑이나 개인 키가 필요하지 않습니다.

## 탐색 중인 도장으로 실행하기

도장 상세 화면에서 **Try with Yeonjang**을 누르세요. 도장 UID로 원본을 읽고 현재 등록된 발행자와 스키마를 확인해 입력값을 채웁니다.

- **주소 인증**은 지갑 주소와 발행자 ID로 인증 여부를 확인합니다. `getVerifiedAddressAttestationUid`로 바꿔도 두 값이 유지됩니다.
- **잔액 인증**은 연결된 잔액 스냅샷에서 자산과 기준 시각을 읽습니다.
- **코드 인증**은 코드 해시와 사용처를 읽습니다. 사용처별 조회의 발급 내역에서도 열 수 있습니다.
- **기술 정보** 탭에서는 `getAttestation`으로 원본을 조회합니다. 발행자나 스키마를 확인할 수 없을 때도 선택한 UID로 원본을 볼 수 있습니다.
- **발행자 목록**에서는 별도 입력 없이 `listDojangAttesters`를 실행할 수 있습니다.

인증 여부는 실행 시점의 상태입니다. 원본을 확인하려면 `getAttestation`을, 같은 조건의 발급 내역을 찾으려면 `listAttestations`를 선택하세요. 잔액과 코드 도장은 조회 키도 자동으로 채웁니다.

ABI로 컨트랙트 함수를 직접 호출할 때는 **Contract Console**을 이용하세요. 테스트 도장을 발급받은 지갑으로 ZK 증명을 실습하려면 **Proof Studio**를 여세요.

## SDK와 CLI

[Yeonjang SDK](https://github.com/giwa-io/giwa-yeonjang/tree/main/packages/core#readme)와 [공식 CLI](https://github.com/giwa-io/giwa-yeonjang/blob/main/references/cli-commands.md) 0.1.0을 기준으로 합니다. CLI 탭에서 **실행**을 눌러도 브라우저에서는 SDK를 호출합니다. CLI 코드는 터미널에서 실행하세요.

| SDK 함수 | 조회 내용 | 공식 CLI |
| --- | --- | --- |
| `isVerifiedAddress` | 발행자가 주소를 인증했는지 확인 | `dojang verify` |
| `getVerifiedAddressAttestationUid` | 현재 유효한 주소 인증 도장의 UID | 미지원 |
| `getVerifiedBalance` | 스냅샷 시점의 인증 잔액 | `dojang balance` |
| `isVerifiedCode` | 사용처별 코드 해시의 유효성 | `dojang code` |
| `getAttestation` | UID에 해당하는 EAS 원본 | 미지원 |
| `listAttestations` | 스키마, 발행자 주소, 키에 해당하는 UID 목록 | 미지원 |
| `listDojangAttesters` | 발행자 등록 내역과 발급 가능한 도장 종류 | `dojang attesters` |

TypeScript 탭에서 코드를 복사해 `example.mts`로 저장한 뒤 실행하세요.

```sh
npm i @giwa-io/core@0.1.0 viem@2.58.10
npx tsx example.mts
```

## 예제와 결과 해석

- GIWA Playground에서 발급한 주소 인증 도장은 **Testnet Faucet**을 선택하세요. **Upbit**는 별도 발행자입니다. 예제 주소를 수정한 뒤 발행자를 바꾸면 같은 주소로 두 발행자의 인증 여부를 비교할 수 있습니다.
- 잔액 예제는 공개된 Upbit 도장 후보를 다시 조회합니다. 연결된 도장의 `coinType`과 `snapshotAt`을 읽고 SDK의 조회 결과가 기록된 잔액과 일치하는지 확인합니다. 잔액은 최소 단위이며 `bigint` 값은 정밀도를 유지하도록 JSON에서 문자열로 표시합니다.
- 코드 인증에는 공개 해시와 사용처를 입력하세요. 목록 조회 예제는 발급 거래의 `AttestationIndexed` 이벤트에서 키를 읽습니다. 키를 생략하면 SDK는 0을 사용합니다. 키가 있는 도장은 이때 목록에서 빠질 수 있습니다.
- 예제는 최근 기록과 공개 UID 일부만 확인합니다. 예제를 찾지 못해도 직접 값을 입력할 수 있습니다. **실행**을 눌러야 결과가 표시됩니다.
- `false`는 미인증, 빈 목록이나 UID가 0인 EAS 응답은 데이터 없음으로 표시합니다. RPC 또는 탐색기 오류가 발생하면 유효성을 판단할 수 없습니다.

## 개발 환경에서 확인하기

`npm test`로 입력값, 코드 생성, 결과 분류를 확인합니다. `npm run test:yeonjang`은 GIWA Sepolia에서 일곱 함수를 실행하고 Dojangscan의 기존 조회 결과와 대조합니다. 공개 RPC와 GIWA 탐색기에 연결할 수 있어야 합니다.
