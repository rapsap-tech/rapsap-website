// /delete-account/ — form → confirmation sheet → OTP → result.
//
// One endpoint, called twice (no user_id, so the backend skips the login check for these):
//   1. { mobile, reason }       → sends an OTP by SMS and WhatsApp, valid for 10 minutes
//   2. { mobile, reason, otp }  → checks the OTP, then requests deletion of the account for that mobile
//
// Set API_URL to the full URL, e.g. "https://api.rapsap.com/api/v1/mobile/requestAccountDelete"
// (the API must allow CORS from rapsap.com). While it is empty, sending the OTP fails and the page
// shows the fallback asking the user to email care@rapsap.com.
const API_URL = "";

const RESEND_SECONDS = 30;
const PHONE_RE = /^[6-9]\d{9}$/;
const OTP_RE = /^\d{4,8}$/;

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
const otp = $("da-otp");
const otpError = $("da-otp-error");
const verifyBtn = $("da-verify");
const resendBtn = $("da-resend");
const changeBtn = $("da-change");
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
    const message = typeof data?.message === "string" ? data.message : "";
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

function showOtpStep() {
  form.hidden = true;
  result.hidden = true;
  otpForm.hidden = false;
  $("da-otp-mobile").textContent = `+91 ${pending.mobile}`;
  otp.value = "";
  setOtpError("");
  startResendCountdown();
  window.scrollTo({ top: 0 });
  otp.focus();
}

function setOtpError(message) {
  otpError.textContent = message;
  otpError.hidden = !message;
  otp.setAttribute("aria-invalid", String(Boolean(message)));
}

function startResendCountdown() {
  clearInterval(resendTimer);
  let left = RESEND_SECONDS;
  const tick = () => {
    resendBtn.disabled = left > 0;
    resendBtn.textContent = left > 0 ? `Resend OTP in ${left}s` : "Resend OTP";
    left -= 1;
    if (left < -1) clearInterval(resendTimer);
  };
  tick();
  resendTimer = setInterval(tick, 1000);
}

otp.addEventListener("input", () => {
  otp.value = otp.value.replace(/\D/g, "").slice(0, 8);
  if (!otpError.hidden) setOtpError("");
});

otpForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!OTP_RE.test(otp.value)) {
    setOtpError("Please enter the OTP we sent you.");
    otp.focus();
    return;
  }
  verifyBtn.disabled = resendBtn.disabled = changeBtn.disabled = true;
  verifyBtn.textContent = "Verifying…";

  const res = await callApi({ ...pending, otp: otp.value });

  verifyBtn.disabled = changeBtn.disabled = false;
  verifyBtn.textContent = "Verify & Delete Account";

  if (res.ok) {
    clearInterval(resendTimer);
    showResult(true);
    return;
  }
  // Leave resend in whatever state its countdown is in
  if (!resendTimer || resendBtn.textContent === "Resend OTP") resendBtn.disabled = false;
  if (res.status && res.status < 500) {
    setOtpError(res.message || "That OTP is incorrect or has expired. Check it, or resend a new one.");
    otp.select();
  } else {
    setOtpError(res.message || "Something went wrong. Please try again.");
  }
});

resendBtn.addEventListener("click", async () => {
  resendBtn.disabled = true;
  resendBtn.textContent = "Sending…";
  const res = await callApi(pending);
  if (res.ok) {
    otp.value = "";
    setOtpError("");
    startResendCountdown();
    otp.focus();
  } else {
    resendBtn.disabled = false;
    resendBtn.textContent = "Resend OTP";
    setOtpError(res.message || "We couldn't resend the OTP. Please try again.");
  }
});

changeBtn.addEventListener("click", () => {
  clearInterval(resendTimer);
  otpForm.hidden = true;
  form.hidden = false;
  phone.focus();
  phone.select();
});

/* ---------- Result ---------- */

function showResult(ok, message = "") {
  form.hidden = true;
  otpForm.hidden = true;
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
