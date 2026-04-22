import * as ExpoCrypto from "expo-crypto";
import { Buffer } from "buffer";

global.Buffer = Buffer;
(globalThis as any).Buffer = Buffer;

// Fix for internal Anchor / Borsh usage of Buffer methods on plain Uint8Arrays
// returned by the React Native base64 decoders.
const missingMethods = [
  "readUIntLE", "readIntLE", "readUInt8", "readUInt16LE", "readUInt32LE", "readBigUInt64LE"
];

for (const method of missingMethods) {
  if (!(Uint8Array.prototype as any)[method]) {
    (Uint8Array.prototype as any)[method] = function (...args: any[]) {
      return (Buffer.from(this) as any)[method](...args);
    };
  }
}


if (typeof global.crypto !== "object") {
  global.crypto = {} as any;
}

if (typeof global.crypto.getRandomValues !== "function") {
  global.crypto.getRandomValues = ExpoCrypto.getRandomValues as any;
}

if (typeof globalThis.crypto !== "object") {
  globalThis.crypto = {} as any;
}

if (typeof globalThis.crypto.getRandomValues !== "function") {
  globalThis.crypto.getRandomValues = ExpoCrypto.getRandomValues as any;
}