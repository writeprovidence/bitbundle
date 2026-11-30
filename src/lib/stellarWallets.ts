"use client";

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

let kitInitialized = false;

async function getWalletModules() {
  const [{ defaultModules }, wcMod] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
    import("@creit.tech/stellar-wallets-kit/modules/wallet-connect"),
  ]);

  const modules = defaultModules();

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
      })
    );
  }

  return modules;
}

/**
 * Lazily initializes StellarWalletsKit on the client with all supported Stellar wallets
 * (Freighter, Lobstr, xBull, Albedo, Rabet, Hana, Klever, MetaMask Stellar, Trust Wallet via WalletConnect).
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

  // Add Trust Wallet (via WalletConnect) option
  const trustWalletOption: StellarWalletOption = {
    id: WALLETCONNECT_PROJECT_ID ? "wallet_connect" : "trust_wallet_setup",
    name: "Trust Wallet",
    icon: TRUST_WALLET_ICON,
    url: "https://trustwallet.com/",
    isAvailable: true,
    subtitle: WALLETCONNECT_PROJECT_ID
      ? "Connect via WalletConnect (Mobile & Extension)"
      : "Requires NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID",
  };

  // Replace raw wallet_connect label or append Trust Wallet cleanly
  const filtered = results.filter((w) => w.id !== "wallet_connect");
  const combined = [trustWalletOption, ...filtered];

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
      "To connect Trust Wallet, add NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID (free from cloud.reown.com) to .env.local and restart."
    );
  }

  const kit = await getStellarKit();
  kit.setWallet(walletId);
  const { address } = await kit.fetchAddress();

  if (!address) {
    throw new Error("Wallet did not return a Stellar address.");
  }

  return {
    address,
    walletId,
    walletName:
      walletId === "wallet_connect"
        ? "Trust Wallet (WalletConnect)"
        : kit.selectedModule?.productName || walletId,
  };
}
