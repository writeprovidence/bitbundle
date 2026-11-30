import { Resend } from "resend";

export function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.includes("your_resend_api_key")) {
    return null;
  }
  return new Resend(apiKey);
}

// Fallback placeholder key prevents top-level errors during Next.js build / page data collection
export const resend = new Resend(process.env.RESEND_API_KEY || "re_build_placeholder");

export interface ReceiptEmailParams {
  to: string;
  orderRef: string;
  network: string;
  phone: string;
  amountNgn: number;
  amountUsdt: number;
  txHash: string;
  countryCode?: string;
  currency?: string;
  topupType?: "airtime" | "data";
  dataPlanName?: string;
}

const DIAL_CODES: Record<string, string> = {
  NG: "234",
  GH: "233",
  ZA: "27",
  KE: "254",
  UG: "256",
  TZ: "255",
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  GHS: "GH₵",
  ZAR: "R",
  KES: "KSh ",
  UGX: "USh ",
  TZS: "TSh ",
};

const COUNTRY_CURRENCIES: Record<string, string> = {
  NG: "NGN",
  GH: "GHS",
  ZA: "ZAR",
  KE: "KES",
  UG: "UGX",
  TZ: "TZS",
};

function formatPhone(phone: string, countryCode?: string): string {
  const trimmed = phone.trim();
  if (trimmed.startsWith("+")) return trimmed;

  let clean = trimmed.replace(/\D/g, "");
  const dialCode = DIAL_CODES[(countryCode || "NG").toUpperCase()] ?? "234";

  if (clean.startsWith("0")) {
    clean = dialCode + clean.substring(1);
  } else if (!clean.startsWith(dialCode)) {
    clean = dialCode + clean;
  }

  return `+${clean}`;
}

export async function sendReceiptEmail(params: ReceiptEmailParams) {
  const client = getResend();
  if (!client) {
    console.warn("[Resend] RESEND_API_KEY is not configured; skipping receipt email.");
    return null;
  }

  const {
    to,
    orderRef,
    network,
    phone,
    amountNgn,
    amountUsdt,
    txHash,
    countryCode = "NG",
    currency,
    topupType = "airtime",
    dataPlanName,
  } = params;

  const resolvedCurrency = currency || COUNTRY_CURRENCIES[countryCode.toUpperCase()] || "NGN";
  const symbol = CURRENCY_SYMBOLS[resolvedCurrency] || `${resolvedCurrency} `;
  const formattedPhone = formatPhone(phone, countryCode);
  const formattedLocalAmount = `${symbol}${amountNgn.toLocaleString()}`;
  const isData = topupType === "data";
  const productLabel = isData ? "Data bundle" : "Airtime";

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${productLabel} Receipt — Bitbundle</title>
      </head>
      <body style="font-family: system-ui, sans-serif; background: #f9fafb; padding: 24px; color: #111;">
        <div style="max-width: 480px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 32px; border: 1px solid #e5e7eb;">
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 24px;">
            <div style="width: 28px; height: 28px; background: #22c55e; border-radius: 8px; display: flex; align-items: center; justify-content: center;">
              <span style="color: #fff; font-size: 16px;">⚡</span>
            </div>
            <span style="font-weight: 800; font-size: 18px; color: #111;">Bitbundle</span>
          </div>

          <h1 style="font-size: 20px; font-weight: 700; margin: 0 0 4px;">${productLabel} delivered ✓</h1>
          <p style="color: #6b7280; font-size: 14px; margin: 0 0 24px;">Your ${productLabel.toLowerCase()} top-up was successful.</p>

          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Order ref</td><td style="padding: 8px 0; font-weight: 600; text-align: right;">${orderRef}</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Type</td><td style="padding: 8px 0; font-weight: 600; text-align: right;">${isData && dataPlanName ? dataPlanName : productLabel}</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Network</td><td style="padding: 8px 0; font-weight: 600; text-align: right;">${network.toUpperCase()}</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Phone</td><td style="padding: 8px 0; font-weight: 600; text-align: right;">${formattedPhone}</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Amount (${resolvedCurrency})</td><td style="padding: 8px 0; font-weight: 600; text-align: right;">${formattedLocalAmount}</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6;">Paid (USDT)</td><td style="padding: 8px 0; font-weight: 700; color: #16a34a; text-align: right;">${amountUsdt} USDT</td></tr>
            <tr><td style="padding: 8px 0; color: #6b7280; border-top: 1px solid #f3f4f6; word-break: break-all;">Tx hash</td><td style="padding: 8px 0; font-size: 11px; text-align: right; word-break: break-all;">${txHash.slice(0, 20)}…</td></tr>
          </table>

          <p style="font-size: 12px; color: #9ca3af; margin-top: 24px; border-top: 1px solid #f3f4f6; padding-top: 16px;">
            © ${new Date().getFullYear()} Bitbundle. If you did not make this purchase, please contact support immediately.
          </p>
        </div>
      </body>
    </html>
  `;

  return client.emails.send({
    from: "Bitbundle <receipts@bitbundle.xyz>",
    to,
    subject: `${productLabel} receipt — ${formattedLocalAmount} top-up confirmed`,
    html,
  });
}
