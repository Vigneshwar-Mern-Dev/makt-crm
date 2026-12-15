import "server-only";

import { db } from "./db";
import { queueWhatsAppMessage } from "./whatsapp-lifecycle";
import { WhatsAppLeadStatus } from "./prisma-enums";

export type BotKeywordCategory =
  | "LANG_TAMIL"
  | "LANG_ENGLISH"
  | "LANG_HINDI"
  | "LANG_KANNADA"
  | "LANG_TELUGU"
  | "DNC"
  | "INVESTMENT"
  | "LOCATION"
  | "DOCUMENTS"
  | "COMMISSION"
  | "DETAILS_NUDGE"
  | "URGENT_CALL"
  | "NONE";

export type SupportedLanguage = "Tamil" | "English" | "Hindi" | "Kannada" | "Telugu";

const LANGUAGE_PATTERNS: Array<{ category: BotKeywordCategory; label: SupportedLanguage; patterns: string[] }> = [
  { category: "LANG_TAMIL", label: "Tamil", patterns: ["1", "1️⃣", "tamil", "தமிழ்", "tam"] },
  { category: "LANG_ENGLISH", label: "English", patterns: ["2", "2️⃣", "english", "eng", "en"] },
  { category: "LANG_HINDI", label: "Hindi", patterns: ["3", "3️⃣", "hindi", "हिंदी", "हिन्दी", "hin"] },
  { category: "LANG_KANNADA", label: "Kannada", patterns: ["4", "4️⃣", "kannada", "ಕನ್ನಡ", "kan"] },
  { category: "LANG_TELUGU", label: "Telugu", patterns: ["5", "5️⃣", "telugu", "తెలుగు", "tel"] },
];

export const LANGUAGE_TEMPLATES: Record<SupportedLanguage, string> = {
  Tamil: `வணக்கம் {{name}}! 🙏 *ATM Franchise*-க்கு வரவேற்கிறோம்.

முழு விவரங்களுடன் கூடிய *Intro Video* கீழே இணைக்கப்பட்டுள்ளது:
• *Website:* https://ownatm.in

உங்கள் இடத்தின் தகுதியை சரிபார்க்க கீழே உள்ள லிங்கில் உங்கள் விவரங்களை பதிவு செய்யுங்கள்:
{{formLink}}?lang=ta

📞 உதவிக்கு *TALK* அல்லது முகவரிக்கு *OFFICE* என reply செய்யவும்.
_STOP என reply செய்தால் messages நிறுத்தப்படும்._`,

  English: `Hello {{name}}! 🙏 Welcome to *ATM Franchise*.

Here are our *ATM Franchise* details:
• *Website:* https://ownatm.in

Please share your city & space details here (takes 30 seconds):
{{formLink}}?lang=en

📞 Reply *TALK* for a callback or *OFFICE* for our location.
_Reply STOP anytime to opt out._`,

  Hindi: `नमस्ते {{name}}! 🙏 *ATM Franchise* में आपका स्वागत है।

*ATM Franchise* की जानकारी नीचे दी गई है:
• *Website:* https://ownatm.in

अपने शहर और जगह की पात्रता जांचने के लिए नीचे दिए गए लिंक पर जानकारी भरें:
{{formLink}}?lang=hi

📞 कॉल के लिए *TALK* या पते के लिए *OFFICE* reply करें।
_STOP reply करके कभी भी बंद कर सकते हैं।_`,

  Kannada: `ನಮಸ್ಕಾರ {{name}}! 🙏 *ATM Franchise* ಗೆ ಸುಸ್ವಾಗತ.

*ATM Franchise* ವಿವರಗಳು ಕೆಳಗಿವೆ:
• *Website:* https://ownatm.in

ನಿಮ್ಮ ಸ್ಥಳದ ಅರ್ಹತೆಯನ್ನು ಪರಿಶೀಲಿಸಲು ಕೆಳಗಿನ ಲಿಂಕ್‌ನಲ್ಲಿ ವಿವರಗಳನ್ನು ಸಲ್ಲಿಸಿ:
{{formLink}}?lang=kn

📞 ಕರೆಗಾಗಿ *TALK* ಅಥವಾ ವಿಳಾಸಕ್ಕಾಗಿ *OFFICE* ಎಂದು reply ಮಾಡಿ.
_ನಿಲ್ಲಿಸಲು STOP ಎಂದು reply ಮಾಡಿ._`,

  Telugu: `నమస్కారం {{name}}! 🙏 *ATM Franchise* కు స్వాగతం.

*ATM Franchise* వివరాలు కింద ఉన్నాయి:
• *Website:* https://ownatm.in

మీ ప్రదేశ అర్హతను తనిఖీ చేయడానికి కింది లింక్‌లో మీ వివరాలను నమోదు చేయండి:
{{formLink}}?lang=te

📞 కాల్ కోసం *TALK* లేదా చిరునామా కోసం *OFFICE* అని reply చేయండి.
_ఆపడానికి STOP అని reply చేయండి._`,
};

export function matchLanguageSelection(text: string): { category: BotKeywordCategory; language: SupportedLanguage } | null {
  const normalized = text.toLowerCase().trim();
  const stripped = normalized.replace(/^[#*.\s]+|[.)!\s]+$/g, "");
  for (const entry of LANGUAGE_PATTERNS) {
    if (entry.patterns.includes(normalized) || entry.patterns.includes(stripped)) {
      return { category: entry.category, language: entry.label };
    }
    // Also match inputs like "1.", "option 2", "1 tamil" (but NOT "1 lakh" or "2 months")
    const digit = entry.patterns[0];
    if (
      new RegExp(`^(?:option\\s*)?${digit}[.):\\s]*$`).test(normalized) ||
      (normalized.length <= 24 && entry.patterns.some((p) => p.length > 2 && normalized.includes(p)))
    ) {
      return { category: entry.category, language: entry.label };
    }
  }
  return null;
}

export type BotEvaluationResult = {
  category: BotKeywordCategory;
  handled: boolean;
  replyText?: string;
  reason?: string;
};

// Keyword dictionary supporting both English and Tamil
const KEYWORD_PATTERNS = {
  DNC: [
    "stop",
    "unsubscribe",
    "no",
    "vendam",
    "வேண்டாம்",
    "விலகு",
    "cancel",
    "dont call",
    "don't call",
    "do not call",
  ],
  INVESTMENT: [
    "cost",
    "investment",
    "how much",
    "fees",
    "fee",
    "முதலீடு",
    "விலை",
    "கட்டணம்",
    "amount",
    "charges",
    "expense",
    "rupees",
    "rate",
    "budget",
    "price",
  ],
  LOCATION: [
    "location",
    "office",
    "address",
    "where",
    "இடம்",
    "முகவரி",
    "company",
    "branch",
    "head office",
  ],
  URGENT_CALL: [
    "call me",
    "call now",
    "urgent",
    "speak",
    "அழைக்கவும்",
    "contact me",
    "please call",
    "call immediately",
  ],
  DOCUMENTS: [
    "document",
    "documents",
    "kyc",
    "aadhar",
    "aadhaar",
    "pan card",
    "proof",
    "ஆவணங்கள்",
  ],
  COMMISSION: [
    "commission",
    "income",
    "profit",
    "earning",
    "revenue",
    "monthly rent",
    "வருமானம்",
    "லாபம்",
  ],
  DETAILS_NUDGE: [
    "details",
    "detail",
    "info",
    "information",
    "brochure",
    "interested",
    "send details",
    "விவரம்",
    "தகவல்",
    "அனுப்பு",
  ],
};

export function matchCategory(text: string): BotKeywordCategory {
  const normalized = text.toLowerCase().trim();

  const langMatch = matchLanguageSelection(normalized);
  if (langMatch) {
    return langMatch.category;
  }

  for (const kw of KEYWORD_PATTERNS.DNC) {
    if (
      normalized === kw ||
      normalized.startsWith(`${kw} `) ||
      normalized.endsWith(` ${kw}`) ||
      normalized.includes(` ${kw} `)
    ) {
      return "DNC";
    }
  }

  for (const kw of KEYWORD_PATTERNS.URGENT_CALL) {
    if (normalized.includes(kw)) {
      return "URGENT_CALL";
    }
  }

  for (const kw of KEYWORD_PATTERNS.INVESTMENT) {
    if (normalized.includes(kw)) {
      return "INVESTMENT";
    }
  }

  for (const kw of KEYWORD_PATTERNS.LOCATION) {
    if (normalized.includes(kw)) {
      return "LOCATION";
    }
  }

  for (const kw of KEYWORD_PATTERNS.DOCUMENTS) {
    if (normalized.includes(kw)) {
      return "DOCUMENTS";
    }
  }

  for (const kw of KEYWORD_PATTERNS.COMMISSION) {
    if (normalized.includes(kw)) {
      return "COMMISSION";
    }
  }

  for (const kw of KEYWORD_PATTERNS.DETAILS_NUDGE) {
    if (normalized.includes(kw)) {
      return "DETAILS_NUDGE";
    }
  }

  return "NONE";
}

export const BOT_TEMPLATES = {
  DNC: `You have been successfully unsubscribed from ATM Franchise updates. We will not contact you again. Thank you.`,

  INVESTMENT: `{வணக்கம்|Hi}! 🙏 ATM Franchise முதலீடு விவரங்கள் (Investment Details):

• வணிக இடம் தேவை (Space): 40 முதல் 80 சதுர அடி (தரை தளம்)
• முதலீடு / Security Deposit: ₹3.5L முதல் ₹5.5L வரை
• மாதாந்திர வருமானம்: ₹25,000 முதல் ₹75,000+ வரை (பரிவர்த்தனைகளின் அடிப்படையில்)
• மெஷின் பராமரிப்பு மற்றும் பண நிர்வாகம் அனைத்தும் வங்கி கூட்டாளர்களால் கவனிக்கப்படும்.

எங்கள் நிர்வாகி உங்களை தொடர்பு கொண்டு உங்கள் மாவட்டத்திற்கான சிறப்பு சலுகைகளை விளக்குவார்! 🙏`,

  LOCATION: `{வணக்கம்|Hi}! 🙏 ATM Franchise Head Office:
📍 தமிழ்நாடு (Tamil Nadu, India)
🕒 அலுவலக நேரம்: திங்கள் – சனி, காலை 9:30 முதல் மாலை 6:30 வரை

எங்கள் மேலாளர் உங்களை தொடர்பு கொள்ளும்போது உங்கள் ஊருக்கு அருகிலுள்ள ATM மையங்கள் மற்றும் திட்ட விவரங்களை வழங்குவார். நன்றி!`,

  URGENT_CALL: `{வணக்கம்|Hi}! 🙏 உங்கள் கோரிக்கை [HIGH PRIORITY]-ல் வைக்கப்பட்டுள்ளது. 

எங்கள் மூத்த ATM Franchise அதிகாரி இன்னும் 15–30 நிமிடங்களில் உங்கள் எண்ணை அழைப்பார். தயவுசெய்து உங்கள் அழைப்பை எதிர்நோக்கவும்! நன்றி! 🙏`,

  DOCUMENTS: `{வணக்கம்|Hi}! 🙏 *ATM Franchise* தேவையான ஆவணங்கள் (Required Documents):

• ஆதார் அட்டை (Aadhaar Card) & PAN Card
• வங்கி கணக்கு விவரம் (Bank Passbook / Cancelled Cheque)
• கடை EB Bill மற்றும் வாடகை ஒப்பந்தம் / சொத்து வரி ரசீது

விண்ணப்பிக்க *1–5* (மொழி) reply செய்யவும் அல்லது *TALK* என reply செய்தால் எங்கள் அதிகாரி உங்களை அழைப்பார்! 🙏`,

  COMMISSION: `{வணக்கம்|Hi}! 🙏 *ATM Franchise* வருமான விவரங்கள் (Income & Commission):

• ஒவ்வொரு ATM பரிவர்த்தனைக்கும் (Cash Withdrawal / Balance Enquiry) நிலையான கமிஷன் கிடைக்கும்.
• உங்கள் இடத்தின் மக்கள் நடமாட்டத்தைப் பொறுத்து மாதம் ₹25,000 முதல் ₹75,000+ வரை வருமான வாய்ப்பு உள்ளது.

உங்கள் பகுதிக்கு எவ்வளவு வருமானம் கிடைக்கும் என அறிய *1* (தமிழ் + Video) அல்லது *2* (English) என reply செய்யவும்! 🙏`,

  DETAILS_NUDGE: `{வணக்கம்|Hi}! 🙏 *ATM Franchise* முழு விவரங்களுக்கு கீழே உள்ள எண்ணை reply செய்யவும்:

1️⃣ தமிழ் (Tamil + Intro Video)
2️⃣ English
3️⃣ हिंदी (Hindi)
4️⃣ ಕನ್ನಡ (Kannada)
5️⃣ తెలుగు (Telugu)

அல்லது உங்கள் *பெயர், ஊர், சொந்த/வாடகை கடை* விவரத்தை இங்கேயே reply செய்யலாம்! 🙏`,
};

export async function processInboundBotReply(input: {
  phone: string;
  message: string;
  callLeadId: string;
  accountId?: string | null;
  displayName?: string;
}): Promise<BotEvaluationResult> {
  const { phone, message, callLeadId, accountId, displayName = "Caller" } = input;
  const category = matchCategory(message);

  if (category === "NONE") {
    return { category: "NONE", handled: false, reason: "no_keyword_matched" };
  }

  // 0. Language Selection Handling (1-5: Tamil, English, Hindi, Kannada, Telugu)
  const langMatch = matchLanguageSelection(message);
  if (langMatch) {
    const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
    const recentSameLanguage = await db.callActivity.findFirst({
      where: {
        leadId: callLeadId,
        actionType: "NOTE_ADDED",
        description: `[Bot Language Selected] Customer chose ${langMatch.language}`,
        createdAt: { gte: twelveHoursAgo },
      },
      select: { id: true },
    });

    if (recentSameLanguage) {
      return {
        category: langMatch.category,
        handled: false,
        reason: `duplicate_language_${langMatch.language.toLowerCase()}`,
      };
    }

    const template = LANGUAGE_TEMPLATES[langMatch.language];
    await db.$transaction([
      db.callLead.update({
        where: { id: callLeadId },
        data: { language: langMatch.language },
      }),
      db.callActivity.create({
        data: {
          leadId: callLeadId,
          actionType: "NOTE_ADDED",
          description: `[Bot Language Selected] Customer chose ${langMatch.language}`,
        },
      }),
    ]);

    if (accountId) {
      await queueWhatsAppMessage({
        accountId,
        phone,
        displayName,
        message: template,
        callLeadId,
        source: `bot_lang_${langMatch.language.toLowerCase()}`,
        allowFollowUp: true,
        urgent: true,
      }).catch((err) => {
        console.error("[whatsapp-bot] Failed to queue language reply:", err);
      });
      return { category: langMatch.category, handled: true, replyText: template };
    }

    return { category: langMatch.category, handled: false, reason: "missing_account_id" };
  }

  // 1. DNC Opt-Out Handling
  if (category === "DNC") {
    await db.$transaction([
      db.whatsAppLead.updateMany({
        where: { phone, deletedAt: null },
        data: { status: WhatsAppLeadStatus.DO_NOT_CONTACT },
      }),
      db.callLead.update({
        where: { id: callLeadId },
        data: { status: "CLOSED" },
      }),
      db.callActivity.create({
        data: {
          leadId: callLeadId,
          actionType: "NOTE_ADDED",
          description: `Customer opted out via WhatsApp keyword ("${message.slice(0, 50)}")`,
        },
      }),
    ]);

    if (accountId) {
      await queueWhatsAppMessage({
        accountId,
        phone,
        displayName,
        message: BOT_TEMPLATES.DNC,
        callLeadId,
        source: "bot_dnc_confirm",
        allowFollowUp: true,
        urgent: true,
      }).catch(() => {});
    }

    return { category: "DNC", handled: true, replyText: BOT_TEMPLATES.DNC };
  }

  // Cooldown check: Has the bot already replied to this phone for this category in the last 12 hours?
  const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const recentBotActivity = await db.callActivity.findFirst({
    where: {
      leadId: callLeadId,
      actionType: "NOTE_ADDED",
      description: { startsWith: `[Bot Auto-Reply: ${category}]` },
      createdAt: { gte: twelveHoursAgo },
    },
  });

  if (recentBotActivity) {
    return {
      category,
      handled: false,
      reason: `cooldown_active_for_${category.toLowerCase()}`,
    };
  }

  // 2. Urgent Call Request Handling
  if (category === "URGENT_CALL") {
    await db.$transaction([
      db.callLead.update({
        where: { id: callLeadId },
        data: {
          status: "INTERESTED",
          isImportant: true,
          notes: `[HIGH PRIORITY - URGENT CALL REQUESTED] Customer messaged: "${message}"`,
        },
      }),
      db.callActivity.create({
        data: {
          leadId: callLeadId,
          actionType: "NOTE_ADDED",
          description: `[Bot Auto-Reply: URGENT_CALL] Customer requested urgent callback via WhatsApp. Tagged as HIGH PRIORITY.`,
        },
      }),
    ]);
  } else {
    await db.callActivity.create({
      data: {
        leadId: callLeadId,
        actionType: "NOTE_ADDED",
        description: `[Bot Auto-Reply: ${category}] Customer inquired about ${category.toLowerCase()}`,
      },
    });
  }

  // Queue automated bot reply
  if (accountId) {
    const template = BOT_TEMPLATES[category as keyof typeof BOT_TEMPLATES];
    if (!template) {
      return { category, handled: false, reason: "no_template" };
    }
    await queueWhatsAppMessage({
      accountId,
      phone,
      displayName,
      message: template,
      callLeadId,
      source: `bot_${category.toLowerCase()}`,
      allowFollowUp: true,
      urgent: true,
    }).catch((err) => {
      console.error("[whatsapp-bot] Failed to queue bot reply:", err);
    });

    return { category, handled: true, replyText: template };
  }

  return { category, handled: false, reason: "missing_account_id" };
}
