import {
  Account, Address, BASE_FEE, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import demo from "@/demo.json";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const CONTRACT_ID = demo.contractId;
export const XLM = 10_000_000; // 7 decimals

const server = new rpc.Server(RPC_URL);
const MAINNET_RPC = "https://mainnet.sorobanrpc.com";
// Reflector price oracles on Stellar mainnet: exchange prices and currency rates, both in USD.
const REFLECTOR = {
  crypto: "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN",
  fiat: "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC",
};
const contract = new Contract(CONTRACT_ID);
// Read-only calls are simulated, so this account never needs to exist.
const READER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export const arg = {
  address: (a: string) => new Address(a).toScVal(),
  i32: (n: number) => nativeToScVal(n, { type: "i32" }),
  u32: (n: number) => nativeToScVal(n, { type: "u32" }),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  report: (r: { lat: number; lon: number; mag_x10: number; occurred_at: number; replay: boolean }) =>
    nativeToScVal(r, {
      type: {
        lat: ["symbol", "i32"], lon: ["symbol", "i32"], mag_x10: ["symbol", "u32"],
        occurred_at: ["symbol", "u64"], replay: ["symbol", null],
      },
    } as never),
};

export function build(source: Account, method: string, args: xdr.ScVal[]) {
  return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
}

export async function read<T>(method: string, ...args: xdr.ScVal[]): Promise<T> {
  const sim = await server.simulateTransaction(build(new Account(READER, "0"), method, args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return scValToNative(sim.result!.retval) as T;
}

/** What each household got from each earthquake, straight from the contract's storage. */
export async function payments(quakes: number, addresses: string[]): Promise<{ address: string; quake: number; amount: number }[]> {
  const wanted = Array.from({ length: quakes }, (_, i) => addresses.map((address) => ({ address, quake: i + 1 }))).flat();
  const keys = wanted.map(({ address, quake }) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(CONTRACT_ID).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Paid"), arg.u32(quake), arg.address(address)]),
    durability: xdr.ContractDataDurability.persistent,
  })));
  const found = new Map<string, number>();
  for (let i = 0; i < keys.length; i += 150) {
    const { entries } = await server.getLedgerEntries(...keys.slice(i, i + 150));
    for (const e of entries) {
      if (e.val.type !== "contractData") continue;
      const { key, val } = e.val.contractData;
      const [, quake, address] = scValToNative(key) as [string, number, string];
      found.set(`${quake}:${address}`, Number(scValToNative(val) as bigint) / XLM);
    }
  }
  return wanted.flatMap((w) => {
    const amount = found.get(`${w.quake}:${w.address}`);
    return amount === undefined ? [] : [{ ...w, amount }];
  });
}

/** Latest Reflector price of a symbol in USD, read from its contract on Stellar mainnet. */
export async function price(kind: keyof typeof REFLECTOR, symbol: string): Promise<number> {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
  const tx = new TransactionBuilder(new Account(READER, "0"), { fee: BASE_FEE, networkPassphrase: Networks.PUBLIC })
    .addOperation(new Contract(REFLECTOR[kind]).call("lastprice", asset)).setTimeout(60).build();
  const sim = await new rpc.Server(MAINNET_RPC).simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const found = scValToNative(sim.result!.retval) as { price: bigint } | null;
  if (!found) throw new Error(`Reflector has no price for ${symbol}`);
  return Number(found.price) / 1e14;
}

/** Signs, sends and waits until the ledger closes. Returns the transaction hash. */
export async function send(signer: Keypair, method: string, ...args: xdr.ScVal[]) {
  const account = await server.getAccount(signer.publicKey());
  const tx = await server.prepareTransaction(build(account, method, args));
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`Transaction ${sent.status}`);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 750));
    const status = await txStatus(sent.hash);
    if (status === "SUCCESS") return sent.hash;
    if (status === "FAILED") throw new Error("Transaction failed on the ledger");
  }
  throw new Error("Transaction was not confirmed in time");
}

async function txStatus(hash: string): Promise<string> {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } }),
  });
  return (await res.json()).result?.status ?? "NOT_FOUND";
}
