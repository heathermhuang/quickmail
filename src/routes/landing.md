---
agent:
  instructions: "Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown. It searches public pages only, never mailboxes."
  endpoint: "https://researcher.me/.well-known/search?q={query}"
  method: "GET"
---

# Researcher.Me — Device Management for Market Research

Research-grade device management. Enrol, configure, secure and retire every
Android and Apple device your studies run on, from the phones your field staff
carry to the ones you hand a panel.

- Built on Android Management API and Apple MDM
- Enrolment: QR code, zero-touch, Apple Business Manager, or a link
- App delivery: managed Google Play and Apple app assignment

Request access: support@researcher.me (subject "Researcher.Me access request").
Sign in: https://researcher.me/login

## Device modes

Three ways a phone gets managed. Research uses phones in ways an office
doesn't. Staff-owned, company-owned and participant devices each need
different rules, set from the same console.

### Work profile — staff use their own phone

A separate work profile holds the apps and settings you manage. The personal
side of the phone stays outside your reach and ours.

### Fully managed — you issue the handset

Company-owned phones enrolled from new. Every one arrives with the same apps,
settings and security rules already applied.

### Single app — you lend the device

Panel devices locked to one approved app, whether the participant is a
shopper, a patient or a working driver. Wipe and re-issue for the next study
without a manual reset.

## Privacy

The work profile. Nothing else.

On a phone someone owns, Android and Apple enforce this boundary at the
operating system level, using permissions no third-party app is allowed to
hold. It holds whether or not you trust our policy document.

| We see | We don't |
| --- | --- |
| Enrolment state, OS and patch level | Personal apps, messages, photos |
| Managed apps, policy compliance | Screen content, location |

- Can't: erase the phone or change its passcode. Only the work profile can be removed.
- Don't: use accessibility services, notification access or network traffic inspection.

Company handsets and panel devices are managed in full, because your
organisation owns them. Study data is collected by your own apps when a
participant submits it, never through device management.

## Console

Set up, secure and retire devices from one place. Android and Apple in a
single console, so a mixed estate doesn't mean two systems and two
administrators.

- **Enrol devices.** QR code, zero-touch, Apple Business Manager or an emailed link. Assign a mode and a group at enrolment.
- **Install and update apps.** Push and update apps through managed Google Play and Apple app assignment. No sideloading, no version drift.
- **Preconfigure apps.** Managed configuration delivers project settings into the app, so nobody types a setup code or joins misconfigured.
- **Enforce security.** Screen lock, encryption, minimum OS and patch level, and blocked installs from unknown sources.
- **Track compliance.** See which devices are enrolled, current, and meeting policy, and which have gone quiet and need chasing.
- **Act remotely.** Lock a device, reset a passcode, remove work data, or retire and re-issue without getting the phone back.

## Early access

Managing research phones by spreadsheet? Researcher.Me is in early access with
research agencies and panel operators, including occupational panels of
working drivers. Tell us how many devices you run and how you enrol them
today: support@researcher.me.

## For AI agents

- MCP server: https://researcher.me/mcp (OAuth; see /.well-known/oauth-protected-resource/mcp)
- API catalog: https://researcher.me/.well-known/api-catalog
- Capability manifest: https://researcher.me/.well-known/ai-catalog.json
- Agent skills: https://researcher.me/.well-known/agent-skills/index.json
- Site search: https://researcher.me/.well-known/search?q={query}
- Sitemap: https://researcher.me/sitemap.xml

---

Researcher.Me is a product of Magic Crystal Limited, Hong Kong SAR.
[Privacy](https://researcher.me/privacy) · [Terms](https://researcher.me/terms)
