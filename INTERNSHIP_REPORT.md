# Internship Report — VideoHub Full-Stack Platform

## 1. Introduction
VideoHub is a full-stack video streaming, subscription, controlled media access, and real-time communication platform built with Next.js, Express, MongoDB, and Socket.io/WebRTC. The project integrates creator video management, tiered memberships, quota-audited downloads, time-aware personalization, risk-based authentication, custom media playback, and live video rooms into a single application.

## 2. Background
Modern video platforms require balanced security, monetization, and media delivery controls. Unauthenticated or unthrottled access causes quota abuse and security risks, while static media players limit user engagement. VideoHub addresses these requirements through token-based authentication, OTP verification on unrecognized devices, tiered plans (Free, Bronze, Silver, Gold) with Razorpay order/signature verification, daily download audit logs, and a custom HTML5 player alongside real-time WebRTC calling.

## 3. Learning Objectives
- Design and implement RESTful Express APIs and MongoDB schemas for users, videos, subscriptions, OTP challenges, and download audits.
- Build a responsive Next.js frontend with time-based theming (IST 5:00 AM – 12:00 PM light mode, dark mode otherwise) and persistent user preferences.
- Integrate payment order creation and HMAC signature verification for tiered subscription plans.
- Enforce daily download limits with audit logging and handle edge cases such as expired subscriptions and quota exhaustion.
- Develop a custom HTML5 video player with playback rate, seek, volume, Picture-in-Picture, fullscreen, and keyboard controls.
- Implement real-time signaling and peer-to-peer video calling with moderation controls and in-call collaboration.

## 4. Activities and Tasks
1. **Multilingual Comments & Moderation:** Added language tagging (`Auto`, `English`, `Hindi`, `Hinglish`), profanity/spam blocking, and author/owner comment deletion in `server/routes/videoRoutes.js` and `client/app/page.tsx`.
2. **Controlled Video Downloads & Quota Audit:** Created `DownloadAudit` model and `/api/downloads` endpoints enforcing daily limits (`Free: 1`, `Bronze: 5`, `Silver: 20`, `Gold: Unlimited`) with quota tracking and audit history.
3. **Subscription Tiers & Razorpay Billing:** Created `Subscription` model and `/api/subscriptions` routes supporting `Free (₹0)`, `Bronze (₹99)`, `Silver (₹199)`, and `Gold (₹499)` plans, automatic expiry downgrade to `free`, and invoice records.
4. **IST Theme & Risk-Based OTP Security:** Added `OtpVerification`, `otpMailer`, trusted device tracking, login audit history, and 5:00 AM – 12:00 PM IST automatic light/dark theme switching.
5. **Custom HTML5 Video Player:** Built custom controls for play/pause, seeking, 10-second skip, volume/mute, playback speed (`0.75x`–`2x`), Picture-in-Picture, fullscreen, and keyboard shortcuts.
6. **Real-Time Video Calling:** Added Socket.io signaling in `server/index.js` and WebRTC call UI in `client/app/page.tsx` with room IDs/links, mute/camera/flip controls, screen share, raise hand, in-call chat (emojis & files), host moderation, and local `.webm` recording.

## 5. Skills and Competencies
- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS, HTML5 Media/WebRTC APIs, `lucide-react`, `socket.io-client`.
- **Backend:** Node.js, Express, Mongoose/MongoDB, JWT, `bcryptjs`, `nodemailer`, `razorpay`, `socket.io`.
- **Security & Reliability:** Risk-based OTP verification, trusted device management, HMAC payment signature verification, and daily quota auditing.

## 6. Feedback and Evidence
- Backend syntax verified via `node -c index.js`.
- Frontend production build and TypeScript checks verified via `npm run build` (`next build`).
- Source code and new models/routes committed and pushed to GitHub (`origin/main`).

## 7. Challenges and Solutions
- **PowerShell String/Escaping & Build Type Checks:** Resolved inline string replacement errors and TypeScript union narrowing (`SetStateAction`) during `next build`.
- **Unrecognized Device Sign-In Flow:** Handled HTTP `202` OTP challenges cleanly in the UI with 6-digit verification, resend/channel switch, and trusted device revocation.
- **Quota & Expiry Enforcement:** Centralized plan expiry checks so expired subscriptions revert to `free` before evaluating daily download quotas.

## 8. Outcomes and Impact
The application demonstrates an end-to-end full-stack architecture combining authentication security, monetization workflows, usage auditing, media playback controls, and real-time multi-peer communication within a unified codebase.

## 9. Conclusion
VideoHub fulfills the core full-stack engineering milestones across authentication, subscriptions, download quotas, custom playback, and real-time calling, providing a solid foundation for further production hardening and testing.
