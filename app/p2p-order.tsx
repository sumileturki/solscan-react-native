import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useWallet } from "../src/hooks/useWallet";
import { useP2PStore, type P2POrder } from "../src/stores/p2p-store";
import { useWalletStore } from "../src/stores/wallet-store";
import { buildUpiDeepLink } from "../src/services/p2p";
import { getP2PProgram, getVaultPDA } from "../src/services/anchor-p2p";
import { PublicKey, Transaction, SystemProgram } from "@solana/web3.js";

export default function P2POrderScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const wallet = useWallet();
  const isDevnet = useWalletStore((s) => s.isDevnet);
  
  const orders = useP2PStore((s) => s.orders);
  const fetchOrders = useP2PStore((s) => s.fetchOrders);
  const localUpdateOrder = useP2PStore((s) => s.localUpdateOrder);

  const [loading, setLoading] = useState(false);
  const [utrInput, setUtrInput] = useState("");

  useFocusEffect(
    React.useCallback(() => {
      const interval = setInterval(() => {
        fetchOrders(wallet.connection);
      }, 3000);
      return () => clearInterval(interval);
    }, [wallet.connection])
  );

  // Find the current order
  const order = orders.find((o) => o.id === id);

  if (!order) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}>
          <Text style={s.errorText}>Order not found</Text>
          <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
            <Text style={s.backBtnText}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const isSeller = wallet.connected && order.maker === wallet.publicKey?.toBase58();
  const isBuyer = wallet.connected && order.buyerAddress === wallet.publicKey?.toBase58();

  const totalInr = (order.solAmount * order.pricePerSol).toFixed(2);
  const baseUrl = "https://solscan.io/tx";
  const clusterParam = isDevnet ? "?cluster=devnet" : "";

  // Action: Buyer locks the order
  const handleBuyLock = () => {
    if (!wallet.connected || !wallet.publicKey) {
      return Alert.alert("Connect Wallet", "You must connect a wallet to buy SOL");
    }
    
    Alert.alert(
      "Confirm Purchase",
      `You are committing to buy ${order.solAmount} SOL for ₹${totalInr}. You will need to pay via UPI off-chain.`,
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Confirm", 
          onPress: async () => {
              try {
                setLoading(true);
                console.log("[BuyLock] Initiating buy for order", order.id);
                console.log("[BuyLock] Buyer Public Key:", wallet.publicKey!.toBase58());

                const program = getP2PProgram(wallet.connection);
                const orderPda = new PublicKey(order.pdaAddress);
                console.log("[BuyLock] Target Order PDA:", orderPda.toBase58());
                
                const ix = await program.methods.lockOrder().accounts({
                  buyer: wallet.publicKey!,
                  orderAccount: orderPda,
                }).instruction();
                console.log("[BuyLock] Instruction successfully constructed.");
                
                const tx = new Transaction().add(ix);
                console.log("[BuyLock] Sending transaction to wallet...");
                const sig = await wallet.signAndSendTransaction(tx);
                console.log("[BuyLock] Transaction SUCCESS! Signature:", sig);
                
                localUpdateOrder(order.id, { 
                  status: "locked", 
                  buyerAddress: wallet.publicKey!.toBase58() 
                });
                Alert.alert("Locked", "Order successfully locked!");
              } catch (e: any) {
                console.error("[BuyLock] ❌ TRANSACTION FAILED:", e);
                console.error("[BuyLock] Error Message:", e.message);
                Alert.alert("Buy Error", `Failed: ${e.message || "Unknown error"}`);
              } finally {
               setLoading(false);
             }
          }
        }
      ]
    );
  };

  // Action: Buyer pays via UPI
  const handlePayUpi = () => {
    const upiLink = buildUpiDeepLink(order.makerUpi, Number(totalInr), "SolScan P2P");
    Linking.openURL(upiLink).catch(() => {
      Alert.alert(
        "UPI Client Not Found",
        `Could not open a UPI app. Please manually pay ₹${totalInr} to: ${order.makerUpi}`
      );
    });
  };

  // Action: Buyer marks order as paid
  const handleMarkPaid = async () => {
    if (!utrInput.trim()) {
      return Alert.alert("Wait", "Please enter the UTR or Bank Reference number to proceed.");
    }
    
    try {
      setLoading(true);
      console.log("[MarkPaid] Initiating payment for UTR:", utrInput);

      const program = getP2PProgram(wallet.connection);
      const orderPda = new PublicKey(order.pdaAddress);
      
      const ix = await program.methods.markPaid(utrInput.trim()).accounts({
        buyer: wallet.publicKey!,
        orderAccount: orderPda,
      }).instruction();
      
      const tx = new Transaction().add(ix);
      console.log("[MarkPaid] Requesting signature...");
      const sig = await wallet.signAndSendTransaction(tx);
      console.log("[MarkPaid] SUCCESS! Signature:", sig);
      
      localUpdateOrder(order.id, {
        status: "paid",
        buyerUtr: utrInput.trim()
      });
      Alert.alert("Payment Marked", "The seller will verify your UTR and release the SOL to you.");
    } catch(e: any) {
      console.error("[MarkPaid] ❌ TRANSACTION FAILED:", e);
      Alert.alert("Payment Error", e.message);
    } finally {
      setLoading(false);
    }
  };

  // Action: Seller cancels the order (refunds SOL to seller)
  const handleCancel = async () => {
    Alert.alert(
      "Cancel Order", 
      "Your SOL will be refunded from escrow to your wallet.",
      [
        { text: "No", style: "cancel" },
        {
          text: "Yes, Cancel",
          style: "destructive",
          onPress: async () => {
             try {
                setLoading(true);
                const program = getP2PProgram(wallet.connection);
                const orderPda = new PublicKey(order.pdaAddress);
                const vaultPda = getVaultPDA(new PublicKey(order.maker), Number(order.id));
                
                const ix = await program.methods.cancelOrder().accounts({
                    maker: wallet.publicKey!,
                    orderAccount: orderPda,
                    escrowVault: vaultPda,
                    systemProgram: SystemProgram.programId,
                }).instruction();

                const tx = new Transaction().add(ix);
                await wallet.signAndSendTransaction(tx);
                
                localUpdateOrder(order.id, { status: "cancelled" });
                Alert.alert("Order Cancelled", `Refunded ${order.solAmount} SOL.`);
              } catch (e: any) {
                Alert.alert("Cancel Failed", e.message);
              } finally {
                setLoading(false);
              }
          }
        }
      ]
    );
  };

  // Action: Seller releases SOL to buyer
  const handleRelease = async () => {
    if (!order.buyerAddress) return;

    Alert.alert(
      "Release SOL",
      `Have you received ₹${totalInr} from the buyer? This action cannot be undone.`,
      [
        { text: "Not Yet", style: "cancel" },
        {
          text: "Yes, Release",
          onPress: async () => {
             try {
                setLoading(true);
                const program = getP2PProgram(wallet.connection);
                const orderPda = new PublicKey(order.pdaAddress);
                const vaultPda = getVaultPDA(new PublicKey(order.maker), Number(order.id));
                const buyerPubkey = new PublicKey(order.buyerAddress!);
                
                const ix = await program.methods.releaseFunds().accounts({
                    maker: wallet.publicKey!,
                    orderAccount: orderPda,
                    buyer: buyerPubkey,
                    escrowVault: vaultPda,
                    systemProgram: SystemProgram.programId,
                }).instruction();

                const tx = new Transaction().add(ix);
                await wallet.signAndSendTransaction(tx);
                
                localUpdateOrder(order.id, { status: "completed" });
                Alert.alert("SOL Released", "Successfully transferred SOL to the buyer.");
              } catch (e: any) {
                Alert.alert("Release Failed", e.message);
              } finally {
                setLoading(false);
              }
          }
        }
      ]
    );
  };

  const getStatusColor = () => {
    switch(order.status) {
      case "open": return "#14F195";
      case "locked": return "#F59E0B";
      case "paid": return "#A855F7";
      case "completed": return "#3B82F6";
      case "cancelled": return "#EF4444";
      default: return "#9CA3AF";
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backIcon}>
          <Ionicons name="arrow-back" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Order Details</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={s.container} contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <View style={s.card}>
          <View style={s.statusBadgeRow}>
            <View style={[s.statusDot, { backgroundColor: getStatusColor() }]} />
            <Text style={[s.statusText, { color: getStatusColor() }]}>
              {order.status.toUpperCase()}
            </Text>
          </View>

          <Text style={s.amountText}>{order.solAmount} SOL</Text>
          <Text style={s.inrTotalText}>₹ {totalInr}</Text>
          
          <View style={s.divider} />

          <View style={s.detailRow}>
            <Text style={s.detailLabel}>Price</Text>
            <Text style={s.detailValue}>₹ {order.pricePerSol} / SOL</Text>
          </View>

          <View style={s.detailRow}>
            <Text style={s.detailLabel}>Seller</Text>
            <Text style={s.detailValue}>
              {order.maker.slice(0, 6)}...{order.maker.slice(-6)}
            </Text>
          </View>

          {order.buyerAddress && (
             <View style={s.detailRow}>
               <Text style={s.detailLabel}>Buyer</Text>
               <Text style={s.detailValue}>
                 {order.buyerAddress.slice(0, 6)}...{order.buyerAddress.slice(-6)}
               </Text>
             </View>
          )}

          <View style={s.detailRow}>
             <Text style={s.detailLabel}>Order PDA</Text>
             <TouchableOpacity onPress={() => Linking.openURL(`${baseUrl}/${order.pdaAddress}${clusterParam}`)}>
               <Text style={s.detailLink}>
                 {order.pdaAddress.slice(0, 8)}... <Ionicons name="open-outline" size={12} />
               </Text>
             </TouchableOpacity>
          </View>
        </View>

        {/* --- ACTIONS FOR BUYER --- */}
        {order.status === "open" && (
           <View style={s.actionCard}>
             <Text style={s.actionTitle}>
               {isSeller ? "Test Buyer Flow (Buy your own order)" : "Buy this SOL"}
             </Text>
             <Text style={s.actionDesc}>
               Lock this order to reserve the SOL. You will then need to pay the seller via UPI.
             </Text>
             <TouchableOpacity style={s.primaryBtn} onPress={handleBuyLock}>
               <Text style={s.primaryBtnText}>Buy & Lock Order</Text>
             </TouchableOpacity>
           </View>
        )}

        {order.status === "locked" && isBuyer && (
           <View style={s.actionCard}>
             <Text style={s.actionTitle}>Payment Required</Text>
             <Text style={s.actionDesc}>
               Please pay <Text style={{fontWeight: '700', color: '#FFF'}}>₹{totalInr}</Text> to the seller's UPI ID below, then submit your transaction reference to mark it paid.
             </Text>
             
             <View style={s.upiBox}>
               <Text style={s.upiLabel}>Seller's UPI ID</Text>
               <Text style={s.upiId}>{order.makerUpi}</Text>
             </View>

             <TouchableOpacity style={s.upiBtn} onPress={handlePayUpi}>
               <Ionicons name="cash-outline" size={20} color="#0D0D12" />
               <Text style={s.upiBtnText}>Pay via UPI App</Text>
             </TouchableOpacity>

             <View style={{ marginTop: 20 }}>
               <Text style={s.detailLabel}>Enter UTR/Reference No. after paying:</Text>
               <TextInput
                 style={[s.input, { marginTop: 8, marginBottom: 12 }]}
                 placeholder="e.g. 123456789012"
                 placeholderTextColor="#6B7280"
                 value={utrInput}
                 onChangeText={setUtrInput}
               />
               <TouchableOpacity style={s.primaryBtn} onPress={handleMarkPaid}>
                 <Text style={s.primaryBtnText}>I've Paid (Submit UTR)</Text>
               </TouchableOpacity>
             </View>
           </View>
        )}

        {order.status === "paid" && isBuyer && (
           <View style={s.actionCard}>
             <Text style={s.actionTitle}>Payment Submitted</Text>
             <Text style={s.actionDesc}>
               You submitted UTR: <Text style={{fontWeight: '700', color: '#14F195'}}>{order.buyerUtr}</Text>.{"\n\n"}
               Waiting for the seller to verify and release the SOL into your wallet.
             </Text>
           </View>
        )}

        {/* --- ACTIONS FOR SELLER --- */}
        {["open", "locked", "paid"].includes(order.status) && isSeller && (
           <View style={s.actionCard}>
             <Text style={s.actionTitle}>{order.status === "open" ? "Manage Order" : "Dispute / Cancel"}</Text>
             <Text style={s.actionDesc}>
               Your SOL is locked in escrow. {order.status === "open" ? "You can cancel to refund it." : "If the buyer does not pay or submits a fake UTR, you can cancel to refund your SOL."}
             </Text>
             <TouchableOpacity 
               style={[s.dangerBtn, loading && s.disabledBtn]} 
               onPress={handleCancel}
               disabled={loading}
             >
               {loading ? <ActivityIndicator color="#EF4444" /> : <Text style={s.dangerBtnText}>Cancel Order (Refund SOL)</Text>}
             </TouchableOpacity>
           </View>
        )}

        {order.status === "paid" && isSeller && (
           <View style={[s.actionCard, { marginTop: 16 }]}>
             <Text style={s.actionTitle}>Release Escrow</Text>
             <Text style={s.actionDesc}>
               The buyer marked this order as paid with UTR: <Text style={{fontWeight: '700', color: '#14F195'}}>{order.buyerUtr}</Text>.{"\n\n"}
               Please verify receipt of <Text style={{fontWeight: '700', color: '#FFF'}}>₹{totalInr}</Text> in your bank account before releasing.
             </Text>
             <TouchableOpacity 
               style={[s.primaryBtn, loading && s.disabledBtn]} 
               onPress={handleRelease}
               disabled={loading}
             >
               {loading ? <ActivityIndicator color="#0D0D12" /> : <Text style={s.primaryBtnText}>Verified! Release SOL</Text>}
             </TouchableOpacity>
           </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#0D0D12",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  backIcon: {
    padding: 4,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  errorText: {
    color: "#EF4444",
    fontSize: 16,
    marginBottom: 20,
  },
  backBtn: {
    backgroundColor: "#16161D",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#2A2A35",
  },
  backBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
  },
  card: {
    backgroundColor: "#16161D",
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: "#2A2A35",
    marginBottom: 20,
    alignItems: "center",
  },
  statusBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0D0D12",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 20,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  amountText: {
    color: "#FFFFFF",
    fontSize: 32,
    fontWeight: "700",
    marginBottom: 4,
  },
  inrTotalText: {
    color: "#14F195",
    fontSize: 20,
    fontWeight: "600",
  },
  divider: {
    height: 1,
    width: "100%",
    backgroundColor: "#2A2A35",
    marginVertical: 24,
  },
  detailRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  detailLabel: {
    color: "#6B7280",
    fontSize: 14,
  },
  detailValue: {
    color: "#D1D5DB",
    fontSize: 14,
    fontFamily: "monospace",
  },
  detailLink: {
    color: "#9945FF",
    fontSize: 14,
    fontFamily: "monospace",
  },
  actionCard: {
    backgroundColor: "#16161D",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: "#2A2A35",
  },
  actionTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 8,
  },
  actionDesc: {
    color: "#9CA3AF",
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  primaryBtn: {
    backgroundColor: "#14F195",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    width: "100%",
  },
  primaryBtnText: {
    color: "#0D0D12",
    fontSize: 16,
    fontWeight: "600",
  },
  dangerBtn: {
    backgroundColor: "#1E1E28",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    width: "100%",
    borderWidth: 1,
    borderColor: "#EF4444",
  },
  dangerBtnText: {
    color: "#EF4444",
    fontSize: 16,
    fontWeight: "600",
  },
  disabledBtn: {
    opacity: 0.5,
  },
  upiBox: {
    backgroundColor: "#0D0D12",
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#2A2A35",
    alignItems: "center",
  },
  upiLabel: {
    color: "#6B7280",
    fontSize: 12,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  upiId: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
  },
  upiBtn: {
    flexDirection: "row",
    backgroundColor: "#14F195",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    gap: 8,
  },
  upiBtnText: {
    color: "#0D0D12",
    fontSize: 16,
    fontWeight: "600",
  },
  input: {
    backgroundColor: "#0D0D12",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A35",
    paddingHorizontal: 16,
    height: 56,
    color: "#FFFFFF",
    fontSize: 16,
  },
});
