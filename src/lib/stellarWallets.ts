"use client";

import type { ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { STELLAR_NETWORK } from "./stellar";

export interface StellarWalletOption {
  id: string;
  name: string;
  icon: string;
  url: string;
  isAvailable: boolean;
  subtitle?: string;
}

export const WALLETCONNECT_PROJECT_ID =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "";

const TRUST_WALLET_ICON =
  "https://trustwallet.com/assets/images/media/assets/TWT.svg";
const TRUST_WALLET_EXPLORER_ID =
  "4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0";

let kitInitialized = false;
let cachedModules: ModuleInterface[] | null = null;
let modulesPromise: Promise<ModuleInterface[]> | null = null;

async function getWalletModules(): Promise<ModuleInterface[]> {
  if (cachedModules) return cachedModules;
  if (modulesPromise) return modulesPromise;

  modulesPromise = (async () => {
    const [{ defaultModules }, wcMod] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
      import("@creit.tech/stellar-wallets-kit/modules/wallet-connect"),
    ]);

    const modules: ModuleInterface[] = defaultModules();

    if (WALLETCONNECT_PROJECT_ID) {
      const { WalletConnectModule, WalletConnectTargetChain } = wcMod;
      const origin =
        typeof window !== "undefined"
          ? window.location.origin
          : "https://bitbundle.xyz";

      modules.push(
        new WalletConnectModule({
          projectId: WALLETCONNECT_PROJECT_ID,
          allowedChains: [
            STELLAR_NETWORK === "public"
              ? WalletConnectTargetChain.PUBLIC
              : WalletConnectTargetChain.TESTNET,
          ],
          metadata: {
            name: "Bitbundle",
            description: "Buy airtime & data with crypto on Stellar",
            url: origin,
            icons: [`${origin}/favicon.ico`],
          },
          appKitOptions: {
            projectId: WALLETCONNECT_PROJECT_ID,
            featuredWalletIds: [
              TRUST_WALLET_EXPLORER_ID, // Trust Wallet
              "997a355c8f682468706a76cff1b004a7115f505fb962dac54b6e9b442dd1c380", // Varial / Freighter
              "76a3d548a08cf402f5c7d021f24fd2881d767084b387a5325df88bc3d4b6f21b", // Lobstr
              "9c78aee7d8a771255942334d06d2cbab89e2178ee49fee4ea3b6c78032fcac76", // Scopuly
            ],
            themeMode: "light",
          } as never,
        })
      );
    }

    cachedModules = modules;
    return modules;
  })();

  return modulesPromise;
}

/**
 * Lazily initializes StellarWalletsKit on the client with all supported Stellar wallets
 * (Freighter, Lobstr, xBull, Albedo, Rabet, Hana, Klever, MetaMask Stellar, Trust Wallet & WalletConnect).
 */
export async function getStellarKit() {
  const [{ StellarWalletsKit, Networks }, modules] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit"),
    getWalletModules(),
  ]);

  if (!kitInitialized) {
    StellarWalletsKit.init({
      network: STELLAR_NETWORK === "public" ? Networks.PUBLIC : Networks.TESTNET,
      modules,
    });
    kitInitialized = true;
  }

  return StellarWalletsKit;
}

/**
 * Waits briefly for async WalletConnect SignClient initialization to finish.
 */
async function waitForModuleReady(mod: ModuleInterface, maxMs = 5000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const ready = await mod.isAvailable();
      if (ready) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 150));
  }
}

/**
 * Safely probes every Stellar wallet module with a short per-module timeout
 * so one slow or unavailable extension never hangs the wallet list.
 */
export async function listSupportedStellarWallets(): Promise<StellarWalletOption[]> {
  const [, modules] = await Promise.all([getStellarKit(), getWalletModules()]);

  const results = await Promise.all(
    modules.map(async (mod): Promise<StellarWalletOption> => {
      let available = false;
      try {
        const timeout = new Promise<boolean>((resolve) =>
          setTimeout(() => resolve(false), 600)
        );
        available = await Promise.race([
          Promise.resolve(mod.isAvailable()).catch(() => false),
          timeout,
        ]);
      } catch {
        available = false;
      }

      return {
        id: mod.productId,
        name: mod.productName,
        icon: mod.productIcon,
        url: mod.productUrl,
        isAvailable: Boolean(available),
      };
    })
  );

  // WalletConnect works on both desktop (QR code + desktop apps) and mobile
  const walletConnectEntry: StellarWalletOption = {
    id: WALLETCONNECT_PROJECT_ID ? "wallet_connect" : "trust_wallet_setup",
    name: "WalletConnect (Desktop & Mobile)",
    icon: "https://stellar.creit.tech/wallet-icons/walletconnect.png",
    url: "https://walletconnect.com/",
    isAvailable: true,
    subtitle: WALLETCONNECT_PROJECT_ID
      ? "Scan QR or connect desktop/mobile Stellar wallets"
      : "Requires NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID",
  };

  const trustWalletOption: StellarWalletOption = {
    id: WALLETCONNECT_PROJECT_ID ? "trust_wallet" : "trust_wallet_setup",
    name: "Trust Wallet",
    icon: TRUST_WALLET_ICON,
    url: "https://trustwallet.com/",
    isAvailable: true,
    subtitle: WALLETCONNECT_PROJECT_ID
      ? "Desktop QR & mobile via WalletConnect"
      : "Requires NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID",
  };

  const filtered = results.filter((w) => w.id !== "wallet_connect");
  const combined = [trustWalletOption, walletConnectEntry, ...filtered];

  // Put detected/available wallets first, preserving order within each group
  return [
    ...combined.filter((w) => w.isAvailable),
    ...combined.filter((w) => !w.isAvailable),
  ];
}

/**
 * Connects a specific Stellar wallet by module ID and fetches its public key.
 */
export async function connectStellarWalletById(walletId: string): Promise<{
  address: string;
  walletId: string;
  walletName: string;
}> {
  if (walletId === "trust_wallet_setup") {
    throw new Error(
      "To connect via WalletConnect, add NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID to .env.local and restart."
    );
  }

  const moduleId = walletId === "trust_wallet" ? "wallet_connect" : walletId;
  const kit = await getStellarKit();
  kit.setWallet(moduleId);

  if (moduleId === "wallet_connect" && kit.selectedModule) {
    await waitForModuleReady(kit.selectedModule, 5000);
  }

  const { address } = await kit.fetchAddress();

  if (!address) {
    throw new Error("Wallet did not return a Stellar address.");
  }

  return {
    address,
    walletId: moduleId,
    walletName:
      walletId === "trust_wallet"
        ? "Trust Wallet (WalletConnect)"
        : moduleId === "wallet_connect"
          ? "WalletConnect"
          : kit.selectedModule?.productName || moduleId,
  };
}
