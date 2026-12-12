import { resolveSpinTax } from "./whatsapp-spintax";

const DEFAULT_MESSAGE = `{Welcome|Hello}! 🙏 *Welcome to ATM Franchise*

{Thank you for calling us|Thank you for your call} {{name}}!

Which language do you prefer? Please reply with a number (1–5):

1️⃣ Tamil (தமிழ்)
2️⃣ English
3️⃣ Hindi (हिंदी)
4️⃣ Kannada (ಕನ್ನಡ)
5️⃣ Telugu (తెలుగు)`;

function resolveSalutation(rawName: string | null | undefined): string {
  const trimmed = String(rawName || "").trim();
  if (!trimmed) return "Sir/Madam";
  const lower = trimmed.toLowerCase();
  if (
    lower === "caller" ||
    lower.startsWith("caller ") ||
    lower === "lead" ||
    lower.startsWith("lead ") ||
    lower.startsWith("unknown") ||
    /^[+\d\s\-()]+$/.test(trimmed)
  ) {
    return "Sir/Madam";
  }
  return trimmed;
}

export function renderWhatsAppMessage(
  template: string | null | undefined,
  name: string,
  formLink: string,
) {
  const selectedTemplate = template?.trim() || DEFAULT_MESSAGE;
  const isLanguagePicker = selectedTemplate.toLowerCase().includes("which language do you prefer");
  const safeName = resolveSalutation(name);
  const withSpinTax = resolveSpinTax(selectedTemplate);
  const rendered = withSpinTax
    .replaceAll("{{name}}", safeName)
    .replaceAll("{{formLink}}", formLink)
    .trim();

  if (isLanguagePicker || !formLink || rendered.includes(formLink)) {
    return rendered;
  }

  return `${rendered}

Please share your details using this secure link:
👉 ${formLink}`;
}
