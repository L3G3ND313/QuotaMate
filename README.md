<div align="center">
  <a href="README_FA.md">English | فارسی</a>
  <br><br>
  <img src="docs/assets/banner.png" alt="QuotaMate — Know Your Usage. Manage Your Quota." width="100%">
  <br>
  <img src="docs/assets/logo.png" alt="QuotaMate segmented Q logo" width="120">
  <h1>QuotaMate</h1>
  <p><strong>Know Your Usage. Manage Your Quota.</strong></p>

## 0.2.3 — Local estimates and uncertainty

Only the account reading is official. [Codex App Server](https://developers.openai.com/codex/app-server/) exposes account limits and thread token counts in different units. [Top Chats](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop) can include lifetime credits. These cannot establish a weekly device percentage.

Confirm history only if it belongs to this account and device. Exclusive training is optional. Passive estimates require at least three consistent active blocks per model and token mix and three idle blocks in the same window. We subtract median idle drift and reject weak or unstable signals. Concurrent usage can bias the estimate.

Bounds apply to observed activity only. They merge overlapping activity spans, allow three poll intervals plus five seconds for reporting and one percentage point per merged span for rounding. The lower bound is zero. Missing history and longer delays can invalidate the range. Coverage measures matched token weight, not accuracy. Residual usage includes unknown sources. The existing download points to the prior published build.

  <p>Open-source Windows desktop monitoring for Codex and Claude Code activity, historical token use, and personal AI budgets.</p>
</div>

[![Latest release](https://img.shields.io/github/v/release/L3G3ND313/QuotaMate?include_prereleases&label=Latest%20release)](https://github.com/L3G3ND313/QuotaMate/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ED9AA.svg)](LICENSE)
[![Windows](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-397BFF.svg)](#system-requirements)
[![Downloads](https://img.shields.io/github/downloads/L3G3ND313/QuotaMate/total?label=downloads)](https://github.com/L3G3ND313/QuotaMate/releases)
[![Open source](https://img.shields.io/badge/open%20source-community%20project-795CFF.svg)](LICENSE)

## Download

[![Download QuotaMate 0.2.2](docs/assets/download.svg)](https://github.com/L3G3ND313/QuotaMate/releases/download/v0.2.2/QuotaMate-0.2.2-Universal-Setup.exe)


**[Download QuotaMate 0.2.2 Universal Setup](https://github.com/L3G3ND313/QuotaMate/releases/download/v0.2.2/QuotaMate-0.2.2-Universal-Setup.exe)** · [Release notes and SHA-256](https://github.com/L3G3ND313/QuotaMate/releases/tag/v0.2.2)

The release is marked as a pre-release while physical Windows 10 and ARM64 verification is incomplete. The installer is unsigned. Windows may show its standard publisher warning. Keep Windows security protections enabled and verify the checksum before running it.

## Features

- View provider quota windows and locally observed token activity in one desktop dashboard.
- Explore historical sessions, token totals, model use, and activity patterns.
- Set a personal budget and review estimated use against that budget.
- Recover historical usage from supported local session files.
- Review calibration evidence before applying a personal estimate.
- Keep the working database and preferences on the device, with explicit controls for optional sharing.
- Use a Persian right-to-left interface.

## Screenshots

The screenshot is a real application capture from a clean isolated demonstration profile with no connected account or usage history. It contains no personal account data.

![QuotaMate dashboard in Persian, captured with an isolated profile and no connected account](docs/assets/dashboard.png)

## Installation

1. Download the version-specific installer above.
2. Verify its SHA-256 value against `SHA256SUMS.txt` attached to the release.
3. Run the installer and choose the application, data, backup, and export locations.
4. Leave the data folder unchanged when upgrading an existing installation.
5. Launch QuotaMate from the desktop or Start Menu shortcut.

The setup contains native x64 and ARM64 application payloads and selects the matching Windows architecture. It does not change provider-side quotas.

## Quick start

On first launch, review the data and privacy settings, choose the intended account scope, and let the application inspect supported local history. Existing sessions are not treated as live usage requests. Review the recovery list before confirming any ambiguous historical ownership or calibration assumptions.

## Usage monitoring

QuotaMate presents account-level provider information separately from local token measurements. Local records are derived from supported files on the device and may not match the provider's account totals. Cloud work, workspaces, and activity from other devices may be unavailable or have limited attribution.

## Historical recovery

Recovery reads supported Codex and Claude Code history sources. You can inspect detected records and use the application's recovery controls. Avoid treating a session as belonging to a particular account when the evidence is unclear.

## Personal budget management

The personal budget is a user-defined planning amount. It is separate from provider quotas and does not reserve, purchase, or change provider capacity.

## Calibration

QuotaMate can compare local evidence with available account-level quota observations. Device-level quota percentages are estimates. Reliable estimates require suitable evidence over an appropriate period. Review the evidence and assumptions before applying calibration.

## Privacy

QuotaMate is designed for local monitoring. Usage history and preferences are stored in the chosen local data directory. Source files and databases are not part of this repository. Optional synchronization or group features, when enabled, have separate controls and disclosures in the application. Do not share diagnostic reports until they have been reviewed.

## System requirements

- Windows 10 version 22H2, build 19045 or later, or Windows 11.
- .NET Framework 4.8 or later for the setup launcher.
- A supported x64 or ARM64 Windows device.
- About 550 MB free for the application payload, plus working space for local data and backups.

The current release contains both x64 and ARM64 payloads. Runtime behavior on physical ARM64 hardware and Windows 10 has not been fully verified. Windows 10 and ARM64 are compatibility targets for this pre-release.

## Known limitations

- Account-level consumption and local token counts are separate measurements.
- Device-level quota percentages are estimates and are not guaranteed measurements.
- Work, cloud, and cross-device attribution can be incomplete.
- Calibration quality depends on the evidence available to the application.
- QuotaMate cannot modify or extend quotas managed by an AI provider.
- The Windows installer is currently unsigned.

## Building from source

Requirements are Node.js 22.5 or later, npm, and Windows. Install locked dependencies and run the checks:

```powershell
npm ci
npm test
npm run typecheck
npm run build
```

The universal installer additionally needs the Windows .NET Framework compiler and the x64 and ARM64 Electron runtime inputs used by the packaging scripts. The release script validates native PE machine types before bundling.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a change. Keep changes focused, preserve privacy boundaries, and include relevant tests. Do not include real usage records, account screenshots, local paths, or credentials in issues and pull requests.

## Security

Please report a suspected vulnerability through GitHub's private security reporting flow when available. See [SECURITY.md](SECURITY.md).

## License

QuotaMate contributions are licensed under the MIT License. The repository retains the original upstream copyright and license notice. See [LICENSE](LICENSE), [ATTRIBUTIONS.md](ATTRIBUTIONS.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits and acknowledgments

QuotaMate is an independent community project built on the open-source foundation of [Danielw412/AI-usage-tracker](https://github.com/Danielw412/AI-usage-tracker). It is not affiliated with or endorsed by OpenAI. Provider names are used only to describe compatibility.

<p dir="rtl" align="right"><a href="README_FA.md">مطالعهٔ راهنمای فارسی</a></p>



