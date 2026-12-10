/**
 * Country code catalog (India +91 default + international codes) and E.164 helpers.
 */

export const COUNTRY_CODES = [
  { code: "+91", iso: "IN", label: "India (+91)", minDigits: 10, maxDigits: 10 },
  { code: "+1", iso: "US", label: "United States / Canada (+1)", minDigits: 10, maxDigits: 10 },
  { code: "+44", iso: "GB", label: "United Kingdom (+44)", minDigits: 10, maxDigits: 10 },
  { code: "+971", iso: "AE", label: "United Arab Emirates (+971)", minDigits: 9, maxDigits: 9 },
  { code: "+65", iso: "SG", label: "Singapore (+65)", minDigits: 8, maxDigits: 8 },
  { code: "+61", iso: "AU", label: "Australia (+61)", minDigits: 9, maxDigits: 9 },
  { code: "+49", iso: "DE", label: "Germany (+49)", minDigits: 10, maxDigits: 11 },
  { code: "+33", iso: "FR", label: "France (+33)", minDigits: 9, maxDigits: 9 },
  { code: "+81", iso: "JP", label: "Japan (+81)", minDigits: 10, maxDigits: 10 },
  { code: "+966", iso: "SA", label: "Saudi Arabia (+966)", minDigits: 9, maxDigits: 9 },
  { code: "+60", iso: "MY", label: "Malaysia (+60)", minDigits: 9, maxDigits: 10 },
  { code: "+92", iso: "PK", label: "Pakistan (+92)", minDigits: 10, maxDigits: 10 },
  { code: "+880", iso: "BD", label: "Bangladesh (+880)", minDigits: 10, maxDigits: 10 },
  { code: "+977", iso: "NP", label: "Nepal (+977)", minDigits: 10, maxDigits: 10 },
  { code: "+94", iso: "LK", label: "Sri Lanka (+94)", minDigits: 9, maxDigits: 9 },
  { code: "+55", iso: "BR", label: "Brazil (+55)", minDigits: 10, maxDigits: 11 },
  { code: "+27", iso: "ZA", label: "South Africa (+27)", minDigits: 9, maxDigits: 9 },
];

/**
 * Normalizes a local number + dial code into strict E.164 format (+[country][subscriber]).
 * If the user pastes a full E.164 string starting with '+', preserves it cleanly.
 */
export function normalizePhoneToE164(countryCode, rawNumber) {
  const input = String(rawNumber || "").trim();
  if (!input) return "";

  if (input.startsWith("+")) {
    const digitsOnly = input.replace(/[^\d]/g, "");
    return digitsOnly ? `+${digitsOnly}` : "";
  }

  const dialDigits = String(countryCode || "+91").replace(/[^\d]/g, "");
  let localDigits = input.replace(/[^\d]/g, "");

  // Strip common leading trunk '0' (e.g., 09876543210 -> 9876543210)
  if (localDigits.startsWith("0") && localDigits.length > 8) {
    localDigits = localDigits.slice(1);
  }

  // Avoid doubling the country code if pasted without '+' (e.g., 919876543210 with +91)
  if (dialDigits === "91" && localDigits.length === 12 && localDigits.startsWith("91")) {
    localDigits = localDigits.slice(2);
  }

  return localDigits ? `+${dialDigits}${localDigits}` : "";
}

/**
 * Validates country code + phone input and returns { valid, e164, error }.
 */
export function validatePhoneInput(countryCode, rawNumber) {
  const e164 = normalizePhoneToE164(countryCode, rawNumber);
  if (!e164) {
    return { valid: false, e164: "", error: "Please enter your mobile number." };
  }

  const allDigits = e164.slice(1);
  if (allDigits.length < 8 || allDigits.length > 15) {
    return {
      valid: false,
      e164,
      error: "Please enter a valid international mobile number (8 to 15 digits in E.164 format).",
    };
  }

  const dial = String(countryCode || "").trim();
  if (dial === "+91" && e164.startsWith("+91")) {
    const subscriber = e164.slice(3);
    if (!/^[6-9]\d{9}$/.test(subscriber)) {
      return {
        valid: false,
        e164,
        error: "Please enter a valid 10-digit Indian mobile number (+91).",
      };
    }
  }

  const entry = COUNTRY_CODES.find((c) => c.code === dial);
  if (entry && e164.startsWith(entry.code)) {
    const subLen = e164.length - entry.code.length;
    if (subLen < entry.minDigits || subLen > entry.maxDigits) {
      return {
        valid: false,
        e164,
        error: `Please enter a valid ${entry.label} mobile number.`,
      };
    }
  }

  return { valid: true, e164, error: "" };
}

/**
 * Masks an email address for OTP verification UI (e.g. al***@example.com).
 */
export function maskEmail(email) {
  const str = String(email || "").trim();
  const atIdx = str.indexOf("@");
  if (atIdx <= 0) return str;
  const local = str.slice(0, atIdx);
  const domain = str.slice(atIdx);
  if (local.length <= 2) {
    return `${local[0]}***${domain}`;
  }
  return `${local.slice(0, 2)}${"*".repeat(Math.min(5, local.length - 2))}${domain}`;
}

/**
 * Masks an E.164 phone number for OTP verification UI (e.g. +91 ******3210).
 */
export function maskPhone(e164) {
  const str = String(e164 || "").trim();
  if (str.length <= 6) return str;
  const last4 = str.slice(-4);
  const prefix = str.slice(0, 3);
  return `${prefix} ${"*".repeat(Math.max(4, str.length - 7))}${last4}`;
}

/**
 * Splits a stored E.164 phone number into { countryCode, nationalNumber } using COUNTRY_CODES.
 */
export function splitE164Phone(e164) {
  const raw = String(e164 || "").trim();
  if (!raw) return { countryCode: "+91", nationalNumber: "" };
  const sorted = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
  const matched = sorted.find((c) => raw.startsWith(c.code));
  if (matched) {
    return {
      countryCode: matched.code,
      nationalNumber: raw.slice(matched.code.length),
    };
  }
  return { countryCode: "+91", nationalNumber: raw.replace(/^\+/, "") };
}
