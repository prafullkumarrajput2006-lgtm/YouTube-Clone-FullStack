const crypto = require("crypto");
const nodemailer = require("nodemailer");

function generateOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function hashOtp(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === "string"
    ? xff.split(",")[0]
    : req.socket?.remoteAddress || req.ip || "";
  return raw.replace(/^::ffff:/, "").trim() || "127.0.0.1";
}

function getCityFromHeaders(req, ip) {
  const headerCity =
    req.headers["x-vercel-ip-city"] ||
    req.headers["cf-ipcity"] ||
    req.headers["x-city"];
  if (typeof headerCity === "string" && headerCity.trim()) {
    return decodeURIComponent(headerCity.trim());
  }
  if (ip === "127.0.0.1" || ip === "::1") return "Localhost (IST)";
  return "India (IST)";
}

function parseDeviceInfo(req) {
  const ua = String(req.headers["user-agent"] || "Unknown Browser");
  let os = "Device";
  if (/windows/i.test(ua)) os = "Windows";
  else if (/android/i.test(ua)) os = "Android";
  else if (/iphone|ipad|ios/i.test(ua)) os = "iOS";
  else if (/mac os/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/edg/i.test(ua)) browser = "Edge";
  else if (/chrome|crios/i.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/safari/i.test(ua)) browser = "Safari";

  return {
    label: `${browser} on ${os}`,
    userAgent: ua.slice(0, 240),
  };
}

async function sendOtpNotification({ channel, destination, code, deviceLabel, city }) {
  if (channel === "email") {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (host && user && pass) {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });

      await transporter.sendMail({
        from: process.env.SMTP_FROM || `"VideoHub Security" <${user}>`,
        to: destination,
        subject: "VideoHub Login Verification OTP",
        text: `Your VideoHub OTP is ${code}. It expires in 5 minutes. Login attempt from ${deviceLabel} (${city}).`,
        html: `<div style="font-family:sans-serif;line-height:1.5">
          <h3>VideoHub Login Verification</h3>
          <p>Use the one-time code below to complete your sign-in (valid for 5 minutes):</p>
          <p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p>
          <p style="color:#666;font-size:12px">Device: ${deviceLabel} • Location: ${city}</p>
        </div>`,
      });
      return { delivered: true, devOtp: undefined };
    }
  }

  console.log(`[OTP DEV MODE] Channel=${channel} To=${destination} Code=${code}`);
  return { delivered: false, devOtp: code };
}

module.exports = {
  generateOtpCode,
  hashOtp,
  getClientIp,
  getCityFromHeaders,
  parseDeviceInfo,
  sendOtpNotification,
};
