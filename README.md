# DonutSMP Auto MM Bot

Discord.js v14 middleman ticket workflow for DonutSMP trades. Uses SQLite for persistent deal records.

## Features
- `/mm-setup`: creates the MM Staff role, private ticket category, public panel and private logs channel.
- `/mm-panel`, `/mm-stats`, and `/mm-history` staff commands.
- Buy/Sell panel buttons open a private ticket.
- Trader enters the Minecraft amount, both IGNs, the manually agreed USD price, and payment currency. There are **no fixed buy/sell rates**.
- Supported payment choices: LTC, BTC, native ETH, and USDT on **TRC20 only**.
- Ticket shows the configured receiving address for the selected currency.
- Trader can submit a transaction hash/ID; staff can mark payment verified and only then mark the deal completed.
- SQLite stores deals, transaction IDs and payment verification state; additive migrations preserve existing databases.
- Staff logs for deal actions.

## Payment safety — read before using real funds
This version does **not** automatically monitor blockchains, confirm deposits, or send crypto payouts. A transaction ID is only a claim until staff independently checks the correct chain/network, destination address, exact amount, token contract where relevant, confirmation/finality status, and that the transaction has not already been used for another deal. The **Verify payment** control is a staff attestation, not an automated blockchain check. Do not mark a payment verified based only on a screenshot or a submitted hash. Never store seed phrases or private keys in this bot or GitHub.

Automatic payment detection and automated release/refund are intentionally not enabled. They require a trusted chain data provider, network-specific verification, idempotency, secure custody/signing design, and testing before handling real funds.

## Setup
1. Create a Discord application and bot in the Discord Developer Portal.
2. Invite it with the `bot` and `applications.commands` scopes. Grant View Channels, Send Messages, Embed Links, Read Message History, Manage Channels, Manage Roles and Manage Permissions. Keep the bot role above MM Staff.
3. Copy `.env.example` to `.env` and set `DISCORD_TOKEN`, `CLIENT_ID`, and `GUILD_ID`. Configure only the payment addresses you actually control and have verified.
4. Use Node.js 22 and run:
   ```bash
   npm install
   npm start
   ```
5. Run `/mm-setup` as a server administrator.

## Render
Deploy as a Background Worker with build command `npm install` and start command `npm start`. Set the environment variables in Render. Attach a persistent disk and set `DATABASE_PATH` to a path on that disk if deal history must survive worker restarts/redeploys.

## Known limitations
- The other trader's Minecraft IGN is collected, but this version does not automatically add a second Discord user to the private ticket. Staff must verify identities and manage ticket access manually.
- Payment verification is manual; no chain API or automatic payout integration is included.
- Use a test environment and small test transactions before any real-value operation.

Never ask users to share passwords, Discord tokens, wallet seed phrases or private keys.
