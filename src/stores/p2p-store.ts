import { create } from "zustand";
import { Connection } from "@solana/web3.js";
import { getP2PProgram } from "../services/anchor-p2p";

export type OrderStatus = "open" | "locked" | "paid" | "completed" | "cancelled";

export type P2POrder = {
  id: string;
  pdaAddress: string;
  maker: string;
  makerUpi: string;
  solAmount: number;
  pricePerSol: number;
  status: OrderStatus;
  buyerAddress?: string;
  buyerUtr?: string;
};

type State = {
  orders: P2POrder[];
  fetchOrders: (connection: Connection) => Promise<void>;
  localUpdateOrder: (id: string, updates: Partial<P2POrder>) => void;
};

const mapAnchorStatus = (statusObj: any): OrderStatus => {
  if (statusObj.open) return "open";
  if (statusObj.locked) return "locked";
  if (statusObj.paid) return "paid";
  if (statusObj.completed) return "completed";
  if (statusObj.cancelled) return "cancelled";
  return "open";
};

import { Platform } from "react-native";
import Constants from "expo-constants";

const PUBLIC_TUNNEL_URL = "https://beaked-aracelis-circuitously.ngrok-free.dev";

export const getApiBaseUrl = () => {
  // If we are in development, try to reach the local server
  if (__DEV__) {
    // 1. Prioritize Secure HTTPS Tunnel (avoids Android Cleartext Traffic blocks)
    console.log("Resolved API URL (Ngrok Tunnel):", PUBLIC_TUNNEL_URL);
    return PUBLIC_TUNNEL_URL;
  }

  return PUBLIC_TUNNEL_URL;
};

export const useP2PStore = create<State>((set) => ({
  orders: [],

  fetchOrders: async (connection) => {
    try {
      const baseUrl = getApiBaseUrl();
      const url = `${baseUrl}/orders`;
      console.log("[fetchOrders] Fetching from:", url);
      
      const response = await fetch(url, {
        headers: { "ngrok-skip-browser-warning": "true" }
      });
      
      if (!response.ok) {
        console.error("[fetchOrders] Server returned error status:", response.status);
        throw new Error(`Failed to fetch from API: ${response.status}`);
      }
      
      const parsedOrders: P2POrder[] = await response.json();
      console.log("[fetchOrders] Successfully fetched", parsedOrders.length, "orders");
      
      const statusWeight = { open: 0, locked: 1, paid: 2, completed: 3, cancelled: 4 };

      set((state) => {
        // Merge the API orders with our local orders, intentionally NOT downgrading statuses 
        // if an optimistic update pushed the local order further ahead than the 10s indexing lag.
        const newOrders = parsedOrders.map(apiOrder => {
          const localOrder = state.orders.find(o => o.id === apiOrder.id);
          if (localOrder && statusWeight[localOrder.status] > statusWeight[apiOrder.status]) {
            return localOrder; // Keep the optimistic local state!
          }
          return apiOrder; // Otherwise use the fresh API data
        });

        return { orders: newOrders };
      });
      
    } catch (e) {
      console.error("[fetchOrders] ❌ Network Error:", e);
    }
  },

  localUpdateOrder: (id, updates) => {
    set((state) => ({
      orders: state.orders.map((o) => (o.id === id ? { ...o, ...updates } : o)),
    }));
  }
}));
