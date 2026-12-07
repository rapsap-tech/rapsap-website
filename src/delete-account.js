// /delete-account/ — form → confirmation sheet → request.
//
// The backend endpoint is not ready yet. Once it is, set API_URL to the full URL, e.g.
// "https://api.rapsap.com/api/v1/mobile/requestAccountDelete" (the API must allow CORS from rapsap.com).
// Until then, "Delete Anyway" shows the fallback message asking the user to email care@rapsap.com.
const API_URL = "";

const form = document.getElementById("da-form");
const phone = document.getElementById("da-phone");
const phoneBox = phone.closest(".da-phone");
const phoneError = document.getElementById("da-phone-error");
const reason = document.getElementById("da-reason");
const sheet = document.getElementById("da-sheet");
const keepBtn = document.getElementById("da-keep");
const confirmBtn = document.getElementById("da-confirm");
const result = document.getElementById("da-result");

const PHONE_RE = /^[6-9]\d{9}$/;
let lastFocus = null;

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
  if (e.target.closest("[data-close]")) closeSheet();
});

document.addEventListener("keydown", (e) => {
  if (sheet.hidden) return;
  if (e.key === "Escape") closeSheet();
  if (e.key === "Tab") {
    // Keep focus inside the sheet's two buttons
    const items = [keepBtn, confirmBtn];
    const i = items.indexOf(document.activeElement);
    e.preventDefault();
    items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  }
});

confirmBtn.addEventListener("click", async () => {
  confirmBtn.disabled = keepBtn.disabled = true;
  confirmBtn.querySelector("span").textContent = "Submitting…";
  let ok = false;
  try {
    ok = await requestDelete({ reason: reason.value.trim(), user_id: phone.value });
  } catch {
    ok = false;
  }
  sheet.hidden = true;
  document.body.style.overflow = "";
  showResult(ok);
});

async function requestDelete(body) {
  if (!API_URL) return false;
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}

function showResult(ok) {
  form.hidden = true;
  result.hidden = false;
  const icon = document.getElementById("da-result-icon");
  icon.className = `da-result__icon ${ok ? "is-ok" : "is-error"}`;
  icon.textContent = ok ? "✓" : "!";
  document.getElementById("da-result-title").textContent = ok
    ? "Request received"
    : "We couldn't submit your request";
  const text = document.getElementById("da-result-text");
  if (ok) {
    text.textContent = `We've received your request to delete the account linked to +91 ${phone.value}. You'll get a confirmation on your registered email or WhatsApp.`;
  } else {
    text.innerHTML =
      'Please try again later, or email <a href="mailto:care@rapsap.com?subject=Account%20deletion%20request">care@rapsap.com</a> from your registered email with your mobile number and we\'ll delete your account for you.';
  }
  result.querySelector("h2").focus?.();
  window.scrollTo({ top: 0 });
}
