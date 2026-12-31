# Torch

They said they burned it. Torch checks.

Paste a Solana coin. Torch reads the blockchain and gives you a receipt you can share. It never connects to a wallet and never asks you to sign anything.

## What it checks

| Check | Where the answer comes from |
| --- | --- |
| How much was burned | The starting supply in the coin's pump.fun bonding curve or Raydium LaunchLab pool, compared with the supply now |
| Whether more can be minted | The coin's mint authority |
| Whether holders can be frozen | The coin's freeze authority |
| Whether someone can take holders' tokens | The permanent delegate setting on Token-2022 coins |
| What a transaction really did (needs a Helius key) | Its `burn` and `transfer` instructions, including inner ones |

A burn only counts when tokens are destroyed. Tokens sent to the dead wallet are shown separately, and tokens moved to any other account are reported as not a burn.

## Limits

- Total burned counts burns by anyone, not only the dev.
- Coins launched outside pump.fun and Raydium LaunchLab don't record a starting supply the same way, so Torch doesn't give them a percentage.
- pump.fun Mayhem Mode coins mint and burn supply on their own, so Torch doesn't give them a burn percentage.
- Torch uses free public Solana servers. When none of them answer, it says so and gives no result.
- Checking a single burn transaction is off by default, because the free servers miss too many. A free Helius key in `config.js` turns it on. Lock the key to your site first.
- A receipt image can be edited. The receipt link runs the check again.

## Run it

There is no build step and nothing to install.

```
python3 -m http.server
```

Open http://localhost:8000. Run the tests with `npm test`.

## Files

- `lib.js` reads accounts and transactions and decides the result
- `config.js` holds the optional Helius key
- `fire.js` draws the flame and the supply map (1,000 sparks, 0.1% each)
- `app.js` talks to Solana and draws the receipt
- `index.html` and `style.css` are the page
- `test/` holds the tests
