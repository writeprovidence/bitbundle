"use client";

import {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { useAccount, useDisconnect } from "wagmi";

const STELLAR_STORAGE_KEY = "bitbundle_stellar_address";

interface AuthState {
  address: string | null;
  stellarAddress: string | null;
  isStellarConnected: boolean;
  userId: string | null;
  isSignedIn: boolean;
  isLoading: boolean;
  /** Opens Privy login modal (wallets, email, socials) */
  signIn: () => Promise<void>;
  /** Connects Freighter Stellar wallet */
  connectStellar: () => Promise<string | null>;
  disconnectStellar: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  address: null,
  stellarAddress: null,
  isStellarConnected: false,
  userId: null,
  isSignedIn: false,
  isLoading: true,
  signIn: async () => {},
  connectStellar: async () => null,
  disconnectStellar: () => {},
  signOut: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { wallets } = useWallets();
  const { address: wagmiAddress, isConnected } = useAccount();
  const { disconnect } = useDisconnect();

  const [stellarAddress, setStellarAddress] = useState<string | null>(null);

  // Restore Stellar wallet session if previously connected
  useEffect(() => {
    let active = true;
    async function restoreStellar() {
      try {
        const saved = localStorage.getItem(STELLAR_STORAGE_KEY);
        if (!saved) return;

        const { isConnected: freighterConnected, getAddress } = await import(
          "@stellar/freighter-api"
        );
        const conn = await freighterConnected();
        if (!conn.isConnected) return;

        const res = await getAddress();
        if (active && res.address) {
          setStellarAddress(res.address);
        }
      } catch {
        // Freighter not installed or unavailable
      }
    }
    restoreStellar();
    return () => {
      active = false;
    };
  }, []);

  const connectStellar = useCallback(async (): Promise<string | null> => {
    const { isConnected: freighterConnected, requestAccess } = await import(
      "@stellar/freighter-api"
    );

    const conn = await freighterConnected();
    if (!conn.isConnected) {
      throw new Error(
        "Freighter wallet extension not detected. Please install Freighter (freighter.app) or pay manually via Stellar address."
      );
    }

    const res = await requestAccess();
    if (res.error) {
      throw new Error(res.error.message || "Freighter connection was declined.");
    }

    if (res.address) {
      setStellarAddress(res.address);
      try {
        localStorage.setItem(STELLAR_STORAGE_KEY, res.address);
      } catch {}
      return res.address;
    }

    return null;
  }, []);

  const disconnectStellar = useCallback(() => {
    setStellarAddress(null);
    try {
      localStorage.removeItem(STELLAR_STORAGE_KEY);
    } catch {}
  }, []);

  // Prefer Stellar address when connected, otherwise Privy/Wagmi EVM address
  const activeAddress = useMemo(() => {
    return (
      stellarAddress ||
      user?.wallet?.address ||
      wallets[0]?.address ||
      (isConnected ? wagmiAddress : null) ||
      null
    );
  }, [stellarAddress, user, wallets, isConnected, wagmiAddress]);

  const activeUserId = useMemo(() => {
    if (stellarAddress) return `str_${stellarAddress.slice(0, 10).toLowerCase()}`;
    if (user?.id) return user.id;
    if (activeAddress) return `usr_${activeAddress.slice(2, 10).toLowerCase()}`;
    return null;
  }, [stellarAddress, user, activeAddress]);

  const signIn = useCallback(async () => {
    try {
      login();
    } catch (err) {
      console.warn("Privy login notice:", err);
    }
  }, [login]);

  const signOut = useCallback(async () => {
    try {
      disconnectStellar();
      await logout();
      disconnect();
      await fetch("/api/auth/signout", { method: "POST" }).catch(() => {});
    } catch (err) {
      console.warn("Sign out notice:", err);
    }
  }, [disconnectStellar, logout, disconnect]);

  const isSignedIn = authenticated || !!activeAddress || !!stellarAddress;

  return (
    <AuthContext.Provider
      value={{
        address: activeAddress,
        stellarAddress,
        isStellarConnected: !!stellarAddress,
        userId: activeUserId,
        isSignedIn,
        isLoading: !ready,
        signIn,
        connectStellar,
        disconnectStellar,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
