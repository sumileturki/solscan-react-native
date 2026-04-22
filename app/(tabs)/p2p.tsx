import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useWallet } from "../../src/hooks/useWallet";
import { useFocusEffect } from "expo-router";
import { useP2PStore, type P2POrder } from "../../src/stores/p2p-store";
import { useWalletStore } from "../../src/stores/wallet-store";
import { fetchSolInrPrice } from "../../src/services/p2p";
import { getP2PProgram, getOrderPDA, getVaultPDA } from "../../src/services/anchor-p2p";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { BN } from "@coral-xyz/anchor";
import { SystemProgram, Transaction } from "@solana/web3.js";

export default function P2PScreen() {
  const wallet = useWallet();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"market" | "sell" | "my_orders">("market");

  const isDevnet = useWalletStore((s) => s.isDevnet);
  const orders = useP2PStore((s) => s.orders);
  const fetchOrders = useP2PStore((s) => s.fetchOrders);
  const localUpdateOrder = useP2PStore((s) => s.localUpdateOrder);

  // Form State
  const [amount, setAmount] = useState("");
  const [pricePerSol, setPricePerSol] = useState("");
  const [upiId, setUpiId] = useState("");
  const [creating, setCreating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [livePrice, setLivePrice] = useState<number | null>(null);

  useFocusEffect(
    React.useCallback(() => {
      fetchOrders(wallet.connection);
      fetchSolInrPrice().then((p) => {
        if (p) setLivePrice(p);
      });

      // Auto-poll the highly-efficient Mongo API every 3 seconds to keep Buyer/Seller in perfect sync
      const interval = setInterval(() => {
        fetchOrders(wallet.connection);
      }, 3000);

      return () => clearInterval(interval);
    }, [wallet.connection])
  );

  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    await fetchOrders(wallet.connection);
    setRefreshing(false);
  }, [fetchOrders, wallet.connection]);

  const handleCreateOrder = async () => {
    if (!wallet.connected || !wallet.publicKey) {
      return Alert.alert("Connect Wallet", "Connect your wallet to create an order");
    }
    if (!amount || !pricePerSol || !upiId) {
      return Alert.alert("Invalid Input", "Please fill in all fields (Amount, Price, UPI)");
    }
    if (Number(amount) <= 0 || Number(pricePerSol) <= 0) {
      return Alert.alert("Invalid Input", "Amount and price must be greater than 0");
    }

    try {
      setCreating(true);

      const program = getP2PProgram(wallet.connection);
      
      const orderId = Date.now();
      const orderPda = getOrderPDA(wallet.publicKey, orderId);
      const vaultPda = getVaultPDA(wallet.publicKey, orderId);
      
      const solAmountBN = new BN(Number(amount) * 1e9); // Convert SOL to lamports
      const priceBN = new BN(Number(pricePerSol));

      // Build the Anchor Instruction
      const ix = await program.methods
        .initializeOrder(
          new BN(orderId),
          solAmountBN,
          priceBN,
          upiId.trim()
        )
        .accounts({
          maker: wallet.publicKey,
          orderAccount: orderPda,
          escrowVault: vaultPda,
          systemProgram: SystemProgram.programId,
        })
        .instruction();

      const tx = new Transaction().add(ix);

      // 1. Ask wallet to sign and send the transaction
      console.log("[CreateOrder] Requesting wallet signature...");
      const sig = await wallet.signAndSendTransaction(tx);
      
      console.log("[CreateOrder] Order created! Tx:", sig);

      Alert.alert(
        "Order Created",
        "Your P2P order is now live on the Solana Blockchain!"
      );
      
      setAmount("");
      setPricePerSol(livePrice ? livePrice.toString() : "");
      setActiveTab("my_orders");
      
      // Auto-refresh the orderbook
      fetchOrders(wallet.connection);
      
    } catch (e: any) {
      console.error("[CreateOrder] ❌ TRANSACTION FAILED:", e);
      console.error("[CreateOrder] Error Message:", e.message);
      const message = e instanceof Error ? e.message : "Something went wrong";
      Alert.alert("Order Creation Failed", `Error: ${message}`);
    } finally {
      setCreating(false);
    }
  };

  const useLivePrice = () => {
    if (livePrice) {
      setPricePerSol(livePrice.toString());
    }
  };

  const renderOrder = ({ item }: { item: P2POrder }) => {
    const totalInr = (item.solAmount * item.pricePerSol).toFixed(2);
    
    return (
      <TouchableOpacity
        style={s.orderRow}
        onPress={() => router.push(`/p2p-order?id=${item.id}`)}
      >
        <View style={s.orderIconWrapper}>
          <Ionicons name="swap-horizontal" size={20} color="#14F195" />
        </View>
        <View style={s.orderInfo}>
          <Text style={s.orderMaker}>
            Seller: {item.maker.slice(0, 4)}...{item.maker.slice(-4)}
          </Text>
          <Text style={s.orderAmount}>
            {item.solAmount} SOL for ₹{totalInr}
          </Text>
          <Text style={s.orderPrice}>
            Price: ₹{item.pricePerSol} / SOL
          </Text>
        </View>
        <View style={s.orderStatusWrapper}>
          <Text style={[
            s.orderStatus, 
            item.status === "open" ? s.statusOpen : 
            item.status === "locked" ? s.statusLocked : s.statusCompleted
          ]}>
            {item.status.toUpperCase()}
          </Text>
          <Ionicons name="chevron-forward" size={16} color="#6B7280" style={{marginTop: 4}} />
        </View>
      </TouchableOpacity>
    );
  };

  const myOrdersRaw = orders.filter((o) => o.maker === wallet.publicKey?.toBase58() || o.buyerAddress === wallet.publicKey?.toBase58());
  const openOrdersRaw = orders.filter((o) => o.status === "open");

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.container}>
        <Text style={s.title}>P2P Trading</Text>
        <Text style={s.subtitle}>Buy & Sell SOL with INR via Escrow.</Text>

        {/* Tab Bar */}
        <View style={s.tabBar}>
          <TouchableOpacity 
            style={[s.tab, activeTab === "market" && s.activeTab]} 
            onPress={() => setActiveTab("market")}
          >
            <Text style={[s.tabText, activeTab === "market" && s.activeTabText]}>Market</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[s.tab, activeTab === "sell" && s.activeTab]} 
            onPress={() => setActiveTab("sell")}
          >
            <Text style={[s.tabText, activeTab === "sell" && s.activeTabText]}>Sell SOL</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[s.tab, activeTab === "my_orders" && s.activeTab]} 
            onPress={() => setActiveTab("my_orders")}
          >
            <Text style={[s.tabText, activeTab === "my_orders" && s.activeTabText]}>My Orders</Text>
          </TouchableOpacity>
        </View>

        {activeTab === "sell" && (
          <ScrollView style={[s.card, { flex: 1 }]} showsVerticalScrollIndicator={false}>
            <Text style={s.cardTitle}>Create Sell Order</Text>
            
            <View style={s.inputRow}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>SOL Amount</Text>
                <TextInput
                  style={s.input}
                  placeholder="0.0"
                  placeholderTextColor="#6B7280"
                  keyboardType="decimal-pad"
                  value={amount}
                  onChangeText={setAmount}
                />
              </View>
            </View>

            <View style={s.inputRow}>
              <View style={s.inputGroup}>
                <View style={s.labelRow}>
                  <Text style={s.inputLabel}>Price in INR (per SOL)</Text>
                  {livePrice && (
                    <TouchableOpacity onPress={useLivePrice}>
                      <Text style={s.useLiveText}>Use Market: ₹{livePrice}</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <TextInput
                  style={s.input}
                  placeholder="e.g. 15000"
                  placeholderTextColor="#6B7280"
                  keyboardType="decimal-pad"
                  value={pricePerSol}
                  onChangeText={setPricePerSol}
                />
              </View>
            </View>

            <View style={s.inputRow}>
              <View style={s.inputGroup}>
                <Text style={s.inputLabel}>Your UPI ID</Text>
                <TextInput
                  style={s.input}
                  placeholder="e.g. name@okicici"
                  placeholderTextColor="#6B7280"
                  autoCapitalize="none"
                  value={upiId}
                  onChangeText={setUpiId}
                />
              </View>
            </View>

            <View style={s.infoBox}>
              <Ionicons name="information-circle-outline" size={20} color="#9CA3AF" />
              <Text style={s.infoText}>
                Your SOL will be locked in an on-chain escrow account until you confirm receipt of INR via UPI.
              </Text>
            </View>

            <TouchableOpacity
              style={[
                s.primaryBtn,
                (!wallet.connected || creating) && s.primaryBtnDisabled,
                { marginBottom: 20 }
              ]}
              onPress={handleCreateOrder}
              disabled={!wallet.connected || creating}
            >
              {creating ? (
                <ActivityIndicator color="#0D0D12" />
              ) : (
                <Text style={s.primaryBtnText}>
                  {wallet.connected ? "Lock SOL & Create Order" : "Connect Wallet"}
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        )}

        {activeTab === "market" && (
          <View style={[s.card, { flex: 1 }]}>
            <View style={s.ordersHeader}>
              <Text style={s.cardTitle}>Open Market Orders</Text>
              <Text style={s.refreshText}>Pull to refresh</Text>
            </View>

            <FlatList
              data={openOrdersRaw}
              keyExtractor={(o) => o.id}
              renderItem={renderOrder}
              ItemSeparatorComponent={() => <View style={s.separator} />}
              contentContainerStyle={openOrdersRaw.length === 0 && { flex: 1 }}
              ListEmptyComponent={
                <View style={s.emptyState}>
                  <Text style={s.emptyTitle}>No open orders</Text>
                  <Text style={s.emptyText}>
                    Be the first to create a sell order by going to the 'Sell SOL' tab.
                  </Text>
                </View>
              }
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#14F195" />
              }
            />
          </View>
        )}

        {activeTab === "my_orders" && (
          <View style={[s.card, { flex: 1 }]}>
            <View style={s.ordersHeader}>
              <Text style={s.cardTitle}>My Orders</Text>
              <Text style={s.refreshText}>Pull to refresh</Text>
            </View>

            <FlatList
              data={myOrdersRaw}
              keyExtractor={(o) => o.id}
              renderItem={renderOrder}
              ItemSeparatorComponent={() => <View style={s.separator} />}
              contentContainerStyle={myOrdersRaw.length === 0 && { flex: 1 }}
              ListEmptyComponent={
                <View style={s.emptyState}>
                  <Text style={s.emptyTitle}>No orders history</Text>
                  <Text style={s.emptyText}>
                    Orders you create or buy will appear here.
                  </Text>
                </View>
              }
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#14F195" />
              }
            />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#0D0D12",
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 28,
    fontWeight: "700",
    marginBottom: 8,
  },
  subtitle: {
    color: "#9CA3AF",
    fontSize: 14,
    marginBottom: 20,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: "#16161D",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A35",
    padding: 4,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 8,
  },
  activeTab: {
    backgroundColor: "#2A2A35",
  },
  tabText: {
    color: "#9CA3AF",
    fontSize: 14,
    fontWeight: "600",
  },
  activeTabText: {
    color: "#FFFFFF",
  },
  card: {
    backgroundColor: "#16161D",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: "#2A2A35",
  },
  cardTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 16,
  },
  inputRow: {
    marginBottom: 20,
  },
  inputGroup: {
    width: "100%",
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginBottom: 8,
  },
  useLiveText: {
    color: "#14F195",
    fontSize: 13,
    fontWeight: "600",
  },
  inputLabel: {
    color: "#9CA3AF",
    fontSize: 13,
    fontWeight: "600",
    textTransform: "uppercase",
    marginBottom: 8,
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
  infoBox: {
    flexDirection: "row",
    backgroundColor: "#1E1E28",
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
    gap: 10,
    alignItems: "center",
  },
  infoText: {
    flex: 1,
    color: "#9CA3AF",
    fontSize: 12,
    lineHeight: 18,
  },
  primaryBtn: {
    backgroundColor: "#14F195",
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
  },
  primaryBtnDisabled: {
    opacity: 0.5,
  },
  primaryBtnText: {
    color: "#0D0D12",
    fontSize: 16,
    fontWeight: "600",
  },
  ordersHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  refreshText: {
    color: "#9CA3AF",
    fontSize: 13,
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 32,
  },
  emptyTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 6,
  },
  emptyText: {
    color: "#9CA3AF",
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: 20,
  },
  orderRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
  },
  orderIconWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#1E1E28",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  orderInfo: {
    flex: 1,
  },
  orderMaker: {
    color: "#9CA3AF",
    fontSize: 12,
    marginBottom: 2,
  },
  orderAmount: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
    marginBottom: 2,
  },
  orderPrice: {
    color: "#6B7280",
    fontSize: 12,
  },
  orderStatusWrapper: {
    alignItems: "flex-end",
  },
  orderStatus: {
    fontSize: 12,
    fontWeight: "700",
  },
  statusOpen: {
    color: "#14F195",
  },
  statusLocked: {
    color: "#F59E0B",
  },
  statusCompleted: {
    color: "#3B82F6",
  },
  separator: {
    height: 1,
    backgroundColor: "#2A2A35",
  },
});