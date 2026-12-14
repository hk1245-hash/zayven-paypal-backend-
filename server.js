import express from "express";
import "dotenv/config";

const app = express();
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "https://www.zayvenstores.com");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, x-test-secret");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});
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

// Verify cart prices directly with Shopify
app.post("/api/cart/quote", async (req, res) => {
  try {
    const items = req.body.items;

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return res.status(400).json({ error: "Invalid cart items" });
    }

    const shopifyItems = items.map((item) => {
      const variantId = String(item.variantId || "");
      const quantity = Number(item.quantity);

      if (!/^\d+$/.test(variantId) ||
          !Number.isInteger(quantity) ||
          quantity < 1 || quantity > 100) {
        throw new Error("Invalid product or quantity");
      }

      return {
        id: `gid://shopify/ProductVariant/${variantId}`,
        quantity
      };
    });

    const { token, shopDomain } = await getShopifyToken();

    const response = await fetch(
      `https://${shopDomain}/admin/api/2026-10/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token
        },
        body: JSON.stringify({
          query: `
            query VerifyCart($ids: [ID!]!) {
              nodes(ids: $ids) {
                ... on ProductVariant {
                  id
                  title
                  price
                  availableForSale
                }
              }
              shop {
                currencyCode
              }
            }
          `,
          variables: {
            ids: shopifyItems.map((item) => item.id)
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok || data.errors) {
      throw new Error("Shopify product verification failed");
    }

    const variants = data.data.nodes;

    if (variants.some((variant) => !variant || !variant.availableForSale)) {
      return res.status(400).json({
        error: "A product is unavailable"
      });
    }

    const variantMap = new Map(
      variants.map((variant) => [variant.id, variant])
    );

    let totalCents = 0;

    for (const item of shopifyItems) {
      const variant = variantMap.get(item.id);

      if (!variant) {
        throw new Error("Product variant not found");
      }

      const priceCents = Math.round(Number(variant.price) * 100);
      totalCents += priceCents * item.quantity;
    }

    res.json({
      currency: data.data.shop.currencyCode,
      subtotal: (totalCents / 100).toFixed(2),
      shipping: "0.00",
      tax: "0.00",
      total: (totalCents / 100).toFixed(2)
    });

  } catch (error) {
    console.error("Cart quote failed:", error.message);
    res.status(400).json({
      error: "Could not verify cart prices"
    });
  }
});

// Test Shopify automatic discounts using a Draft Order
app.post("/api/draft-order-discount-test", async (req, res) => {
  
  const expectedSecret = process.env.TEST_SECRET;
  const providedSecret = req.get("x-test-secret");

  if (!expectedSecret || providedSecret !== expectedSecret) {
    return res.status(401).json({
      error: "Unauthorized test request"
    });
  }
  try {
    const items = req.body.items;

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return res.status(400).json({ error: "Invalid cart items" });
    }

    const lineItems = items.map((item) => {
    const variantId = String(item.variantId ?? item.variant_id ?? item.id ?? "");
      const quantity = Number(item.quantity);

     if (!/^[0-9]+$/.test(variantId) ||
          !Number.isInteger(quantity) ||
          quantity < 1 || quantity > 100) {
        throw new Error(JSON.stringify({
          variantId,
          quantity,
          variantValid: /^[0-9]+$/.test(variantId),
          quantityInteger: Number.isInteger(quantity)
       }));
      }

      return {
        variantId: `gid://shopify/ProductVariant/${variantId}`,
        quantity
      };
    });

    const { token, shopDomain } = await getShopifyToken();

    const response = await fetch(
      `https://${shopDomain}/admin/api/2026-10/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token
        },
        body: JSON.stringify({
          query: `
            mutation CreateDiscountTestDraft($input: DraftOrderInput!) {
              draftOrderCreate(input: $input) {
                draftOrder {
                  id
                  name
                  acceptAutomaticDiscounts
                  subtotalPriceSet {
                    shopMoney {
                      amount
                      currencyCode
                    }
                  }
                  totalDiscountsSet {
                    shopMoney {
                      amount
                      currencyCode
                    }
                  }
                  totalPriceSet {
                    shopMoney {
                      amount
                      currencyCode
                    }
                  }
                }
                userErrors {
                  field
                  message
                }
              }
            }
          `,
          variables: {
            input: {
              lineItems,
              acceptAutomaticDiscounts: true
            }
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok || data.errors) {
      throw new Error(JSON.stringify(data.errors || data));
    }

    const result = data.data.draftOrderCreate;

    if (result.userErrors.length > 0 || !result.draftOrder) {
      return res.status(400).json({
        error: "Draft order creation failed",
        details: result.userErrors
      });
    }

    res.json({
      status: "OK",
      draftOrder: result.draftOrder.name,
      automaticDiscountsAccepted:
        result.draftOrder.acceptAutomaticDiscounts,
      subtotal: result.draftOrder.subtotalPriceSet.shopMoney,
      discount: result.draftOrder.totalDiscountsSet.shopMoney,
      total: result.draftOrder.totalPriceSet.shopMoney
    });

  } catch (error) {
    console.error("Draft discount test failed:", error.message);
    res.status(500).json({
      error: "Draft order discount test failed",
      message: error.message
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
