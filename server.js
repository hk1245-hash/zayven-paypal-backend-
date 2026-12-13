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

// PayPal Browser-Safe Client Token for Card Fields
app.get("/api/paypal/browser-safe-client-token", async (req, res) => {
  try {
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
        body: "grant_type=client_credentials&response_type=client_token&intent=sdk_init"
      }
    );

    const data = await response.json();

    if (!response.ok || !data.access_token) {
      throw new Error(JSON.stringify(data));
    }

    res.json({ accessToken: data.access_token });
  } catch (error) {
    console.error("PayPal client token error:", error.message);
    res.status(500).json({
      error: "Could not create PayPal client token"
    });
  }
});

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

// Shopify connection test
async function getShopifyToken() {
  const shopValue = process.env.SHOPIFY_SHOP?.trim();

  if (!shopValue || !process.env.SHOPIFY_CLIENT_ID || !process.env.SHOPIFY_CLIENT_SECRET) {
    throw new Error("Missing Shopify environment variables");
  }

  const shop = shopValue
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

  const shopDomain = shop.endsWith(".myshopify.com")
    ? shop
    : `${shop}.myshopify.com`;

  const response = await fetch(
    `https://${shopDomain}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: process.env.SHOPIFY_CLIENT_ID,
        client_secret: process.env.SHOPIFY_CLIENT_SECRET
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error_description || data.error || "Shopify authentication failed");
  }

return {
  token: data.access_token,
  shopDomain,
  scopes: data.scope,
  expiresIn: data.expires_in
};
}  

app.get("/api/shopify-test", async (req, res) => {
  try {
    const { token, shopDomain, scopes, expiresIn } = await getShopifyToken();

    const response = await fetch(
      `https://${shopDomain}/admin/api/2026-10/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token
        },
        body: JSON.stringify({
          query: "{ shop { name myshopifyDomain } }"
        })
      }
    );

    const data = await response.json();

    if (!response.ok || data.errors) {
      throw new Error("Shopify API request failed");
    }

    res.json({
      status: "OK",
      shop: data.data.shop.name,
      domain: data.data.shop.myshopifyDomain,
      scopes,
      expiresIn
    });
  } catch (error) {
    console.error("Shopify test failed:", error.message);
    res.status(500).json({
      status: "ERROR",
      message: error.message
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
