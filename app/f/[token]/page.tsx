"use client";

import { useEffect, useState, use } from "react";
import {
  getFormBrandAction,
  getFormLanguageAction,
  markFormOpenedAction,
  markFormStartedAction,
  submitFormAction,
} from "./actions";

const translations = {
  ta: {
    label: "தமிழ்",
    title: "தொடர்பு விவரங்கள்",
    subtitle: "ATM Franchise பற்றி எங்கள் குழு உங்களுக்கு உதவ கீழே உங்கள் விவரங்களை வழங்கவும்.",
    fullName: "முழு பெயர்",
    namePlaceholder: "எ.கா. ராமேஷ் குமார்",
    city: "நகரம் / இடம்",
    cityPlaceholder: "எ.கா. சென்னை",
    propertyType: "சொத்து வகை",
    ownProperty: "சொந்த சொத்து",
    rentalProperty: "வாடகை சொத்து",
    mapsLocation: "இருப்பிடம் / முகவரி (விருப்பம்)",
    openMaps: "📍 Maps திற",
    useGps: "📍 தற்போதைய இருப்பிடத்தை எடுக்கவும்",
    locatingGps: "இருப்பிடம் பெறுகிறது...",
    gpsSuccess: "இருப்பிடம் இணைக்கப்பட்டது ✓",
    gpsError: "GPS கிடைக்கவில்லை — நகரம்/தெரு பெயரை தட்டச்சு செய்யலாம்.",
    mapsPlaceholder: "மேலே உள்ள GPS பட்டனை அழுத்தவும் அல்லது உங்கள் கடை பகுதி/முகவரியை எழுதவும் (விருப்பம்)...",
    submit: "விவரங்களை சமர்ப்பிக்கவும்",
    submitting: "சமர்ப்பிக்கிறது...",
    thankYou: "நன்றி! 🙏",
    successMessage: "உங்கள் விவரங்கள் வெற்றிகரமாக பெறப்பட்டன. எங்கள் குழு விரைவில் உங்களைத் தொடர்பு கொள்ளும்.",
    required: "*",
    errorDefault: "எதிர்பாராத பிழை ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.",
  },
  en: {
    label: "English",
    title: "Contact Details",
    subtitle: "Please provide your details below so our team can assist you with the ATM Franchise.",
    fullName: "Full Name",
    namePlaceholder: "e.g. Ramesh Kumar",
    city: "City / Location",
    cityPlaceholder: "e.g. Chennai",
    propertyType: "Property Type",
    ownProperty: "Own Property",
    rentalProperty: "Rental Property",
    mapsLocation: "Shop Location / Area (Optional)",
    openMaps: "📍 Open Maps",
    useGps: "📍 Use My Current Location",
    locatingGps: "Getting location...",
    gpsSuccess: "Location attached ✓",
    gpsError: "Location blocked — you can type your area/landmark or leave blank.",
    mapsPlaceholder: "Tap the GPS button above, paste Maps link, or type your area/landmark (optional)...",
    submit: "Submit Details",
    submitting: "Submitting...",
    thankYou: "Thank You!",
    successMessage: "Your details have been received successfully. Our team will contact you shortly.",
    required: "*",
    errorDefault: "An unexpected error occurred. Please try again.",
  },
  hi: {
    label: "हिंदी",
    title: "संपर्क विवरण",
    subtitle: "ATM Franchise के लिए हमारी टीम की सहायता हेतु कृपया नीचे अपनी जानकारी भरें।",
    fullName: "पूरा नाम",
    namePlaceholder: "जैसे रमेश कुमार",
    city: "शहर / स्थान",
    cityPlaceholder: "जैसे दिल्ली / मुंबई",
    propertyType: "संपत्ति का प्रकार",
    ownProperty: "अपनी संपत्ति",
    rentalProperty: "किराए की संपत्ति",
    mapsLocation: "दुकान की लोकेशन / पता (वैकल्पिक)",
    openMaps: "📍 Maps खोलें",
    useGps: "📍 मेरी वर्तमान लोकेशन लें",
    locatingGps: "लोकेशन प्राप्त हो रही है...",
    gpsSuccess: "लोकेशन जुड़ गई ✓",
    gpsError: "GPS उपलब्ध नहीं — आप क्षेत्र/पता लिख सकते हैं या खाली छोड़ सकते हैं।",
    mapsPlaceholder: "ऊपर GPS बटन दबाएं, Maps लिंक पेस्ट करें, या अपना पता लिखें (वैकल्पिक)...",
    submit: "विवरण सबमिट करें",
    submitting: "सबमिट हो रहा है...",
    thankYou: "धन्यवाद! 🙏",
    successMessage: "आपका विवरण सफलतापूर्वक प्राप्त हो गया है। हमारी टीम जल्द ही आपसे संपर्क करेगी।",
    required: "*",
    errorDefault: "एक त्रुटि हुई। कृपया पुनः प्रयास करें।",
  },
  kn: {
    label: "ಕನ್ನಡ",
    title: "ಸಂಪರ್ಕ ವಿವರಗಳು",
    subtitle: "ATM Franchise ಕುರಿತು ನಮ್ಮ ತಂಡ ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲು ಕೆಳಗಿನ ವಿವರಗಳನ್ನು ಭರ್ತಿ ಮಾಡಿ.",
    fullName: "ಪೂರ್ಣ ಹೆಸರು",
    namePlaceholder: "ಉದಾ. ರಮೇಶ್ ಕುಮಾರ್",
    city: "ನಗರ / ಸ್ಥಳ",
    cityPlaceholder: "ಉದಾ. ಬೆಂಗಳೂರು",
    propertyType: "ಆಸ್ತಿ ಪ್ರಕಾರ",
    ownProperty: "ಸ್ವಂತ ಆಸ್ತಿ",
    rentalProperty: "ಬಾಡಿಗೆ ಆಸ್ತಿ",
    mapsLocation: "ಅಂಗಡಿ ಸ್ಥಳ / ವಿಳಾಸ (ಐಚ್ಛಿಕ)",
    openMaps: "📍 Maps ತೆರೆಯಿರಿ",
    useGps: "📍 ನನ್ನ ಪ್ರಸ್ತುತ ಸ್ಥಳವನ್ನು ಬಳಸಿ",
    locatingGps: "ಸ್ಥಳವನ್ನು ಪಡೆಯುತ್ತಿದೆ...",
    gpsSuccess: "ಸ್ಥಳವನ್ನು ಸೇರಿಸಲಾಗಿದೆ ✓",
    gpsError: "GPS ಲಭ್ಯವಿಲ್ಲ — ನಿಮ್ಮ ಪ್ರದೇಶ/ವಿಳಾಸವನ್ನು ಟೈಪ್ ಮಾಡಬಹುದು.",
    mapsPlaceholder: "ಮೇಲಿನ GPS ಬಟನ್ ಒತ್ತಿರಿ, Maps ಲಿಂಕ್ ಅಂಟಿಸಿ ಅಥವಾ ಪ್ರದೇಶವನ್ನು ಬರೆಯಿರಿ (ಐಚ್ಛಿಕ)...",
    submit: "ವಿವರಗಳನ್ನು ಸಲ್ಲಿಸಿ",
    submitting: "ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ...",
    thankYou: "ಧನ್ಯವಾದಗಳು! 🙏",
    successMessage: "ನಿಮ್ಮ ವಿವರಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ನಮ್ಮ ತಂಡ ಶೀಘ್ರದಲ್ಲೇ ನಿಮ್ಮನ್ನು ಸಂಪರ್ಕಿಸುತ್ತದೆ.",
    required: "*",
    errorDefault: "ದೋಷ ಸಂಭವಿಸಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  },
  te: {
    label: "తెలుగు",
    title: "సంప్రదింపు వివరాలు",
    subtitle: "ATM Franchise గురించి మా బృందం మీకు సహాయం చేయడానికి కింద మీ వివరాలను నమోదు చేయండి.",
    fullName: "పూర్తి పేరు",
    namePlaceholder: "ఉదా. రమేష్ కుమార్",
    city: "నగరం / ప్రదేశం",
    cityPlaceholder: "ఉదా. హైదరాబాద్",
    propertyType: "ఆస్తి రకం",
    ownProperty: "సొంత ఆస్తి",
    rentalProperty: "అద్దె ఆస్తి",
    mapsLocation: "షాప్ లొకేషన్ / చిరునామా (ఐచ్ఛికం)",
    openMaps: "📍 Maps తెరవండి",
    useGps: "📍 నా ప్రస్తుత లొకేషన్ తీసుకోండి",
    locatingGps: "లొకేషన్ తీసుకుంటోంది...",
    gpsSuccess: "లొకేషన్ జతచేయబడింది ✓",
    gpsError: "GPS అందుబాటులో లేదు — మీరు ఏరియా/చిరునామా టైప్ చేయవచ్చు.",
    mapsPlaceholder: "పై GPS బటన్ నొక్కండి, Maps లింక్ పేస్ట్ చేయండి లేదా ఏరియా రాయండి (ఐచ్ఛికం)...",
    submit: "వివరాలను సమర్పించండి",
    submitting: "సమర్పిస్తోంది...",
    thankYou: "ధన్యవాదాలు! 🙏",
    successMessage: "మీ వివరాలు విజయవంతంగా అందాయి. మా బృందం త్వరలోనే మిమ్మల్ని సంప్రదిస్తుంది.",
    required: "*",
    errorDefault: "లోపం జరిగింది. దయచేసి మళ్లీ ప్రయత్నించండి.",
  },
} as const;

type Lang = keyof typeof translations;
const LANG_KEYS: Lang[] = ["ta", "en", "hi", "kn", "te"];

export default function LeadFormPage({ params }: { params: Promise<{ token: string }> }) {
  const resolvedParams = use(params);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startedTracked, setStartedTracked] = useState(false);
  const [mapsLocation, setMapsLocation] = useState("");
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search).get("lang")?.toLowerCase() as Lang | null;
      if (p && LANG_KEYS.includes(p)) return p;
    }
    return "en";
  });

  const t = translations[lang];

  const [brandInfo, setBrandInfo] = useState<{ brandName: string; isAtm: boolean }>({
    brandName: "ATM Franchise",
    isAtm: true,
  });

  useEffect(() => {
    markFormOpenedAction(resolvedParams.token).catch(() => {});
    getFormBrandAction(resolvedParams.token)
      .then((info) => setBrandInfo(info))
      .catch(() => {});
    const paramLang =
      typeof window !== "undefined"
        ? (new URLSearchParams(window.location.search).get("lang")?.toLowerCase() as Lang | null)
        : null;
    if (paramLang && LANG_KEYS.includes(paramLang)) {
      return;
    }
    getFormLanguageAction(resolvedParams.token)
      .then((preferred) => {
        if (preferred) setLang(preferred);
      })
      .catch(() => {});
  }, [resolvedParams.token]);

  function trackStarted() {
    if (startedTracked) {
      return;
    }

    setStartedTracked(true);
    markFormStartedAction(resolvedParams.token).catch(() => {});
  }

  function handleUseCurrentLocation() {
    trackStarted();
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus({ ok: false, text: t.gpsError });
      return;
    }
    setLocatingGps(true);
    setGpsStatus(null);
    const onSuccess = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      setMapsLocation(`https://maps.google.com/?q=${lat},${lng}`);
      setLocatingGps(false);
      setGpsStatus({ ok: true, text: t.gpsSuccess });
    };
    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        // Retry once with fast WiFi/cell-tower location if indoor GPS timed out or was unavailable
        if (err.code !== err.PERMISSION_DENIED) {
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            () => {
              setLocatingGps(false);
              setGpsStatus({ ok: false, text: t.gpsError });
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
          );
          return;
        }
        setLocatingGps(false);
        setGpsStatus({ ok: false, text: t.gpsError });
      },
      { enableHighAccuracy: true, timeout: 6000 },
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    
    try {
      const res = await submitFormAction(resolvedParams.token, formData);
      if (res.ok) {
        setSuccess(true);
      } else {
        setError(res.error || t.errorDefault);
      }
    } catch {
      setError(t.errorDefault);
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/5 p-8 text-center backdrop-blur-sm">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-3xl text-emerald-400">
          ✓
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-white">{t.thankYou}</h1>
        <p className="mt-2 text-slate-400">
          {t.successMessage}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm sm:p-8">
      {/* Language Switcher */}
      <div className="mb-6 flex flex-wrap justify-end gap-1.5">
        {LANG_KEYS.map((code) => (
          <button
            key={code}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
              lang === code
                ? "border-cyan-400 bg-cyan-400/20 text-cyan-200"
                : "border-white/10 bg-white/5 text-slate-400 hover:border-white/25 hover:text-white"
            }`}
            onClick={() => setLang(code)}
            type="button"
          >
            {translations[code].label}
          </button>
        ))}
      </div>

      <div className="mb-8">
        <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/20 text-xs font-bold text-cyan-400">
          {brandInfo.isAtm ? "ATM" : brandInfo.brandName.slice(0, 3).toUpperCase()}
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-white">{t.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          {brandInfo.isAtm ? t.subtitle : t.subtitle.replace(/ATM Franchise/gi, brandInfo.brandName)}
        </p>
      </div>

      <form className="space-y-6" onChange={trackStarted} onFocus={trackStarted} onSubmit={handleSubmit}>
        <div className="space-y-4">
          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-300">
              {t.fullName} <span className="text-rose-400">{t.required}</span>
            </span>
            <input
              required
              className="h-12 w-full rounded-xl border border-white/10 bg-black/50 px-4 text-white outline-none focus:border-cyan-400 focus:bg-white/5 focus:ring-1 focus:ring-cyan-400"
              maxLength={120}
              name="name"
              placeholder={t.namePlaceholder}
              type="text"
            />
          </label>

          <label className="block">
            <span className="mb-2 block text-sm font-medium text-slate-300">
              {t.city} <span className="text-rose-400">{t.required}</span>
            </span>
            <input
              required
              className="h-12 w-full rounded-xl border border-white/10 bg-black/50 px-4 text-white outline-none focus:border-cyan-400 focus:bg-white/5 focus:ring-1 focus:ring-cyan-400"
              maxLength={120}
              name="city"
              placeholder={t.cityPlaceholder}
              type="text"
            />
          </label>

          <div className="block">
            <span className="mb-3 block text-sm font-medium text-slate-300">
              {t.propertyType} <span className="text-rose-400">{t.required}</span>
            </span>
            <div className="grid grid-cols-2 gap-3">
              <label className="relative flex cursor-pointer rounded-xl border border-white/10 bg-black/50 p-4 transition-colors hover:bg-white/5 has-[:checked]:border-cyan-400 has-[:checked]:bg-cyan-400/10">
                <input required className="peer sr-only" name="propertyType" type="radio" value="OWN" />
                <div className="flex flex-col">
                  <span className="text-xl">🏠</span>
                  <span className="mt-2 font-medium text-white">{t.ownProperty}</span>
                </div>
              </label>
              <label className="relative flex cursor-pointer rounded-xl border border-white/10 bg-black/50 p-4 transition-colors hover:bg-white/5 has-[:checked]:border-cyan-400 has-[:checked]:bg-cyan-400/10">
                <input required className="peer sr-only" name="propertyType" type="radio" value="RENTAL" />
                <div className="flex flex-col">
                  <span className="text-xl">🔑</span>
                  <span className="mt-2 font-medium text-white">{t.rentalProperty}</span>
                </div>
              </label>
            </div>
          </div>

          <div className="block">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-300">{t.mapsLocation}</span>
              <a
                className="text-xs text-cyan-400 hover:text-cyan-300 hover:underline"
                href="https://maps.google.com"
                rel="noopener noreferrer"
                target="_blank"
              >
                {t.openMaps}
              </a>
            </div>
            <button
              className="mb-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-400/10 px-4 py-2.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/20 disabled:opacity-60"
              disabled={locatingGps}
              onClick={handleUseCurrentLocation}
              type="button"
            >
              {locatingGps ? t.locatingGps : t.useGps}
            </button>
            {gpsStatus && (
              <p className={`mb-2 text-xs ${gpsStatus.ok ? "text-emerald-300" : "text-amber-300"}`}>
                {gpsStatus.text}
              </p>
            )}
            <textarea
              className="h-20 w-full resize-none rounded-xl border border-white/10 bg-black/50 p-3.5 text-sm text-white outline-none focus:border-cyan-400 focus:bg-white/5 focus:ring-1 focus:ring-cyan-400"
              maxLength={2048}
              name="mapsLocation"
              onChange={(e) => setMapsLocation(e.target.value)}
              placeholder={t.mapsPlaceholder}
              value={mapsLocation}
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        <button
          className="relative h-12 w-full overflow-hidden rounded-xl bg-cyan-400 px-6 font-bold text-slate-900 transition-all hover:bg-cyan-300 disabled:opacity-70"
          disabled={submitting}
          type="submit"
        >
          {submitting ? t.submitting : t.submit}
        </button>
      </form>
    </div>
  );
}
