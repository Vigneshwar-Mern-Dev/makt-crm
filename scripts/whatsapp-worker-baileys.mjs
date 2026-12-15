import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import "dotenv/config";
import pino from "pino";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  getAggregateVotesInPollMessage,
  useMultiFileAuthState as loadMultiFileAuthState,
} from "@whiskeysockets/baileys";

const POLL_OPTION_TO_LANGUAGE = {
  "Tamil (தமிழ்)": "Tamil",
  English: "English",
  "Hindi (हिंदी)": "Hindi",
  "Kannada (ಕನ್ನಡ)": "Kannada",
  "Telugu (తెలుగు)": "Telugu",
};
const sentPolls = new Map();

function pollJsonReplacer(_key, value) {
  if (value instanceof Uint8Array) {
    return { __type: "Uint8Array", data: Buffer.from(value).toString("base64") };
  }
  if (value && value.type === "Buffer" && Array.isArray(value.data)) {
    return { __type: "Uint8Array", data: Buffer.from(value.data).toString("base64") };
  }
  return value;
}

function pollJsonReviver(_key, value) {
  if (value && typeof value === "object" && value.__type === "Uint8Array" && typeof value.data === "string") {
    return Buffer.from(value.data, "base64");
  }
  return value;
}

function getPollsFilePath() {
  return path.join(AUTH_DIR, "sent-polls.json");
}

function loadSentPolls() {
  try {
    const filePath = getPollsFilePath();
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, "utf8");
    const entries = JSON.parse(raw, pollJsonReviver);
    if (Array.isArray(entries)) {
      for (const [pollId, entry] of entries) {
        if (pollId && entry?.message && entry?.phone) {
          sentPolls.set(pollId, entry);
        }
      }
      console.log(`[poll] Loaded ${sentPolls.size} saved poll(s) from disk.`);
    }
  } catch (err) {
    console.warn("[poll] Failed to load saved polls:", err.message);
  }
}

function saveSentPolls() {
  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    fs.writeFileSync(
      getPollsFilePath(),
      JSON.stringify(Array.from(sentPolls.entries()), pollJsonReplacer),
      "utf8",
    );
  } catch (err) {
    console.warn("[poll] Failed to save polls:", err.message);
  }
}

function forgetPoll(pollId) {
  if (sentPolls.delete(pollId)) {
    saveSentPolls();
  }
}

const CRM_BASE_URL = (process.env.CRM_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const BRIDGE_TOKEN = process.env.WHATSAPP_BRIDGE_TOKEN;
const ACCOUNT_ID = process.env.WHATSAPP_ACCOUNT_ID || undefined;
const POLL_MS = Number.parseInt(process.env.WHATSAPP_POLL_MS || "5000", 10);
const SEND_TYPING = process.env.WHATSAPP_SEND_TYPING !== "false";
const VIDEO_PATH =
  process.env.WHATSAPP_VIDEO_PATH || path.join(process.cwd(), "public", "media", "intro.mp4");

if (!BRIDGE_TOKEN) {
  console.error("WHATSAPP_BRIDGE_TOKEN is required.");
  process.exit(1);
}

const AUTH_DIR = path.join(process.cwd(), ".baileys_auth", ACCOUNT_ID || "default");
const logger = pino({ level: "silent" });

let sock = null;
let ready = false;
let shuttingDown = false;
let loopRunning = false;
const seenInboundMsgIds = new Set();

function rememberInboundMsgId(msgId) {
  if (!msgId) return false;
  if (seenInboundMsgIds.has(msgId)) return true;
  seenInboundMsgIds.add(msgId);
  if (seenInboundMsgIds.size > 500) {
    const oldest = seenInboundMsgIds.keys().next().value;
    if (oldest) seenInboundMsgIds.delete(oldest);
  }
  return false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(minSeconds, maxSeconds) {
  const min = Math.max(30, Number(minSeconds) || 120);
  const max = Math.max(min, Number(maxSeconds) || 180);
  return Math.floor((min + Math.random() * (max - min)) * 1000);
}

function toDigits(phone) {
  return String(phone || "").replace(/\D/g, "");
}

function shouldAttachMedia(messageText) {
  if (!VIDEO_PATH || !fs.existsSync(VIDEO_PATH)) return false;
  const text = String(messageText || "").toLowerCase();
  // Only attach the Tamil intro.mp4 video for the Tamil language template
  return text.includes("?lang=ta") && text.includes("intro video");
}

async function postBridge(payload) {
  const response = await fetch(`${CRM_BASE_URL}/api/whatsapp/bridge`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-whatsapp-bridge-token": BRIDGE_TOKEN,
    },
    body: JSON.stringify({ accountId: ACCOUNT_ID, ...payload }),
  });

  if (!response.ok) {
    throw new Error(`Bridge update failed: ${response.status}`);
  }
}

async function getOutboxLead() {
  const url = new URL(`${CRM_BASE_URL}/api/whatsapp/outbox`);
  if (ACCOUNT_ID) {
    url.searchParams.set("accountId", ACCOUNT_ID);
  }
  const response = await fetch(url.toString(), {
    headers: { "x-whatsapp-bridge-token": BRIDGE_TOKEN },
  });
  if (!response.ok) {
    throw new Error(`Outbox fetch failed: ${response.status}`);
  }
  return response.json();
}

async function postOutboxResult(leadId, ok, error = null, errorType = null, providerMessageId = null) {
  const response = await fetch(`${CRM_BASE_URL}/api/whatsapp/outbox`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-whatsapp-bridge-token": BRIDGE_TOKEN,
    },
    body: JSON.stringify({ leadId, ok, error, errorType, providerMessageId }),
  });
  if (!response.ok) {
    throw new Error(`Outbox result failed: ${response.status}`);
  }
}

async function postInboxReply(phone, message) {
  try {
    const response = await fetch(`${CRM_BASE_URL}/api/whatsapp/inbox`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-whatsapp-bridge-token": BRIDGE_TOKEN,
      },
      body: JSON.stringify({
        accountId: ACCOUNT_ID,
        phone,
        message,
        receivedAt: new Date().toISOString(),
      }),
    });
    if (response.ok) {
      console.log(`[inbox] Received reply from ${phone}: "${String(message).slice(0, 40)}"`);
    }
  } catch (err) {
    console.warn("[inbox] Failed to forward reply:", err.message);
  }
}

async function postAck(providerMessageId, ack) {
  try {
    await fetch(`${CRM_BASE_URL}/api/whatsapp/ack`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-whatsapp-bridge-token": BRIDGE_TOKEN,
      },
      body: JSON.stringify({
        accountId: ACCOUNT_ID,
        providerMessageId,
        ack,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch {
    // Non-critical telemetry
  }
}

async function processOutboxOnce() {
  if (!ready || !sock) return { hasWork: false };

  let currentLeadId = null;
  try {
    const outbox = await getOutboxLead();
    if (!outbox?.lead) {
      return { hasWork: false };
    }

    currentLeadId = outbox.lead.id;
    const digits = toDigits(outbox.lead.phone);
    if (digits.length < 10 || digits.length > 13) {
      await postOutboxResult(
        currentLeadId,
        false,
        `Invalid phone number: ${outbox.lead.phone}`,
        "INVALID_NUMBER",
      );
      return { hasWork: true };
    }

    // Instant 2-4s delay for customer-initiated bot replies / form confirmations;
    // normal 120-180s anti-ban delay for cold/auto call outreach.
    const delayMs = outbox.lead.isUrgentReply
      ? Math.floor((2 + Math.random() * 2) * 1000)
      : randomDelay(
          outbox.account?.minDelaySeconds ?? outbox.settings?.minDelaySeconds,
          outbox.account?.maxDelaySeconds ?? outbox.settings?.maxDelaySeconds,
        );
    console.log(
      `[baileys] Waiting ${Math.round(delayMs / 1000)}s before sending${outbox.lead.isUrgentReply ? " (instant reply)" : ""} to ${outbox.lead.phone}.`,
    );
    await sleep(delayMs);

    if (!ready || !sock) {
      await postOutboxResult(currentLeadId, false, "WhatsApp socket disconnected before send.", "DELIVERY_FAILURE");
      return { hasWork: false };
    }

    // Verify number exists on WhatsApp
    const results = await sock.onWhatsApp(digits);
    const exists = Array.isArray(results) ? results.find((r) => r.exists) : null;
    if (!exists) {
      await postOutboxResult(
        currentLeadId,
        false,
        `Phone number ${outbox.lead.phone} is not registered on WhatsApp.`,
        "NOT_REGISTERED",
      );
      console.warn(`[baileys] ${outbox.lead.phone} is not registered on WhatsApp.`);
      return { hasWork: true };
    }

    const jid = exists.jid;

    // Realistic human-like presence & typing simulation before sending
    if (SEND_TYPING) {
      try {
        await sock.presenceSubscribe(jid).catch(() => {});
        await sock.sendPresenceUpdate("available", jid);
        await sleep(350 + Math.floor(Math.random() * 450));

        const baseMs = outbox.lead.isUrgentReply
          ? Math.min(3200, Math.max(1500, outbox.lead.message.length * 15))
          : Math.min(6500, Math.max(2500, outbox.lead.message.length * 25));
        const jitterMs = Math.floor(Math.random() * 800);
        const typingMs = baseMs + jitterMs;

        await sock.sendPresenceUpdate("composing", jid);
        if (typingMs > 4000) {
          await sleep(Math.floor(typingMs * 0.55));
          // Natural brief pause while reading/thinking, then resume typing
          await sock.sendPresenceUpdate("paused", jid);
          await sleep(400 + Math.floor(Math.random() * 400));
          await sock.sendPresenceUpdate("composing", jid);
          await sleep(Math.floor(typingMs * 0.45));
        } else {
          await sleep(typingMs);
        }
      } catch {
        // Ignore presence errors
      }
    }

    // 1. Send ONE crisp welcome/reply message (Type 1-5 OR Click direct form link — no Poll)
    const textMsg = await sock.sendMessage(jid, { text: outbox.lead.message });
    const sentProviderMessageId = textMsg?.key?.id || null;
    if (SEND_TYPING) {
      await sock.sendPresenceUpdate("paused", jid).catch(() => {});
    }
    console.log(`[baileys] Sent text message to ${outbox.lead.phone} (id=${sentProviderMessageId || "none"}).`);

    // 2. Send RAW playable MP4 Video natively (NO PDF, NO links!)
    if (shouldAttachMedia(outbox.lead.message)) {
      if (VIDEO_PATH && fs.existsSync(VIDEO_PATH)) {
        try {
          if (SEND_TYPING) {
            await sleep(900 + Math.floor(Math.random() * 800));
            await sock.sendPresenceUpdate("composing", jid).catch(() => {});
            await sleep(900 + Math.floor(Math.random() * 600));
          }
          const videoBuffer = fs.readFileSync(VIDEO_PATH);
          await sock.sendMessage(jid, {
            video: videoBuffer,
            mimetype: "video/mp4",
            caption: "ATM Franchise Intro Video",
          });
          console.log(`[baileys] Sent RAW MP4 intro video to ${outbox.lead.phone}.`);
        } catch (vidErr) {
          console.warn(`[baileys] RAW MP4 send failed for ${outbox.lead.phone}:`, vidErr.message);
        }
      }
    }

    if (SEND_TYPING) {
      await sock.sendPresenceUpdate("unavailable", jid).catch(() => {});
    }

    await postOutboxResult(currentLeadId, true, null, null, sentProviderMessageId);
    return { hasWork: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Baileys worker error";
    console.error("[baileys] Error:", message);
    if (currentLeadId) {
      await postOutboxResult(currentLeadId, false, message, "DELIVERY_FAILURE").catch(() => {});
    } else {
      await postBridge({ status: "ERROR", lastError: message }).catch(() => {});
    }
    return { hasWork: false };
  }
}

async function startOutboxLoop() {
  if (loopRunning) return;
  loopRunning = true;
  let lastHeartbeatAt = 0;
  while (!shuttingDown) {
    if (!ready) {
      await sleep(3000);
      continue;
    }
    const now = Date.now();
    if (now - lastHeartbeatAt >= 60_000) {
      lastHeartbeatAt = now;
      await postBridge({ heartbeatOnly: true }).catch(() => {});
    }
    const result = await processOutboxOnce();
    await sleep(result.hasWork ? 5000 : POLL_MS);
  }
}

async function startSocket() {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  loadSentPolls();
  if (sock) {
    try {
      sock.ev.removeAllListeners();
      sock.end?.(undefined);
    } catch {
      // Ignore cleanup errors
    }
    sock = null;
  }
  const { state, saveCreds } = await loadMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

  sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger,
    printQRInTerminal: false,
    browser: ["ATM Franchise CRM", "Chrome", "1.0.0"],
    markOnlineOnConnect: false,
    getMessage: async (key) => {
      if (!key?.id) return undefined;
      return sentPolls.get(key.id)?.message || undefined;
    },
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      ready = false;
      console.log("[baileys] QR received. Open /admin/whatsapp and scan it.");
      await postBridge({ status: "QR_REQUIRED", qrCodeData: qr, lastError: null }).catch(() => {});
    }

    if (connection === "open") {
      ready = true;
      const phone = sock?.user?.id ? sock.user.id.split(":")[0].replace(/\D/g, "") : null;
      console.log(`[baileys] WhatsApp CONNECTED natively (${phone || "unknown"}).`);
      await postBridge({
        status: "CONNECTED",
        phoneNumber: phone,
        qrCodeData: null,
        lastError: null,
      }).catch(() => {});
    }

    if (connection === "close") {
      ready = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      console.warn(`[baileys] Connection closed (code=${statusCode}, loggedOut=${loggedOut}).`);

      if (loggedOut) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        await postBridge({
          status: "QR_REQUIRED",
          qrCodeData: null,
          lastError: "Session logged out. Scan a fresh QR code.",
        }).catch(() => {});
      } else {
        await postBridge({
          status: "DISCONNECTED",
          lastError: `Disconnected (code ${statusCode || "unknown"}). Reconnecting...`,
        }).catch(() => {});
      }

      if (!shuttingDown) {
        await sleep(loggedOut ? 2000 : 5000);
        startSocket().catch((err) => {
          console.error("[baileys] Reconnect failed:", err.message);
        });
      }
    }
  });

  // Forward incoming customer messages to CRM inbox
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      if (msg.key?.id && rememberInboundMsgId(msg.key.id)) continue;
      const rawJid = msg.key.remoteJid || "";
      const altJid = msg.key.remoteJidAlt || "";
      const phoneJid = rawJid.endsWith("@s.whatsapp.net")
        ? rawJid
        : altJid.endsWith("@s.whatsapp.net")
          ? altJid
          : "";
      if (msg.message.pollUpdateMessage) {
        const pollId = msg.message.pollUpdateMessage.pollCreationMessageKey?.id || "unknown";
        console.log(`[poll] Received pollUpdateMessage for poll id=${pollId} (known=${sentPolls.has(pollId)})`);
      }
      if (!phoneJid) continue;
      const phone = `+${phoneJid.replace("@s.whatsapp.net", "").replace(/\D/g, "")}`;
      const text =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        msg.message.imageMessage?.caption ||
        msg.message.videoMessage?.caption ||
        "";
      if (text.trim()) {
        await postInboxReply(phone, text.trim());
      }
    }
  });

  // Forward delivery / read (blue tick) receipts and native Poll votes
  sock.ev.on("messages.update", async (updates) => {
    for (const update of updates) {
      if (!update.key?.id) continue;

      if (update.update?.pollUpdates?.length) {
        if (!sentPolls.has(update.key.id)) {
          console.log(`[poll] Poll update received for unknown poll id=${update.key.id}`);
        } else {
          try {
            const stored = sentPolls.get(update.key.id);
            const votes = getAggregateVotesInPollMessage({
              message: stored.message,
              pollUpdates: update.update.pollUpdates,
            });
            const picked = votes.find((v) => v.voters && v.voters.length > 0);
            const language = picked ? POLL_OPTION_TO_LANGUAGE[picked.name] : null;
            if (language) {
              forgetPoll(update.key.id);
              console.log(`[poll] ${stored.phone} tapped "${language}"`);
              await postInboxReply(stored.phone, language);
            } else {
              console.log(`[poll] Poll update for ${stored.phone} had no matched option:`, JSON.stringify(votes));
            }
          } catch (pollErr) {
            console.warn("[poll] Failed to process poll vote:", pollErr.message);
          }
        }
      }

      if (!update.key?.fromMe) continue;
      const status = update.update?.status;
      if (status === 3) {
        await postAck(update.key.id, 2); // delivered
      } else if (status === 4) {
        await postAck(update.key.id, 3); // read (blue tick)
      }
    }
  });
}

process.on("SIGINT", () => {
  shuttingDown = true;
  process.exit(0);
});
process.on("SIGTERM", () => {
  shuttingDown = true;
  process.exit(0);
});

console.log(`[baileys] Starting native Baileys WhatsApp worker for ${CRM_BASE_URL}...`);
startSocket()
  .then(() => startOutboxLoop())
  .catch((err) => {
    console.error("[baileys] Fatal startup error:", err);
    process.exit(1);
  });
