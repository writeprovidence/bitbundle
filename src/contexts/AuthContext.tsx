"use client";

import {
  createContext,
  useContext,
  useCallback,
  useMemo,
  useState,
  useEffect,
  useRef,
  ReactNode,
} from "react";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { useAccount, useDisconnect } from "wagmi";
import StellarWalletModal from "@/components/StellarWalletModal";

const STELLAR_STORAGE_KEY = "bitbundle_stellar_address";
const STELLAR_WALLET_ID_KEY = "bitbundle_stellar_wallet_id";

interface AuthState {
  address: string | null;
  stellarAddress: string | null;
  stellarWalletName: string | null;
  isStellarConnected: boolean;
  userId: string | null;
  isSignedIn: boolean;
  isLoading: boolean;
  /** Opens Privy login modal (wallets, email, socials) */
  signIn: () => Promise<void>;
  /** Opens Stellar Wallet selector modal (supports any Stellar wallet) */
  connectStellar: () => Promise<string | null>;
  disconnectStellar: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  address: null,
  stellarAddress: null,
  stellarWalletName: null,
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
  const [stellarWalletName, setStellarWalletName] = useState<string | null>(null);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const pendingResolveRef = useRef<((addr: string | null) => void) | null>(null);

  // Restore Stellar wallet session if previously connected
  useEffect(() => {
    let active = true;
    async function restoreStellar() {
      try {
        const savedAddr = localStorage.getItem(STELLAR_STORAGE_KEY);
        const savedWalletId = localStorage.getItem(STELLAR_WALLET_ID_KEY);
        if (!savedAddr || !savedWalletId) return;

        const { getStellarKit } = await import("@/lib/stellarWallets");
        const kit = await getStellarKit();
        kit.setWallet(savedWalletId);
        const res = await kit.getAddress().catch(() => null);
        const resolved = res?.address || savedAddr;

        if (active && resolved) {
          setStellarAddress(resolved);
          setStellarWalletName(kit.selectedModule?.productName || savedWalletId);
        }
      } catch {
        // Wallet unavailable
      }
    }
    restoreStellar();
    return () => {
      active = false;
    };
  }, []);

  const connectStellar = useCallback((): Promise<string | null> => {
    setIsWalletModalOpen(true);
    return new Promise((resolve) => {
      pendingResolveRef.current = resolve;
    });
  }, []);

  const handleWalletConnected = useCallback(
    (res: { address: string; walletId: string; walletName: string }) => {
      setStellarAddress(res.address);
      setStellarWalletName(res.walletName);
      setIsWalletModalOpen(false);
      try {
        localStorage.setItem(STELLAR_STORAGE_KEY, res.address);
        if (res.walletId) localStorage.setItem(STELLAR_WALLET_ID_KEY, res.walletId);
      } catch {}
      pendingResolveRef.current?.(res.address);
      pendingResolveRef.current = null;
    },
    []
  );

  const handleWalletModalClose = useCallback(() => {
    setIsWalletModalOpen(false);
    pendingResolveRef.current?.(null);
    pendingResolveRef.current = null;
  }, []);

  const disconnectStellar = useCallback(() => {
    setStellarAddress(null);
    setStellarWalletName(null);
    try {
      localStorage.removeItem(STELLAR_STORAGE_KEY);
      localStorage.removeItem(STELLAR_WALLET_ID_KEY);
    } catch {}
    import("@/lib/stellarWallets")
      .then(({ getStellarKit }) => getStellarKit())
      .then((kit) => kit.disconnect())
      .catch(() => {});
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
        stellarWalletName,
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
      <StellarWalletModal
        isOpen={isWalletModalOpen}
        onClose={handleWalletModalClose}
        onConnected={handleWalletConnected}
      />
    </AuthContext.Provider>
  );
}
