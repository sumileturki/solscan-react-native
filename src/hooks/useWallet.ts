// src/hooks/useWallet.ts

import { useState, useCallback, useMemo } from "react";
import {
  transact,
  Web3MobileWallet,
} from "@solana-mobile/mobile-wallet-adapter-protocol-web3js";
import {
  Connection,
  PublicKey,
  Transaction,
  SystemProgram,
  LAMPORTS_PER_SOL,
  clusterApiUrl,
  VersionedTransaction,
} from "@solana/web3.js";
import { useWalletStore } from "../stores/wallet-store";

const APP_IDENTITY = {
  name: "SolScan",
  uri: "https://solscan-app.com",
  icon: "favicon.ico",
};

const decodeAddress = (address: string): PublicKey => {
  if (address.includes("=") || address.includes("+") || address.includes("/")) {
    const bytes = Uint8Array.from(atob(address), (c) => c.charCodeAt(0));
    return new PublicKey(bytes);
  }
  return new PublicKey(address);
};

export function useWallet() {
  const [connecting, setConnecting] = useState(false);
  const [sending, setSending] = useState(false);

  const [quoteData, setQuoteData] = useState<any>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [swapping, setSwapping] = useState(false);

  const isDevnet = useWalletStore((s) => s.isDevnet);
  const connectedPublicKey = useWalletStore((s) => s.connectedPublicKey);
  const setConnectedPublicKey = useWalletStore((s) => s.setConnectedPublicKey);

  const publicKey = useMemo(() => {
    if (!connectedPublicKey) return null;
    try {
      return new PublicKey(connectedPublicKey);
    } catch {
      return null;
    }
  }, [connectedPublicKey]);

  const cluster = isDevnet ? "devnet" : "mainnet-beta";
  const connection = useMemo(() => new Connection(clusterApiUrl(cluster), "confirmed"), [cluster]);

 
  const connect = useCallback(async () => {
    setConnecting(true);

    try {
      const walletAddress = await transact(async (wallet: Web3MobileWallet) => {
        const auth = await wallet.authorize({
          cluster,
          identity: APP_IDENTITY,
        });

        const address = auth.accounts[0].address;
        const pubkey = decodeAddress(address);
        return pubkey.toBase58();
      });

      setConnectedPublicKey(walletAddress);
      return new PublicKey(walletAddress);
    } finally {
      setConnecting(false);
    }
  }, [cluster, setConnectedPublicKey]);

  const disconnect = useCallback(() => {
    setConnectedPublicKey(null);
  }, [setConnectedPublicKey]);

  // =========================
  // CLEAR QUOTE
  // =========================
  const clearQuote = () => {
    setQuoteData(null);
  };

  // =========================
  // FETCH JUPITER QUOTE
  // =========================
  const fetchSwapQuote = async (
    inputMint: string,
    outputMint: string,
    amount: number,
    decimals: number
  ) => {
    try {
      setQuoteLoading(true);

      const amountSmallest = Math.floor(amount * 10 ** decimals);

      const url = `https://quote-api.jup.ag/v6/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountSmallest}&slippageBps=50`;

      const res = await fetch(url);
      const data = await res.json();

      if (!data?.data?.length) {
        clearQuote();
        return null;
      }

      const quote = data.data[0];
      setQuoteData(quote);

      return quote;
    } catch (err) {
      clearQuote();
      return null;
    } finally {
      setQuoteLoading(false);
    }
  };

  // =========================
  // EXECUTE SWAP
  // =========================
  const executeSwap = async (
    quote: any,
    inputSymbol: string,
    outputSymbol: string,
    outputDecimals: number
  ) => {
    if (!publicKey) throw new Error("Wallet not connected");

    try {
      setSwapping(true);

      const swapRes = await fetch("https://quote-api.jup.ag/v6/swap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey: publicKey.toBase58(),
          wrapAndUnwrapSol: true,
        }),
      });

      const { swapTransaction } = await swapRes.json();

      const tx = VersionedTransaction.deserialize(
        new Uint8Array(Buffer.from(swapTransaction, "base64"))
      );

      const signedTx = await transact(async (wallet: Web3MobileWallet) => {
        await wallet.authorize({
          cluster,
          identity: APP_IDENTITY,
        });

        const signed = await wallet.signTransactions({
          transactions: [tx],
        });

        return signed[0];
      });

      const signature = await connection.sendRawTransaction(
        signedTx.serialize(),
        { skipPreflight: true }
      );

      await connection.confirmTransaction(signature, "confirmed");

      const outAmount =
        Number(quote.outAmount) / Math.pow(10, outputDecimals);

      clearQuote();

      return {
        inputSymbol,
        outputSymbol,
        outputAmount: outAmount,
      };
    } finally {
      setSwapping(false);
    }
  };

  // =========================
  // GET BALANCE
  // =========================
  const getBalance = async () => {
    if (!publicKey) return 0;
    const balance = await connection.getBalance(publicKey);
    return balance / LAMPORTS_PER_SOL;
  };

  // =========================
  // SEND SOL
  // =========================
  const sendSOL = useCallback(
    async (toAddress: string, amountSOL: number) => {
      if (!publicKey) throw new Error("Wallet not connected");

      setSending(true);

      try {
        const { blockhash } = await connection.getLatestBlockhash();

        const tx = new Transaction({
          recentBlockhash: blockhash,
          feePayer: publicKey,
        });

        tx.add(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey: new PublicKey(toAddress),
            lamports: Math.round(amountSOL * LAMPORTS_PER_SOL),
          })
        );

        const signedTx = await transact(async (wallet: Web3MobileWallet) => {
          await wallet.authorize({ cluster, identity: APP_IDENTITY });

          const signed = await wallet.signTransactions({
            transactions: [tx],
          });

          return signed[0];
        });

        const sig = await connection.sendRawTransaction(
          signedTx.serialize(),
          { skipPreflight: true }
        );

        await connection.confirmTransaction(sig, "confirmed");

        return sig;
      } finally {
        setSending(false);
      }
    },
    [publicKey, connection, cluster]
  );

  // =========================
  // SEND ARBITRARY TRANSACTION
  // =========================
  const signAndSendTransaction = useCallback(
    async (tx: Transaction) => {
      if (!publicKey) throw new Error("Wallet not connected");

      setSending(true);
      try {
        console.log("[useWallet] Fetching latest blockhash...");
        
        // Use finalized commitment for blockhash to ensure it's propagated
        const { blockhash } = await connection.getLatestBlockhash("finalized");
        
        console.log("[useWallet] Blockhash fetched (finalized):", blockhash);
        
        tx.recentBlockhash = blockhash;
        tx.feePayer = publicKey;

        console.log("[useWallet] Initiating MWA transact session...");
        const signedTx = await transact(async (wallet: Web3MobileWallet) => {
          console.log("[useWallet] Inside transact. Authorizing...");
          await wallet.authorize({ cluster, identity: APP_IDENTITY });
          
          console.log("[useWallet] Authorized. Requesting signature...");
          const signed = await wallet.signTransactions({
            transactions: [tx],
          });
          
          console.log("[useWallet] Signature received!");
          return signed[0];
        });

        console.log("[useWallet] Sending raw transaction to network...");
        const sig = await connection.sendRawTransaction(
          signedTx.serialize(),
          { 
            skipPreflight: true, // Skip simulator to avoid flaky 'Blockhash not found' errors
            preflightCommitment: "confirmed",
            maxRetries: 3
          }
        );

        console.log("[useWallet] Confirming transaction...", sig);
        await connection.confirmTransaction(sig, "confirmed");
        console.log("[useWallet] Transaction officially confirmed!");
        
        return sig;
      } catch (err: any) {
        console.error("[useWallet] ❌ signAndSendTransaction FAILED:", err);
        throw err;
      } finally {
        setSending(false);
      }
    },
    [publicKey, connection, cluster]
  );

  return {
    publicKey,
    connected: !!publicKey,

    connecting,
    sending,
    swapping,
    quoteLoading,

    quoteData,

    connect,
    disconnect,

    clearQuote,
    fetchSwapQuote,
    executeSwap,

    getBalance,
    sendSOL,
    signAndSendTransaction,

    connection,
  };
}