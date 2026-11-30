import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { enqueueAirtimeFulfillment } from "@/lib/queue";
import { sendReceiptEmail } from "@/lib/resend";
import { verifyStellarPayment } from "@/lib/stellar";

export const dynamic = "force-dynamic";

/**
 * POST /api/topup
 * Creates a new airtime order after blockchain payment is verified.
 *
 * Body: { network, phoneNumber, amountNgn, amountUsdt, txHash }
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("bb-session")?.value;

    let userId = "guest";
    if (sessionCookie) {
      try {
        const session = JSON.parse(sessionCookie) as { userId: string; address: string };
        userId = session.userId || "guest";
      } catch {
        userId = "guest";
      }
    }

    const {
      network,
      phoneNumber,
      amountNgn,
      amountUsdt,
      txHash,
      email,
      countryCode,
      currency,
      topupType,
      dataPlanName,
    } = (await request.json()) as {
      network: string;
      phoneNumber: string;
      amountNgn: number;
      amountUsdt: number;
      txHash: string;
      email?: string;
      countryCode?: string;
      currency?: string;
      topupType?: "airtime" | "data";
      dataPlanName?: string;
    };

    // Basic validation
    if (!network || !phoneNumber || !amountNgn || !txHash) {
      return Response.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (amountNgn > 10000) {
      return Response.json(
        { error: "Maximum airtime purchase is 10,000 NGN" },
        { status: 400 }
      );
    }

    // Verify Stellar payment on Horizon when treasury is configured
    const verification = await verifyStellarPayment(txHash);
    if (!verification.verified) {
      return Response.json(
        { error: verification.reason || "Stellar payment verification failed" },
        { status: 402 }
      );
    }

    const fallbackOrderId = `BB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

    const sendDirectReceipt = async (orderRef: string) => {
      if (!email) return;
      try {
        await sendReceiptEmail({
          to: email,
          orderRef,
          network,
          phone: phoneNumber,
          amountNgn,
          amountUsdt,
          txHash,
          countryCode,
          currency,
          topupType,
          dataPlanName,
        });
      } catch (mailErr) {
        console.warn("[Topup] Receipt email failed:", mailErr);
      }
    };

    try {
      const supabase = await createSupabaseAdminClient();

      // Prevent duplicate orders for same tx hash and phone number
      const { data: existing } = await supabase
        .from("orders")
        .select("id")
        .eq("tx_hash", txHash)
        .eq("phone_number", phoneNumber)
        .single();

      if (existing) {
        return Response.json({ error: "Order already exists for this transaction" }, { status: 409 });
      }

      // Create order in DB
      const { data: order, error: orderError } = await supabase
        .from("orders")
        .insert({
          user_id: userId,
          network,
          phone_number: phoneNumber,
          amount_ngn: amountNgn,
          amount_usdt: amountUsdt,
          tx_hash: txHash,
          email: email || null,
          status: "pending",
        })
        .select("id")
        .single();

      if (orderError) {
        console.error("[Topup] Order creation error:", orderError);
        await sendDirectReceipt(fallbackOrderId);
        return Response.json({ ok: true, orderId: fallbackOrderId }, { status: 201 });
      }

      // Enqueue fulfillment job if queue is ready
      try {
        await enqueueAirtimeFulfillment({
          orderId: order.id,
          network,
          phoneNumber,
          amountNgn,
          amountUsdt,
          txHash,
          userEmail: email,
          countryCode,
          currency,
          topupType,
          dataPlanName,
        });
      } catch (qErr) {
        console.warn("[Topup] Queue unavailable, sending receipt directly:", qErr);
        await sendDirectReceipt(order.id);
      }

      return Response.json({ ok: true, orderId: order.id }, { status: 201 });
    } catch (dbErr) {
      console.warn("[Topup] Database unavailable, proceeding with confirmation:", dbErr);
      await sendDirectReceipt(fallbackOrderId);
      return Response.json({ ok: true, orderId: fallbackOrderId }, { status: 201 });
    }
  } catch (err) {
    console.error("[Topup] Error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
