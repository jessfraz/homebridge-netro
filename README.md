# homebridge-netro

**Homebridge plugin for Netro** smart garden devices: Spark / Sprite / Pixie / Stream / Whisperer / Lapland S1.

> ⚠️ **Disclaimer**: tested with **Netro Spark** only for now. Other devices use the same API but are not yet fully verified. Feedback welcome via GitHub issues.  
> 💙 **Support**: https://paypal.me/mashgundash

## Features
- **Manual watering** with duration **in minutes** (converted to whole minutes for the Netro API).
- **Zone filtering** per device via `includeZones` (hide unused zones from Apple Home).
- **Multiple devices** (Spark / Sprite / Pixie / Stream / Whisperer / Lapland S1).
- **Auto‑prune hidden zones/accessories** so you **don't** need to click “Reset Accessories” when changing `includeZones`.
- Optional **French** labels when your system language is French or when `locale: "fr"` is set.

## Install
```bash
npm install -g homebridge-netro
```

## Configure (UI or `config.json`)
See `config.schema.json` for field descriptions. Example in previous messages.

## Changelog
The Homebridge UI reads this file via the `homebridge.changelog` field (served from unpkg):  
https://unpkg.com/homebridge-netro/CHANGELOG.md
