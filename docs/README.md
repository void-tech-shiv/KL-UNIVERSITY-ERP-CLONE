# Deployment and history

[Project map](../README.md) · [Build workflows](../.github/workflows/) · [Android packaging](../.github/workflows/android-apk.yml)

## Current setup

- Cloudflare builds from `main` with `frontend/` as its project root. The Worker serves [KL Campus](https://klcampus.codedev.co.in/) and [KL Attendly](https://klattendly.codedev.co.in/).
- [Cloudflare compatibility](../.github/workflows/cloudflare-compat.yml) checks the web build. Confirm the active version in Cloudflare after a deployment.
- The [Android shell](../android/app/src/main/java/in/voidtech/attendly/MainActivity.java) loads the hosted site. Changes to bundled Android assets require a new APK.
- [Private staging checks](../.github/workflows/cloudflare-smoke.yml) assume a restricted homepage. Use them only for an Access-protected environment.

## Archive

These files record older implementations. They are excluded from the active app folders.

- [Original architecture and development notes](archive/project-history.md)
- [Private Cloudflare staging runbook](archive/cloudflare-private-login.md)
- [Historical APK download patch](archive/cloudflare/download-sidebar-entry.js) references an old generated Worker bundle. The current link is rendered by the web app.
