"use client";

import { STELLAR_NETWORK } from "./stellar";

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

