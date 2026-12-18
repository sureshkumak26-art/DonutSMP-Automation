# DonutSMP Auto MM Bot

A Discord.js v14 automatic middleman workflow for DonutSMP money deals. It uses SQLite, a persistent public Buy/Sell panel, private deal tickets, staff approval, dispute/cancel controls and deal logs.

## Rates
- Selling: **1B = $6**
- Buying: **1B = $7**
- The calculator accepts B and M amounts (for example, 1B, 250M or 2.5B).

## Features
- `/mm-setup`: automatically creates the MM Staff role, private ticket category, public panel channel and private transaction-log channel, then posts the Buy/Sell panel. Run once as a server administrator.
- `/mm-panel`: post or refresh the public Buy/Sell panel.
- Buy/Sell buttons open a form for amount and both Minecraft IGNs.
- Automatically calculates the estimated USD value.
- Creates a private ticket visible to the creator and configured staff role.
- Ticket controls: confirm details, dispute, cancel, staff approve and mark completed.
- `/mm-stats` and `/mm-history` for staff reporting.
- SQLite persistence for deals and panel message metadata.
- Optional log channel.

## Setup
1. Create a Discord application and bot in the Discord Developer Portal.
2. Enable the bot and invite it with the `bot` and `applications.commands` scopes. Grant View Channels, Send Messages, Embed Links, Read Message History, Manage Channels, Manage Roles and Manage Permissions.
3. Copy `.env.example` to `.env` and fill in the values.
4. Install Node.js 20.11+.
5. Run:
   ```bash
   npm install
   npm run deploy-commands
   npm start
   ```
6. In your server, run `/mm-setup` as an administrator. It creates and saves the required role/channels and posts the panel. Run `/mm-panel` later if you want to post another panel message.

## Environment
See `.env.example`. `DISCORD_TOKEN`, `CLIENT_ID` and `GUILD_ID` are required. The `/mm-setup` command creates and stores the staff role, panel channel, ticket category and log channel in SQLite, so the related ID variables are optional when using automatic setup. `DATABASE_PATH` defaults to `./data/deals.sqlite`; rates default to 6 and 7 dollars per billion.

## Important workflow note
This first version creates a private ticket for the person who opens the deal and staff. It collects the other trader's Minecraft IGN but does not yet grant a second Discord user access automatically. Add the other trader to the ticket manually or provide their Discord user ID in a later enhancement. A staff member must approve before a deal can be marked completed.

Never ask users to share passwords, session tokens, or wallet seed phrases. Follow the server's rules and applicable trading/payment laws.
