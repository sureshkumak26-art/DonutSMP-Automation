require("dotenv").config();
const {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, EmbedBuilder, Events,
  UserSelectMenuBuilder, StringSelectMenuBuilder
} = require("discord.js");
const store = require("./database");
const registerCommands = require("./deploy-commands");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const money = value => (process.env.CURRENCY_SYMBOL || "$") + Number(value).toFixed(2);
function setting(guildId, key, fallback = null) {
  return store.getSetting(guildId, key) || fallback;
}
function staffRoleFor(guildId) {
  return setting(guildId, "staff_role_id", process.env.STAFF_ROLE_ID);
}
function isStaff(member, guildId) {
  return !!member && (member.permissions.has(PermissionFlagsBits.Administrator) ||
    (staffRoleFor(guildId) && member.roles.cache.has(staffRoleFor(guildId))));
}
function panelEmbed() {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle("🍩 DonutSMP Automatic Middleman")
    .setDescription("Choose **Sell** or **Buy** to open a private ticket. Enter your own agreed price and payment currency. Staff must verify payment before completion.")
    .addFields(
      { name: "Payment currencies", value: "**LTC · BTC · ETH · USDT (TRC20)**", inline: true },
      { name: "Pricing", value: "Enter the agreed price manually in USD. No fixed rates.", inline: true },
      { name: "Amount format", value: "Use B or M (example: 2.5B or 250M)." }
    )
    .setFooter({ text: "Never trade outside your official ticket. Staff approval is required." });
}
function panelRows() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("mm:sell").setLabel("Sell").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("mm:buy").setLabel("Buy").setStyle(ButtonStyle.Primary)
  )];
}
function dealEmbed(deal) {
  const amount = deal.amount_m >= 1000
    ? (deal.amount_m / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 }) + "B"
    : deal.amount_m.toLocaleString("en-US", { maximumFractionDigits: 3 }) + "M";
  return new EmbedBuilder().setColor(deal.status === "COMPLETED" ? 0x2ECC71 : 0xF1C40F)
    .setTitle("Deal #" + deal.id + " · " + deal.type)
    .addFields(
      { name: "Amount", value: "**" + amount + "**", inline: true },
      { name: "Agreed price", value: "**" + money(deal.price) + "**", inline: true },
      { name: "Payment currency", value: "**" + (deal.currency || "Not set") + "**", inline: true },
      { name: "Payment address", value: deal.payment_address || "Not configured", inline: false },
      { name: "Transaction ID", value: deal.tx_hash || "Not submitted", inline: false },
      { name: "Payment verification", value: deal.payment_verified ? "Verified by staff" : "Not verified", inline: true },
      { name: "Creator IGN", value: deal.creator_ign, inline: true },
      { name: "Other trader IGN", value: deal.other_ign, inline: true },
      { name: "Participants", value: "Creator: <@" + deal.creator_id + ">\nSecond trader: " + (deal.other_user_id ? "<@" + deal.other_user_id + ">" : "Not added yet"), inline: false },
      { name: "Seller / Buyer", value: "Seller: " + (deal.seller_user_id ? "<@" + deal.seller_user_id + ">" : "Not assigned") + "\nBuyer: " + (deal.buyer_user_id ? "<@" + deal.buyer_user_id + ">" : "Not assigned"), inline: false },
      { name: "Status", value: deal.status, inline: true },
      { name: "Creator confirmation", value: deal.creator_confirmed ? "Confirmed" : "Waiting", inline: true }
    ).setFooter({ text: "Deal ID: " + deal.id });
}
function ticketRows(deal) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("deal:confirm:" + deal.id).setLabel("Confirm details").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("deal:dispute:" + deal.id).setLabel("Dispute").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("deal:cancel:" + deal.id).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("deal:submit_tx:" + deal.id).setLabel("Submit transaction ID").setStyle(ButtonStyle.Primary)
  );
  const staff = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("deal:approve:" + deal.id).setLabel("Staff approve").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("deal:verify:" + deal.id).setLabel("Verify payment").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("deal:complete:" + deal.id).setLabel("Mark completed").setStyle(ButtonStyle.Success)
  );
  const addTrader = new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId("deal:add_trader:" + deal.id).setPlaceholder("Add the second Discord trader").setMinValues(1).setMaxValues(1));
  const assignRoles = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId("deal:roles:" + deal.id).setPlaceholder("Staff: choose who is the seller").addOptions({ label: "Creator is Seller · second trader is Buyer", value: "creator_seller" }, { label: "Second trader is Seller · creator is Buyer", value: "other_seller" }));
  return [row, staff, addTrader, assignRoles];
}
async function sendLog(guild, deal, action) {
  const channelId = setting(guild.id, "log_channel_id", process.env.LOG_CHANNEL_ID);
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (channel?.isTextBased()) await channel.send({ embeds: [
    new EmbedBuilder().setColor(0x5865F2).setTitle("Auto MM · " + action)
      .setDescription("Deal #" + deal.id + " · " + deal.type + " · " + money(deal.price))
      .addFields({ name: "IGNs", value: deal.creator_ign + " / " + deal.other_ign },
        { name: "Status", value: deal.status })
  ] }).catch(() => {});
}
async function createTicket(interaction, deal) {
  const guild = interaction.guild;
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
  ];
  const staffRole = staffRoleFor(guild.id);
  if (deal.other_user_id) overwrites.push({ id: deal.other_user_id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  if (staffRole) overwrites.push({ id: staffRole, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  const channel = await guild.channels.create({
    name: ("deal-" + deal.id + "-" + interaction.user.username).toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 90),
    type: ChannelType.GuildText,
    parent: setting(guild.id, "ticket_category_id", process.env.TICKET_CATEGORY_ID) || undefined,
    permissionOverwrites: overwrites,
    topic: "Private Auto MM ticket for deal #" + deal.id
  });
  deal = store.updateDeal(deal.id, { channel_id: channel.id });
  await channel.send({
    content: staffRole ? "<@&" + staffRole + "> new deal ticket" : "New deal ticket",
    embeds: [dealEmbed(deal)],
    components: ticketRows(deal)
  });
  await interaction.followUp({ content: "Your private ticket is ready: " + channel, ephemeral: true });
  await sendLog(guild, deal, "CREATED");
}
function parseAmount(raw) {
  const value = raw.trim().toUpperCase().replace(/,/g, "");
  const match = value.match(/^(\d+(?:\.\d+)?)\s*(B|M)$/);
  if (!match) return null;
  const amountM = Number(match[1]) * (match[2] === "B" ? 1000 : 1);
  if (!Number.isFinite(amountM) || amountM <= 0 || amountM > 100000000) return null;
  return amountM;
}

client.once(Events.ClientReady, ready => {
  console.log("Auto MM online as " + ready.user.tag);
  const panelId = setting(client.guilds.cache.first()?.id || "", "panel_channel_id", process.env.PANEL_CHANNEL_ID);
  if (panelId) console.log("Use /mm-panel in the configured panel channel to publish the permanent panel.");
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "mm-setup") {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
          return interaction.reply({ content: "Only server administrators can run setup.", ephemeral: true });
        await interaction.deferReply({ ephemeral: true });
        const guild = interaction.guild;
        const makeOrReuseRole = async () => {
          const saved = setting(guild.id, "staff_role_id", process.env.STAFF_ROLE_ID);
          const existing = saved ? await guild.roles.fetch(saved).catch(() => null) : null;
          return existing || await guild.roles.create({ name: "MM Staff", color: 0x5865F2, reason: "DonutSMP Auto MM setup" });
        };
        const makeOrReuseChannel = async (key, name, type, options = {}) => {
          const saved = setting(guild.id, key);
          const existing = saved ? await guild.channels.fetch(saved).catch(() => null) : null;
          return existing || await guild.channels.create({ name, type, ...options, reason: "DonutSMP Auto MM setup" });
        };
        try {
          const role = await makeOrReuseRole();
          const makeOrReuseNamedRole = async (key, name, color) => { const saved = setting(guild.id, key); const existing = saved ? await guild.roles.fetch(saved).catch(() => null) : null; return existing || guild.roles.cache.find(r => r.name === name) || await guild.roles.create({ name, color, reason: "DonutSMP Auto MM participant roles" }); };
          const sellerRole = await makeOrReuseNamedRole("seller_role_id", "Seller", 0xE67E22);
          const buyerRole = await makeOrReuseNamedRole("buyer_role_id", "Buyer", 0x3498DB);
          const privateOverwrites = [
            { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
          ];
          const category = await makeOrReuseChannel("ticket_category_id", "MM Tickets", ChannelType.GuildCategory, { permissionOverwrites: privateOverwrites });
          const panel = await makeOrReuseChannel("panel_channel_id", "mm-deals", ChannelType.GuildText);
          const logs = await makeOrReuseChannel("log_channel_id", "mm-logs", ChannelType.GuildText, { permissionOverwrites: privateOverwrites });
          store.setSetting(guild.id, "staff_role_id", role.id);
          store.setSetting(guild.id, "seller_role_id", sellerRole.id);
          store.setSetting(guild.id, "buyer_role_id", buyerRole.id);
          store.setSetting(guild.id, "ticket_category_id", category.id);
          store.setSetting(guild.id, "panel_channel_id", panel.id);
          store.setSetting(guild.id, "log_channel_id", logs.id);
          const panelMessage = await panel.send({ embeds: [panelEmbed()], components: panelRows() });
          store.db.prepare("INSERT INTO panel_messages(guild_id,channel_id,message_id) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id,message_id=excluded.message_id")
            .run(guild.id, panel.id, panelMessage.id);
          return interaction.editReply("✅ Auto MM setup complete!\nStaff role: " + role + "\nTicket category: " + category.name + "\nPublic panel: " + panel + "\nTransaction logs: " + logs + "\n\nYour panel is posted and setup is saved in the bot database.");
        } catch (error) {
          console.error("MM setup failed:", error);
          return interaction.editReply("Setup failed. Make sure the bot has Manage Roles, Manage Channels, View Channels, Send Messages, and Embed Links permissions, and that its role is above the new MM Staff role.");
        }
      }
      if (interaction.commandName === "mm-panel") {
        const panelId = setting(interaction.guildId, "panel_channel_id", process.env.PANEL_CHANNEL_ID);
        const channel = panelId
          ? await interaction.guild.channels.fetch(panelId).catch(() => null)
          : interaction.channel;
        if (!channel?.isTextBased()) return interaction.reply({ content: "Run /mm-setup first or use a valid panel channel.", ephemeral: true });
        const message = await channel.send({ embeds: [panelEmbed()], components: panelRows() });
        store.db.prepare("INSERT INTO panel_messages(guild_id,channel_id,message_id) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id,message_id=excluded.message_id")
          .run(interaction.guildId, channel.id, message.id);
        return interaction.reply({ content: "Auto MM panel posted in " + channel + ".", ephemeral: true });
      }
      if (interaction.commandName === "mm-stats") {
        const s = store.stats(interaction.guildId);
        return interaction.reply({ ephemeral: true, embeds: [new EmbedBuilder().setTitle("Auto MM Statistics")
          .addFields(
            { name: "Total", value: String(s.total || 0), inline: true },
            { name: "Completed", value: String(s.completed || 0), inline: true },
            { name: "Pending", value: String(s.pending || 0), inline: true },
            { name: "Cancelled", value: String(s.cancelled || 0), inline: true },
            { name: "Disputed", value: String(s.disputed || 0), inline: true }
          )] });
      }
      if (interaction.commandName === "mm-history") {
        const rows = store.recent(interaction.guildId);
        const description = rows.length ? rows.map(d => "#" + d.id + " · " + d.type + " · " + d.amount_m + "M · " + money(d.price) + " · " + d.status).join("\n") : "No deals yet.";
        return interaction.reply({ ephemeral: true, embeds: [new EmbedBuilder().setTitle("Recent deals").setDescription(description) ] });
      }
    }

    if (interaction.isButton() && (interaction.customId === "mm:sell" || interaction.customId === "mm:buy")) {
      const type = interaction.customId.endsWith("sell") ? "SELL" : "BUY";
      const modal = new ModalBuilder().setCustomId("mm:create:" + type).setTitle(type === "SELL" ? "Create sell deal" : "Create buy deal");
      modal.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("amount").setLabel("Amount (example: 250M or 1B)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("your_ign").setLabel("Your Minecraft IGN").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("other_ign").setLabel("Other trader's Minecraft IGN").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("price").setLabel("Agreed price in USD (example: 12.50)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("currency").setLabel("LTC, BTC, ETH, or USDT-TRC20").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16))
      );
      return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("mm:create:")) {
      const type = interaction.customId.split(":")[2];
      const amountM = parseAmount(interaction.fields.getTextInputValue("amount"));
      if (!amountM) return interaction.reply({ content: "Invalid amount. Enter an amount like 250M or 1B.", ephemeral: true });
      const price = Number(interaction.fields.getTextInputValue("price").trim());
      const rawCurrency = interaction.fields.getTextInputValue("currency").trim().toUpperCase().replace(/\s+/g, "");
      const currencyMap = { LTC: "LTC", BTC: "BTC", ETH: "ETH", "USDT-TRC20": "USDT-TRC20", USDT: "USDT-TRC20" };
      const currency = currencyMap[rawCurrency];
      if (!Number.isFinite(price) || price <= 0 || price > 100000000) return interaction.reply({ content: "Enter a valid agreed USD price greater than zero.", ephemeral: true });
      if (!currency) return interaction.reply({ content: "Choose LTC, BTC, ETH, or USDT-TRC20.", ephemeral: true });
      const addressKey = { LTC: "LTC_PAYMENT_ADDRESS", BTC: "BTC_PAYMENT_ADDRESS", ETH: "ETH_PAYMENT_ADDRESS", "USDT-TRC20": "USDT_TRC20_PAYMENT_ADDRESS" }[currency];
      const paymentAddress = process.env[addressKey] || "";
      if (!paymentAddress) return interaction.reply({ content: "This payment currency is not configured by the server yet. Please contact staff.", ephemeral: true });
      const deal = store.createDeal({
        guild_id: interaction.guildId, creator_id: interaction.user.id, type,
        amount_m: amountM, price, currency, payment_address: paymentAddress,
        creator_ign: interaction.fields.getTextInputValue("your_ign").trim(),
        other_ign: interaction.fields.getTextInputValue("other_ign").trim()
      });
      await interaction.reply({ content: "Creating your private deal ticket…", ephemeral: true });
      return createTicket(interaction, deal);
    }

    if (interaction.isUserSelectMenu() && interaction.customId.startsWith("deal:add_trader:")) {
      const id = Number(interaction.customId.split(":")[2]); const deal = store.getDeal(id);
      if (!deal || deal.guild_id !== interaction.guildId) return interaction.reply({ content: "Deal not found.", ephemeral: true });
      if (interaction.user.id !== deal.creator_id && !isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only the creator or staff can add the second trader.", ephemeral: true });
      const traderId = interaction.values[0]; if (traderId === deal.creator_id) return interaction.reply({ content: "Choose a different Discord user.", ephemeral: true });
      const ticket = await interaction.guild.channels.fetch(deal.channel_id).catch(() => null); if (!ticket?.isTextBased()) return interaction.reply({ content: "Ticket channel not found.", ephemeral: true });
      await ticket.permissionOverwrites.edit(traderId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      const updated = store.updateDeal(id, { other_user_id: traderId, seller_user_id: null, buyer_user_id: null });
      await interaction.reply({ content: "Added <@" + traderId + "> to this ticket. Staff can now assign Seller and Buyer.", ephemeral: true });
      const messages = await ticket.messages.fetch({ limit: 20 }); const panelMessage = messages.find(m => m.author.id === client.user.id && m.embeds[0]?.footer?.text === "Deal ID: " + id);
      if (panelMessage) await panelMessage.edit({ embeds: [dealEmbed(updated)], components: ticketRows(updated) });
      await ticket.send({ content: "Second trader added: <@" + traderId + ">. Staff can now assign Seller and Buyer." }); return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("deal:roles:")) {
      const id = Number(interaction.customId.split(":")[2]); let deal = store.getDeal(id);
      if (!deal || deal.guild_id !== interaction.guildId) return interaction.reply({ content: "Deal not found.", ephemeral: true });
      if (!isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only staff can assign roles.", ephemeral: true });
      if (!deal.other_user_id) return interaction.reply({ content: "Add the second trader first.", ephemeral: true });
      const creatorSeller = interaction.values[0] === "creator_seller"; const sellerId = creatorSeller ? deal.creator_id : deal.other_user_id; const buyerId = creatorSeller ? deal.other_user_id : deal.creator_id;
      const sellerRole = await interaction.guild.roles.fetch(setting(interaction.guildId, "seller_role_id")).catch(() => null); const buyerRole = await interaction.guild.roles.fetch(setting(interaction.guildId, "buyer_role_id")).catch(() => null);
      if (!sellerRole || !buyerRole) return interaction.reply({ content: "Run /mm-setup again to create participant roles.", ephemeral: true });
      const sellerMember = await interaction.guild.members.fetch(sellerId); const buyerMember = await interaction.guild.members.fetch(buyerId);
      await Promise.all([sellerMember.roles.add(sellerRole), sellerMember.roles.remove(buyerRole).catch(() => {}), buyerMember.roles.add(buyerRole), buyerMember.roles.remove(sellerRole).catch(() => {})]);
      deal = store.updateDeal(id, { seller_user_id: sellerId, buyer_user_id: buyerId });
      await interaction.update({ embeds: [dealEmbed(deal)], components: ticketRows(deal) }); await interaction.channel.send("Seller: <@" + sellerId + "> · Buyer: <@" + buyerId + "> assigned by staff."); await sendLog(interaction.guild, deal, "PARTICIPANT_ROLES_ASSIGNED"); return;
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("deal:tx:")) {
      const id = Number(interaction.customId.split(":")[2]);
      const deal = store.getDeal(id);
      if (!deal || deal.guild_id !== interaction.guildId || interaction.user.id !== deal.creator_id) return interaction.reply({ content: "Deal not found or not yours.", ephemeral: true });
      if (deal.payment_verified || deal.status === "COMPLETED" || deal.status === "CANCELLED") return interaction.reply({ content: "This deal no longer accepts transaction submissions.", ephemeral: true });
      const txHash = interaction.fields.getTextInputValue("tx_hash").trim();
      if (!/^[a-zA-Z0-9]{20,160}$/.test(txHash)) return interaction.reply({ content: "Transaction ID format is invalid.", ephemeral: true });
      const updated = store.updateDeal(id, { tx_hash: txHash });
      await interaction.reply({ content: "Transaction ID saved. Staff must independently verify network, destination, exact amount and confirmations. Automatic on-chain verification is not enabled.", ephemeral: true });
      const ticket = await interaction.guild.channels.fetch(updated.channel_id).catch(() => null);
      if (ticket?.isTextBased()) await ticket.send({ content: "Payment transaction ID submitted. Staff: verify it independently before pressing Verify payment.", embeds: [dealEmbed(updated)] });
      await sendLog(interaction.guild, updated, "TX_SUBMITTED");
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("deal:")) {
      const [, action, idText] = interaction.customId.split(":");
      const id = Number(idText);
      let deal = store.getDeal(id);
      if (!deal || deal.guild_id !== interaction.guildId) return interaction.reply({ content: "Deal not found.", ephemeral: true });
      if (action === "submit_tx") {
        if (interaction.user.id !== deal.creator_id) return interaction.reply({ content: "Only the deal creator can submit the transaction ID.", ephemeral: true });
        const modal = new ModalBuilder().setCustomId("deal:tx:" + id).setTitle("Submit transaction ID");
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("tx_hash").setLabel("Transaction hash / ID").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(160)));
        return interaction.showModal(modal);
      }
      if (action === "confirm") {
        if (interaction.user.id !== deal.creator_id && !isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only the deal creator or staff can confirm this ticket.", ephemeral: true });
        deal = store.updateDeal(id, { creator_confirmed: 1 });
        await interaction.update({ embeds: [dealEmbed(deal)], components: ticketRows(deal) });
        return sendLog(interaction.guild, deal, "CONFIRMED");
      }
      if (["approve", "verify", "complete"].includes(action) && !isStaff(interaction.member, interaction.guildId))
        return interaction.reply({ content: "Only configured staff can use this control.", ephemeral: true });
      if (action === "approve") {
        if (!deal.creator_confirmed) return interaction.reply({ content: "The deal creator must confirm the deal details first.", ephemeral: true });
        if (deal.status !== "PENDING") return interaction.reply({ content: "This deal is not pending approval.", ephemeral: true });
        deal = store.updateDeal(id, { status: "AWAITING_STAFF" });
      } else if (action === "verify") {
        if (deal.status !== "AWAITING_STAFF") return interaction.reply({ content: "Staff must approve this deal before payment verification.", ephemeral: true });
        if (!deal.tx_hash) return interaction.reply({ content: "A transaction ID must be submitted first.", ephemeral: true });
        if (!deal.payment_address) return interaction.reply({ content: "Configure this currency's payment address in Render first.", ephemeral: true });
        deal = store.updateDeal(id, { payment_verified: 1, status: "PAYMENT_VERIFIED" });
      } else if (action === "complete") {
        if (!deal.payment_verified || deal.status !== "PAYMENT_VERIFIED") return interaction.reply({ content: "Staff must verify payment before completion.", ephemeral: true });
        deal = store.updateDeal(id, { status: "COMPLETED" });
      } else if (action === "dispute") {
        if (interaction.user.id !== deal.creator_id && !isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only the creator or staff can dispute this deal.", ephemeral: true });
        deal = store.updateDeal(id, { status: "DISPUTED" });
      } else if (action === "cancel") {
        if (interaction.user.id !== deal.creator_id && !isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only the creator or staff can cancel this deal.", ephemeral: true });
        deal = store.updateDeal(id, { status: "CANCELLED" });
      }
      await interaction.update({ embeds: [dealEmbed(deal)], components: ticketRows(deal) });
      await sendLog(interaction.guild, deal, action.toUpperCase());
    }
  } catch (error) {
    console.error(error);
    const payload = { content: "Something went wrong. Please check the bot logs and permissions.", ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

async function startBot() {
  if (!process.env.DISCORD_TOKEN) throw new Error("DISCORD_TOKEN is missing.");
  // Register guild slash commands automatically; no Render Shell needed.
  await registerCommands();
  await client.login(process.env.DISCORD_TOKEN);
}

startBot().catch(error => {
  console.error("Auto MM startup failed:", error);
  process.exit(1);
});
