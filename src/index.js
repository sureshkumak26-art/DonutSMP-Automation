require("dotenv").config();
const {
  Client, GatewayIntentBits, ChannelType, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, EmbedBuilder, Events
} = require("discord.js");
const store = require("./database");
const registerCommands = require("./deploy-commands");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const SELL_RATE = Number(process.env.SELL_RATE_PER_B || 6);
const BUY_RATE = Number(process.env.BUY_RATE_PER_B || 7);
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
    .setDescription("Choose **Sell** or **Buy** to calculate your deal and open a private ticket. A staff member must approve the trade before it can be completed.")
    .addFields(
      { name: "Selling rate", value: "**1B = $6**", inline: true },
      { name: "Buying rate", value: "**1B = $7**", inline: true },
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
      { name: "Accepted payment coins", value: "**USDT · LTC · ETH · BTC · USDC**", inline: false },
      { name: "Creator IGN", value: deal.creator_ign, inline: true },
      { name: "Other trader IGN", value: deal.other_ign, inline: true },
      { name: "Status", value: deal.status, inline: true },
      { name: "Creator confirmation", value: deal.creator_confirmed ? "Confirmed" : "Waiting", inline: true }
    ).setFooter({ text: "Deal ID: " + deal.id });
}
function ticketRows(deal) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("deal:confirm:" + deal.id).setLabel("Confirm details").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("deal:dispute:" + deal.id).setLabel("Dispute").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("deal:cancel:" + deal.id).setLabel("Cancel").setStyle(ButtonStyle.Secondary)
  );
  const staff = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("deal:approve:" + deal.id).setLabel("Staff approve").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("deal:complete:" + deal.id).setLabel("Mark completed").setStyle(ButtonStyle.Success)
  );
  return [row, staff];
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
          const privateOverwrites = [
            { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
          ];
          const category = await makeOrReuseChannel("ticket_category_id", "MM Tickets", ChannelType.GuildCategory, { permissionOverwrites: privateOverwrites });
          const panel = await makeOrReuseChannel("panel_channel_id", "mm-deals", ChannelType.GuildText);
          const logs = await makeOrReuseChannel("log_channel_id", "mm-logs", ChannelType.GuildText, { permissionOverwrites: privateOverwrites });
          store.setSetting(guild.id, "staff_role_id", role.id);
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
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("other_ign").setLabel("Other trader's Minecraft IGN").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16))
      );
      return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("mm:create:")) {
      const type = interaction.customId.split(":")[2];
      const amountM = parseAmount(interaction.fields.getTextInputValue("amount"));
      if (!amountM) return interaction.reply({ content: "Invalid amount. Enter an amount like 250M or 1B.", ephemeral: true });
      const rate = type === "SELL" ? SELL_RATE : BUY_RATE;
      const price = amountM / 1000 * rate;
      const deal = store.createDeal({
        guild_id: interaction.guildId, creator_id: interaction.user.id, type,
        amount_m: amountM, price,
        creator_ign: interaction.fields.getTextInputValue("your_ign").trim(),
        other_ign: interaction.fields.getTextInputValue("other_ign").trim()
      });
      await interaction.reply({ content: "Creating your private deal ticket…", ephemeral: true });
      return createTicket(interaction, deal);
    }

    if (interaction.isButton() && interaction.customId.startsWith("deal:")) {
      const [, action, idText] = interaction.customId.split(":");
      const id = Number(idText);
      let deal = store.getDeal(id);
      if (!deal || deal.guild_id !== interaction.guildId) return interaction.reply({ content: "Deal not found.", ephemeral: true });
      if (action === "confirm") {
        if (interaction.user.id !== deal.creator_id && !isStaff(interaction.member, interaction.guildId)) return interaction.reply({ content: "Only the deal creator or staff can confirm this ticket.", ephemeral: true });
        deal = store.updateDeal(id, { creator_confirmed: 1 });
        await interaction.update({ embeds: [dealEmbed(deal)], components: ticketRows(deal) });
        return sendLog(interaction.guild, deal, "CONFIRMED");
      }
      if (["approve", "complete"].includes(action) && !isStaff(interaction.member, interaction.guildId))
        return interaction.reply({ content: "Only configured staff can use this control.", ephemeral: true });
      if (action === "approve") {
        if (deal.status !== "PENDING") return interaction.reply({ content: "This deal is not pending approval.", ephemeral: true });
        deal = store.updateDeal(id, { status: "AWAITING_STAFF" });
      } else if (action === "complete") {
        if (deal.status !== "AWAITING_STAFF") return interaction.reply({ content: "Staff must approve this deal first.", ephemeral: true });
        deal = store.updateDeal(id, { status: "COMPLETED" });
      } else if (action === "dispute") {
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
