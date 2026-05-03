require("dotenv").config();
const express = require("express");
const { Resend } = require("resend");

const app = express();
const resend = new Resend(process.env.RESEND_API_KEY);
const AUDIENCE_ID = "c33f69d9-fe11-4254-9ecc-dfabe1f809a9";

app.use(express.json());
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  next();
});

app.post("/subscribe", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email required" });

    // Add to Resend Audience
    const { error: contactError } = await resend.contacts.create({
      email,
      unsubscribed: false,
      audienceId: AUDIENCE_ID,
    });

    if (contactError) {
      console.error("Contact error:", contactError);
      return res.status(400).json({ error: contactError.message });
    }

    // Notify via email
    await resend.emails.send({
      from: "Pneumata <onboarding@resend.dev>",
      to: process.env.TO_EMAIL,
      subject: "New Pneumata subscriber",
      text: `New signup: ${email}`,
    });

    console.log("Subscribed:", email);
    res.json({ success: true });
  } catch (err) {
    console.error("Server error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(3001, () => console.log("Server running on http://localhost:3001"));
