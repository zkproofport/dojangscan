import { SquareTerminal } from "lucide-react";
import type { Attestation } from "@/lib/giwa";

export function TryYeonjang({
  record,
  raw,
}: {
  record?: Pick<Attestation, "uid" | "issuerId">;
  raw?: boolean;
}) {
  const params = new URLSearchParams({ view: "playground" });
  if (record) {
    params.set("uid", record.uid);
    if (record.issuerId) params.set("attesterId", record.issuerId);
    if (raw) params.set("method", "getAttestation");
  } else {
    params.set("method", "listDojangAttesters");
  }
  return (
    <a className="text-button try-yeonjang" href={"?" + params}>
      <SquareTerminal size={15} /> Try with Yeonjang
    </a>
  );
}
