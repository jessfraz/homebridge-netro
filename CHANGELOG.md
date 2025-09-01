# Changelog

## 0.3.2 - 2025-08-13
### Fixed
- **Homebridge changelog**: switch to `https://unpkg.com/homebridge-netro/CHANGELOG.md` for a reliable source (works even without GitHub releases).
- **Valve auto-close**: extra safeguards ensure the valve returns to **Closed** (Active=0, InUse=0) when the duration elapses, plus on next poll.

### Notes
- Keep minutes-based durations, auto-prune of hidden zones, multi-device & FR/EN labels.
