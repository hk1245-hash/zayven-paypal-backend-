import express from "express";
import "dotenv/config";

const app = express();

app.use(express.json());

app.get("/", (req, res) => {
res.send("Zayven PayPal Backend is Running!");
});

app.get("/health", (req, res) => {
res.json({ status: "OK" });
});

const PORT = process.env.PORT || 8080;

app.listen(PORT, () => {
console.log(Server running on port ${PORT});
});
