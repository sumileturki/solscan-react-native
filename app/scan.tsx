import { useEffect, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";

const extractAddress = (data: string): string | null => {
  if (!data) return null;

  if (data.startsWith("solana:")) {
    const [, rest] = data.split("solana:");
    const addr = rest.split("?")[0];
    return addr || null;
  }

  return data.trim();
};

export default function ScanScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [torch, setTorch] = useState(false); 

  useEffect(() => {
    if (!permission?.granted) {
      requestPermission();
    }
  }, [permission, requestPermission]);

  const handleBarCodeScanned = ({ data }: { data: string }) => {
    if (scanned) return;
    const address = extractAddress(data);
    if (!address) return;

    setScanned(true);
    router.replace({
      pathname: "/send",
      params: { address },
    });
  };

  if (!permission) {
    return null;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={s.safe} edges={["top"]}>
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={s.title}>Scan QR</Text>
          <View style={{ width: 24 }} />
        </View>

        <View style={s.center}>
          <Ionicons name="camera-off-outline" size={64} color="#4B5563" />
          <Text style={s.permissionTitle}>Camera Access Needed</Text>
          <Text style={s.permissionText}>
            Enable camera permissions in settings to scan wallet QR codes.
          </Text>

          <TouchableOpacity style={s.permissionBtn} onPress={requestPermission}>
            <Text style={s.permissionBtnText}>Grant Permission</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>Scan QR</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={s.cameraWrapper}>
        <CameraView
          style={s.camera}
          facing="back"
          enableTorch={torch} 
          barcodeScannerSettings={{
            barcodeTypes: ["qr"],
          }}
          onBarcodeScanned={handleBarCodeScanned}
        />

        {/* 🔦 Torch Button */}
        <TouchableOpacity
          style={s.torchBtn}
          onPress={() => setTorch((prev) => !prev)}
        >
          <Ionicons
            name={torch ? "flash" : "flash-off"}
            size={22}
            color={torch ? "#14F195" : "#fff"}
          />
        </TouchableOpacity>

        <View style={s.overlay}>
          <View style={s.frame} />
        </View>
      </View>

      <View style={s.footer}>
        <Text style={s.footerText}>
          Align the wallet QR code inside the frame to scan the address.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#0D0D12",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
  },
  cameraWrapper: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  camera: {
    width: "90%",
    aspectRatio: 3 / 4,
    borderRadius: 24,
    overflow: "hidden",
  },
  overlay: {
    position: "absolute",
    width: "90%",
    aspectRatio: 3 / 4,
    justifyContent: "center",
    alignItems: "center",
  },
  frame: {
    width: "70%",
    height: "45%",
    borderRadius: 16,
    borderWidth: 2,
    borderColor: "#14F195",
    backgroundColor: "transparent",
  },
  torchBtn: {
    position: "absolute",
    top: 16,
    right: 24,
    backgroundColor: "rgba(0,0,0,0.6)",
    padding: 10,
    borderRadius: 50,
    zIndex: 10,
  },
  footer: {
    padding: 20,
  },
  footerText: {
    color: "#9CA3AF",
    fontSize: 14,
    textAlign: "center",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 32,
  },
  permissionTitle: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "600",
    marginTop: 16,
  },
  permissionText: {
    color: "#9CA3AF",
    fontSize: 14,
    textAlign: "center",
    marginTop: 8,
  },
  permissionBtn: {
    marginTop: 20,
    backgroundColor: "#14F195",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 999,
  },
  permissionBtnText: {
    color: "#0D0D12",
    fontSize: 14,
    fontWeight: "600",
  },
});