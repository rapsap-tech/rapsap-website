// /delete-account/ — form → confirmation sheet → OTP → result.
//
// One endpoint, called twice (no user_id, so the backend skips the login check for these):
//   1. { mobile, reason }       → sends a 6-digit OTP by SMS and WhatsApp, valid for 10 minutes
//   2. { mobile, reason, otp }  → checks the OTP, then requests deletion of the account for that mobile
//
// The live site (rapsap.com / www.rapsap.com) uses production; everything else (localhost, Azure
// preview environments) uses staging. Both APIs must allow CORS from those origins. If a call fails
// outright, the page shows the fallback asking the user to email care@rapsap.com.
const API_URLS = {
  production: "https://api.rapsap.com/api/v1/mobile/requestAccountDelete",
  staging: "https://api-stag.rapsap.com/api/v1/mobile/requestAccountDelete",
};
const IS_PRODUCTION = ["rapsap.com", "www.rapsap.com"].includes(location.hostname);
const API_URL = IS_PRODUCTION ? API_URLS.production : API_URLS.staging;

const RESEND_SECONDS = 45;
const OTP_LENGTH = 6;
const PHONE_RE = /^[6-9]\d{9}$/;

const $ = (id) => document.getElementById(id);
const form = $("da-form");
const phone = $("da-phone");
const phoneBox = phone.closest(".da-phone");
const phoneError = $("da-phone-error");
const reason = $("da-reason");
const sheet = $("da-sheet");
const keepBtn = $("da-keep");
const confirmBtn = $("da-confirm");
const otpForm = $("da-otp-form");
const otpBoxes = otpForm.querySelector(".da-otp__boxes");
const digits = [...otpBoxes.querySelectorAll("input")];
const otpError = $("da-otp-error");
const verifyBtn = $("da-verify");
const resendBtn = $("da-resend");
const resendWait = $("da-resend-wait");
const resendTime = $("da-resend-time");
const result = $("da-result");

let lastFocus = null;
let resendTimer = null;
// The mobile and reason the OTP was sent for, so call 2 matches call 1 exactly
let pending = null;

/* ---------- API ---------- */

async function callApi(body) {
  if (!API_URL) return { ok: false, message: "" };
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    const text = data?.message ?? data?.msg;
    const message = typeof text === "string" ? text : "";
    // Treat an explicit success/status flag of false as a failure even on HTTP 200
    const flag = data?.success ?? data?.status;
    return { ok: res.ok && flag !== false && flag !== "error", status: res.status, message };
  } catch {
    return { ok: false, message: "" };
  }
}

/* ---------- Step 1: form ---------- */

phone.addEventListener("input", () => {
  phone.value = phone.value.replace(/\D/g, "").slice(0, 10);
  if (PHONE_RE.test(phone.value)) setPhoneError(false);
});

function setPhoneError(on) {
  phoneError.hidden = !on;
  phoneBox.setAttribute("aria-invalid", String(on));
  phone.setAttribute("aria-invalid", String(on));
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!PHONE_RE.test(phone.value)) {
    setPhoneError(true);
    phone.focus();
    return;
  }
  openSheet();
});

/* ---------- Step 2: confirmation sheet ---------- */

function openSheet() {
  lastFocus = document.activeElement;
  sheet.hidden = false;
  document.body.style.overflow = "hidden";
  keepBtn.focus();
}

function closeSheet() {
  sheet.hidden = true;
  document.body.style.overflow = "";
  lastFocus?.focus();
}

sheet.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]") && !keepBtn.disabled) closeSheet();
});

document.addEventListener("keydown", (e) => {
  if (sheet.hidden) return;
  if (e.key === "Escape" && !keepBtn.disabled) closeSheet();
  if (e.key === "Tab") {
    // Keep focus inside the sheet's two buttons
    const items = [keepBtn, confirmBtn];
    const i = items.indexOf(document.activeElement);
    e.preventDefault();
    items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  }
});

confirmBtn.addEventListener("click", async () => {
  const label = confirmBtn.querySelector("span");
  confirmBtn.disabled = keepBtn.disabled = true;
  label.textContent = "Sending OTP…";

  pending = { mobile: phone.value, reason: reason.value.trim() };
  const res = await callApi(pending);

  confirmBtn.disabled = keepBtn.disabled = false;
  label.textContent = "Delete Anyway";
  sheet.hidden = true;
  document.body.style.overflow = "";

  if (res.ok) showOtpStep();
  else showResult(false, res.message);
});

/* ---------- Step 3: OTP ---------- */

const otpValue = () => digits.map((d) => d.value).join("");

function showOtpStep() {
  form.hidden = true;
  result.hidden = true;
  otpForm.hidden = false;
  document.body.classList.add("is-otp");
  $("da-back").setAttribute("aria-label", "back to the form");
  $("da-otp-mobile").textContent = `+91 ${pending.mobile}`;
  clearDigits();
  startResendCountdown();
  window.scrollTo({ top: 0 });
  digits[0].focus();
}

function backToForm() {
  clearInterval(resendTimer);
  otpForm.hidden = true;
  form.hidden = false;
  document.body.classList.remove("is-otp");
  $("da-back").setAttribute("aria-label", "back to rapsap home");
  phone.focus();
}

// On the OTP step the top-bar back arrow returns to the form instead of leaving the page
$("da-back").addEventListener("click", (e) => {
  if (otpForm.hidden) return;
  e.preventDefault();
  backToForm();
});

function clearDigits() {
  digits.forEach((d) => (d.value = ""));
  setOtpError("");
  updateVerify();
}

function setOtpError(message) {
  otpError.textContent = message;
  otpError.hidden = !message;
  otpBoxes.setAttribute("aria-invalid", String(Boolean(message)));
}

function updateVerify() {
  verifyBtn.disabled = otpValue().length !== OTP_LENGTH || verifyBtn.classList.contains("is-busy");
}

// Spread typed, pasted or autofilled digits across the boxes from index `from`
function fillFrom(from, text) {
  const chars = text.replace(/\D/g, "").slice(0, OTP_LENGTH - from).split("");
  chars.forEach((c, i) => (digits[from + i].value = c));
  return Math.min(from + chars.length, OTP_LENGTH - 1);
}

digits.forEach((box, i) => {
  box.addEventListener("input", () => {
    const typed = box.value.replace(/\D/g, "");
    box.value = "";
    if (typed) {
      const next = fillFrom(i, typed);
      digits[typed.length > 1 ? next : Math.min(i + 1, OTP_LENGTH - 1)].focus();
    }
    if (!otpError.hidden) setOtpError("");
    updateVerify();
    if (otpValue().length === OTP_LENGTH && document.activeElement === digits[OTP_LENGTH - 1]) verifyBtn.focus();
  });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Backspace" && !box.value && i > 0) {
      e.preventDefault();
      digits[i - 1].value = "";
      digits[i - 1].focus();
      updateVerify();
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      digits[i - 1].focus();
    } else if (e.key === "ArrowRight" && i < OTP_LENGTH - 1) {
      e.preventDefault();
      digits[i + 1].focus();
    }
  });
  box.addEventListener("paste", (e) => {
    e.preventDefault();
    digits[fillFrom(i, e.clipboardData.getData("text"))].focus();
    setOtpError("");
    updateVerify();
  });
  box.addEventListener("focus", () => box.select());
});

function startResendCountdown() {
  clearInterval(resendTimer);
  const endsAt = Date.now() + RESEND_SECONDS * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    resendTime.textContent = `00:${String(left).padStart(2, "0")}`;
    resendWait.hidden = left === 0;
    resendBtn.hidden = left > 0;
    if (left === 0) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 250);
}

otpForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (otpValue().length !== OTP_LENGTH) return;
  verifyBtn.classList.add("is-busy");
  verifyBtn.disabled = resendBtn.disabled = true;
  verifyBtn.textContent = "Verifying…";

  const res = await callApi({ ...pending, otp: otpValue() });

  verifyBtn.classList.remove("is-busy");
  verifyBtn.textContent = "Continue";
  resendBtn.disabled = false;

  if (res.ok) {
    clearInterval(resendTimer);
    showResult(true);
    return;
  }
  updateVerify();
  if (res.status && res.status < 500) {
    setOtpError(res.message || "That code is incorrect or has expired. Check it, or resend a new one.");
    digits[OTP_LENGTH - 1].focus();
  } else {
    setOtpError(res.message || "Something went wrong. Please try again.");
  }
});

resendBtn.addEventListener("click", async () => {
  resendBtn.disabled = true;
  resendBtn.textContent = "Sending…";
  const res = await callApi(pending);
  resendBtn.disabled = false;
  resendBtn.textContent = "Resend OTP";
  if (res.ok) {
    clearDigits();
    startResendCountdown();
    digits[0].focus();
  } else {
    setOtpError(res.message || "We couldn't resend the OTP. Please try again.");
  }
});

/* ---------- Result ---------- */

function showResult(ok, message = "") {
  form.hidden = true;
  otpForm.hidden = true;
  document.body.classList.remove("is-otp");
  $("da-back").setAttribute("aria-label", "back to rapsap home");
  result.hidden = false;
  const icon = $("da-result-icon");
  icon.className = `da-result__icon ${ok ? "is-ok" : "is-error"}`;
  icon.textContent = ok ? "✓" : "!";
  const title = $("da-result-title");
  title.textContent = ok ? "Request received" : "We couldn't submit your request";
  const text = $("da-result-text");
  if (ok) {
    text.textContent = `We've received your request to delete the account linked to +91 ${pending.mobile}. You'll get a confirmation on your registered email or WhatsApp.`;
  } else {
    text.textContent = message ? `${message} ` : "";
    text.insertAdjacentHTML(
      "beforeend",
      'Please try again later, or email <a href="mailto:care@rapsap.com?subject=Account%20deletion%20request">care@rapsap.com</a> from your registered email with your mobile number and we\'ll delete your account for you.',
    );
  }
  window.scrollTo({ top: 0 });
  title.focus();
}
