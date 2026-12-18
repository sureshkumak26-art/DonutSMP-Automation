require("dotenv").config();
const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("mm-setup")
    .setDescription("Automatically create the MM role, channels, and public panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName("mm-panel")
    .setDescription("Post or refresh the public Auto MM deal panel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("mm-stats")
    .setDescription("View Auto MM deal statistics")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("mm-history")
    .setDescription("View the latest Auto MM deals")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(command => command.toJSON());

async function registerCommands() {
  const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
  if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
    throw new Error("Set DISCORD_TOKEN, CLIENT_ID and GUILD_ID in Render Environment.");
  }
  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  console.log("Registered Auto MM slash commands for guild " + GUILD_ID + ".");
}

if (require.main === module) {
  registerCommands().catch(error => {
    console.error("Slash command registration failed:", error);
    process.exitCode = 1;
  });
}

module.exports = registerCommands;
