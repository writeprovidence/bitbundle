"use client";

import { STELLAR_NETWORK } from "./stellar";

export interface StellarWalletOption {
  id: string;
  name: string;
  icon: string;
  url: string;
  isAvailable: boolean;
}

let kitInitialized = false;

/**
 * Lazily initializes StellarWalletsKit on the client with all supported Stellar wallets
 * (Freighter, Lobstr, xBull, Albedo, Rabet, Hana, Klever, MetaMask Stellar, etc.).
 */
export async function getStellarKit() {
  const [{ StellarWalletsKit, Networks }, { defaultModules }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit"),
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
  ]);

  if (!kitInitialized) {
    StellarWalletsKit.init({
      network: STELLAR_NETWORK === "public" ? Networks.PUBLIC : Networks.TESTNET,
      modules: defaultModules(),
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
  const [{ defaultModules }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
    getStellarKit(),
  ]);

  const modules = defaultModules();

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

  // Put detected/available wallets first, preserving order within each group
  return [
    ...results.filter((w) => w.isAvailable),
    ...results.filter((w) => !w.isAvailable),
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
  const kit = await getStellarKit();
  kit.setWallet(walletId);
  const { address } = await kit.fetchAddress();

  if (!address) {
    throw new Error("Wallet did not return a Stellar address.");
  }

  return {
    address,
    walletId,
    walletName: kit.selectedModule?.productName || walletId,
  };
}
