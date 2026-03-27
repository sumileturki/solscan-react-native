// app/_layout.tsx
import "../src/polyfills";
import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ headerShown: false }}>
        {/* Tabs navigator */}
        <Stack.Screen name="(tabs)" />

        {/* Token details */}
        <Stack.Screen name="token/[mint]" />

        {/* Send modal */}
        <Stack.Screen
          name="send"
          options={{
            presentation: "modal",
          }}
        />

        {/* QR Scanner */}
    
      </Stack>
    </SafeAreaProvider>
  );
}