
const express = require("express");
const axios = require("axios");
const cors = require("cors");
const crypto = require("crypto");

const app = express();

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(cors());

app.use(
    "/paylor-callback",
    express.raw({ type: "*/*" })
);

app.use(express.json());

// ==========================================
// HOME / HEALTH
// ==========================================

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Mshwarii backend is running"
    });
});

app.get("/health", (req, res) => {
    res.json({
        success: true,
        service: "Mshwarii Backend",
        paymentGateway: "Paylor",
        status: "online"
    });
});

// ==========================================
// PAYLOR STK PUSH
// ==========================================

app.post("/stk-push", async (req, res) => {
    try {
        let { phone, amount } = req.body;

        if (!phone || amount === undefined || amount === null || amount === "") {
            return res.status(400).json({
                success: false,
                message: "Phone number and amount are required"
            });
        }

        phone = String(phone).replace(/\s+/g, "");

        if (phone.startsWith("+254")) {
            phone = phone.substring(1);
        }

        if (phone.startsWith("0")) {
            phone = "254" + phone.substring(1);
        }

        if (!/^254[17]\d{8}$/.test(phone)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Kenyan phone number"
            });
        }

        const numericAmount = Number(amount);

        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment amount"
            });
        }

        if (!process.env.PAYLOR_API_KEY ||
            !process.env.PAYLOR_CHANNEL_ID ||
            !process.env.BACKEND_URL) {
            return res.status(500).json({
                success: false,
                message: "Payment service is not fully configured"
            });
        }

        const reference =
            "MSHWARII-" +
            Date.now() +
            "-" +
            crypto.randomBytes(3).toString("hex").toUpperCase();

        const callbackUrl =
            `${process.env.BACKEND_URL}/paylor-callback`;

        const response = await axios.post(
            "https://api.paylorke.com/api/v1/merchants/payments/stk-push",
            {
                phone,
                amount: numericAmount,
                reference,
                channelId: process.env.PAYLOR_CHANNEL_ID,
                description: "Mshwarii Service Payment",
                callbackUrl
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYLOR_API_KEY}`,
                    "Content-Type": "application/json",
                    Accept: "application/json",
                    "Idempotency-Key": reference
                },
                timeout: 30000
            }
        );

        const transactionId =
            response.data?.transactionId ||
            response.data?.id ||
            response.data?.data?.transactionId ||
            response.data?.data?.id;

        if (!transactionId) {
            return res.status(502).json({
                success: false,
                message: "Paylor did not return a transaction ID"
            });
        }

        return res.json({
            success: true,
            paid: false,
            transactionId,
            checkout_request_id: transactionId,
            reference,
            amount: numericAmount,
            status: response.data?.status || "PENDING"
        });

    } catch (error) {
        console.error(
            "Paylor STK error:",
            error.response?.data || error.message
        );

        return res.status(error.response?.status || 500).json({
            success: false,
            message: "Payment request failed"
        });
    }
});

// ==========================================
// PAYLOR WEBHOOK
// ==========================================

app.post("/paylor-callback", (req, res) => {
    try {
        const signature = req.headers["x-webhook-signature"];
        const secret = process.env.PAYLOR_WEBHOOK_SECRET;

        if (!signature || !secret) {
            return res.status(401).json({
                success: false,
                message: "Webhook authentication unavailable"
            });
        }

        const expectedSignature = crypto
            .createHmac("sha256", secret)
            .update(req.body)
            .digest("hex");

        const received = Buffer.from(String(signature));
        const expected = Buffer.from(expectedSignature);

        if (
            received.length !== expected.length ||
            !crypto.timingSafeEqual(received, expected)
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid webhook signature"
            });
        }

        const payment = JSON.parse(req.body.toString("utf8"));
        const transaction = payment.transaction || {};

        console.log("Mshwarii Paylor callback:", {
            event: payment.event,
            transactionId: transaction.id,
            reference: transaction.reference,
            amount: transaction.amount,
            status: transaction.status
        });

        // Persist and process verified events in a database
        // before enabling customer delivery automation.

        return res.status(200).json({
            success: true
        });

    } catch (error) {
        console.error("Webhook error:", error.message);

        return res.status(500).json({
            success: false
        });
    }
});

// ==========================================
// PAYMENT STATUS
// ==========================================

app.post("/payment-status", async (req, res) => {
    try {
        const transactionId =
            req.body?.transactionId ||
            req.body?.checkout_request_id ||
            req.body?.transaction_id ||
            req.query?.transactionId;

        if (!transactionId) {
            return res.status(400).json({
                success: false,
                message: "transactionId is required"
            });
        }

        if (!process.env.PAYLOR_API_KEY) {
            return res.status(500).json({
                success: false,
                message: "Payment service is not configured"
            });
        }

        const response = await axios.get(
            `https://api.paylorke.com/api/v1/merchants/payments/transactions/${encodeURIComponent(transactionId)}`,
            {
                headers: {
                    Authorization: `Bearer ${process.env.PAYLOR_API_KEY}`,
                    Accept: "application/json"
                },
                timeout: 20000
            }
        );

        const paymentStatus =
            response.data?.status ||
            response.data?.data?.status ||
            response.data?.transaction?.status ||
            response.data?.payment?.status ||
            response.data?.result?.status ||
            "PENDING";

        return res.json({
            success: true,
            status: String(paymentStatus).toUpperCase()
        });

    } catch (error) {
        console.error(
            "Payment status error:",
            error.response?.data || error.message
        );

        return res.status(error.response?.status || 500).json({
            success: false,
            message: "Unable to check payment status"
        });
    }
});

// ==========================================
// SERVER
// ==========================================

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Mshwarii backend running on port ${PORT}`);
});
