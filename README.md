# Launch Radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sanpangzi571/token-launch-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sanpangzi571/token-launch-radar/reward.svg)](https://make.fun/c/token-radar-01)

An entry for make.fun's [best token launch radar](https://make.fun/c/token-radar-01) bounty.

Launch Radar reads the sealed DefiLlama snapshot (758 protocols at or above $5M TVL, fetched 2026-11-14) and ranks every protocol that records no token yet — 342 of them, including all 40 on the snapshot's watchlist — by the airdrop value its launch is expected to put in farmers' hands. Each row carries a concrete farm plan with costs and time budgets, and each protocol's detail view shows its valuation arithmetic factor by factor.

## The model

All figures derive from the snapshot's own fields; nothing is hardcoded by name.

1. **Peer multiple** — tokenised protocols give a market-cap/TVL multiple per category (DefiLlama market cap stands in for FDV); a category's multiple is its peers' median, shrunk toward the all-category median when peers are few.
2. **Implied FDV** — TVL × peer multiple, adjusted by 7-day TVL momentum (clamped to ±25%) and by track record (time tracked with no token, full weight at three years).
3. **Airdrop pool** — a stated assumption: 10% of implied FDV reaches the community at launch.
4. **Launch probability** — the smoothed share of the protocol's category peers that already record a token: the snapshot's own base rate.
5. **Structural adjustment** — protocols shaped like a wrapped, staked, bridged or exchange product of a token that already trades (the watchlist's own tests, applied board-wide) keep 5% of their expected pool, since their TVL mostly belongs to that existing token.

Expected value = implied FDV × 10% × launch probability × structural factor. The board ranks by it. Every figure is an estimate and is labelled one; the radar does not predict whether or when a token is issued.

## Run it

Node 22, standard library only:

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

This writes `board.json` (the ranked board), `data.js` (the dashboard's data), `dashboard/` and `screenshots/` copies, and `dossier.json` (built with `vendor/makefun-board.ts`). Two runs over the same snapshot write identical bytes. Open `out/dashboard/index.html` with `out/data.js` beside it to use the dashboard: sortable, filterable, with a detail view and farm plan per protocol, fully offline.

## Layout

- `main.ts` — entry point: reads the snapshot, writes the outputs.
- `lib/model.ts` — the ranking model, peer statistics and farm-plan generator.
- `dashboard/` — the static page (index.html, app.css, app.js).
- `screenshots/` — the board, a protocol detail view, and the watchlist filter, rendered from the built dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored byte for byte.

## License

MIT — see `LICENSE`.
