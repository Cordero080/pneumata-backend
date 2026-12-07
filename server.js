// ---------- IMPORTS ----------
require("dotenv").config();
const express = require("express");
const { Resend } = require("resend");

// ---------- CONFIG ----------
const PORT = 3001;
const AUDIENCE_ID = "c33f69d9-fe11-4254-9ecc-dfabe1f809a9";

// Shape check only: something, @, something, dot, something.
// Rejects "a@b". Does NOT prove the mailbox exists.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX_LENGTH = 254; // longest address allowed by the email spec

// Domains reserved by IANA so they can never receive mail (RFC 2606/6761).
// "player@example.com" is correctly formed, so only this list catches it.
const UNDELIVERABLE_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test",
  "invalid",
  "localhost",
]);

// One visitor gets 3 signups per hour. A real subscriber needs one.
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

// ---------- HELPERS ----------

// In-memory, so it resets whenever Render restarts the service.
// Enough to stop a crawler hammering the endpoint; not a shared store.
const submissionTimesByIp = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const recentSubmissions = (submissionTimesByIp.get(ip) || []).filter(
    (time) => now - time < RATE_LIMIT_WINDOW_MS,
  );

  if (recentSubmissions.length >= RATE_LIMIT_MAX) {
    submissionTimesByIp.set(ip, recentSubmissions);
    return true;
  }

  recentSubmissions.push(now);
  submissionTimesByIp.set(ip, recentSubmissions);
  return false;
}

// Returns null when the address is acceptable, otherwise the reason to reject.
function findEmailProblem(email) {
  if (typeof email !== "string") return "Email required";

  const trimmed = email.trim().toLowerCase();
  if (!trimmed) return "Email required";
  if (trimmed.length > EMAIL_MAX_LENGTH) return "Email is too long";
  if (!EMAIL_SHAPE.test(trimmed)) return "That does not look like an email address";

  const domain = trimmed.split("@")[1];
  if (UNDELIVERABLE_DOMAINS.has(domain)) {
    return "That domain cannot receive mail";
  }

  return null;
}

// ---------- MAIN ----------
const app = express();
const resend = new Resend(process.env.RESEND_API_KEY);

// Render puts a proxy in front of this service, so req.ip would otherwise
// be the proxy's address and every visitor would share one rate limit.
app.set("trust proxy", 1);

app.use(express.json({ limit: "10kb" }));
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  next();
});

app.post("/subscribe", async (req, res) => {
  try {
    if (isRateLimited(req.ip)) {
      console.warn("Rate limited:", req.ip);
      return res.status(429).json({ error: "Too many signups. Try again later." });
    }

    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

    const emailProblem = findEmailProblem(email);
    if (emailProblem) {
      console.warn("Rejected signup:", email, "-", emailProblem);
      return res.status(400).json({ error: emailProblem });
    }

    const { error: contactError } = await resend.contacts.create({
      email,
      unsubscribed: false,
      audienceId: AUDIENCE_ID,
    });

    if (contactError) {
      console.error("Contact error:", contactError);
      return res.status(400).json({ error: "Could not complete signup" });
    }

    await resend.emails.send({
      from: "Pneumata <onboarding@resend.dev>",
      to: process.env.TO_EMAIL,
      subject: "New Pneumata subscriber",
      text: `New signup: ${email}`,
    });

    console.log("Subscribed:", email);
    res.json({ success: true });
  } catch (err) {
    // Log the detail, return a generic message — error text can expose internals.
    console.error("Server error:", err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// ---------- START ----------
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
