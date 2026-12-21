# Mobile & WhatsApp In-App Browser Compatibility Matrix

This document tracks the Phase 1 Step 3 compatibility strategy and real-device QA checklist for the student portal (`/classes`) and sign-in flow (`/login`).

---

## 1. Fallback Strategy Built Into the App

| Scenario                                                             | Behavior                                                                                                                                                                                                                                 | Implementation                                                                                        |
| :------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| WhatsApp / IG / FB / LINE / WebView opened on `/login` or `/classes` | Alert banner (`role="alert"`) appears with **Open in Chrome** (Android intent URL) or Safari instructions (iOS) + one-tap **Copy link** preserving `?invite=...`                                                                         | `src/features/pilot/components/in-app-browser-banner.tsx`, `src/features/pilot/lib/in-app-browser.ts` |
| Unauthenticated redirect from `/classes?invite=CODE`                 | `src/proxy.ts` and `/classes` pass full `pathname + search` as `callbackUrl`; after Google OAuth sign-in, authenticated redirect honors safe relative `callbackUrl`                                                                      | `src/proxy.ts`, `src/app/[locale]/(pilot)/classes/page.tsx`                                           |
| Invite code retained across browser switch or refresh                | `JoinClassCard` persists incoming `?invite=` in `sessionStorage` (`qiroasro_pending_invite`) and pre-fills the input until join succeeds                                                                                                 | `src/features/pilot/components/join-class-card.tsx`                                                   |
| `getUserMedia` blocked / unsupported                                 | Recorder automatically reveals the in-app browser & mic fallback banner                                                                                                                                                                  | `src/features/pilot/components/audio-recorder-card.tsx`                                               |
| Cross-platform playback (Android Chrome → iOS Safari)                | Recorder prefers `audio/mp4;codecs=mp4a.40.2` / `audio/mp4` first, then `audio/webm;codecs=opus` / `audio/ogg`, with manual **Compatibility WAV (16 kHz mono)** toggle (~960 KB / 30s, zero metadata) when older Safari cannot play WebM | `src/features/pilot/lib/audio-recorder.ts`, `src/features/pilot/lib/wav-encoder.ts`                   |
| Expired presigned GET URL                                            | Audio player fetches fresh `/api/pilot/submissions/[id]/audio-url` and retries once automatically on `error`                                                                                                                             | `src/features/pilot/components/student-submissions-list.tsx`                                          |

---

## 2. Device & Browser QA Matrix

> **Status:** Automated unit & integration checks cover UA detection, Android intent URLs, WAV encoding, MIME priority, and API flows. **Real-device testing below MUST be executed and signed off before recruiting the first pilot student.**

| Environment                       |        Google Login         |       Invite Code Retained       |      Mic (`getUserMedia`)      |          Recording Format          | Upload (`PUT` + `confirmUpload`) | Playback (cross-device) | Real-Device Sign-Off  |
| :-------------------------------- | :-------------------------: | :------------------------------: | :----------------------------: | :--------------------------------: | :------------------------------: | :---------------------: | :-------------------- |
| WhatsApp In-App Browser (Android) | Fallback (`Open in Chrome`) | Expected via link + `Copy link`  | Often blocked (fallback shown) |         N/A if redirected          |        N/A if redirected         |         Verify          | _Pending real device_ |
| WhatsApp In-App Browser (iOS)     | Fallback (`Open in Safari`) | Expected via link + `Copy link`  | Often blocked (fallback shown) |         N/A if redirected          |        N/A if redirected         |         Verify          | _Pending real device_ |
| Android Chrome                    |          Supported          | `callbackUrl` + `sessionStorage` |             Verify             |    `audio/mp4` or `audio/webm`     |              Verify              |         Verify          | _Pending real device_ |
| iOS Safari (current & older)      |          Supported          | `callbackUrl` + `sessionStorage` |             Verify             | `audio/mp4` (or WAV 16 kHz toggle) |              Verify              |   Verify Android→iOS    | _Pending real device_ |
| Desktop Chrome                    |          Supported          | `callbackUrl` + `sessionStorage` |             Verify             |    `audio/mp4` or `audio/webm`     |              Verify              |         Verify          | _Pending real device_ |
| Desktop Safari                    |          Supported          | `callbackUrl` + `sessionStorage` |             Verify             |     `audio/mp4` / WAV fallback     |              Verify              |         Verify          | _Pending real device_ |

---

## 3. Manual Real-Device Test Script

1. Send `https://<pilot-host>/id/classes?invite=<CODE>` via WhatsApp to an Android phone and an iPhone.
2. Open inside WhatsApp in-app browser; confirm the warning banner appears with **Open in Chrome** (Android) or Safari instructions (iOS) and **Copy link** keeps `?invite=<CODE>`.
3. Switch to Chrome/Safari, sign in with Google, verify redirect lands back on `/classes?invite=<CODE>` with the invite code pre-filled.
4. Record a ~10s test clip on Android Chrome, upload, verify `status = 'ready_for_review'`, then play it back on iOS Safari.
5. Repeat using the **Compatibility mode: 16 kHz mono WAV** toggle on iOS Safari and verify playback works on Android Chrome.
6. Record OS version, browser version, pass/fail, and date in the sign-off column above.
