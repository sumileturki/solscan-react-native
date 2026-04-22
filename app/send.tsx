// app/send.tsx
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useWallet } from "../src/hooks/useWallet";
import { useWalletStore } from "../src/stores/wallet-store";
import { SafeAreaView } from "react-native-safe-area-context";

export default function SendScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const wallet = useWallet();
  const isDevnet = useWalletStore((s) => s.isDevnet);

  const [toAddress, setToAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [balance, setBalance] = useState<number>(0);

  // autofill address from QR scan
  useEffect(() => {
    if (params.address) {
      setToAddress(params.address as string);
    }
  }, [params.address]);

  const handleCopyAddress = async () => {
    const addr = toAddress.trim();
    if (!addr) return Alert.alert("No address", "Enter or scan a recipient address first.");

    try {
      // Lazy-load so the screen can still render even if the native module
      // isn't present in the current dev build (e.g. Expo Go vs custom build).
      const Clipboard = require("expo-clipboard") as typeof import("expo-clipboard");
      await Clipboard.setStringAsync(addr);
      // Alert.alert("Copied", "Recipient address copied to clipboard.");
    } catch (e: unknown) {
      const message =
        e instanceof Error
          ? e.message
          : "Copy failed (clipboard module may not be available in this build).";
      Alert.alert("Copy Failed", message);
    }
  };

  const handleCopyFromAddress = async () => {
    const addr = wallet.publicKey?.toBase58() ?? "";
    if (!addr) return;

    try {
      // Lazy-load to avoid hard crashing if the native module isn't in the current build.
      const Clipboard = require("expo-clipboard") as typeof import("expo-clipboard");
      await Clipboard.setStringAsync(addr);
      // Alert.alert("Copied", "Your wallet address copied to clipboard.");
    } catch (e: unknown) {
      const message =
        e instanceof Error
          ? e.message
          : "Copy failed (clipboard module may not be available in this build).";
      Alert.alert("Copy Failed", message);
    }
  };

  const fetchBalance = async () => {
    if (!wallet.publicKey) return;

    try {
      const bal = await wallet.getBalance();
      setBalance(bal);
    } catch (e) {
      console.log("Balance fetch error:", e);
    }
  };

  useEffect(() => {
    fetchBalance();
  }, [wallet.publicKey]);

  const handleSend = async () => {
    if (!toAddress.trim()) return Alert.alert("Enter a recipient address");

    if (!amount.trim() || isNaN(Number(amount)) || Number(amount) <= 0) {
      return Alert.alert("Enter a valid amount");
    }

    try {
      const sig = await wallet.sendSOL(toAddress.trim(), Number(amount));

      const baseUrl = "https://solscan.io/tx";
      const clusterParam = isDevnet ? "?cluster=devnet" : "";

      Alert.alert(
        "Transaction Sent!",
        `Sent ${amount} SOL\nSignature: ${sig.slice(0, 20)}...`,
        [
          {
            text: "View on Solscan",
            onPress: () =>
              Linking.openURL(`${baseUrl}/${sig}${clusterParam}`),
          },
          { text: "Done", onPress: () => router.back() },
        ]
      );

      fetchBalance();
      setAmount("");
      setToAddress("");
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Something went wrong";
      Alert.alert("Transaction Failed", message);
    }
  };

  if (!wallet.connected) {
    return (
      <View style={styles.center}>
        <Ionicons name="wallet-outline" size={64} color="#333" />
        <Text style={styles.emptyTitle}>Wallet Not Connected</Text>
        <Text style={styles.emptyText}>
          Connect your wallet from the Explorer tab first.
        </Text>

        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#0D0D12" }}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color="#fff" />
          </TouchableOpacity>

          <Text style={styles.title}>Send SOL</Text>

          <View style={{ width: 24 }} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>From</Text>
          <View style={styles.fromAddressRow}>
            <Text style={styles.cardAddress}>
              {wallet.publicKey?.toBase58().slice(0, 8)}...
              {wallet.publicKey?.toBase58().slice(-4)}
            </Text>
            <TouchableOpacity
              style={styles.copyFromBtn}
              onPress={handleCopyFromAddress}
              accessibilityLabel="Copy sender wallet address"
            >
              <Ionicons name="copy-outline" size={18} color="#14F195" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Recipient Address</Text>

          <View style={styles.addressWrapper}>
            <TextInput
              style={styles.inputAddress}
              placeholder="Paste Solana address..."
              placeholderTextColor="#555"
              value={toAddress}
              onChangeText={setToAddress}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.iconsRow}>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={handleCopyAddress}
                accessibilityLabel="Copy recipient address"
              >
                <Ionicons name="copy-outline" size={24} color="#14F195" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => router.push("/scan")}
                accessibilityLabel="Scan recipient address QR code"
              >
                <Ionicons name="qr-code-outline" size={24} color="#9945FF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Amount (SOL)</Text>

          <View style={styles.amountWrapper}>
            <TextInput
              style={styles.inputAmount}
              placeholder="0.0"
              placeholderTextColor="#555"
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
            />

            <TouchableOpacity
              style={styles.maxButton}
              onPress={() => setAmount(balance.toString())}
            >
              <Text style={styles.maxButtonText}>MAX</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          style={[
            styles.sendButton,
            wallet.sending && styles.sendButtonDisabled,
          ]}
          onPress={handleSend}
          disabled={wallet.sending}
        >
          {wallet.sending ? (
            <ActivityIndicator color="#0a0a1a" />
          ) : (
            <Text style={styles.sendButtonText}>Send SOL</Text>
          )}
        </TouchableOpacity>

        <Text style={styles.feeText}>
          Network fee: ~0.000005 SOL ($0.001)
        </Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0D0D12",
    padding: 16,
    paddingTop: 60,
  },

  center: {
    flex: 1,
    backgroundColor: "#0D0D12",
    justifyContent: "center",
    alignItems: "center",
    padding: 40,
  },

  emptyTitle: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "700",
    marginTop: 16,
  },

  emptyText: {
    color: "#6B7280",
    fontSize: 14,
    textAlign: "center",
    marginTop: 8,
  },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 24,
  },

  title: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "700",
  },

  card: {
    backgroundColor: "#16161D",
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#2A2A35",
  },

  cardLabel: {
    color: "#6B7280",
    fontSize: 12,
    textTransform: "uppercase",
    marginBottom: 4,
  },

  cardAddress: {
    color: "#9945FF",
    fontSize: 14,
    fontFamily: "monospace",
  },

  fromAddressRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },

  copyFromBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: "#1E1E28",
    borderWidth: 1,
    borderColor: "#2A2A35",
  },

  inputGroup: {
    marginBottom: 16,
  },

  inputLabel: {
    color: "#6B7280",
    fontSize: 12,
    textTransform: "uppercase",
    marginBottom: 8,
  },

  addressWrapper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#16161D",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A35",
    paddingRight: 12,
  },

  iconsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 6,
  },

  iconBtn: {
    paddingHorizontal: 6,
    paddingVertical: 6,
  },

  inputAddress: {
    flex: 1,
    color: "#fff",
    padding: 16,
    fontSize: 16,
  },

  amountWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#16161D",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#2A2A35",
  },

  inputAmount: {
    flex: 1,
    color: "#fff",
    padding: 16,
    fontSize: 16,
  },

  maxButton: {
    backgroundColor: "#9945FF",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    marginRight: 10,
  },

  maxButtonText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "700",
  },

  sendButton: {
    backgroundColor: "#14F195",
    padding: 16,
    borderRadius: 12,
    alignItems: "center",
    marginTop: 8,
  },

  sendButtonDisabled: {
    opacity: 0.5,
  },

  sendButtonText: {
    color: "#0D0D12",
    fontSize: 18,
    fontWeight: "700",
  },

  feeText: {
    color: "#6B7280",
    fontSize: 12,
    textAlign: "center",
    marginTop: 12,
  },

  backButton: {
    backgroundColor: "#9945FF",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 16,
  },

  backButtonText: {
    color: "#fff",
    fontWeight: "600",
  },
});