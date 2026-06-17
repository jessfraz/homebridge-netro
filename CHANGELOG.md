# Changelog

All notable changes to **homebridge-netro** are documented here.

## Unreleased
- Fix Whisperer discovery when `/npa/v1/info.json` returns sensor details under `data.sensor`.
- Populate Whisperer HomeKit services from `/npa/v1/sensor_data.json`: soil moisture, temperature, ambient light, and battery.

## 1.2.2 – 2025-08-14
- Stable release meta: ensure README & Full Changelog display on npm / Homebridge.
- Keep 1.1.4 runtime (stable) + EN‑only UI (devices first, common settings second).
- Homebridge changelog pointers configured (`homebridge.changelog` + root `changelog`).

## 1.2.0
- Marked stable: English‑only UI, devices array first, **ADD NETRO DEVICES**, **APPLY ZONES** wording.
- README/keywords refreshed for npm search; PayPal link added.

## 1.1.4
- **Discovery logs** added; `includeZones` **empty = all zones**; **stable UUIDs** preserved.
- Polling armed; clearer runtime messages.

## 1.1.3
- Fix: do not filter out all zones when `includeZones` is empty.

## 1.1.2
- Re‑integrate complete runtime (auto‑detection controller/sensor/lamp, timers, polling).
- Apple Home shows **zone name only**; accessories auto‑pruned on zone changes.

## 1.1.1
- UI corrections: **DEVICE TYPE** dropdown restored; **ADD NETRO DEVICES** label updated.

## 1.1.0
- English‑only cleanup; devices first, **COMMON SETTINGS** separate; clearer titles.

## 0.3.2
- Multiple products, per‑device zone exposure; default durations in minutes.
- Auto‑prune removed zones/accessories; improved search keywords.

## 0.3.1
- Fixes for npm README / changelog visibility.

## 0.3.0
- Move to TypeScript codebase and multi‑device architecture.

## 0.2.0 / 0.1.x
- Initial releases; basic Spark control and manual watering.
