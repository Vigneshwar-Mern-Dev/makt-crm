import { describe, it, expect } from "vitest";
import { matchCategory, matchLanguageSelection, detectCustomerLanguage, BOT_TEMPLATES, LANGUAGE_TEMPLATES, DOUBT_FORM_CALLBACK_TEMPLATES } from "@/app/lib/whatsapp-bot";
import { renderWhatsAppMessage } from "@/app/lib/whatsapp-message";

describe("Bilingual WhatsApp Auto-Reply Bot Keyword Matcher", () => {
  describe("matchCategory", () => {
    it("matches DNC (Do Not Contact) English and Tamil keywords", () => {
      expect(matchCategory("stop")).toBe("DNC");
      expect(matchCategory("STOP")).toBe("DNC");
      expect(matchCategory("unsubscribe")).toBe("DNC");
      expect(matchCategory("vendam")).toBe("DNC");
      expect(matchCategory("வேண்டாம்")).toBe("DNC");
      expect(matchCategory("விலகு")).toBe("DNC");
      expect(matchCategory("please stop sending messages")).toBe("DNC");
      expect(matchCategory("don't call me")).toBe("DNC");
    });

    it("matches URGENT_CALL keywords and prioritizes call escalation", () => {
      expect(matchCategory("call me please")).toBe("URGENT_CALL");
      expect(matchCategory("urgent")).toBe("URGENT_CALL");
      expect(matchCategory("அழைக்கவும்")).toBe("URGENT_CALL");
      expect(matchCategory("I want to speak with your manager")).toBe("URGENT_CALL");
    });

    it("matches INVESTMENT keywords in English and Tamil", () => {
      expect(matchCategory("how much is the investment?")).toBe("INVESTMENT");
      expect(matchCategory("what is the cost of ATM?")).toBe("INVESTMENT");
      expect(matchCategory("முதலீடு விவரங்கள் என்ன?")).toBe("INVESTMENT");
      expect(matchCategory("கட்டணம் எவ்வளவு?")).toBe("INVESTMENT");
      expect(matchCategory("what is the price")).toBe("INVESTMENT");
    });

    it("matches LOCATION and address inquiries", () => {
      expect(matchCategory("where is your office?")).toBe("LOCATION");
      expect(matchCategory("office address")).toBe("LOCATION");
      expect(matchCategory("உங்கள் முகவரி என்ன?")).toBe("LOCATION");
      expect(matchCategory("இடம் எங்குள்ளது?")).toBe("LOCATION");
    });

    it("matches DOCUMENTS, COMMISSION, and DETAILS_NUDGE inquiries", () => {
      expect(matchCategory("what documents are needed?")).toBe("DOCUMENTS");
      expect(matchCategory("monthly commission and profit?")).toBe("COMMISSION");
      expect(matchCategory("send details please")).toBe("DETAILS_NUDGE");
      expect(matchCategory("interested")).toBe("DETAILS_NUDGE");
    });

    it("returns NONE when no trigger keywords match", () => {
      expect(matchCategory("ok")).toBe("NONE");
      expect(matchCategory("yes")).toBe("NONE");
      expect(matchCategory("thank you")).toBe("NONE");
      expect(matchCategory("12345")).toBe("NONE");
    });
  });

  describe("BOT_TEMPLATES", () => {
    it("contains Tamil and English investment breakdown", () => {
      expect(BOT_TEMPLATES.INVESTMENT).toContain("முதலீடு விவரங்கள்");
      expect(BOT_TEMPLATES.INVESTMENT).toContain("Security Deposit");
    });

    it("contains unsubscribe confirmation for DNC", () => {
      expect(BOT_TEMPLATES.DNC).toContain("unsubscribed");
      expect(BOT_TEMPLATES.DNC).toContain("not contact you again");
    });

    it("contains urgent priority reassurance for URGENT_CALL", () => {
      expect(BOT_TEMPLATES.URGENT_CALL).toContain("HIGH PRIORITY");
      expect(BOT_TEMPLATES.URGENT_CALL).toContain("15–30 நிமிடங்களில்");
      expect(BOT_TEMPLATES.DNC).not.toContain("MAKT");
      expect(BOT_TEMPLATES.INVESTMENT).not.toContain("MAKT");
      expect(BOT_TEMPLATES.LOCATION).not.toContain("MAKT");
    });
  });

  describe("matchLanguageSelection", () => {
    it("matches digits, formatted variants, and language names for all 5 languages", () => {
      expect(matchLanguageSelection("1")?.language).toBe("Tamil");
      expect(matchLanguageSelection("1.")?.language).toBe("Tamil");
      expect(matchLanguageSelection("1 tamil")?.language).toBe("Tamil");
      expect(matchLanguageSelection("2")?.language).toBe("English");
      expect(matchLanguageSelection("option 2")?.language).toBe("English");
      expect(matchLanguageSelection("3")?.language).toBe("Hindi");
      expect(matchLanguageSelection("हिंदी")?.language).toBe("Hindi");
      expect(matchLanguageSelection("4")?.language).toBe("Kannada");
      expect(matchLanguageSelection("5")?.language).toBe("Telugu");
      expect(matchLanguageSelection("telugu")?.language).toBe("Telugu");
      expect(matchLanguageSelection("1 lakh")).toBeNull();
      expect(matchLanguageSelection("2 months")).toBeNull();
      expect(matchLanguageSelection("6")).toBeNull();
      expect(matchLanguageSelection("100")).toBeNull();
      expect(matchLanguageSelection("hello there")).toBeNull();
    });

    it("includes intro video & language-pinned formLink without PDF/EPS in all language templates", () => {
      expect(LANGUAGE_TEMPLATES.Tamil).toContain("{{formLink}}?lang=ta");
      expect(LANGUAGE_TEMPLATES.English).toContain("{{formLink}}?lang=en");
      expect(LANGUAGE_TEMPLATES.Hindi).toContain("{{formLink}}?lang=hi");
      expect(LANGUAGE_TEMPLATES.Kannada).toContain("{{formLink}}?lang=kn");
      expect(LANGUAGE_TEMPLATES.Telugu).toContain("{{formLink}}?lang=te");
      for (const template of Object.values(LANGUAGE_TEMPLATES)) {
        expect(template).not.toContain("MAKT");
        expect(template).not.toContain("EPS");
      }
    });
  });

  describe("detectCustomerLanguage & doubt callback templates", () => {
    it("detects Tamil, Tanglish, Hindi, Kannada, Telugu, and falls back to saved or English", () => {
      expect(detectCustomerLanguage("என் கடையில் ATM வைக்க முடியுமா?")).toBe("Tamil");
      expect(detectCustomerLanguage("evlo space venum bro?")).toBe("Tamil");
      expect(detectCustomerLanguage("मुझे ATM लगवाना है")).toBe("Hindi");
      expect(detectCustomerLanguage("kitna paisa lagega")).toBe("Hindi");
      expect(detectCustomerLanguage("ನನಗೆ ಮಾಹಿತಿ ಬೇಕು")).toBe("Kannada");
      expect(detectCustomerLanguage("వివరాలు పంపండి")).toBe("Telugu");
      expect(detectCustomerLanguage("can i install in village?", "Tamil")).toBe("Tamil");
      expect(detectCustomerLanguage("can i install in village?")).toBe("English");
    });

    it("includes language-pinned formLink in every doubt callback template", () => {
      expect(DOUBT_FORM_CALLBACK_TEMPLATES.Tamil).toContain("{{formLink}}?lang=ta");
      expect(DOUBT_FORM_CALLBACK_TEMPLATES.English).toContain("{{formLink}}?lang=en");
      expect(DOUBT_FORM_CALLBACK_TEMPLATES.Hindi).toContain("{{formLink}}?lang=hi");
      expect(DOUBT_FORM_CALLBACK_TEMPLATES.Kannada).toContain("{{formLink}}?lang=kn");
      expect(DOUBT_FORM_CALLBACK_TEMPLATES.Telugu).toContain("{{formLink}}?lang=te");
    });
  });

  describe("renderWhatsAppMessage", () => {
    it("falls back generic Caller names to Sir/Madam and preserves clickable formLink", () => {
      const rendered = renderWhatsAppMessage(null, "Caller", "https://apply.atmfranchise.in/atm-franchise/abc123token4567");
      expect(rendered).toContain("Sir/Madam");
      expect(rendered).toContain("1️⃣ Tamil");
      expect(rendered).toContain("https://apply.atmfranchise.in/atm-franchise/abc123token4567");
      expect(rendered).not.toContain("MAKT");
    });
  });
});
