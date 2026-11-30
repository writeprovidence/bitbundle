import {
  Asset,
  BASE_FEE,
  Horizon,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

export type StellarNetworkMode = "testnet" | "public";
export type StellarPaymentAsset = "USDC" | "XLM";

export const STELLAR_NETWORK: StellarNetworkMode =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK === "public" ? "public" : "testnet";

export const STELLAR_HORIZON_URL =
  STELLAR_NETWORK === "public"
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org";

export const STELLAR_NETWORK_PASSPHRASE =
  STELLAR_NETWORK === "public" ? Networks.PUBLIC : Networks.TESTNET;

export const STELLAR_EXPLORER_BASE =
  STELLAR_NETWORK === "public"
    ? "https://stellar.expert/explorer/public"
    : "https://stellar.expert/explorer/testnet";

// Circle's official USDC issuer on Stellar Mainnet, and standard Stellar Testnet USDC issuer
const DEFAULT_USDC_ISSUER =
  STELLAR_NETWORK === "public"
    ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
    : "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export const STELLAR_USDC_ISSUER =
  process.env.NEXT_PUBLIC_STELLAR_USDC_ISSUER || DEFAULT_USDC_ISSUER;

// Bitbundle Stellar Treasury public key (G...)
export const STELLAR_TREASURY_ADDRESS =
  process.env.NEXT_PUBLIC_STELLAR_TREASURY || "";

export function isStellarTreasuryConfigured(): boolean {
  return (
    !!STELLAR_TREASURY_ADDRESS &&
    StrKey.isValidEd25519PublicKey(STELLAR_TREASURY_ADDRESS)
  );
}

export function isValidStellarAddress(addr: string): boolean {
  try {
    return StrKey.isValidEd25519PublicKey(addr);
  } catch {
    return false;
  }
}

export function getStellarServer(): Horizon.Server {
  return new Horizon.Server(STELLAR_HORIZON_URL);
}

export function getStellarAsset(assetType: StellarPaymentAsset): Asset {
  if (assetType === "XLM") {
    return Asset.native();
  }
  return new Asset("USDC", STELLAR_USDC_ISSUER);
}

export function getStellarTxUrl(txHash: string): string {
  // Handle multi-item suffix like "<64-char-hash>-0"
  const cleanHash = txHash.split("-")[0];
  if (cleanHash.startsWith("0x")) {
    return `https://etherscan.io/tx/${cleanHash}`;
  }
  return `${STELLAR_EXPLORER_BASE}/tx/${cleanHash}`;
}

/**
 * Fetches approximate live XLM/USD price for calculating XLM payment amounts.
 * Falls back to a safe default if offline or rate-limited.
 */
export async function fetchXlmUsdRate(): Promise<number> {
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd",
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = (await res.json()) as { stellar?: { usd?: number } };
      if (data.stellar?.usd && data.stellar.usd > 0) {
        return data.stellar.usd;
      }
    }
  } catch {
    // fallback below
  }
  return 0.25; // fallback XLM/USD rate
}

export interface SendStellarPaymentParams {
  sourceAddress: string;
  amountUsd: number;
  asset: StellarPaymentAsset;
  memo?: string;
  xlmUsdRate?: number;
}

export interface SendStellarPaymentResult {
  hash: string;
  ledger: number;
  amountPaid: string;
  asset: StellarPaymentAsset;
}

/**
 * Builds, signs (via Freighter), and submits a Stellar payment transaction
 * to the Bitbundle treasury address.
 */
export async function sendStellarPayment(
  params: SendStellarPaymentParams
): Promise<SendStellarPaymentResult> {
  const { sourceAddress, amountUsd, asset, memo = "Bitbundle", xlmUsdRate } = params;

  if (!isStellarTreasuryConfigured()) {
    throw new Error(
      "Stellar treasury address is not configured. Set NEXT_PUBLIC_STELLAR_TREASURY in .env.local."
    );
  }

  if (!isValidStellarAddress(sourceAddress)) {
    throw new Error("Invalid Stellar wallet address.");
  }

  const { signTransaction } = await import("@stellar/freighter-api");
  const server = getStellarServer();

  // Compute Stellar payment amount (max 7 decimal places on Stellar)
  let rawAmount = amountUsd;
  if (asset === "XLM") {
    const rate = xlmUsdRate && xlmUsdRate > 0 ? xlmUsdRate : await fetchXlmUsdRate();
    rawAmount = amountUsd / rate;
  }
  const amountStr = Math.max(rawAmount, 0.0000001).toFixed(7);

  // Load source account sequence number from Horizon
  let account: Horizon.AccountResponse;
  try {
    account = await server.loadAccount(sourceAddress);
  } catch {
    throw new Error(
      STELLAR_NETWORK === "testnet"
        ? "Your Stellar Testnet account is not funded yet. Fund it via Freighter or Stellar Friendbot."
        : "Your Stellar account could not be found on mainnet."
    );
  }

  const stellarAsset = getStellarAsset(asset);
  const safeMemo = memo.slice(0, 28);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.payment({
        destination: STELLAR_TREASURY_ADDRESS,
        asset: stellarAsset,
        amount: amountStr,
      })
    )
    .addMemo(Memo.text(safeMemo))
    .setTimeout(180)
    .build();

  const signed = await signTransaction(tx.toXDR(), {
    networkPassphrase: STELLAR_NETWORK_PASSPHRASE,
    address: sourceAddress,
  });

  if (signed.error) {
    throw new Error(signed.error.message || "Transaction rejected in Freighter wallet.");
  }

  if (!signed.signedTxXdr) {
    throw new Error("No signed transaction returned from Freighter.");
  }

  const signedTx = TransactionBuilder.fromXDR(
    signed.signedTxXdr,
    STELLAR_NETWORK_PASSPHRASE
  );

  const result = await server.submitTransaction(signedTx);

  return {
    hash: result.hash,
    ledger: result.ledger,
    amountPaid: amountStr,
    asset,
  };
}

export interface VerifyStellarPaymentResult {
  verified: boolean;
  reason?: string;
}

/**
 * Server-side verification of a Stellar transaction hash against Horizon.
 * Checks that the transaction succeeded and includes a payment to the treasury.
 */
export async function verifyStellarPayment(
  txHash: string
): Promise<VerifyStellarPaymentResult> {
  const cleanHash = txHash.split("-")[0].trim();

  // If treasury isn't configured yet or this is a local demo hash, skip strict Horizon check
  if (!isStellarTreasuryConfigured() || cleanHash.startsWith("SIM-")) {
    return { verified: true };
  }

  // Stellar tx hashes are 64 hex characters
  if (!/^[a-fA-F0-9]{64}$/.test(cleanHash)) {
    return { verified: false, reason: "Invalid Stellar transaction hash format." };
  }

  try {
    const server = getStellarServer();
    const tx = await server.transactions().transaction(cleanHash).call();

    if (!tx.successful) {
      return { verified: false, reason: "Stellar transaction failed on-chain." };
    }

    const ops = await server.operations().forTransaction(cleanHash).call();
    const matchingPayment = ops.records.find((op) => {
      if (op.type !== "payment") return false;
      const paymentOp = op as Horizon.ServerApi.PaymentOperationRecord;
      return paymentOp.to === STELLAR_TREASURY_ADDRESS && Number(paymentOp.amount) > 0;
    });

    if (!matchingPayment) {
      return {
        verified: false,
        reason: "Transaction did not send a valid payment to the Bitbundle Stellar treasury.",
      };
    }

    return { verified: true };
  } catch (err) {
    console.warn("[Stellar Verify] Horizon check error:", err);
    return {
      verified: false,
      reason: "Could not verify Stellar transaction on Horizon.",
    };
  }
}

