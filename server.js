import express from "express";
import "dotenv/config";

const app = express();

app.use(express.json());

const PORT = process.env.PORT || 8080;

const PAYPAL_BASE_URL =
process.env.PAYPAL_BASE_URL ||
"https://api-m.sandbox.paypal.com";

async function getPayPalToken() {
const auth = Buffer.from(
`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`
).toString("base64");

const response = await fetch(
`${PAYPAL_BASE_URL}/v1/oauth2/token`,
{
method: "POST",
headers: {
Authorization: `Basic ${auth}`,
"Content-Type": "application/x-www-form-urlencoded"
},
body: "grant_type=client_credentials"
}
);

const data = await response.json();

if (!response.ok) {
throw new Error(JSON.stringify(data));
}

return data.access_token;
}

// Create PayPal Order
app.post("/api/orders", async (req, res) => {
try {
const token = await getPayPalToken();

const response = await fetch(
  `${PAYPAL_BASE_URL}/v2/checkout/orders`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [{
        amount: {
          currency_code: "USD",
          value: "100.00"
        }
      }]
    })
  }
);

const data = await response.json();

if (!response.ok) {
  throw new Error(JSON.stringify(data));
}

res.json(data);
} catch (error) {
console.error(error);
res.status(500).json({
error: "PayPal order creation failed"
});
}
});

// Capture PayPal Payment
app.post("/api/orders/:orderID/capture", async (req, res) => {
try {
const token = await getPayPalToken();

const response = await fetch(
  `${PAYPAL_BASE_URL}/v2/checkout/orders/${req.params.orderID}/capture`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  }
);

const data = await response.json();

if (!response.ok) {
  throw new Error(JSON.stringify(data));
}

res.json(data);
} catch (error) {
console.error(error);
res.status(500).json({
error: "Payment capture failed"
});
}
});

app.get("/", (req, res) => {
res.send("Zayven PayPal Backend Running!");
});

app.get("/health", (req, res) => {
res.json({ status: "OK" });
});

app.listen(PORT, () => {
console.log(`Server running on port ${PORT}`);
});
