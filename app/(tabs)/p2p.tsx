import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function P2PScreen() {
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.container}>
        <Text style={s.title}>P2P Trading</Text>
        <View style={s.card}>
          <Text style={s.cardTitle}>Coming Soon</Text>
          <Text style={s.cardText}>
            Peer-to-peer trading features will appear here in a future update.
          </Text>
        </View>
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
    marginBottom: 24,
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
    marginBottom: 8,
  },
  cardText: {
    color: "#9CA3AF",
    fontSize: 14,
    lineHeight: 20,
  },
});