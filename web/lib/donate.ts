import { Keypair } from "@stellar/stellar-sdk";
import { arg, send, XLM } from "./chain";

let account: Keypair | undefined; // throwaway, kept only until the page is closed

/** Donates test XLM from a new test account made in the visitor's browser. */
export async function donate(xlm: number, onStage: (stage: number) => void) {
  if (!account) {
    onStage(0);
    const fresh = Keypair.random();
    const res = await fetch(`https://friendbot.stellar.org?addr=${fresh.publicKey()}`).catch(() => null);
    if (!res?.ok) throw new Error("friendbot");
    account = fresh;
  }
  onStage(1);
  return send(account, "donate", arg.address(account.publicKey()), arg.i128(BigInt(xlm) * BigInt(XLM)));
}
