import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import bs58 from "bs58";

// Dummy program ID to serve as the "escrow program" for PDA derivation
const ESCROW_PROGRAM_ID = new PublicKey(
  "Escrow11111111111111111111111111111111111111"
);

import * as ExpoCrypto from "expo-crypto";

/**
 * Generate an ephemeral keypair to act as an escrow account for an order.
 * Returns the public address and the base58 secret key to store in the order.
 */
export function generateEscrowKeypair(): { publicKey: string; secretKey: string } {
  // Bypass web3.js's internal Keypair.generate() which strictly checks for a global crypto binding.
  // We use the available ExpoCrypto directly to generate 32 random bytes for the seed.
  const seed = ExpoCrypto.getRandomValues(new Uint8Array(32));
  const keypair = Keypair.fromSeed(seed as Uint8Array);
  
  return {
    publicKey: keypair.publicKey.toBase58(),
    secretKey: bs58.encode(keypair.secretKey),
  };
}

/**
 * Sends SOL from an escrow keypair to a destination address.
 */
export async function sendFromEscrow(
  connection: Connection,
  escrowSecretKey: string,
  toAddress: string
): Promise<string> {
  const escrowKeypair = Keypair.fromSecretKey(bs58.decode(escrowSecretKey));
  
  const balance = await connection.getBalance(escrowKeypair.publicKey);
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  
  // Create transfer transaction
  const tx = new Transaction({
    recentBlockhash: blockhash,
    feePayer: escrowKeypair.publicKey,
  });

  // Calculate fee (roughly 5000 lamports for a standard tx)
  const fee = 5000;
  const transferAmount = balance - fee; // Transfer everything minus fee
  
  if (transferAmount <= 0) {
    throw new Error("Escrow balance too low to cover network fee.");
  }

  tx.add(
    SystemProgram.transfer({
      fromPubkey: escrowKeypair.publicKey,
      toPubkey: new PublicKey(toAddress),
      lamports: transferAmount,
    })
  );

  tx.sign(escrowKeypair);
  
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction(sig, "confirmed");
  
  return sig;
}

/**
 * Builds a UPI deep link to open PhonePe, GPay, Paytm, etc.
 * format: upi://pay?pa=<upi_id>&pn=<name>&am=<amount>&cu=INR
 */
export function buildUpiDeepLink(upiId: string, amount: number, name: string = "P2P Seller"): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
    am: amount.toFixed(2),
    cu: "INR",
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Fetches the current SOL price in INR from CoinGecko API.
 */
export async function fetchSolInrPrice(): Promise<number | null> {
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=inr"
    );
    const data = await res.json();
    return data?.solana?.inr || null;
  } catch (error) {
    console.error("Failed to fetch SOL/INR price:", error);
    return null;
  }
}
