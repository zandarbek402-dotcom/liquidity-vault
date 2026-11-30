/**
 * Devnet скрипттеріне ортақ: байланыс, әмиян, бағдарлама, PDA-лар,
 * Raydium SDK және күй файлы (scripts/.devnet-state.json).
 */
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, clusterApiUrl } from "@solana/web3.js";
import { Raydium, TxVersion } from "@raydium-io/raydium-sdk-v2";
import fs from "fs";
import os from "os";
import path from "path";
import { LiquidityVault } from "../target/types/liquidity_vault";
import idl from "../target/idl/liquidity_vault.json";

export const RPC_URL = process.env.RPC_URL ?? clusterApiUrl("devnet");
export const connection = new Connection(RPC_URL, "confirmed");
export const txVersion = TxVersion.V0;

// ── Raydium / Solana бағдарламалары ─────────────────────────────────────────
export const CLMM_PROGRAM_ID = new PublicKey("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

// ── Әмиян және бағдарлама ───────────────────────────────────────────────────
export function loadWallet(): Keypair {
  const p = process.env.ANCHOR_WALLET ?? path.join(os.homedir(), ".config", "solana", "id.json");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

export const wallet = loadWallet();
export const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(wallet), {
  commitment: "confirmed",
});
anchor.setProvider(provider);
export const program = new Program(idl as LiquidityVault, provider);

let raydium: Raydium | undefined;
export async function getRaydium(): Promise<Raydium> {
  if (!raydium) {
    raydium = await Raydium.load({
      owner: wallet,
      connection,
      cluster: "devnet",
      disableFeatureCheck: true,
      disableLoadToken: true,
      blockhashCommitment: "finalized",
    });
  }
  return raydium;
}

// ── Күй файлы: минттер, пул, позиция ────────────────────────────────────────
const STATE_FILE = path.join(__dirname, ".devnet-state.json");
export type State = {
  mintA?: string; // vault-тың негізгі токені
  mintB?: string; // пулдағы екінші токен
  poolId?: string;
};
export const loadState = (): State =>
  fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) : {};
export const saveState = (s: State) =>
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...s }, null, 2));
export function requireState<K extends keyof State>(...keys: K[]): Required<Pick<State, K>> {
  const s = loadState();
  for (const k of keys) {
    if (!s[k]) throw new Error(`"${k}" табылмады — алдымен алдыңғы аптаның скриптін іске қосыңыз`);
  }
  return s as Required<Pick<State, K>>;
}

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

// ── Vault PDA-лары ──────────────────────────────────────────────────────────
const pda = (seeds: (Buffer | Uint8Array)[], programId = program.programId) =>
  PublicKey.findProgramAddressSync(seeds, programId)[0];

export function vaultPdas(tokenMint: PublicKey, otherMint?: PublicKey) {
  const vaultConfig = pda([Buffer.from("vault_config"), tokenMint.toBuffer()]);
  const strategy = pda([Buffer.from("strategy"), vaultConfig.toBuffer()]);
  return {
    vaultConfig,
    shareMint: pda([Buffer.from("share_mint"), vaultConfig.toBuffer()]),
    vaultTokenAccount: pda([Buffer.from("vault_token"), vaultConfig.toBuffer()]),
    strategy,
    vaultAuthority: pda([Buffer.from("vault_authority"), vaultConfig.toBuffer()]),
    tokenA: pda([Buffer.from("strategy_token"), strategy.toBuffer(), tokenMint.toBuffer()]),
    tokenB: otherMint
      ? pda([Buffer.from("strategy_token"), strategy.toBuffer(), otherMint.toBuffer()])
      : undefined,
    userPosition: (owner: PublicKey) =>
      pda([Buffer.from("user_position"), vaultConfig.toBuffer(), owner.toBuffer()]),
  };
}

// ── Raydium CLMM PDA-лары ───────────────────────────────────────────────────
export const TICK_ARRAY_SIZE = 60;

export function i32be(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
}

/** Тик кіретін tick array-дің бастапқы индексі */
export function tickArrayStart(tick: number, tickSpacing: number): number {
  const span = tickSpacing * TICK_ARRAY_SIZE;
  return Math.floor(tick / span) * span;
}

export const clmmPdas = {
  tickArray: (pool: PublicKey, start: number) =>
    pda([Buffer.from("tick_array"), pool.toBuffer(), i32be(start)], CLMM_PROGRAM_ID),
  protocolPosition: (pool: PublicKey, lower: number, upper: number) =>
    pda([Buffer.from("position"), pool.toBuffer(), i32be(lower), i32be(upper)], CLMM_PROGRAM_ID),
  personalPosition: (nftMint: PublicKey) =>
    pda([Buffer.from("position"), nftMint.toBuffer()], CLMM_PROGRAM_ID),
  bitmapExtension: (pool: PublicKey) =>
    pda([Buffer.from("pool_tick_array_bitmap_extension"), pool.toBuffer()], CLMM_PROGRAM_ID),
  metadata: (mint: PublicKey) =>
    pda(
      [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
      METADATA_PROGRAM_ID
    ),
};

/** remaining_accounts элементі */
export const meta = (pubkey: PublicKey | string, isWritable = false, isSigner = false) => ({
  pubkey: new PublicKey(pubkey),
  isWritable,
  isSigner,
});
