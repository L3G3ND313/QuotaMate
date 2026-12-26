# Contributing

Thanks for helping improve QuotaMate. Keep each contribution focused and preserve the local-first privacy model.

## Before opening a change

- Explain the user-visible behavior and any privacy impact.
- Avoid changing quota estimates or calibration assumptions without tests and clear documentation.
- Do not add real account data, usage history, screenshots, local paths, private names, or credentials.
- Prefer small changes that can be reviewed and verified independently.

## Local checks

Use Node.js 22.5 or later and the committed npm lockfile.

```powershell
npm ci
npm test
npm run typecheck
npm run build
npm run verify
```

Describe any checks that need provider access, Windows hardware, or a particular architecture. Never create artificial provider requests to make a test pass.

## Pull requests

Include a concise summary, verification results, and a screenshot only when it uses a clearly isolated demonstration profile. Do not mark an untested Windows version or architecture as verified.
