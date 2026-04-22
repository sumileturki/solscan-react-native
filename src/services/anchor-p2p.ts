import { Program, BN } from "@coral-xyz/anchor";
import { Connection, PublicKey, SystemProgram } from "@solana/web3.js";
import IDL from "../anchor_p2p.json";

// The deployed Program ID on Devnet
export const P2P_PROGRAM_ID = new PublicKey("5ZMDhXcxiBHFKMh1n7CGU7eZ74VJwiLBqjCy7Fpw25bq");

// Initialize a readonly Program instance to interact with the IDL and build instructions 
export const getP2PProgram = (connection: Connection) => {
  return new Program(IDL as any, { connection });
};

// Utilities to find PDAs
export const getOrderPDA = (maker: PublicKey, orderId: number | BN): PublicKey => {
  const orderIdBuffer = Buffer.alloc(8);
  orderIdBuffer.writeBigUInt64LE(BigInt(orderId.toString()));
  
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("order"), maker.toBuffer(), orderIdBuffer],
    P2P_PROGRAM_ID
  );
  return pda;
};

export const getVaultPDA = (maker: PublicKey, orderId: number | BN): PublicKey => {
  const orderIdBuffer = Buffer.alloc(8);
  orderIdBuffer.writeBigUInt64LE(BigInt(orderId.toString()));
  
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), maker.toBuffer(), orderIdBuffer],
    P2P_PROGRAM_ID
  );
  return pda;
};

// Types corresponding to our Rust Smart Contract OrderStatus Enum
export type AnchorOrderStatus = {
  open?: {};
  locked?: {};
  paid?: {};
  completed?: {};
  cancelled?: {};
};

// Type corresponding to our Rust Smart Contract Account
export type AnchorP2POrder = {
  maker: PublicKey;
  orderId: BN;
  solAmount: BN;
  pricePerSol: BN;
  makerUpi: string;
  status: AnchorOrderStatus;
  buyer: PublicKey | null;
  buyerUtr: string | null;
};
