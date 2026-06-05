require('dotenv').config();
const { Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, ChannelType, PermissionsBitField } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, getVoiceConnection } = require('@discordjs/voice');
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

// ==================== DATABASE ====================
const dbDir = path.join(__dirname, 'database');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
const db = new Database(path.join(dbDir, 'weak.db'));

db.exec(`
CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id TEXT PRIMARY KEY, prefix TEXT DEFAULT ',', welcome_channel TEXT, welcome_message TEXT DEFAULT 'Welcome {user.mention}!',
  goodbye_channel TEXT, goodbye_message TEXT DEFAULT '{user.tag} left.', log_channel TEXT, starboard_channel TEXT,
  starboard_threshold INTEGER DEFAULT 3, autorole TEXT, bump_channel TEXT, bump_message TEXT,
  leaderboard_channel TEXT, leaderboard_enabled INTEGER DEFAULT 0, randomvc_enabled INTEGER DEFAULT 0,
  randomvc_source_channel TEXT, randomvc_target_category TEXT, jail_role TEXT, muted_role TEXT,
  image_muted_role TEXT, reaction_muted_role TEXT, jail_channel TEXT, modlog_channel TEXT, dj_role TEXT,
  voicemaster_category TEXT, voicemaster_default_name TEXT DEFAULT "{user.display_name}'s vc",
  voicemaster_default_bitrate INTEGER DEFAULT 64, voicemaster_interface_channel TEXT,
  voicemaster_join_channel TEXT, voicemaster_join_role TEXT, levelup_channel TEXT,
  levelup_message TEXT DEFAULT 'GG {user.mention}, level {level}!', snipe_enabled INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS user_activity (
  guild_id TEXT, user_id TEXT, messages INTEGER DEFAULT 0, voice_minutes INTEGER DEFAULT 0,
  xp INTEGER DEFAULT 0, level INTEGER DEFAULT 1, last_message TIMESTAMP, PRIMARY KEY (guild_id, user_id)
);
CREATE TABLE IF NOT EXISTS level_rewards (guild_id TEXT, level INTEGER, role_id TEXT, PRIMARY KEY (guild_id, level));
CREATE TABLE IF NOT EXISTS auto_responders (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, trigger TEXT, response TEXT, exact_match INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reaction_roles (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, message_id TEXT, emoji TEXT, role_id TEXT, UNIQUE(guild_id, message_id, emoji));
CREATE TABLE IF NOT EXISTS button_roles (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, message_id TEXT, custom_id TEXT, role_id TEXT, label TEXT, style TEXT DEFAULT 'PRIMARY', UNIQUE(guild_id, message_id, custom_id));
CREATE TABLE IF NOT EXISTS counters (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, type TEXT, format TEXT);
CREATE TABLE IF NOT EXISTS giveaways (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, message_id TEXT, prize TEXT, winners INTEGER DEFAULT 1, ends_at TIMESTAMP, ended INTEGER DEFAULT 0, host_id TEXT, required_roles TEXT, min_level INTEGER DEFAULT 0, max_level INTEGER DEFAULT 999, description TEXT, thumbnail TEXT, image TEXT);
CREATE TABLE IF NOT EXISTS giveaway_entries (giveaway_id INTEGER, user_id TEXT, PRIMARY KEY (giveaway_id, user_id));
CREATE TABLE IF NOT EXISTS cases (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, case_number INTEGER, type TEXT, target_id TEXT, moderator_id TEXT, reason TEXT, duration TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS snipe (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, user_id TEXT, content TEXT, attachments TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS edit_snipe (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, user_id TEXT, old_content TEXT, new_content TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS voicemaster_channels (guild_id TEXT, channel_id TEXT PRIMARY KEY, owner_id TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS ticket_panels (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, name TEXT, channel_id TEXT, category_id TEXT, message_id TEXT, support_roles TEXT);
CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, panel_id INTEGER, channel_id TEXT, user_id TEXT, status TEXT DEFAULT 'open', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS blacklist (guild_id TEXT, user_id TEXT, reason TEXT, moderator_id TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (guild_id, user_id));
CREATE TABLE IF NOT EXISTS command_aliases (guild_id TEXT, alias TEXT, command TEXT, PRIMARY KEY (guild_id, alias));
CREATE TABLE IF NOT EXISTS starboard (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, original_message_id TEXT, starboard_message_id TEXT, stars INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, guild_id TEXT, channel_id TEXT, message TEXT, remind_at TIMESTAMP, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS polls (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, message_id TEXT, question TEXT, options TEXT, ends_at TIMESTAMP, ended INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS poll_votes (poll_id INTEGER, user_id TEXT, option_index INTEGER, PRIMARY KEY (poll_id, user_id));
CREATE TABLE IF NOT EXISTS marriages (guild_id TEXT, user1_id TEXT, user2_id TEXT, married_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (guild_id, user1_id, user2_id));
CREATE TABLE IF NOT EXISTS slowmode (guild_id TEXT, channel_id TEXT, duration INTEGER, PRIMARY KEY (guild_id, channel_id));
CREATE TABLE IF NOT EXISTS locked_channels (guild_id TEXT, channel_id TEXT, everyone_perms INTEGER, PRIMARY KEY (guild_id, channel_id));
CREATE TABLE IF NOT EXISTS hidden_channels (guild_id TEXT, channel_id TEXT, everyone_perms INTEGER, PRIMARY KEY (guild_id, channel_id));
CREATE TABLE IF NOT EXISTS social_feeds (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, channel_id TEXT, platform TEXT, username TEXT, last_post_id TEXT, check_interval INTEGER DEFAULT 300);
CREATE TABLE IF NOT EXISTS bump_reminders (guild_id TEXT PRIMARY KEY, channel_id TEXT, last_bump TIMESTAMP, next_bump TIMESTAMP);
CREATE TABLE IF NOT EXISTS antinuke_whitelist (guild_id TEXT, user_id TEXT, PRIMARY KEY (guild_id, user_id));
CREATE TABLE IF NOT EXISTS fake_permissions (guild_id TEXT, user_id TEXT, permission TEXT, PRIMARY KEY (guild_id, user_id, permission));
`);

// ==================== HELPERS ====================
function createEmbed(options = {}) {
  const embed = new EmbedBuilder().setColor(options.color || 0x2f3136).setTimestamp();
  if (options.title) embed.setTitle(options.title);
  if (options.description) embed.setDescription(options.description);
  if (options.footer) embed.setFooter({ text: options.footer });
  if (options.thumbnail) embed.setThumbnail(options.thumbnail);
  if (options.image) embed.setImage(options.image);
  return embed;
}

function parseDuration(input) {
  if (!input) return null;
  const match = input.match(/^(\d+)([smhdw])$/i);
  if (!match) return null;
  const [, num, unit] = match;
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };
  return parseInt(num) * multipliers[unit.toLowerCase()];
}

function parseTime(input) {
  if (!input) return null;
  const match = input.match(/^(\d+)([smhd])$/i);
  if (!match) return null;
  const [, num, unit] = match;
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  return parseInt(num) * multipliers[unit.toLowerCase()];
}

function getXPForLevel(level) {
  return 5 * Math.pow(level, 2) + 50 * level + 100;
}

function trackMessage(guildId, userId) {
  db.prepare(`INSERT INTO user_activity (guild_id, user_id, messages, last_message) VALUES (?, ?, 1, CURRENT_TIMESTAMP) ON CONFLICT(guild_id, user_id) DO UPDATE SET messages = messages + 1, last_message = CURRENT_TIMESTAMP`).run(guildId, userId);
  const xpGain = Math.floor(Math.random() * 10) + 15;
  db.prepare(`UPDATE user_activity SET xp = xp + ? WHERE guild_id = ? AND user_id = ?`).run(xpGain, guildId, userId);
  checkLevelUp(guildId, userId);
}

function trackVoice(guildId, userId, minutes) {
  db.prepare(`INSERT INTO user_activity (guild_id, user_id, voice_minutes) VALUES (?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET voice_minutes = voice_minutes + excluded.voice_minutes`).run(guildId, userId, minutes);
}

function checkLevelUp(guildId, userId) {
  const user = db.prepare('SELECT * FROM user_activity WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  if (!user) return;
  const xpNeeded = getXPForLevel(user.level);
  if (user.xp >= xpNeeded) {
    const newLevel = user.level + 1;
    db.prepare('UPDATE user_activity SET level = ?, xp = xp - ? WHERE guild_id = ? AND user_id = ?').run(newLevel, xpNeeded, guildId, userId);
    return { leveledUp: true, newLevel };
  }
  return { leveledUp: false };
}

function getLeaderboard(guildId, limit = 10) {
  return db.prepare(`SELECT user_id, messages, voice_minutes, xp, level FROM user_activity WHERE guild_id = ? ORDER BY xp DESC LIMIT ?`).all(guildId, limit);
}

function getRank(guildId, userId) {
  const user = db.prepare('SELECT * FROM user_activity WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  if (!user) return null;
  const rank = db.prepare(`SELECT COUNT(*) + 1 as rank FROM user_activity WHERE guild_id = ? AND xp > ?`).get(guildId, user.xp);
  const xpNeeded = getXPForLevel(user.level);
  return { ...user, rank: rank.rank, xpNeeded, xpProgress: user.xp };
}

async function endGiveaway(client, gw, reroll = false) {
  db.prepare('UPDATE giveaways SET ended = 1 WHERE id = ?').run(gw.id);
  const entries = db.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ?').all(gw.id);
  const winners = []; const pool = entries.map(e => e.user_id);
  if (pool.length === 0) {
    const channel = client.channels.cache.get(gw.channel_id);
    if (channel) { const msg = await channel.messages.fetch(gw.message_id).catch(() => null); if (msg) { const embed = EmbedBuilder.from(msg.embeds[0]); embed.setDescription((embed.data.description || '') + '\n\n**No valid entries!**'); embed.setColor(0xe74c3c); await msg.edit({ embeds: [embed], components: [] }); } }
    return;
  }
  for (let j = 0; j < gw.winners && pool.length > 0; j++) { const idx = Math.floor(Math.random() * pool.length); winners.push(pool.splice(idx, 1)[0]); }
  const winnerMentions = winners.map(id => `<@${id}>`).join(', ');
  const channel = client.channels.cache.get(gw.channel_id);
  if (channel) {
    const msg = await channel.messages.fetch(gw.message_id).catch(() => null);
    if (msg) { const embed = EmbedBuilder.from(msg.embeds[0]); embed.setDescription((embed.data.description || '') + `\n\n**${reroll ? 'Reroll' : 'Winner'}${gw.winners > 1 ? 's' : ''}:** ${winnerMentions}`); embed.setColor(0x2ecc71); await msg.edit({ embeds: [embed], components: [] }); if (!reroll) await channel.send({ content: `🎉 Congratulations ${winnerMentions}! You won **${gw.prize}**!` }).catch(() => {}); }
  }
}

// ==================== CLIENT ====================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildBans,
    GatewayIntentBits.GuildEmojisAndStickers, GatewayIntentBits.GuildIntegrations, GatewayIntentBits.GuildWebhooks,
    GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildMessageTyping,
    GatewayIntentBits.DirectMessages, GatewayIntentBits.DirectMessageReactions, GatewayIntentBits.DirectMessageTyping,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildScheduledEvents,
    GatewayIntentBits.AutoModerationConfiguration, GatewayIntentBits.AutoModerationExecution
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User, Partials.GuildMember]
});

const cooldowns = new Map();
const voiceTimers = new Map();
const games = new Map();

// ==================== COMMANDS ====================
const commands = {};

function cmd(name, perms, execute) {
  commands[name] = { perms, execute };
}

function hasPerm(member, perm) {
  if (!perm) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  return member.permissions.has(perm);
}

function getPrefix(guildId) {
  const s = db.prepare('SELECT prefix FROM guild_settings WHERE guild_id = ?').get(guildId);
  return s?.prefix || ',';
}

function argsFromContent(content, prefix) {
  const withoutPrefix = content.slice(prefix.length).trim();
  const parts = withoutPrefix.split(/\s+/);
  return parts;
}

// ==================== MODERATION ====================
cmd('ban', PermissionFlagsBits.BanMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to ban.');
  const reason = args.slice(1).join(' ') || 'No reason';
  const duration = args.find(a => /^\d+[smhdw]$/i.test(a));
  const soft = args.includes('--soft');
  const hard = args.includes('--hard');
  if (member.id === msg.author.id) return msg.reply('Cannot ban yourself.');
  if (member.roles.highest.position >= msg.member.roles.highest.position) return msg.reply('Cannot ban this member.');
  const days = hard ? 7 : 0;
  await member.ban({ reason: `${reason} | By ${msg.author.tag}`, deleteMessageDays: days });
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, soft ? 'softban' : (hard ? 'hardban' : 'ban'), member.id, msg.author.id, reason, duration || 'Permanent');
  if (soft && duration) { const ms = parseDuration(duration); if (ms) setTimeout(() => msg.guild.members.unban(member.id, 'Soft ban expired').catch(() => {}), ms); }
  msg.reply({ embeds: [createEmbed({ title: `${soft ? 'Soft Ban' : (hard ? 'Hard Ban' : 'Ban')} | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Reason:** ${reason}\n**Duration:** ${duration || 'Permanent'}`, color: 0xe74c3c })] });
});

cmd('kick', PermissionFlagsBits.KickMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to kick.');
  const reason = args.slice(1).join(' ') || 'No reason';
  if (member.id === msg.author.id) return msg.reply('Cannot kick yourself.');
  if (member.roles.highest.position >= msg.member.roles.highest.position) return msg.reply('Cannot kick this member.');
  await member.kick(`${reason} | By ${msg.author.tag}`);
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason) VALUES (?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, 'kick', member.id, msg.author.id, reason);
  msg.reply({ embeds: [createEmbed({ title: `Kick | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Reason:** ${reason}`, color: 0xe67e22 })] });
});

cmd('timeout', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to timeout.');
  const durationStr = args[1];
  const reason = args.slice(2).join(' ') || 'No reason';
  if (!durationStr) return msg.reply('Provide duration: 1s, 1m, 1h, 1d, 1w');
  const ms = parseDuration(durationStr);
  if (!ms) return msg.reply('Invalid duration. Use: 1s, 1m, 1h, 1d, 1w');
  if (ms > 2419200000) return msg.reply('Max 28 days.');
  await member.timeout(ms, `${reason} | By ${msg.author.tag}`);
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, 'timeout', member.id, msg.author.id, reason, durationStr);
  msg.reply({ embeds: [createEmbed({ title: `Timeout | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Duration:** ${durationStr}\n**Reason:** ${reason}`, color: 0xf39c12 })] });
});

cmd('warn', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to warn.');
  const reason = args.slice(1).join(' ') || 'No reason';
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason) VALUES (?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, 'warn', member.id, msg.author.id, reason);
  msg.reply({ embeds: [createEmbed({ title: `Warn | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Reason:** ${reason}`, color: 0xf1c40f })] });
  try { await member.send(`You were warned in **${msg.guild.name}**: ${reason}`); } catch {}
});

cmd('unwarn', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const caseNum = parseInt(args[0]);
  if (!caseNum) return msg.reply('Provide a case number.');
  const caseData = db.prepare('SELECT * FROM cases WHERE guild_id = ? AND case_number = ? AND type = ?').get(msg.guild.id, caseNum, 'warn');
  if (!caseData) return msg.reply('Warning case not found.');
  db.prepare('DELETE FROM cases WHERE guild_id = ? AND case_number = ?').run(msg.guild.id, caseNum);
  msg.reply({ embeds: [createEmbed({ title: 'Warning Removed', description: `Removed case #${caseNum} for <@${caseData.target_id}>`, color: 0x2ecc71 })] });
});

cmd('mute', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to mute.');
  const reason = args.slice(1).join(' ') || 'No reason';
  const duration = args.find(a => /^\d+[smhdw]$/i.test(a));
  const settings = db.prepare('SELECT muted_role FROM guild_settings WHERE guild_id = ?').get(msg.guild.id);
  if (!settings?.muted_role) return msg.reply('No muted role set. Use `,setupmute` first.');
  const role = msg.guild.roles.cache.get(settings.muted_role);
  if (!role) return msg.reply('Muted role not found.');
  await member.roles.add(role, `${reason} | By ${msg.author.tag}`);
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, 'mute', member.id, msg.author.id, reason, duration || 'Permanent');
  if (duration) { const ms = parseDuration(duration); if (ms) setTimeout(() => member.roles.remove(role).catch(() => {}), ms); }
  msg.reply({ embeds: [createEmbed({ title: `Mute | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Reason:** ${reason}\n**Duration:** ${duration || 'Permanent'}`, color: 0xe74c3c })] });
});

cmd('unmute', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to unmute.');
  const settings = db.prepare('SELECT muted_role FROM guild_settings WHERE guild_id = ?').get(msg.guild.id);
  if (!settings?.muted_role) return msg.reply('No muted role set.');
  const role = msg.guild.roles.cache.get(settings.muted_role);
  if (!role) return msg.reply('Muted role not found.');
  await member.roles.remove(role);
  msg.reply({ embeds: [createEmbed({ title: 'Unmute', description: `**Member:** ${member.user.tag} has been unmuted.`, color: 0x2ecc71 })] });
});

cmd('jail', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to jail.');
  const reason = args.slice(1).join(' ') || 'No reason';
  const settings = db.prepare('SELECT jail_role, jail_channel FROM guild_settings WHERE guild_id = ?').get(msg.guild.id);
  if (!settings?.jail_role) return msg.reply('Jail not set up. Use `,setup` first.');
  const role = msg.guild.roles.cache.get(settings.jail_role);
  if (!role) return msg.reply('Jail role not found.');
  await member.roles.set([role], `${reason} | By ${msg.author.tag}`);
  const caseNum = (db.prepare('SELECT COUNT(*) as count FROM cases WHERE guild_id = ?').get(msg.guild.id).count || 0) + 1;
  db.prepare('INSERT INTO cases (guild_id, case_number, type, target_id, moderator_id, reason) VALUES (?, ?, ?, ?, ?, ?)').run(msg.guild.id, caseNum, 'jail', member.id, msg.author.id, reason);
  msg.reply({ embeds: [createEmbed({ title: `Jail | Case #${caseNum}`, description: `**Member:** ${member.user.tag}\n**Reason:** ${reason}`, color: 0xe74c3c })] });
  if (settings.jail_channel) { const jc = msg.guild.channels.cache.get(settings.jail_channel); if (jc) jc.send(`${member} has been jailed. Reason: ${reason}`).catch(() => {}); }
});

cmd('unjail', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to unjail.');
  const settings = db.prepare('SELECT jail_role FROM guild_settings WHERE guild_id = ?').get(msg.guild.id);
  if (!settings?.jail_role) return msg.reply('Jail not set up.');
  const role = msg.guild.roles.cache.get(settings.jail_role);
  if (!role) return msg.reply('Jail role not found.');
  await member.roles.remove(role);
  msg.reply({ embeds: [createEmbed({ title: 'Unjail', description: `**Member:** ${member.user.tag} has been unjailed.`, color: 0x2ecc71 })] });
});

cmd('unban', PermissionFlagsBits.BanMembers, async (msg, args) => {
  const userId = args[0];
  if (!userId) return msg.reply('Provide a user ID to unban.');
  const reason = args.slice(1).join(' ') || 'No reason';
  try { await msg.guild.members.unban(userId, `${reason} | By ${msg.author.tag}`); msg.reply({ embeds: [createEmbed({ title: 'Unban', description: `**User ID:** ${userId} has been unbanned.`, color: 0x2ecc71 })] }); }
  catch { msg.reply('Could not unban this user.'); }
});

cmd('setup', PermissionFlagsBits.Administrator, async (msg, args) => {
  let jailRole = msg.guild.roles.cache.find(r => r.name === 'Jailed');
  if (!jailRole) jailRole = await msg.guild.roles.create({ name: 'Jailed', color: 0x2c3e50, permissions: new PermissionsBitField(), reason: 'Weak Bot' });
  let jailChannel = msg.guild.channels.cache.find(c => c.name === 'jail');
  if (!jailChannel) jailChannel = await msg.guild.channels.create({ name: 'jail', type: ChannelType.GuildText, permissionOverwrites: [{ id: msg.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] }, { id: jailRole.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages] }], reason: 'Weak Bot' });
  let modLog = msg.guild.channels.cache.find(c => c.name === 'mod-log');
  if (!modLog) modLog = await msg.guild.channels.create({ name: 'mod-log', type: ChannelType.GuildText, permissionOverwrites: [{ id: msg.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] }], reason: 'Weak Bot' });
  db.prepare(`INSERT INTO guild_settings (guild_id, jail_role, jail_channel, modlog_channel) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET jail_role = excluded.jail_role, jail_channel = excluded.jail_channel, modlog_channel = excluded.modlog_channel`).run(msg.guild.id, jailRole.id, jailChannel.id, modLog.id);
  msg.reply({ embeds: [createEmbed({ title: 'Setup Complete', description: `Created/Updated:\n• **Jail Role:** ${jailRole}\n• **Jail Channel:** ${jailChannel}\n• **Mod Log:** ${modLog}`, color: 0x2ecc71 })] });
});

cmd('setupmute', PermissionFlagsBits.Administrator, async (msg, args) => {
  const roles = ['Muted', 'Image Muted', 'Reaction Muted'];
  for (const r of roles) { if (!msg.guild.roles.cache.find(role => role.name === r)) await msg.guild.roles.create({ name: r, color: 0x95a5a6, permissions: new PermissionsBitField(), reason: 'Weak Bot' }); }
  const muted = msg.guild.roles.cache.find(r => r.name === 'Muted');
  const imgMuted = msg.guild.roles.cache.find(r => r.name === 'Image Muted');
  const reactMuted = msg.guild.roles.cache.find(r => r.name === 'Reaction Muted');
  db.prepare(`INSERT INTO guild_settings (guild_id, muted_role, image_muted_role, reaction_muted_role) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET muted_role = excluded.muted_role, image_muted_role = excluded.image_muted_role, reaction_muted_role = excluded.reaction_muted_role`).run(msg.guild.id, muted?.id, imgMuted?.id, reactMuted?.id);
  msg.reply({ embeds: [createEmbed({ title: 'Mute Setup Complete', description: `Created roles:\n• **Muted**\n• **Image Muted**\n• **Reaction Muted**`, color: 0x2ecc71 })] });
});

cmd('slowmode', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const durationStr = args[0];
  const channel = msg.mentions.channels.first() || msg.channel;
  if (!durationStr) return msg.reply('Provide duration: 5s, 1m, 1h, off');
  if (durationStr.toLowerCase() === 'off' || durationStr === '0') { await channel.setRateLimitPerUser(0); db.prepare('DELETE FROM slowmode WHERE guild_id = ? AND channel_id = ?').run(msg.guild.id, channel.id); return msg.reply({ embeds: [createEmbed({ title: 'Slowmode Disabled', description: `Disabled in ${channel}`, color: 0x2ecc71 })] }); }
  const seconds = parseTime(durationStr);
  if (!seconds || seconds < 0 || seconds > 21600) return msg.reply('Invalid duration. Use: 1s-6h or off');
  await channel.setRateLimitPerUser(seconds);
  db.prepare('INSERT INTO slowmode (guild_id, channel_id, duration) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET duration = excluded.duration').run(msg.guild.id, channel.id, seconds);
  msg.reply({ embeds: [createEmbed({ title: 'Slowmode Set', description: `Set to **${durationStr}** in ${channel}`, color: 0x3498db })] });
});

cmd('lock', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  const reason = args.join(' ') || 'No reason';
  db.prepare('INSERT INTO locked_channels (guild_id, channel_id, everyone_perms) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET everyone_perms = excluded.everyone_perms').run(msg.guild.id, channel.id, '');
  await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { SendMessages: false }, { reason: `${reason} | By ${msg.author.tag}` });
  msg.reply({ embeds: [createEmbed({ title: '🔒 Channel Locked', description: `${channel} has been locked.\n**Reason:** ${reason}`, color: 0xe74c3c })] });
});

cmd('unlock', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  db.prepare('DELETE FROM locked_channels WHERE guild_id = ? AND channel_id = ?').run(msg.guild.id, channel.id);
  await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { SendMessages: null });
  msg.reply({ embeds: [createEmbed({ title: '🔓 Channel Unlocked', description: `${channel} has been unlocked.`, color: 0x2ecc71 })] });
});

cmd('hide', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  const reason = args.join(' ') || 'No reason';
  db.prepare('INSERT INTO hidden_channels (guild_id, channel_id, everyone_perms) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET everyone_perms = excluded.everyone_perms').run(msg.guild.id, channel.id, '');
  await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { ViewChannel: false }, { reason: `${reason} | By ${msg.author.tag}` });
  msg.reply({ embeds: [createEmbed({ title: '👁️ Channel Hidden', description: `${channel} is now hidden.\n**Reason:** ${reason}`, color: 0xe74c3c })] });
});

cmd('unhide', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  db.prepare('DELETE FROM hidden_channels WHERE guild_id = ? AND channel_id = ?').run(msg.guild.id, channel.id);
  await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { ViewChannel: null });
  msg.reply({ embeds: [createEmbed({ title: '👁️ Channel Unhidden', description: `${channel} is now visible.`, color: 0x2ecc71 })] });
});

cmd('nuke', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  if (channel.type !== ChannelType.GuildText) return msg.reply('Text channels only.');
  const nukeMsg = await msg.reply({ embeds: [createEmbed({ title: '💥 Nuking...', description: 'Recreating in 3 seconds...', color: 0xe74c3c })] });
  setTimeout(async () => { const nc = await channel.clone({ reason: `Nuked by ${msg.author.tag}` }); await channel.delete(`Nuked by ${msg.author.tag}`); nc.send({ embeds: [createEmbed({ title: '💥 Channel Nuked', description: `Nuked by ${msg.author.tag}`, color: 0xe74c3c, image: 'https://media.giphy.com/media/HhTXt43pk1I1W/giphy.gif' })] }); }, 3000);
});

cmd('purge', PermissionFlagsBits.ManageMessages, async (msg, args) => {
  const amount = parseInt(args[0]);
  if (!amount || amount < 1 || amount > 100) return msg.reply('Provide a number between 1 and 100.');
  const member = msg.mentions.members.first();
  const contains = args.find(a => a.startsWith('"') && a.endsWith('"'));
  const messages = await msg.channel.messages.fetch({ limit: amount + 1 });
  let toDelete = messages;
  if (member) toDelete = toDelete.filter(m => m.author.id === member.id);
  if (contains) { const text = contains.slice(1, -1).toLowerCase(); toDelete = toDelete.filter(m => m.content.toLowerCase().includes(text)); }
  const deleted = await msg.channel.bulkDelete(toDelete, true);
  msg.reply({ embeds: [createEmbed({ title: '🗑️ Purge Complete', description: `Deleted **${deleted.size - 1}** messages.`, color: 0x2ecc71 })] }).then(m => setTimeout(() => m.delete().catch(() => {}), 5000));
});

cmd('strip', PermissionFlagsBits.ManageRoles, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to strip.');
  const reason = args.slice(1).join(' ') || 'No reason';
  if (member.id === msg.author.id) return msg.reply('Cannot strip yourself.');
  if (member.roles.highest.position >= msg.member.roles.highest.position) return msg.reply('Cannot strip this member.');
  const rolesToRemove = member.roles.cache.filter(r => r.id !== msg.guild.id && r.position < msg.member.roles.highest.position);
  await member.roles.remove(rolesToRemove, `${reason} | By ${msg.author.tag}`);
  msg.reply({ embeds: [createEmbed({ title: '👤 Stripped', description: `Removed **${rolesToRemove.size}** roles from ${member.user.tag}.`, color: 0xe74c3c })] });
});

cmd('stripall', PermissionFlagsBits.Administrator, async (msg, args) => {
  const reason = args.join(' ') || 'Mass strip';
  const members = await msg.guild.members.fetch();
  let count = 0;
  for (const [, member] of members) {
    if (member.id === msg.author.id || member.user.bot) continue;
    if (member.roles.highest.position >= msg.member.roles.highest.position) continue;
    const rolesToRemove = member.roles.cache.filter(r => r.id !== msg.guild.id && r.position < msg.member.roles.highest.position);
    if (rolesToRemove.size > 0) { await member.roles.remove(rolesToRemove, `${reason} | By ${msg.author.tag}`).catch(() => {}); count++; }
  }
  msg.reply({ embeds: [createEmbed({ title: '👤 Mass Strip', description: `Stripped **${count}** members.`, color: 0xe74c3c })] });
});

cmd('stripstaff', PermissionFlagsBits.Administrator, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a staff member to strip.');
  const reason = args.slice(1).join(' ') || 'No reason';
  const dangerousPerms = [PermissionFlagsBits.Administrator, PermissionFlagsBits.BanMembers, PermissionFlagsBits.KickMembers, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.MentionEveryone, PermissionFlagsBits.ModerateMembers];
  const staffRoles = member.roles.cache.filter(r => r.id !== msg.guild.id && (r.permissions.has(PermissionFlagsBits.Administrator) || dangerousPerms.some(p => r.permissions.has(p))));
  await member.roles.remove(staffRoles, `${reason} | By ${msg.author.tag}`);
  msg.reply({ embeds: [createEmbed({ title: '👤 Staff Stripped', description: `Removed **${staffRoles.size}** staff roles from ${member.user.tag}.`, color: 0xe74c3c })] });
});

cmd('case', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const caseNum = parseInt(args[0]);
  if (!caseNum) return msg.reply('Provide a case number.');
  const caseData = db.prepare('SELECT * FROM cases WHERE guild_id = ? AND case_number = ?').get(msg.guild.id, caseNum);
  if (!caseData) return msg.reply('Case not found.');
  msg.reply({ embeds: [createEmbed({ title: `Case #${caseData.case_number} | ${caseData.type.toUpperCase()}`, description: `**Target:** <@${caseData.target_id}>\n**Mod:** <@${caseData.moderator_id}>\n**Reason:** ${caseData.reason}\n**Duration:** ${caseData.duration || 'N/A'}\n**Active:** ${caseData.active ? 'Yes' : 'No'}`, color: caseData.active ? 0xe74c3c : 0x95a5a6 })] });
});

cmd('reason', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const caseNum = parseInt(args[0]);
  const reason = args.slice(1).join(' ');
  if (!caseNum || !reason) return msg.reply('Usage: ,reason <case> <new reason>');
  const caseData = db.prepare('SELECT * FROM cases WHERE guild_id = ? AND case_number = ?').get(msg.guild.id, caseNum);
  if (!caseData) return msg.reply('Case not found.');
  db.prepare('UPDATE cases SET reason = ? WHERE guild_id = ? AND case_number = ?').run(reason, msg.guild.id, caseNum);
  msg.reply({ embeds: [createEmbed({ title: '✏️ Case Updated', description: `Updated case #${caseNum} reason.`, color: 0x3498db })] });
});

cmd('cases', PermissionFlagsBits.ModerateMembers, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member) return msg.reply('Mention a member to view cases.');
  const cases = db.prepare('SELECT * FROM cases WHERE guild_id = ? AND target_id = ? ORDER BY case_number DESC').all(msg.guild.id, member.id);
  if (!cases.length) return msg.reply('No cases found.');
  const embed = createEmbed({ title: `Cases for ${member.user.tag}`, color: 0x3498db });
  cases.slice(0, 10).forEach(c => embed.addFields({ name: `Case #${c.case_number} | ${c.type.toUpperCase()}`, value: `**Mod:** <@${c.moderator_id}>\n**Reason:** ${c.reason}`, inline: false }));
  msg.reply({ embeds: [embed] });
});

// ==================== UTILITY COMMANDS ====================
cmd('avatar', null, async (msg, args) => {
  const member = msg.mentions.members.first() || msg.member;
  const avatarURL = member.user.displayAvatarURL({ size: 4096, dynamic: true });
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`${member.user.tag}'s Avatar`).setImage(avatarURL).setColor(0x2f3136).setURL(avatarURL)] });
});

cmd('banner', null, async (msg, args) => {
  const user = msg.mentions.users.first() || msg.author;
  const fetched = await user.fetch();
  if (!fetched.banner) return msg.reply('This user has no banner.');
  const bannerURL = fetched.bannerURL({ size: 4096, dynamic: true });
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`${user.tag}'s Banner`).setImage(bannerURL).setColor(0x2f3136).setURL(bannerURL)] });
});

cmd('servericon', null, async (msg, args) => {
  if (!msg.guild.icon) return msg.reply('This server has no icon.');
  const iconURL = msg.guild.iconURL({ size: 4096, dynamic: true });
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`${msg.guild.name}'s Icon`).setImage(iconURL).setColor(0x2f3136).setURL(iconURL)] });
});

cmd('serverbanner', null, async (msg, args) => {
  if (!msg.guild.banner) return msg.reply('This server has no banner.');
  const bannerURL = msg.guild.bannerURL({ size: 4096, dynamic: true });
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`${msg.guild.name}'s Banner`).setImage(bannerURL).setColor(0x2f3136).setURL(bannerURL)] });
});

cmd('userinfo', null, async (msg, args) => {
  const member = msg.mentions.members.first() || msg.member;
  const user = member.user;
  const roles = member.roles.cache.filter(r => r.id !== msg.guild.id).sort((a, b) => b.position - a.position).map(r => r.toString()).slice(0, 10).join(' ') || 'None';
  const embed = new EmbedBuilder().setTitle(user.tag).setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 })).setColor(member.displayColor || 0x2f3136)
    .addFields(
      { name: 'ID', value: user.id, inline: true },
      { name: 'Nickname', value: member.nickname || 'None', inline: true },
      { name: 'Bot', value: user.bot ? 'Yes' : 'No', inline: true },
      { name: 'Created', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
      { name: 'Joined', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true },
      { name: 'Status', value: member.presence?.status || 'Offline', inline: true },
      { name: `Roles [${member.roles.cache.size - 1}]`, value: roles }
    ).setFooter({ text: `Requested by ${msg.author.tag}` }).setTimestamp();
  msg.reply({ embeds: [embed] });
});

cmd('serverinfo', null, async (msg, args) => {
  const guild = msg.guild;
  const owner = await guild.fetchOwner();
  const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText).size;
  const voiceChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice).size;
  const categories = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory).size;
  const embed = new EmbedBuilder().setTitle(guild.name).setThumbnail(guild.iconURL({ dynamic: true, size: 256 })).setColor(0x2f3136)
    .addFields(
      { name: 'ID', value: guild.id, inline: true },
      { name: 'Owner', value: owner.user.tag, inline: true },
      { name: 'Created', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:R>`, inline: true },
      { name: 'Members', value: `${guild.memberCount}`, inline: true },
      { name: 'Boosts', value: `${guild.premiumSubscriptionCount || 0} (Level ${guild.premiumTier})`, inline: true },
      { name: 'Verification', value: guild.verificationLevel, inline: true },
      { name: 'Channels', value: `Text: ${textChannels}\nVoice: ${voiceChannels}\nCategories: ${categories}`, inline: true },
      { name: 'Roles', value: `${guild.roles.cache.size}`, inline: true },
      { name: 'Emojis', value: `${guild.emojis.cache.size}`, inline: true }
    ).setFooter({ text: `Requested by ${msg.author.tag}` }).setTimestamp();
  msg.reply({ embeds: [embed] });
});

cmd('snipe', null, async (msg, args) => {
  const index = parseInt(args[0]) || 1;
  const snipes = db.prepare('SELECT * FROM snipe WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT ?').all(msg.guild.id, msg.channel.id, index);
  if (!snipes || snipes.length < index) return msg.reply('Nothing to snipe here.');
  const snipe = snipes[index - 1];
  const user = await msg.client.users.fetch(snipe.user_id).catch(() => null);
  const embed = new EmbedBuilder().setAuthor({ name: user?.tag || 'Unknown', iconURL: user?.displayAvatarURL() }).setDescription(snipe.content || '*No content*').setColor(0x2f3136).setFooter({ text: `Message deleted • ${index}/${snipes.length}` }).setTimestamp(new Date(snipe.created_at));
  if (snipe.attachments) { const attachments = JSON.parse(snipe.attachments); if (attachments.length > 0) embed.setImage(attachments[0]); }
  msg.reply({ embeds: [embed] });
});

cmd('editsnipe', null, async (msg, args) => {
  const index = parseInt(args[0]) || 1;
  const snipes = db.prepare('SELECT * FROM edit_snipe WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT ?').all(msg.guild.id, msg.channel.id, index);
  if (!snipes || snipes.length < index) return msg.reply('Nothing to editsnipe here.');
  const snipe = snipes[index - 1];
  const user = await msg.client.users.fetch(snipe.user_id).catch(() => null);
  const embed = new EmbedBuilder().setAuthor({ name: user?.tag || 'Unknown', iconURL: user?.displayAvatarURL() }).addFields(
    { name: 'Before', value: snipe.old_content || '*Empty*' },
    { name: 'After', value: snipe.new_content || '*Empty*' }
  ).setColor(0x2f3136).setFooter({ text: `Message edited • ${index}/${snipes.length}` }).setTimestamp(new Date(snipe.created_at));
  msg.reply({ embeds: [embed] });
});

cmd('poll', null, async (msg, args) => {
  if (args.length < 3) return msg.reply('Usage: ,poll "question" "option1" "option2" ...');
  const question = args[0].replace(/^"|"$/g, '');
  const options = args.slice(1).map(a => a.replace(/^"|"$/g, ''));
  const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
  const description = options.map((opt, idx) => `${emojis[idx]} ${opt}`).join('\n');
  const embed = new EmbedBuilder().setTitle(`📊 ${question}`).setDescription(description).setColor(0x3498db).setFooter({ text: `Poll by ${msg.author.tag} • React to vote` }).setTimestamp();
  const pollMsg = await msg.reply({ embeds: [embed] });
  for (let j = 0; j < options.length; j++) await pollMsg.react(emojis[j]);
  db.prepare('INSERT INTO polls (guild_id, channel_id, message_id, question, options) VALUES (?, ?, ?, ?, ?)').run(msg.guild.id, msg.channel.id, pollMsg.id, question, JSON.stringify(options));
});

cmd('remind', null, async (msg, args) => {
  if (args.length < 2) return msg.reply('Usage: ,remind <time> <message> — e.g., ,remind 1h check oven');
  const timeStr = args[0];
  const message = args.slice(1).join(' ');
  const ms = parseDuration(timeStr);
  if (!ms) return msg.reply('Invalid time. Use: 1s, 1m, 1h, 1d, 1w');
  const remindAt = new Date(Date.now() + ms);
  db.prepare('INSERT INTO reminders (user_id, guild_id, channel_id, message, remind_at) VALUES (?, ?, ?, ?, ?)').run(msg.author.id, msg.guild.id, msg.channel.id, message, remindAt.toISOString());
  msg.reply({ embeds: [createEmbed({ title: '⏰ Reminder Set', description: `I will remind you about:\n**${message}**\n\n**When:** <t:${Math.floor(remindAt.getTime() / 1000)}:R>`, color: 0x3498db })] });
});

cmd('firstmsg', null, async (msg, args) => {
  const channel = msg.mentions.channels.first() || msg.channel;
  const messages = await channel.messages.fetch({ limit: 1, after: '0' });
  const firstMsg = messages.first();
  if (!firstMsg) return msg.reply('Could not find first message.');
  msg.reply({ embeds: [new EmbedBuilder().setAuthor({ name: firstMsg.author.tag, iconURL: firstMsg.author.displayAvatarURL() }).setDescription(firstMsg.content || '*No content*').setColor(0x2f3136).setFooter({ text: `ID: ${firstMsg.id}` }).setTimestamp(firstMsg.createdAt)] });
});

cmd('translate', null, async (msg, args) => {
  if (args.length < 2) return msg.reply('Usage: ,translate <to> <text> — e.g., ,translate es hello world');
  const to = args[0];
  const text = args.slice(1).join(' ');
  try {
    const response = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=auto|${to}`);
    const data = await response.json();
    if (data.responseStatus !== 200) return msg.reply('Translation failed. Check language code.');
    msg.reply({ embeds: [new EmbedBuilder().setTitle('🌐 Translation').addFields({ name: 'Original', value: text }, { name: `Translated (${to})`, value: data.responseData.translatedText }).setColor(0x3498db).setFooter({ text: 'Powered by MyMemory API' })] });
  } catch { msg.reply('Translation service unavailable.'); }
});

cmd('weather', null, async (msg, args) => {
  if (!args.length) return msg.reply('Usage: ,weather <city> — e.g., ,weather London');
  const location = args.join(' ');
  try {
    const response = await fetch(`https://wttr.in/${encodeURIComponent(location)}?format=j1`);
    const data = await response.json();
    if (!data.current_condition) return msg.reply('Location not found.');
    const current = data.current_condition[0];
    const area = data.nearest_area[0];
    msg.reply({ embeds: [new EmbedBuilder().setTitle(`🌤️ Weather in ${area.areaName[0].value}, ${area.country[0].value}`).setDescription(`**${current.weatherDesc[0].value}**`).addFields(
      { name: 'Temperature', value: `${current.temp_C}°C / ${current.temp_F}°F`, inline: true },
      { name: 'Feels Like', value: `${current.FeelsLikeC}°C / ${current.FeelsLikeF}°F`, inline: true },
      { name: 'Humidity', value: `${current.humidity}%`, inline: true },
      { name: 'Wind', value: `${current.windspeedKmph} km/h ${current.winddir16Point}`, inline: true },
      { name: 'Visibility', value: `${current.visibility} km`, inline: true },
      { name: 'Pressure', value: `${current.pressure} hPa`, inline: true }
    ).setColor(0x3498db).setFooter({ text: 'Powered by wttr.in' })] });
  } catch { msg.reply('Weather service unavailable.'); }
});

// ==================== FUN COMMANDS ====================
cmd('8ball', null, async (msg, args) => {
  if (!args.length) return msg.reply('Ask a question! Usage: ,8ball <question>');
  const responses = ['It is certain.', 'It is decidedly so.', 'Without a doubt.', 'Yes – definitely.', 'You may rely on it.', 'As I see it, yes.', 'Most likely.', 'Outlook good.', 'Yes.', 'Signs point to yes.', 'Reply hazy, try again.', 'Ask again later.', 'Better not tell you now.', 'Cannot predict now.', 'Concentrate and ask again.', "Don't count on it.", 'My reply is no.', 'My sources say no.', 'Outlook not so good.', 'Very doubtful.'];
  msg.reply({ embeds: [new EmbedBuilder().setTitle('🎱 Magic 8-Ball').addFields({ name: 'Question', value: args.join(' ') }, { name: 'Answer', value: responses[Math.floor(Math.random() * responses.length)] }).setColor(0x9b59b6).setFooter({ text: `Asked by ${msg.author.tag}` })] });
});

cmd('coinflip', null, async (msg, args) => {
  const result = Math.random() < 0.5 ? 'Heads' : 'Tails';
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`${result === 'Heads' ? '🪙' : '💿'} Coin Flip`).setDescription(`**${result}**`).setColor(0xf1c40f)] });
});

cmd('dice', null, async (msg, args) => {
  const sides = parseInt(args[0]) || 6;
  const amount = parseInt(args[1]) || 1;
  if (sides < 2 || sides > 100 || amount < 1 || amount > 10) return msg.reply('Usage: ,dice [sides] [amount] — sides: 2-100, amount: 1-10');
  const rolls = []; let total = 0;
  for (let j = 0; j < amount; j++) { const roll = Math.floor(Math.random() * sides) + 1; rolls.push(roll); total += roll; }
  msg.reply({ embeds: [new EmbedBuilder().setTitle(`🎲 Rolling ${amount}d${sides}`).setDescription(`**Rolls:** ${rolls.join(', ')}\n**Total:** ${total}`).setColor(0xe74c3c)] });
});

cmd('meme', null, async (msg, args) => {
  try { const response = await fetch('https://meme-api.com/gimme'); const data = await response.json();
    msg.reply({ embeds: [new EmbedBuilder().setTitle(data.title).setImage(data.url).setURL(data.postLink).setColor(0x2f3136).setFooter({ text: `👍 ${data.ups} | r/${data.subreddit}` })] });
  } catch { msg.reply('Could not fetch a meme.'); }
});

cmd('roast', null, async (msg, args) => {
  const roasts = ["You're like a cloud. When you disappear, it's a beautiful day.", "I'd agree with you but then we'd both be wrong.", "You're not stupid; you just have bad luck thinking.", "If I had a face like yours, I'd sue my parents.", "You're proof that evolution can go in reverse.", "I'd explain it to you, but I don't have any crayons.", "You're the reason the gene pool needs a lifeguard.", "You're not dumb, you just have bad luck when it comes to thinking.", "If laughter is the best medicine, your face must be curing the world.", "You're like a software update. Whenever I see you, I think 'Not now.'"];
  const member = msg.mentions.members.first() || msg.member;
  msg.reply({ embeds: [new EmbedBuilder().setTitle('🔥 Roast').setDescription(`${member}, ${roasts[Math.floor(Math.random() * roasts.length)]}`).setColor(0xe74c3c)] });
});

cmd('compliment', null, async (msg, args) => {
  const compliments = ["You're more fun than a ball pit filled with candy.", "You're like a ray of sunshine on a rainy day.", "If you were a vegetable, you'd be a cute-cumber.", "You're more amazing than a double rainbow.", "You're the reason someone smiles today.", "You're cooler than a polar bear's toenails.", "You're like a really good book - hard to put down.", "You're the human equivalent of a warm blanket.", "You're more awesome than a ninja riding a dinosaur.", "You're the sprinkles on the cupcake of life."];
  const member = msg.mentions.members.first() || msg.member;
  msg.reply({ embeds: [new EmbedBuilder().setTitle('💫 Compliment').setDescription(`${member}, ${compliments[Math.floor(Math.random() * compliments.length)]}`).setColor(0x2ecc71)] });
});

cmd('marry', null, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member || member.id === msg.author.id || member.user.bot) return msg.reply('Mention someone to marry!');
  const existing = db.prepare('SELECT * FROM marriages WHERE guild_id = ? AND (user1_id = ? OR user2_id = ?)').get(msg.guild.id, msg.author.id, msg.author.id);
  if (existing) return msg.reply('You are already married!');
  const existing2 = db.prepare('SELECT * FROM marriages WHERE guild_id = ? AND (user1_id = ? OR user2_id = ?)').get(msg.guild.id, member.id, member.id);
  if (existing2) return msg.reply(`${member.user.tag} is already married!`);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('accept').setLabel('Yes 💍').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('decline').setLabel('No ❌').setStyle(ButtonStyle.Danger)
  );
  const proposalMsg = await msg.reply({ content: `${member}, ${msg.author.tag} wants to marry you! Do you accept?`, components: [row] });
  const collector = proposalMsg.createMessageComponentCollector({ time: 60000 });
  collector.on('collect', async (btn) => {
    if (btn.user.id !== member.id) return btn.reply({ content: 'This is not for you!', ephemeral: true });
    if (btn.customId === 'accept') { db.prepare('INSERT INTO marriages (guild_id, user1_id, user2_id) VALUES (?, ?, ?)').run(msg.guild.id, msg.author.id, member.id); await btn.update({ content: `💍 ${msg.author} and ${member} are now married!`, components: [] }); }
    else { await btn.update({ content: `💔 ${member.user.tag} declined the proposal.`, components: [] }); }
    collector.stop();
  });
  collector.on('end', () => { proposalMsg.edit({ content: '⏰ Proposal expired.', components: [] }).catch(() => {}); });
});

cmd('divorce', null, async (msg, args) => {
  const marriage = db.prepare('SELECT * FROM marriages WHERE guild_id = ? AND (user1_id = ? OR user2_id = ?)').get(msg.guild.id, msg.author.id, msg.author.id);
  if (!marriage) return msg.reply('You are not married!');
  const partnerId = marriage.user1_id === msg.author.id ? marriage.user2_id : marriage.user1_id;
  const partner = await msg.client.users.fetch(partnerId).catch(() => null);
  db.prepare('DELETE FROM marriages WHERE guild_id = ? AND (user1_id = ? OR user2_id = ?)').run(msg.guild.id, msg.author.id, msg.author.id);
  msg.reply({ embeds: [new EmbedBuilder().setTitle('💔 Divorce').setDescription(`${msg.author.tag} has divorced ${partner?.tag || 'their partner'}.`).setColor(0x95a5a6)] });
});

cmd('tictactoe', null, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member || member.id === msg.author.id || member.user.bot) return msg.reply('Mention an opponent!');
  const gameId = `${msg.channel.id}-${msg.author.id}-${member.id}`;
  const board = Array(9).fill(null);
  let currentPlayer = msg.author.id;
  games.set(gameId, { board, players: [msg.author.id, member.id], currentPlayer });
  const getButtons = () => {
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 3; c++) {
        const idx = r * 3 + c; const val = board[idx];
        row.addComponents(new ButtonBuilder().setCustomId(`ttt-${idx}`).setStyle(val === msg.author.id ? ButtonStyle.Success : (val === member.id ? ButtonStyle.Danger : ButtonStyle.Secondary)).setLabel(val === msg.author.id ? 'X' : (val === member.id ? 'O' : '·')).setDisabled(val !== null));
      } rows.push(row);
    } return rows;
  };
  const embed = new EmbedBuilder().setTitle('⭕ Tic-Tac-Toe').setDescription(`${msg.author} (X) vs ${member} (O)\n\n**Current Turn:** ${msg.author}`).setColor(0x3498db);
  const gameMsg = await msg.reply({ embeds: [embed], components: getButtons() });
  const collector = gameMsg.createMessageComponentCollector({ time: 300000 });
  collector.on('collect', async (btn) => {
    const game = games.get(gameId); if (!game) return;
    if (btn.user.id !== game.currentPlayer) return btn.reply({ content: 'Not your turn!', ephemeral: true });
    const idx = parseInt(btn.customId.split('-')[1]); if (game.board[idx] !== null) return btn.reply({ content: 'Taken!', ephemeral: true });
    game.board[idx] = btn.user.id; game.currentPlayer = game.players[0] === btn.user.id ? game.players[1] : game.players[0];
    const checkWin = () => { const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]; for (const [a,b,c] of wins) { if (game.board[a] && game.board[a] === game.board[b] && game.board[a] === game.board[c]) return game.board[a]; } if (game.board.every(c => c !== null)) return 'draw'; return null; };
    const winner = checkWin(); const currentUser = await msg.client.users.fetch(game.currentPlayer);
    if (winner) { games.delete(gameId); const winEmbed = new EmbedBuilder().setTitle('⭕ Tic-Tac-Toe').setDescription(winner === 'draw' ? "It's a draw!" : `${await msg.client.users.fetch(winner)} wins! 🎉`).setColor(winner === 'draw' ? 0xf1c40f : 0x2ecc71); return btn.update({ embeds: [winEmbed], components: getButtons().map(r => { r.components.forEach(c => c.setDisabled(true)); return r; }) }); }
    embed.setDescription(`${msg.author} (X) vs ${member} (O)\n\n**Current Turn:** ${currentUser}`); await btn.update({ embeds: [embed], components: getButtons() });
  });
  collector.on('end', () => { games.delete(gameId); gameMsg.edit({ components: [] }).catch(() => {}); });
});

cmd('blacktea', null, async (msg, args) => {
  const member = msg.mentions.members.first();
  if (!member || member.id === msg.author.id || member.user.bot) return msg.reply('Mention an opponent!');
  const words = ['apple', 'banana', 'cherry', 'dragon', 'eagle', 'forest', 'galaxy', 'honey', 'island', 'jungle', 'knight', 'lemon', 'mountain', 'ocean', 'penguin', 'queen', 'rabbit', 'sunset', 'tiger', 'unicorn', 'violet', 'wizard', 'xenon', 'yellow', 'zebra'];
  const startWord = words[Math.floor(Math.random() * words.length)];
  const usedWords = [startWord]; let currentPlayer = msg.author.id; let lastLetter = startWord.slice(-1);
  const embed = new EmbedBuilder().setTitle('🍵 Blacktea Word Game').setDescription(`Starting word: **${startWord}**\nNext word must start with: **${lastLetter.toUpperCase()}**\n\n**Current Turn:** ${msg.author}`).setColor(0x3498db);
  const gameMsg = await msg.reply({ embeds: [embed] });
  const filter = m => m.author.id === currentPlayer && m.content.toLowerCase().startsWith(lastLetter) && m.content.length > 2 && !usedWords.includes(m.content.toLowerCase());
  const collector = msg.channel.createMessageCollector({ filter, time: 30000 });
  collector.on('collect', async (m) => {
    const word = m.content.toLowerCase(); usedWords.push(word); lastLetter = word.slice(-1); currentPlayer = currentPlayer === msg.author.id ? member.id : msg.author.id;
    const currentUser = await msg.client.users.fetch(currentPlayer);
    embed.setDescription(`Last word: **${word}**\nNext word must start with: **${lastLetter.toUpperCase()}**\n\n**Current Turn:** ${currentUser}`);
    await gameMsg.edit({ embeds: [embed] });
  });
  collector.on('end', () => {
    const loser = currentPlayer === msg.author.id ? msg.author : member;
    const winner = currentPlayer === msg.author.id ? member : msg.author;
    embed.setDescription(`Game Over! ${loser} ran out of time!\n\n**Winner:** ${winner}`).setColor(0xe74c3c);
    gameMsg.edit({ embeds: [embed] }).catch(() => {});
  });
});

// ==================== VOICE & MUSIC COMMANDS ====================
cmd('voicemaster', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'setup') {
    const category = msg.mentions.channels.first();
    let joinChannel = msg.guild.channels.cache.find(c => c.name === 'join-to-create');
    if (!joinChannel) joinChannel = await msg.guild.channels.create({ name: 'join-to-create', type: ChannelType.GuildVoice, parent: category?.id || null, permissionOverwrites: [{ id: msg.guild.id, allow: [PermissionsBitField.Flags.Connect, PermissionsBitField.Flags.ViewChannel] }], reason: 'Weak Bot' });
    let interfaceChannel = msg.guild.channels.cache.find(c => c.name === 'interface');
    if (!interfaceChannel) interfaceChannel = await msg.guild.channels.create({ name: 'interface', type: ChannelType.GuildText, parent: category?.id || null, permissionOverwrites: [{ id: msg.guild.id, deny: [PermissionsBitField.Flags.SendMessages], allow: [PermissionsBitField.Flags.ViewChannel] }], reason: 'Weak Bot' });
    const embed = new EmbedBuilder().setTitle('🎙️ VoiceMaster Interface').setDescription('Use these buttons to control your voice channel:').setColor(0x3498db);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('vm-rename').setLabel('Rename').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('vm-limit').setLabel('Limit').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('vm-lock').setLabel('Lock').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('vm-ghost').setLabel('Ghost').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('vm-claim').setLabel('Claim').setStyle(ButtonStyle.Success)
    );
    await interfaceChannel.send({ embeds: [embed], components: [row] });
    db.prepare(`INSERT INTO guild_settings (guild_id, voicemaster_join_channel, voicemaster_interface_channel, voicemaster_category) VALUES (?, ?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET voicemaster_join_channel = excluded.voicemaster_join_channel, voicemaster_interface_channel = excluded.voicemaster_interface_channel, voicemaster_category = excluded.voicemaster_category`).run(guildId, joinChannel.id, interfaceChannel.id, category?.id || null);
    return msg.reply({ embeds: [createEmbed({ title: 'VoiceMaster Setup', description: `Created:\n• **Join to Create:** ${joinChannel}\n• **Interface:** ${interfaceChannel}`, color: 0x2ecc71 })] });
  }
  const vmChannel = db.prepare('SELECT * FROM voicemaster_channels WHERE guild_id = ? AND channel_id = ?').get(guildId, msg.member.voice.channel?.id);
  if (!vmChannel) return msg.reply('You must be in a VoiceMaster channel.');
  if (vmChannel.owner_id !== msg.author.id && sub !== 'claim') return msg.reply('You do not own this channel.');
  const channel = msg.member.voice.channel;
  switch (sub) {
    case 'rename': if (!args[1]) return msg.reply('Provide a new name: ,voicemaster rename <name>'); await channel.setName(args.slice(1).join(' ')); return msg.reply({ embeds: [createEmbed({ title: 'Renamed', description: `Channel renamed to **${args.slice(1).join(' ')}**`, color: 0x2ecc71 })] });
    case 'limit': if (!args[1]) return msg.reply('Provide a limit: ,voicemaster limit <number>'); await channel.setUserLimit(parseInt(args[1])); return msg.reply({ embeds: [createEmbed({ title: 'Limit Set', description: `User limit set to **${args[1]}**`, color: 0x2ecc71 })] });
    case 'lock': await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { Connect: false }); return msg.reply({ embeds: [createEmbed({ title: '🔒 Locked', description: 'Channel locked.', color: 0xe74c3c })] });
    case 'unlock': await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { Connect: true }); return msg.reply({ embeds: [createEmbed({ title: '🔓 Unlocked', description: 'Channel unlocked.', color: 0x2ecc71 })] });
    case 'ghost': await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { ViewChannel: false }); return msg.reply({ embeds: [createEmbed({ title: '👻 Ghosted', description: 'Channel hidden.', color: 0x95a5a6 })] });
    case 'unghost': await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { ViewChannel: true }); return msg.reply({ embeds: [createEmbed({ title: '👁️ Unghosted', description: 'Channel visible.', color: 0x2ecc71 })] });
    case 'permit': if (!msg.mentions.members.first()) return msg.reply('Mention a member to permit.'); await channel.permissionOverwrites.edit(msg.mentions.members.first(), { Connect: true, ViewChannel: true }); return msg.reply({ embeds: [createEmbed({ title: 'Permitted', description: `${msg.mentions.members.first()} can now join.`, color: 0x2ecc71 })] });
    case 'claim': if (channel.members.has(vmChannel.owner_id)) return msg.reply('Owner is still in the channel.'); db.prepare('UPDATE voicemaster_channels SET owner_id = ? WHERE channel_id = ?').run(msg.author.id, channel.id); return msg.reply({ embeds: [createEmbed({ title: 'Claimed', description: 'You are now the owner.', color: 0x2ecc71 })] });
    case 'transfer': if (!msg.mentions.members.first()) return msg.reply('Mention a new owner.'); db.prepare('UPDATE voicemaster_channels SET owner_id = ? WHERE channel_id = ?').run(msg.mentions.members.first().id, channel.id); return msg.reply({ embeds: [createEmbed({ title: 'Transferred', description: `Ownership transferred to ${msg.mentions.members.first()}.`, color: 0x2ecc71 })] });
    case 'music': const isMusic = channel.permissionOverwrites.cache.get(msg.guild.roles.everyone.id)?.deny?.has(PermissionsBitField.Flags.Speak); await channel.permissionOverwrites.edit(msg.guild.roles.everyone, { Speak: isMusic ? true : false }); return msg.reply({ embeds: [createEmbed({ title: isMusic ? 'Music Mode Off' : 'Music Mode On', description: isMusic ? 'Members can now speak.' : 'Members can no longer speak.', color: 0x3498db })] });
    default: msg.reply('Usage: ,voicemaster <setup|rename|limit|lock|unlock|ghost|unghost|permit|claim|transfer|music>');
  }
});

cmd('randomvc', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'setup') {
    const source = msg.mentions.channels.first();
    if (!source) return msg.reply('Mention a source voice channel: ,randomvc setup #source <category>');
    const category = msg.guild.channels.cache.get(args[args.length - 1]) || msg.guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes(args.slice(1).join(' ').toLowerCase()));
    if (!category || category.type !== ChannelType.GuildCategory) return msg.reply('Provide a category ID or name for target VCs.');
    db.prepare(`INSERT INTO guild_settings (guild_id, randomvc_source_channel, randomvc_target_category, randomvc_enabled) VALUES (?, ?, ?, 1) ON CONFLICT(guild_id) DO UPDATE SET randomvc_source_channel = excluded.randomvc_source_channel, randomvc_target_category = excluded.randomvc_target_category, randomvc_enabled = 1`).run(guildId, source.id, category.id);
    return msg.reply({ embeds: [createEmbed({ title: '🔀 Random VC Setup', description: `When users join ${source}, they will be moved to a random unlocked VC in ${category}.`, color: 0x2ecc71 })] });
  }
  if (sub === 'toggle') {
    const enabled = args[1]?.toLowerCase() === 'on' || args[1]?.toLowerCase() === 'true' ? 1 : 0;
    db.prepare('INSERT INTO guild_settings (guild_id, randomvc_enabled) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET randomvc_enabled = excluded.randomvc_enabled').run(guildId, enabled);
    return msg.reply({ embeds: [createEmbed({ title: '🔀 Random VC', description: `Random VC is now **${enabled ? 'enabled' : 'disabled'}**.`, color: enabled ? 0x2ecc71 : 0xe74c3c })] });
  }
  if (sub === 'status') {
    const settings = db.prepare('SELECT randomvc_enabled, randomvc_source_channel, randomvc_target_category FROM guild_settings WHERE guild_id = ?').get(guildId);
    if (!settings) return msg.reply('Random VC not configured.');
    const source = msg.guild.channels.cache.get(settings.randomvc_source_channel);
    const category = msg.guild.channels.cache.get(settings.randomvc_target_category);
    return msg.reply({ embeds: [createEmbed({ title: '🔀 Random VC Status', description: `**Enabled:** ${settings.randomvc_enabled ? 'Yes' : 'No'}\n**Source:** ${source || 'Not found'}\n**Category:** ${category || 'Not found'}`, color: 0x3498db })] });
  }
  msg.reply('Usage: ,randomvc <setup|toggle|status>');
});

cmd('play', null, async (msg, args) => {
  if (!args.length) return msg.reply('Usage: ,play <song name or URL>');
  const query = args.join(' ');
  const member = msg.member;
  if (!member.voice.channel) return msg.reply('You need to be in a voice channel.');
  try {
    const play = require('play-dl');
    let stream, info;
    if (play.yt_validate(query) === 'video') { info = await play.video_info(query); stream = await play.stream_from_info(info); }
    else { const search = await play.search(query, { limit: 1 }); if (!search.length) return msg.reply('No results found.'); info = await play.video_info(search[0].url); stream = await play.stream_from_info(info); }
    const connection = joinVoiceChannel({ channelId: member.voice.channel.id, guildId: msg.guild.id, adapterCreator: msg.guild.voiceAdapterCreator });
    const player = createAudioPlayer();
    const resource = createAudioResource(stream.stream, { inputType: stream.type });
    player.play(resource); connection.subscribe(player);
    player.on(AudioPlayerStatus.Idle, () => { connection.destroy(); });
    msg.reply({ embeds: [new EmbedBuilder().setTitle('🎵 Now Playing').setDescription(`[${info.video_details.title}](${info.video_details.url})\n\n**Duration:** ${info.video_details.durationRaw}\n**Channel:** ${info.video_details.channel.name}`).setThumbnail(info.video_details.thumbnails[0].url).setColor(0x3498db).setFooter({ text: `Requested by ${msg.author.tag}` })] });
  } catch (e) { console.error(e); msg.reply('Error playing music. Make sure FFmpeg is installed.'); }
});

cmd('skip', null, async (msg, args) => {
  const conn = getVoiceConnection(msg.guild.id);
  if (!conn) return msg.reply('Not playing anything.');
  conn.destroy();
  msg.reply({ embeds: [new EmbedBuilder().setTitle('⏭️ Skipped').setDescription('Stopped playback.').setColor(0x3498db)] });
});

cmd('pause', null, async (msg, args) => {
  const conn = getVoiceConnection(msg.guild.id);
  if (!conn) return msg.reply('Not playing anything.');
  const player = conn.state.subscription?.player;
  if (!player) return msg.reply('Not playing anything.');
  player.pause();
  msg.reply({ embeds: [new EmbedBuilder().setTitle('⏸️ Paused').setDescription('Playback paused.').setColor(0xf1c40f)] });
});

cmd('resume', null, async (msg, args) => {
  const conn = getVoiceConnection(msg.guild.id);
  if (!conn) return msg.reply('Not playing anything.');
  const player = conn.state.subscription?.player;
  if (!player) return msg.reply('Not playing anything.');
  player.unpause();
  msg.reply({ embeds: [new EmbedBuilder().setTitle('▶️ Resumed').setDescription('Playback resumed.').setColor(0x2ecc71)] });
});

cmd('volume', null, async (msg, args) => {
  if (!args[0]) return msg.reply('Usage: ,volume <0-100>');
  const percentage = parseInt(args[0]);
  if (isNaN(percentage) || percentage < 0 || percentage > 100) return msg.reply('Provide a number between 0 and 100.');
  const conn = getVoiceConnection(msg.guild.id);
  if (!conn) return msg.reply('Not playing anything.');
  const player = conn.state.subscription?.player;
  if (!player) return msg.reply('Not playing anything.');
  const resource = player.state.resource;
  if (resource && resource.volume) resource.volume.setVolume(percentage / 100);
  msg.reply({ embeds: [new EmbedBuilder().setTitle('🔊 Volume').setDescription(`Volume set to **${percentage}%**`).setColor(0x3498db)] });
});

cmd('stop', null, async (msg, args) => {
  const conn = getVoiceConnection(msg.guild.id);
  if (!conn) return msg.reply('Not playing anything.');
  conn.destroy();
  msg.reply({ embeds: [new EmbedBuilder().setTitle('🛑 Stopped').setDescription('Left the voice channel.').setColor(0xe74c3c)] });
});

// ==================== LEVELS COMMANDS ====================
cmd('rank', null, async (msg, args) => {
  const member = msg.mentions.members.first() || msg.member;
  const rankData = getRank(msg.guild.id, member.id);
  if (!rankData) return msg.reply({ embeds: [new EmbedBuilder().setTitle('📊 Rank').setDescription(`${member} has no activity yet!`).setColor(0x95a5a6)] });
  const embed = new EmbedBuilder().setTitle(`📊 ${member.user.tag}'s Rank`).setThumbnail(member.user.displayAvatarURL({ dynamic: true, size: 256 }))
    .addFields(
      { name: 'Rank', value: `#${rankData.rank}`, inline: true },
      { name: 'Level', value: `${rankData.level}`, inline: true },
      { name: 'XP', value: `${rankData.xpProgress}/${rankData.xpNeeded}`, inline: true },
      { name: 'Messages', value: `${rankData.messages}`, inline: true },
      { name: 'Voice Time', value: `${Math.floor(rankData.voice_minutes / 60)}h ${rankData.voice_minutes % 60}m`, inline: true }
    ).setColor(member.displayColor || 0x3498db).setFooter({ text: `Requested by ${msg.author.tag}` });
  msg.reply({ embeds: [embed] });
});

cmd('leaderboard', null, async (msg, args) => {
  const page = parseInt(args[0]) || 1;
  const limit = 10; const offset = (page - 1) * limit;
  const leaderboard = getLeaderboard(msg.guild.id, 100);
  if (!leaderboard.length) return msg.reply('No activity data yet!');
  const pageData = leaderboard.slice(offset, offset + limit);
  const embed = new EmbedBuilder().setTitle('🏆 Activity Leaderboard').setDescription('Top active members').setColor(0xf1c40f).setFooter({ text: `Page ${page} of ${Math.ceil(leaderboard.length / limit)}` });
  for (let j = 0; j < pageData.length; j++) {
    const user = await msg.client.users.fetch(pageData[j].user_id).catch(() => null);
    const rank = offset + j + 1;
    const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
    embed.addFields({ name: `${medal} ${user?.tag || 'Unknown'}`, value: `Level ${pageData[j].level} • ${pageData[j].xp} XP • ${pageData[j].messages} msgs`, inline: false });
  }
  msg.reply({ embeds: [embed] });
});

cmd('levelreward', PermissionFlagsBits.ManageRoles, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'add') {
    if (!args[1] || !msg.mentions.roles.first()) return msg.reply('Usage: ,levelreward add <level> @role');
    const level = parseInt(args[1]);
    const role = msg.mentions.roles.first();
    db.prepare('INSERT INTO level_rewards (guild_id, level, role_id) VALUES (?, ?, ?)').run(guildId, level, role.id);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Reward Added', description: `Level **${level}** -> ${role}`, color: 0x2ecc71 })] });
  }
  if (sub === 'remove') {
    if (!args[1]) return msg.reply('Usage: ,levelreward remove <level>');
    const level = parseInt(args[1]);
    db.prepare('DELETE FROM level_rewards WHERE guild_id = ? AND level = ?').run(guildId, level);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Reward Removed', description: `Removed reward for level **${level}**`, color: 0xe74c3c })] });
  }
  if (sub === 'list') {
    const rewards = db.prepare('SELECT * FROM level_rewards WHERE guild_id = ? ORDER BY level').all(guildId);
    if (!rewards.length) return msg.reply('No level rewards set.');
    const embed = createEmbed({ title: '🎁 Level Rewards', color: 0x3498db });
    rewards.forEach(r => { const role = msg.guild.roles.cache.get(r.role_id); embed.addFields({ name: `Level ${r.level}`, value: role ? `${role}` : 'Deleted role', inline: true }); });
    return msg.reply({ embeds: [embed] });
  }
  msg.reply('Usage: ,levelreward <add|remove|list>');
});

// ==================== GIVEAWAY COMMANDS ====================
cmd('giveaway', PermissionFlagsBits.ManageMessages, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'start') {
    if (args.length < 4) return msg.reply('Usage: ,giveaway start <duration> <winners> <prize> [#channel]');
    const durationStr = args[1];
    const winners = parseInt(args[2]);
    const prize = args[3];
    const channel = msg.mentions.channels.first() || msg.channel;
    const description = args.find(a => a.startsWith('desc:'))?.replace('desc:', '') || '';
    const thumbnail = args.find(a => a.startsWith('thumb:'))?.replace('thumb:', '') || null;
    const image = args.find(a => a.startsWith('img:'))?.replace('img:', '') || null;
    const requiredRole = msg.mentions.roles.first();
    const minLevel = parseInt(args.find(a => a.startsWith('minlevel:'))?.replace('minlevel:', '')) || 0;
    const maxLevel = parseInt(args.find(a => a.startsWith('maxlevel:'))?.replace('maxlevel:', '')) || 999;
    const ms = parseDuration(durationStr);
    if (!ms) return msg.reply('Invalid duration. Use: 1h, 1d, 7d');
    const endsAt = new Date(Date.now() + ms);
    const embed = new EmbedBuilder().setTitle(`🎉 ${prize}`).setDescription(`${description ? description + '\n\n' : ''}**Ends:** <t:${Math.floor(endsAt.getTime() / 1000)}:R>\n**Hosted by:** ${msg.author}\n**Winners:** ${winners}${requiredRole ? `\n**Required Role:** ${requiredRole}` : ''}${minLevel > 0 ? `\n**Min Level:** ${minLevel}` : ''}${maxLevel < 999 ? `\n**Max Level:** ${maxLevel}` : ''}`).setColor(0x3498db).setFooter({ text: 'Ends at' }).setTimestamp(endsAt);
    if (thumbnail) embed.setThumbnail(thumbnail); if (image) embed.setImage(image);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('giveaway-join').setLabel('🎉 Join').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('giveaway-leave').setLabel('❌ Leave').setStyle(ButtonStyle.Secondary)
    );
    const gwMsg = await channel.send({ embeds: [embed], components: [row] });
    const result = db.prepare('INSERT INTO giveaways (guild_id, channel_id, message_id, prize, winners, ends_at, host_id, required_roles, min_level, max_level, description, thumbnail, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(guildId, channel.id, gwMsg.id, prize, winners, endsAt.toISOString(), msg.author.id, requiredRole?.id || null, minLevel, maxLevel, description, thumbnail, image);
    setTimeout(async () => { const gw = db.prepare('SELECT * FROM giveaways WHERE id = ?').get(result.lastInsertRowid); if (gw && !gw.ended) endGiveaway(msg.client, gw); }, ms);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Giveaway Started', description: `Prize: **${prize}**\nChannel: ${channel}\nEnds: <t:${Math.floor(endsAt.getTime() / 1000)}:R>`, color: 0x2ecc71 })] });
  }
  if (sub === 'end') {
    if (!args[1]) return msg.reply('Usage: ,giveaway end <message_id>');
    const messageId = args[1].split('/').pop();
    const gw = db.prepare('SELECT * FROM giveaways WHERE guild_id = ? AND message_id = ?').get(guildId, messageId);
    if (!gw) return msg.reply('Giveaway not found.'); if (gw.ended) return msg.reply('Already ended.');
    await endGiveaway(msg.client, gw); return msg.reply({ embeds: [createEmbed({ title: '✅ Giveaway Ended', description: 'Winners have been drawn.', color: 0x2ecc71 })] });
  }
  if (sub === 'reroll') {
    if (!args[1]) return msg.reply('Usage: ,giveaway reroll <message_id>');
    const messageId = args[1].split('/').pop();
    const gw = db.prepare('SELECT * FROM giveaways WHERE guild_id = ? AND message_id = ?').get(guildId, messageId);
    if (!gw) return msg.reply('Giveaway not found.');
    await endGiveaway(msg.client, gw, true); return msg.reply({ embeds: [createEmbed({ title: '✅ Giveaway Rerolled', description: 'New winners drawn.', color: 0x2ecc71 })] });
  }
  if (sub === 'cancel') {
    if (!args[1]) return msg.reply('Usage: ,giveaway cancel <message_id>');
    const messageId = args[1].split('/').pop();
    const gw = db.prepare('SELECT * FROM giveaways WHERE guild_id = ? AND message_id = ?').get(guildId, messageId);
    if (!gw) return msg.reply('Giveaway not found.');
    db.prepare('DELETE FROM giveaways WHERE id = ?').run(gw.id);
    const channel = msg.client.channels.cache.get(gw.channel_id); if (channel) { const m = await channel.messages.fetch(gw.message_id).catch(() => null); if (m) await m.delete(); }
    return msg.reply({ embeds: [createEmbed({ title: '✅ Cancelled', description: 'Giveaway cancelled.', color: 0xe74c3c })] });
  }
  if (sub === 'list') {
    const giveaways = db.prepare('SELECT * FROM giveaways WHERE guild_id = ? ORDER BY ends_at DESC').all(guildId);
    if (!giveaways.length) return msg.reply('No giveaways found.');
    const embed = createEmbed({ title: '🎉 Giveaways', color: 0x3498db });
    giveaways.forEach(g => { const status = g.ended ? '🔴 Ended' : '🟢 Active'; embed.addFields({ name: `#${g.id} ${status}`, value: `**Prize:** ${g.prize}\n**Winners:** ${g.winners}\n**Ends:** ${g.ended ? 'Ended' : `<t:${Math.floor(new Date(g.ends_at).getTime() / 1000)}:R>`}`, inline: true }); });
    return msg.reply({ embeds: [embed] });
  }
  msg.reply('Usage: ,giveaway <start|end|reroll|cancel|list>');
});

// ==================== TICKET COMMANDS ====================
cmd('ticket', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'panel') {
    if (args.length < 4) return msg.reply('Usage: ,ticket panel <name> <#channel> <category_id> @support_role [description]');
    const name = args[1];
    const channel = msg.mentions.channels.first();
    const category = msg.guild.channels.cache.get(args[args.length - 1]) || msg.guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes(args[2].toLowerCase()));
    if (!category || category.type !== ChannelType.GuildCategory) return msg.reply('Provide a valid category ID or name.');
    const supportRole = msg.mentions.roles.first();
    if (!supportRole) return msg.reply('Mention a support role.');
    const description = args.slice(4).join(' ') || 'Click below to create a ticket!';
    const embed = new EmbedBuilder().setTitle(name).setDescription(description).setColor(0x3498db);
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket-create').setLabel('🎫 Create Ticket').setStyle(ButtonStyle.Primary));
    const panelMsg = await channel.send({ embeds: [embed], components: [row] });
    db.prepare('INSERT INTO ticket_panels (guild_id, name, channel_id, category_id, message_id, support_roles) VALUES (?, ?, ?, ?, ?, ?)').run(guildId, name, channel.id, category.id, panelMsg.id, supportRole.id);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Panel Created', description: `Panel posted in ${channel}`, color: 0x2ecc71 })] });
  }
  if (sub === 'close') {
    const ticket = db.prepare('SELECT * FROM tickets WHERE guild_id = ? AND channel_id = ? AND status = ?').get(guildId, msg.channel.id, 'open');
    if (!ticket) return msg.reply('This is not a ticket channel.');
    db.prepare('UPDATE tickets SET status = ? WHERE id = ?').run('closed', ticket.id);
    await msg.reply({ embeds: [createEmbed({ title: '🔒 Ticket Closed', description: 'This ticket will be deleted in 5 seconds...', color: 0xe74c3c })] });
    setTimeout(() => msg.channel.delete('Ticket closed').catch(() => {}), 5000);
  }
  if (sub === 'add') {
    if (!msg.mentions.members.first()) return msg.reply('Mention a member to add.');
    await msg.channel.permissionOverwrites.edit(msg.mentions.members.first(), { ViewChannel: true, SendMessages: true });
    msg.reply({ embeds: [createEmbed({ title: '✅ Added', description: `Added ${msg.mentions.members.first()} to the ticket.`, color: 0x2ecc71 })] });
  }
  if (sub === 'remove') {
    if (!msg.mentions.members.first()) return msg.reply('Mention a member to remove.');
    await msg.channel.permissionOverwrites.delete(msg.mentions.members.first());
    msg.reply({ embeds: [createEmbed({ title: '✅ Removed', description: `Removed ${msg.mentions.members.first()} from the ticket.`, color: 0xe74c3c })] });
  }
  if (sub === 'transcript') {
    const messages = await msg.channel.messages.fetch({ limit: 100 });
    const sorted = messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    let transcript = `Transcript of #${msg.channel.name}\n\n`;
    sorted.forEach(m => { transcript += `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content}\n`; });
    const buffer = Buffer.from(transcript, 'utf-8');
    msg.reply({ files: [{ attachment: buffer, name: `transcript-${msg.channel.name}.txt` }] });
  }
});

// ==================== CONFIG COMMANDS ====================
cmd('settings', PermissionFlagsBits.Administrator, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  switch (sub) {
    case 'welcome': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a welcome channel: ,settings welcome #channel [message]');
      const message = args.slice(2).join(' ') || null;
      db.prepare('INSERT INTO guild_settings (guild_id, welcome_channel, welcome_message) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET welcome_channel = excluded.welcome_channel, welcome_message = COALESCE(excluded.welcome_message, welcome_message)').run(guildId, channel.id, message);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Welcome Set', description: `Channel: ${channel}`, color: 0x2ecc71 })] });
    }
    case 'goodbye': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a goodbye channel: ,settings goodbye #channel [message]');
      const message = args.slice(2).join(' ') || null;
      db.prepare('INSERT INTO guild_settings (guild_id, goodbye_channel, goodbye_message) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET goodbye_channel = excluded.goodbye_channel, goodbye_message = COALESCE(excluded.goodbye_message, goodbye_message)').run(guildId, channel.id, message);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Goodbye Set', description: `Channel: ${channel}`, color: 0x2ecc71 })] });
    }
    case 'log': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a log channel: ,settings log #channel');
      db.prepare('INSERT INTO guild_settings (guild_id, log_channel) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET log_channel = excluded.log_channel').run(guildId, channel.id);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Log Set', description: `Channel: ${channel}`, color: 0x2ecc71 })] });
    }
    case 'starboard': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a starboard channel: ,settings starboard #channel [threshold]');
      const threshold = parseInt(args[2]) || 3;
      db.prepare('INSERT INTO guild_settings (guild_id, starboard_channel, starboard_threshold) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET starboard_channel = excluded.starboard_channel, starboard_threshold = excluded.starboard_threshold').run(guildId, channel.id, threshold);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Starboard Set', description: `Channel: ${channel}\nThreshold: ${threshold} ⭐`, color: 0x2ecc71 })] });
    }
    case 'autorole': {
      const role = msg.mentions.roles.first();
      if (!role) return msg.reply('Mention a role: ,settings autorole @role');
      db.prepare('INSERT INTO guild_settings (guild_id, autorole) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET autorole = excluded.autorole').run(guildId, role.id);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Autorole Set', description: `Role: ${role}`, color: 0x2ecc71 })] });
    }
    case 'dj': {
      const role = msg.mentions.roles.first();
      if (!role) return msg.reply('Mention a DJ role: ,settings dj @role');
      db.prepare('INSERT INTO guild_settings (guild_id, dj_role) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET dj_role = excluded.dj_role').run(guildId, role.id);
      return msg.reply({ embeds: [createEmbed({ title: '✅ DJ Role Set', description: `Role: ${role}`, color: 0x2ecc71 })] });
    }
    case 'leaderboard': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a leaderboard channel: ,settings leaderboard #channel');
      db.prepare('INSERT INTO guild_settings (guild_id, leaderboard_channel, leaderboard_enabled) VALUES (?, ?, 1) ON CONFLICT(guild_id) DO UPDATE SET leaderboard_channel = excluded.leaderboard_channel, leaderboard_enabled = 1').run(guildId, channel.id);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Leaderboard Set', description: `Channel: ${channel}\nActivity tracking enabled!`, color: 0x2ecc71 })] });
    }
    case 'levelup': {
      const channel = msg.mentions.channels.first();
      const message = args.slice(2).join(' ') || null;
      db.prepare('INSERT INTO guild_settings (guild_id, levelup_channel, levelup_message) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET levelup_channel = COALESCE(excluded.levelup_channel, levelup_channel), levelup_message = COALESCE(excluded.levelup_message, levelup_message)').run(guildId, channel?.id || null, message);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Level Up Set', description: `Channel: ${channel || 'Current'}`, color: 0x2ecc71 })] });
    }
    case 'bump': {
      const channel = msg.mentions.channels.first();
      if (!channel) return msg.reply('Mention a bump channel: ,settings bump #channel');
      const message = args.slice(2).join(' ') || null;
      db.prepare('INSERT INTO guild_settings (guild_id, bump_channel, bump_message) VALUES (?, ?, ?) ON CONFLICT(guild_id) DO UPDATE SET bump_channel = excluded.bump_channel, bump_message = COALESCE(excluded.bump_message, bump_message)').run(guildId, channel.id, message);
      return msg.reply({ embeds: [createEmbed({ title: '✅ Bump Reminder Set', description: `Channel: ${channel}`, color: 0x2ecc71 })] });
    }
    case 'view': {
      const s = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId) || {};
      const embed = new EmbedBuilder().setTitle('⚙️ Server Settings').setColor(0x3498db)
        .addFields(
          { name: 'Welcome', value: s.welcome_channel ? `<#${s.welcome_channel}>` : 'Not set', inline: true },
          { name: 'Goodbye', value: s.goodbye_channel ? `<#${s.goodbye_channel}>` : 'Not set', inline: true },
          { name: 'Log', value: s.log_channel ? `<#${s.log_channel}>` : 'Not set', inline: true },
          { name: 'Starboard', value: s.starboard_channel ? `<#${s.starboard_channel}> (${s.starboard_threshold}⭐)` : 'Not set', inline: true },
          { name: 'Autorole', value: s.autorole ? `<@&${s.autorole}>` : 'Not set', inline: true },
          { name: 'DJ Role', value: s.dj_role ? `<@&${s.dj_role}>` : 'Not set', inline: true },
          { name: 'Leaderboard', value: s.leaderboard_channel ? `<#${s.leaderboard_channel}>` : 'Not set', inline: true },
          { name: 'Level Up', value: s.levelup_channel ? `<#${s.levelup_channel}>` : 'Not set', inline: true },
          { name: 'Bump', value: s.bump_channel ? `<#${s.bump_channel}>` : 'Not set', inline: true },
          { name: 'Random VC', value: s.randomvc_enabled ? `Enabled` : 'Disabled', inline: true },
          { name: 'VoiceMaster', value: s.voicemaster_join_channel ? `Enabled` : 'Disabled', inline: true }
        );
      return msg.reply({ embeds: [embed] });
    }
    default: msg.reply('Usage: ,settings <welcome|goodbye|log|starboard|autorole|dj|leaderboard|levelup|bump|view>');
  }
});

cmd('autorole', PermissionFlagsBits.ManageRoles, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'add') { const role = msg.mentions.roles.first(); if (!role) return msg.reply('Mention a role: ,autorole add @role'); db.prepare('INSERT INTO guild_settings (guild_id, autorole) VALUES (?, ?) ON CONFLICT(guild_id) DO UPDATE SET autorole = excluded.autorole').run(guildId, role.id); return msg.reply({ embeds: [createEmbed({ title: '✅ Autorole Added', description: `New members get ${role}`, color: 0x2ecc71 })] }); }
  if (sub === 'remove') { db.prepare('UPDATE guild_settings SET autorole = NULL WHERE guild_id = ?').run(guildId); return msg.reply({ embeds: [createEmbed({ title: '✅ Autorole Removed', description: 'Auto role removed.', color: 0xe74c3c })] }); }
  if (sub === 'list') { const settings = db.prepare('SELECT autorole FROM guild_settings WHERE guild_id = ?').get(guildId); const role = settings?.autorole ? msg.guild.roles.cache.get(settings.autorole) : null; return msg.reply({ embeds: [createEmbed({ title: '📝 Auto Roles', description: role ? `Current: ${role}` : 'No auto role set.', color: 0x3498db })] }); }
  msg.reply('Usage: ,autorole <add|remove|list>');
});

cmd('autoresponder', PermissionFlagsBits.ManageMessages, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'add') {
    if (args.length < 3) return msg.reply('Usage: ,autoresponder add <trigger> <response> [--exact]');
    const trigger = args[1].toLowerCase();
    const response = args[2];
    const exact = args.includes('--exact') ? 1 : 0;
    const result = db.prepare('INSERT INTO auto_responders (guild_id, trigger, response, exact_match) VALUES (?, ?, ?, ?)').run(guildId, trigger, response, exact);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Auto Responder Added', description: `ID: ${result.lastInsertRowid}\nTrigger: ${trigger}\nResponse: ${response}\nExact: ${exact ? 'Yes' : 'No'}`, color: 0x2ecc71 })] });
  }
  if (sub === 'remove') {
    if (!args[1]) return msg.reply('Usage: ,autoresponder remove <id>');
    const id = parseInt(args[1]);
    const existing = db.prepare('SELECT * FROM auto_responders WHERE id = ? AND guild_id = ?').get(id, guildId);
    if (!existing) return msg.reply('Auto responder not found.');
    db.prepare('DELETE FROM auto_responders WHERE id = ? AND guild_id = ?').run(id, guildId);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Auto Responder Removed', description: `Removed #${id}`, color: 0xe74c3c })] });
  }
  if (sub === 'list') {
    const responders = db.prepare('SELECT * FROM auto_responders WHERE guild_id = ?').all(guildId);
    if (!responders.length) return msg.reply('No auto responders set.');
    const embed = createEmbed({ title: '📝 Auto Responders', color: 0x3498db });
    responders.forEach(r => embed.addFields({ name: `#${r.id} ${r.exact_match ? '(Exact)' : ''}`, value: `Trigger: ${r.trigger}\nResponse: ${r.response}`, inline: false }));
    return msg.reply({ embeds: [embed] });
  }
  msg.reply('Usage: ,autoresponder <add|remove|list>');
});

cmd('reactionrole', PermissionFlagsBits.ManageRoles, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'add') {
    if (args.length < 4) return msg.reply('Usage: ,reactionrole add <message_id> <emoji> @role');
    const messageId = args[1];
    const emoji = args[2];
    const role = msg.mentions.roles.first();
    if (!role) return msg.reply('Mention a role.');
    try { const message = await msg.channel.messages.fetch(messageId); await message.react(emoji); db.prepare('INSERT INTO reaction_roles (guild_id, message_id, emoji, role_id) VALUES (?, ?, ?, ?)').run(guildId, messageId, emoji, role.id); return msg.reply({ embeds: [createEmbed({ title: '✅ Reaction Role Added', description: `Emoji: ${emoji}\nRole: ${role}`, color: 0x2ecc71 })] }); } catch { return msg.reply('Could not find message or invalid emoji.'); }
  }
  if (sub === 'remove') {
    if (args.length < 3) return msg.reply('Usage: ,reactionrole remove <message_id> <emoji>');
    db.prepare('DELETE FROM reaction_roles WHERE guild_id = ? AND message_id = ? AND emoji = ?').run(guildId, args[1], args[2]);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Reaction Role Removed', description: `Removed ${args[2]} from ${args[1]}`, color: 0xe74c3c })] });
  }
  if (sub === 'create') {
    const title = args[1] || 'Reaction Roles';
    const description = args.slice(2).join(' ') || 'React to get roles!';
    const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(0x3498db);
    const rrMsg = await msg.channel.send({ embeds: [embed] });
    return msg.reply({ embeds: [createEmbed({ title: '✅ Reaction Role Message Created', description: `Message ID: ${rrMsg.id}\nUse ,reactionrole add to add roles.`, color: 0x2ecc71 })] });
  }
  msg.reply('Usage: ,reactionrole <add|remove|create>');
});

cmd('buttonrole', PermissionFlagsBits.ManageRoles, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'create') {
    const title = args[1] || 'Button Roles';
    const description = args.slice(2).join(' ') || 'Click buttons to get roles!';
    const embed = new EmbedBuilder().setTitle(title).setDescription(description).setColor(0x3498db);
    const brMsg = await msg.channel.send({ embeds: [embed] });
    return msg.reply({ embeds: [createEmbed({ title: '✅ Button Role Message Created', description: `Message ID: ${brMsg.id}\nUse ,buttonrole add to add buttons.`, color: 0x2ecc71 })] });
  }
  if (sub === 'add') {
    if (args.length < 5) return msg.reply('Usage: ,buttonrole add <message_id> @role <label> [style]');
    const messageId = args[1];
    const role = msg.mentions.roles.first();
    if (!role) return msg.reply('Mention a role.');
    const label = args[3];
    const style = (args[4] || 'PRIMARY').toUpperCase();
    const customId = `br-${messageId}-${role.id}`;
    try { const message = await msg.channel.messages.fetch(messageId); const rows = message.components.length ? message.components.map(r => ActionRowBuilder.from(r)) : [new ActionRowBuilder()]; if (rows[rows.length - 1].components.length >= 5) rows.push(new ActionRowBuilder()); rows[rows.length - 1].addComponents(new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(ButtonStyle[style])); await message.edit({ components: rows }); db.prepare('INSERT INTO button_roles (guild_id, message_id, custom_id, role_id, label, style) VALUES (?, ?, ?, ?, ?, ?)').run(guildId, messageId, customId, role.id, label, style); return msg.reply({ embeds: [createEmbed({ title: '✅ Button Added', description: `Label: ${label}\nRole: ${role}`, color: 0x2ecc71 })] }); } catch { return msg.reply('Could not find message.'); }
  }
  msg.reply('Usage: ,buttonrole <create|add>');
});

cmd('counter', PermissionFlagsBits.ManageChannels, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'create') {
    if (args.length < 3) return msg.reply('Usage: ,counter create <type> <format> — e.g., ,counter create members "Members: {count}"');
    const type = args[1];
    const format = args[2];
    let count = 0;
    switch (type) { case 'members': count = msg.guild.memberCount; break; case 'bots': count = msg.guild.members.cache.filter(m => m.user.bot).size; break; case 'channels': count = msg.guild.channels.cache.size; break; case 'roles': count = msg.guild.roles.cache.size; break; case 'boosts': count = msg.guild.premiumSubscriptionCount || 0; break; default: return msg.reply('Type must be: members, bots, channels, roles, boosts'); }
    const name = format.replace('{count}', count.toString());
    const channel = await msg.guild.channels.create({ name, type: ChannelType.GuildVoice, permissionOverwrites: [{ id: msg.guild.id, deny: [PermissionsBitField.Flags.Connect] }] });
    db.prepare('INSERT INTO counters (guild_id, channel_id, type, format) VALUES (?, ?, ?, ?)').run(guildId, channel.id, type, format);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Counter Created', description: `Type: ${type}\nChannel: ${channel}`, color: 0x2ecc71 })] });
  }
  if (sub === 'remove') {
    if (!args[1]) return msg.reply('Usage: ,counter remove <channel_id>');
    db.prepare('DELETE FROM counters WHERE guild_id = ? AND channel_id = ?').run(guildId, args[1]);
    const channel = msg.guild.channels.cache.get(args[1]); if (channel) await channel.delete().catch(() => {});
    return msg.reply({ embeds: [createEmbed({ title: '✅ Counter Removed', description: 'Counter removed.', color: 0xe74c3c })] });
  }
  if (sub === 'list') {
    const counters = db.prepare('SELECT * FROM counters WHERE guild_id = ?').all(guildId);
    if (!counters.length) return msg.reply('No counters set.');
    const embed = createEmbed({ title: '📊 Counters', color: 0x3498db });
    counters.forEach(c => { const channel = msg.guild.channels.cache.get(c.channel_id); embed.addFields({ name: `#${c.id} ${c.type}`, value: channel ? `${channel}\nFormat: ${c.format}` : 'Deleted', inline: true }); });
    return msg.reply({ embeds: [embed] });
  }
  msg.reply('Usage: ,counter <create|remove|list>');
});

cmd('alias', PermissionFlagsBits.Administrator, async (msg, args) => {
  const sub = args[0]?.toLowerCase();
  const guildId = msg.guild.id;
  if (sub === 'add') {
    if (args.length < 3) return msg.reply('Usage: ,alias add <alias> <command>');
    const alias = args[1].toLowerCase();
    const command = args[2].toLowerCase();
    db.prepare('INSERT INTO command_aliases (guild_id, alias, command) VALUES (?, ?, ?)').run(guildId, alias, command);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Alias Added', description: `' + alias + ' -> ' + command + '`, color: 0x2ecc71 })] });
  }
  if (sub === 'remove') {
    if (!args[1]) return msg.reply('Usage: ,alias remove <alias>');
    const alias = args[1].toLowerCase();
    db.prepare('DELETE FROM command_aliases WHERE guild_id = ? AND alias = ?').run(guildId, alias);
    return msg.reply({ embeds: [createEmbed({ title: '✅ Alias Removed', description: `Removed \`${alias}\``, color: 0xe74c3c })] });
  }
  if (sub === 'list') {
    const aliases = db.prepare('SELECT * FROM command_aliases WHERE guild_id = ?').all(guildId);
    if (!aliases.length) return msg.reply('No aliases set.');
    const embed = createEmbed({ title: '📝 Aliases', color: 0x3498db });
    aliases.forEach(a => embed.addFields({ name: a.alias, value: `-> ${a.command}`, inline: true }));
    return msg.reply({ embeds: [embed] });
  }
  msg.reply('Usage: ,alias <add|remove|list>');
});

// ==================== SOCIAL COMMANDS ====================
cmd('lastfm', null, async (msg, args) => {
  const API_KEY = 'YOUR_LASTFM_API_KEY';
  if (API_KEY === 'YOUR_LASTFM_API_KEY') return msg.reply('Last.fm API key not configured. Add your key in the command file.');
  const sub = args[0]?.toLowerCase();
  try {
    if (sub === 'nowplaying') {
      if (!args[1]) return msg.reply('Usage: ,lastfm nowplaying <username>');
      const user = args[1];
      const response = await fetch(`https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(user)}&api_key=${API_KEY}&format=json&limit=1`);
      const data = await response.json();
      if (!data.recenttracks?.track?.length) return msg.reply('No tracks found.');
      const track = data.recenttracks.track[0];
      const isPlaying = track['@attr']?.nowplaying === 'true';
      msg.reply({ embeds: [new EmbedBuilder().setTitle(`${isPlaying ? '▶️ Now Playing' : '⏸️ Last Played'}`).setDescription(`**${track.name}** by **${track.artist['#text']}**`).setThumbnail(track.image?.[3]?.['#text'] || track.image?.[0]?.['#text']).setColor(isPlaying ? 0x2ecc71 : 0x95a5a6).setFooter({ text: `User: ${user}` })] });
    }
    else if (sub === 'recent') {
      if (!args[1]) return msg.reply('Usage: ,lastfm recent <username> [limit]');
      const user = args[1];
      const limit = parseInt(args[2]) || 5;
      const response = await fetch(`https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(user)}&api_key=${API_KEY}&format=json&limit=${limit}`);
      const data = await response.json();
      if (!data.recenttracks?.track?.length) return msg.reply('No tracks found.');
      const embed = new EmbedBuilder().setTitle(`🎵 Recent Tracks - ${user}`).setColor(0x3498db);
      data.recenttracks.track.forEach((track, idx) => embed.addFields({ name: `${idx + 1}. ${track.name}`, value: `by ${track.artist['#text']}`, inline: false }));
      msg.reply({ embeds: [embed] });
    }
    else if (sub === 'toptracks') {
      if (!args[1]) return msg.reply('Usage: ,lastfm toptracks <username> [period]');
      const user = args[1];
      const period = args[2] || '7day';
      const response = await fetch(`https://ws.audioscrobbler.com/2.0/?method=user.gettoptracks&user=${encodeURIComponent(user)}&period=${period}&api_key=${API_KEY}&format=json&limit=10`);
      const data = await response.json();
      if (!data.toptracks?.track?.length) return msg.reply('No tracks found.');
      const embed = new EmbedBuilder().setTitle(`🏆 Top Tracks - ${user}`).setDescription(`Period: ${period}`).setColor(0xf1c40f);
      data.toptracks.track.forEach((track, idx) => embed.addFields({ name: `${idx + 1}. ${track.name}`, value: `by ${track.artist.name} • ${track.playcount} plays`, inline: false }));
      msg.reply({ embeds: [embed] });
    }
    else if (sub === 'artist') {
      if (!args[1]) return msg.reply('Usage: ,lastfm artist <name>');
      const name = args.slice(1).join(' ');
      const response = await fetch(`https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist=${encodeURIComponent(name)}&api_key=${API_KEY}&format=json`);
      const data = await response.json();
      if (!data.artist) return msg.reply('Artist not found.');
      const artist = data.artist;
      const bio = (artist.bio?.summary || 'No bio available.').replace(new RegExp('<a href=.*</a>', 'g'), '');
      msg.reply({ embeds: [new EmbedBuilder().setTitle(artist.name).setDescription(bio).setThumbnail(artist.image?.[3]?.['#text']).addFields({ name: 'Listeners', value: artist.stats?.listeners || 'N/A', inline: true }, { name: 'Playcount', value: artist.stats?.playcount || 'N/A', inline: true }).setColor(0xe74c3c)] });
    }
    else msg.reply('Usage: ,lastfm <nowplaying|recent|toptracks|artist>');
  } catch (e) { console.error(e); msg.reply('Error fetching Last.fm data.'); }
});

cmd('spotify', null, async (msg, args) => {
  const CLIENT_ID = 'YOUR_SPOTIFY_CLIENT_ID';
  const CLIENT_SECRET = 'YOUR_SPOTIFY_CLIENT_SECRET';
  if (CLIENT_ID === 'YOUR_SPOTIFY_CLIENT_ID') return msg.reply('Spotify credentials not configured.');
  const sub = args[0]?.toLowerCase();
  try {
    const tokenRes = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Authorization': 'Basic ' + Buffer.from(CLIENT_ID + ':' + CLIENT_SECRET).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
    const tokenData = await tokenRes.json();
    const token = tokenData.access_token;
    if (sub === 'search') {
      if (!args[1]) return msg.reply('Usage: ,spotify search <query>');
      const query = args.slice(1).join(' ');
      const response = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=5`, { headers: { 'Authorization': 'Bearer ' + token } });
      const data = await response.json();
      if (!data.tracks?.items?.length) return msg.reply('No tracks found.');
      const embed = new EmbedBuilder().setTitle('🎵 Spotify Search').setColor(0x1DB954);
      data.tracks.items.forEach((track, idx) => embed.addFields({ name: `${idx + 1}. ${track.name}`, value: `by ${track.artists.map(a => a.name).join(', ')}\n[Listen on Spotify](${track.external_urls.spotify})`, inline: false }));
      msg.reply({ embeds: [embed] });
    }
    else if (sub === 'artist') {
      if (!args[1]) return msg.reply('Usage: ,spotify artist <name>');
      const name = args.slice(1).join(' ');
      const response = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(name)}&type=artist&limit=1`, { headers: { 'Authorization': 'Bearer ' + token } });
      const data = await response.json();
      if (!data.artists?.items?.length) return msg.reply('No artist found.');
      const artist = data.artists.items[0];
      msg.reply({ embeds: [new EmbedBuilder().setTitle(artist.name).setDescription(`Genres: ${artist.genres?.join(', ') || 'N/A'}\nPopularity: ${artist.popularity}/100`).setThumbnail(artist.images?.[0]?.url).addFields({ name: 'Followers', value: artist.followers?.total?.toLocaleString() || 'N/A', inline: true }, { name: 'Spotify', value: `[Profile](${artist.external_urls.spotify})`, inline: true }).setColor(0x1DB954)] });
    }
    else if (sub === 'album') {
      if (!args[1]) return msg.reply('Usage: ,spotify album <name>');
      const name = args.slice(1).join(' ');
      const response = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(name)}&type=album&limit=1`, { headers: { 'Authorization': 'Bearer ' + token } });
      const data = await response.json();
      if (!data.albums?.items?.length) return msg.reply('No album found.');
      const album = data.albums.items[0];
      msg.reply({ embeds: [new EmbedBuilder().setTitle(album.name).setDescription(`Artist: ${album.artists.map(a => a.name).join(', ')}\nRelease: ${album.release_date}\nTracks: ${album.total_tracks}`).setThumbnail(album.images?.[0]?.url).setColor(0x1DB954)] });
    }
    else msg.reply('Usage: ,spotify <search|artist|album>');
  } catch (e) { console.error(e); msg.reply('Error fetching Spotify data.'); }
});

cmd('instagram', null, async (msg, args) => { msg.reply('Instagram integration requires a third-party API. Configure an API key in the command file.'); });
cmd('x', null, async (msg, args) => { msg.reply('X (Twitter) integration requires API access. Configure credentials in the command file.'); });
cmd('tiktok', null, async (msg, args) => { msg.reply('TikTok integration requires API access. Configure credentials in the command file.'); });
cmd('pinterest', null, async (msg, args) => { msg.reply('Pinterest integration requires API access. Configure credentials in the command file.'); });
cmd('soundcloud', null, async (msg, args) => { msg.reply('SoundCloud integration requires API access. Configure credentials in the command file.'); });

// ==================== EVENT HANDLERS ====================

client.on('ready', async () => {
  console.log(`✅ ${client.user.tag} is online!`);
  client.user.setActivity('with Weak Bot', { type: 0 });

  // Reminders check
  setInterval(async () => {
    const reminders = db.prepare('SELECT * FROM reminders WHERE remind_at <= ?').all(new Date().toISOString());
    for (const r of reminders) {
      const channel = client.channels.cache.get(r.channel_id);
      if (channel) { const user = await client.users.fetch(r.user_id).catch(() => null); if (user) channel.send({ content: `⏰ ${user}, reminder: ${r.message}` }).catch(() => {}); }
      db.prepare('DELETE FROM reminders WHERE id = ?').run(r.id);
    }
  }, 30000);

  // Giveaways check
  setInterval(async () => {
    const giveaways = db.prepare('SELECT * FROM giveaways WHERE ended = 0 AND ends_at <= ?').all(new Date().toISOString());
    for (const g of giveaways) await endGiveaway(client, g);
  }, 60000);

  // Counters update
  setInterval(async () => {
    const counters = db.prepare('SELECT * FROM counters').all();
    for (const c of counters) {
      const guild = client.guilds.cache.get(c.guild_id);
      if (!guild) continue;
      const channel = guild.channels.cache.get(c.channel_id);
      if (!channel) continue;
      let count = 0;
      switch (c.type) { case 'members': count = guild.memberCount; break; case 'bots': count = guild.members.cache.filter(m => m.user.bot).size; break; case 'channels': count = guild.channels.cache.size; break; case 'roles': count = guild.roles.cache.size; break; case 'boosts': count = guild.premiumSubscriptionCount || 0; break; }
      const name = c.format.replace('{count}', count.toString());
      if (channel.name !== name) await channel.setName(name).catch(() => {});
    }
  }, 300000);
});

client.on('messageCreate', async (msg) => {
  if (msg.author.bot || !msg.guild) return;

  // Track activity
  trackMessage(msg.guild.id, msg.author.id);

  // Auto responders
  const responders = db.prepare('SELECT * FROM auto_responders WHERE guild_id = ?').all(msg.guild.id);
  for (const r of responders) {
    const trigger = r.trigger.toLowerCase();
    const content = msg.content.toLowerCase();
    if (r.exact_match ? content === trigger : content.includes(trigger)) { await msg.reply({ content: r.response }).catch(() => {}); break; }
  }

  // Prefix commands
  const prefix = getPrefix(msg.guild.id);
  if (!msg.content.startsWith(prefix)) return;

  const args = msg.content.slice(prefix.length).trim().split(/\s+/);
  const cmdName = args.shift()?.toLowerCase();
  if (!cmdName) return;

  // Check aliases
  const aliasData = db.prepare('SELECT * FROM command_aliases WHERE guild_id = ? AND alias = ?').get(msg.guild.id, cmdName);
  const actualCmd = aliasData ? aliasData.command : cmdName;

  const command = commands[actualCmd];
  if (!command) return;

  // Check cooldowns
  const now = Date.now();
  const cooldownAmount = 3000;
  const key = `${msg.author.id}-${actualCmd}`;
  if (cooldowns.has(key)) {
    const expirationTime = cooldowns.get(key) + cooldownAmount;
    if (now < expirationTime) return msg.reply(`Please wait ${Math.ceil((expirationTime - now) / 1000)} seconds before using this command again.`).then(m => setTimeout(() => m.delete().catch(() => {}), 3000));
  }
  cooldowns.set(key, now);
  setTimeout(() => cooldowns.delete(key), cooldownAmount);

  // Check permissions
  if (command.perms && !hasPerm(msg.member, command.perms)) return msg.reply('You do not have permission to use this command.');

  try { await command.execute(msg, args); } catch (error) { console.error(error); msg.reply('There was an error executing this command!'); }
});

client.on('messageDelete', async (msg) => {
  if (msg.author?.bot || !msg.guild) return;
  const settings = db.prepare('SELECT snipe_enabled FROM guild_settings WHERE guild_id = ?').get(msg.guild.id);
  if (settings?.snipe_enabled === 0) return;
  const attachments = msg.attachments.map(a => a.url);
  db.prepare('INSERT INTO snipe (guild_id, channel_id, user_id, content, attachments) VALUES (?, ?, ?, ?, ?)').run(msg.guild.id, msg.channel.id, msg.author?.id, msg.content, JSON.stringify(attachments));
  db.prepare('DELETE FROM snipe WHERE id NOT IN (SELECT id FROM snipe WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT 10)').run(msg.guild.id, msg.channel.id);
});

client.on('messageUpdate', async (oldMsg, newMsg) => {
  if (oldMsg.author?.bot || !oldMsg.guild || oldMsg.content === newMsg.content) return;
  const settings = db.prepare('SELECT snipe_enabled FROM guild_settings WHERE guild_id = ?').get(oldMsg.guild.id);
  if (settings?.snipe_enabled === 0) return;
  db.prepare('INSERT INTO edit_snipe (guild_id, channel_id, user_id, old_content, new_content) VALUES (?, ?, ?, ?, ?)').run(oldMsg.guild.id, oldMsg.channel.id, oldMsg.author?.id, oldMsg.content, newMsg.content);
  db.prepare('DELETE FROM edit_snipe WHERE id NOT IN (SELECT id FROM edit_snipe WHERE guild_id = ? AND channel_id = ? ORDER BY id DESC LIMIT 10)').run(oldMsg.guild.id, oldMsg.channel.id);
});

client.on('guildMemberAdd', async (member) => {
  const settings = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(member.guild.id);
  if (!settings) return;
  if (settings.autorole) { const role = member.guild.roles.cache.get(settings.autorole); if (role) await member.roles.add(role).catch(() => {}); }
  if (settings.welcome_channel) {
    const channel = member.guild.channels.cache.get(settings.welcome_channel);
    if (channel) { const message = (settings.welcome_message || 'Welcome {user.mention}!').replace('{user.mention}', `<@${member.id}>`).replace('{user}', member.user.tag).replace('{user.id}', member.id).replace('{guild.name}', member.guild.name).replace('{guild.id}', member.guild.id).replace('{membercount}', member.guild.memberCount.toString()); await channel.send({ content: message }).catch(() => {}); }
  }
});

client.on('guildMemberRemove', async (member) => {
  const settings = db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(member.guild.id);
  if (!settings) return;
  if (settings.goodbye_channel) {
    const channel = member.guild.channels.cache.get(settings.goodbye_channel);
    if (channel) { const message = (settings.goodbye_message || '{user.tag} left.').replace('{user.mention}', `<@${member.id}>`).replace('{user}', member.user.tag).replace('{user.id}', member.id).replace('{guild.name}', member.guild.name).replace('{guild.id}', member.guild.id).replace('{membercount}', member.guild.memberCount.toString()); await channel.send({ content: message }).catch(() => {}); }
  }
});

client.on('voiceStateUpdate', async (oldState, newState) => {
  const guildId = newState.guild.id;
  const member = newState.member;

  if (oldState.channel && !newState.channel) {
    const timer = voiceTimers.get(`${member.id}-${oldState.channel.id}`);
    if (timer) { const minutes = Math.floor((Date.now() - timer) / 60000); if (minutes > 0) trackVoice(guildId, member.id, minutes); voiceTimers.delete(`${member.id}-${oldState.channel.id}`); }
    const vmChannel = db.prepare('SELECT * FROM voicemaster_channels WHERE guild_id = ? AND channel_id = ?').get(guildId, oldState.channel.id);
    if (vmChannel && oldState.channel.members.size === 0) { await oldState.channel.delete('VoiceMaster - empty').catch(() => {}); db.prepare('DELETE FROM voicemaster_channels WHERE channel_id = ?').run(oldState.channel.id); }
  }

  if (newState.channel && !oldState.channel) {
    voiceTimers.set(`${member.id}-${newState.channel.id}`, Date.now());
    const settings = db.prepare('SELECT randomvc_enabled, randomvc_source_channel, randomvc_target_category FROM guild_settings WHERE guild_id = ?').get(guildId);
    if (settings?.randomvc_enabled && newState.channel.id === settings.randomvc_source_channel) {
      const category = newState.guild.channels.cache.get(settings.randomvc_target_category);
      if (category) {
        const availableChannels = category.children.cache.filter(c => c.type === ChannelType.GuildVoice && c.id !== settings.randomvc_source_channel && c.members.size < (c.userLimit || 99) && c.permissionsFor(member).has(PermissionsBitField.Flags.Connect));
        if (availableChannels.size > 0) { const randomChannel = availableChannels.random(); await member.voice.setChannel(randomChannel).catch(() => {}); }
        else { await member.voice.disconnect().catch(() => {}); try { const dm = await member.createDM(); await dm.send('No available voice channels!').catch(() => {}); } catch {} }
      }
    }
    const vmSettings = db.prepare('SELECT voicemaster_join_channel, voicemaster_category, voicemaster_default_name, voicemaster_default_bitrate FROM guild_settings WHERE guild_id = ?').get(guildId);
    if (vmSettings?.voicemaster_join_channel && newState.channel.id === vmSettings.voicemaster_join_channel) {
      const name = (vmSettings.voicemaster_default_name || "{user.display_name}'s vc").replace('{user}', member.user.username).replace('{user.name}', member.user.username).replace('{user.display_name}', member.displayName);
      const category = newState.guild.channels.cache.get(vmSettings.voicemaster_category);
      const newChannel = await newState.guild.channels.create({ name, type: ChannelType.GuildVoice, parent: category?.id || null, bitrate: (vmSettings.voicemaster_default_bitrate || 64) * 1000, permissionOverwrites: [{ id: member.id, allow: [PermissionsBitField.Flags.ManageChannels, PermissionsBitField.Flags.MoveMembers] }] });
      db.prepare('INSERT INTO voicemaster_channels (guild_id, channel_id, owner_id) VALUES (?, ?, ?)').run(guildId, newChannel.id, member.id);
      await member.voice.setChannel(newChannel).catch(() => {});
    }
  }

  if (oldState.channel && newState.channel && oldState.channel.id !== newState.channel.id) {
    const timer = voiceTimers.get(`${member.id}-${oldState.channel.id}`);
    if (timer) { const minutes = Math.floor((Date.now() - timer) / 60000); if (minutes > 0) trackVoice(guildId, member.id, minutes); voiceTimers.delete(`${member.id}-${oldState.channel.id}`); }
    voiceTimers.set(`${member.id}-${newState.channel.id}`, Date.now());
    const vmChannel = db.prepare('SELECT * FROM voicemaster_channels WHERE guild_id = ? AND channel_id = ?').get(guildId, oldState.channel.id);
    if (vmChannel && oldState.channel.members.size === 0) { await oldState.channel.delete('VoiceMaster - empty').catch(() => {}); db.prepare('DELETE FROM voicemaster_channels WHERE channel_id = ?').run(oldState.channel.id); }
  }
});

client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot || !reaction.message.guild) return;
  const rr = db.prepare('SELECT * FROM reaction_roles WHERE guild_id = ? AND message_id = ? AND emoji = ?').get(reaction.message.guild.id, reaction.message.id, reaction.emoji.toString());
  if (!rr) return;
  const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  const role = reaction.message.guild.roles.cache.get(rr.role_id);
  if (role) await member.roles.add(role).catch(() => {});
});

client.on('messageReactionRemove', async (reaction, user) => {
  if (user.bot || !reaction.message.guild) return;
  const rr = db.prepare('SELECT * FROM reaction_roles WHERE guild_id = ? AND message_id = ? AND emoji = ?').get(reaction.message.guild.id, reaction.message.id, reaction.emoji.toString());
  if (!rr) return;
  const member = await reaction.message.guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  const role = reaction.message.guild.roles.cache.get(rr.role_id);
  if (role) await member.roles.remove(role).catch(() => {});
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;
  if (interaction.customId === 'giveaway-join') {
    const messageId = interaction.message.id;
    const gw = db.prepare('SELECT * FROM giveaways WHERE message_id = ?').get(messageId);
    if (!gw || gw.ended) return interaction.reply({ content: 'Giveaway not found or ended.', ephemeral: true });
    if (gw.required_roles) { const hasRole = gw.required_roles.split(',').some(r => interaction.member.roles.cache.has(r.trim())); if (!hasRole) return interaction.reply({ content: 'You do not meet role requirements.', ephemeral: true }); }
    const userActivity = db.prepare('SELECT level FROM user_activity WHERE guild_id = ? AND user_id = ?').get(interaction.guild.id, interaction.user.id);
    const level = userActivity?.level || 1;
    if (level < gw.min_level) return interaction.reply({ content: `You need to be at least level ${gw.min_level}.`, ephemeral: true });
    if (level > gw.max_level) return interaction.reply({ content: `You exceed the max level of ${gw.max_level}.`, ephemeral: true });
    try { db.prepare('INSERT INTO giveaway_entries (giveaway_id, user_id) VALUES (?, ?)').run(gw.id, interaction.user.id); return interaction.reply({ content: 'You have entered the giveaway! 🎉', ephemeral: true }); } catch { return interaction.reply({ content: 'Already entered.', ephemeral: true }); }
  }
  if (interaction.customId === 'giveaway-leave') {
    const messageId = interaction.message.id;
    const gw = db.prepare('SELECT * FROM giveaways WHERE message_id = ?').get(messageId);
    if (!gw) return interaction.reply({ content: 'Giveaway not found.', ephemeral: true });
    db.prepare('DELETE FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?').run(gw.id, interaction.user.id);
    return interaction.reply({ content: 'You have left the giveaway.', ephemeral: true });
  }
  if (interaction.customId === 'ticket-create') {
    const panel = db.prepare('SELECT * FROM ticket_panels WHERE message_id = ?').get(interaction.message.id);
    if (!panel) return interaction.reply({ content: 'Ticket panel not found.', ephemeral: true });
    const existing = db.prepare('SELECT * FROM tickets WHERE guild_id = ? AND user_id = ? AND status = ?').get(interaction.guild.id, interaction.user.id, 'open');
    if (existing) return interaction.reply({ content: 'You already have an open ticket.', ephemeral: true });
    const category = interaction.guild.channels.cache.get(panel.category_id);
    const channel = await interaction.guild.channels.create({ name: `ticket-${interaction.user.username}`, type: 0, parent: category?.id || null, permissionOverwrites: [{ id: interaction.guild.id, deny: ['ViewChannel'] }, { id: interaction.user.id, allow: ['ViewChannel', 'SendMessages'] }, ...panel.support_roles.split(',').map(r => ({ id: r.trim(), allow: ['ViewChannel', 'SendMessages'] }))] });
    db.prepare('INSERT INTO tickets (guild_id, panel_id, channel_id, user_id) VALUES (?, ?, ?, ?)').run(interaction.guild.id, panel.id, channel.id, interaction.user.id);
    await channel.send({ content: `${interaction.user} Welcome to your ticket! Support will be with you shortly.` });
    return interaction.reply({ content: `Your ticket: ${channel}`, ephemeral: true });
  }
  if (interaction.customId.startsWith('vm-')) {
    const vmChannel = db.prepare('SELECT * FROM voicemaster_channels WHERE guild_id = ? AND channel_id = ?').get(interaction.guild.id, interaction.member.voice.channel?.id);
    if (!vmChannel) return interaction.reply({ content: 'You must be in a VoiceMaster channel.', ephemeral: true });
    if (vmChannel.owner_id !== interaction.user.id && interaction.customId !== 'vm-claim') return interaction.reply({ content: 'You do not own this channel.', ephemeral: true });
    const channel = interaction.member.voice.channel;
    switch (interaction.customId) {
      case 'vm-rename': return interaction.reply({ content: 'Use ,voicemaster rename <name> to rename.', ephemeral: true });
      case 'vm-limit': return interaction.reply({ content: 'Use ,voicemaster limit <number> to set limit.', ephemeral: true });
      case 'vm-lock': await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: false }); return interaction.reply({ content: '🔒 Channel locked.', ephemeral: true });
      case 'vm-ghost': await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { ViewChannel: false }); return interaction.reply({ content: '👻 Channel hidden.', ephemeral: true });
      case 'vm-claim': if (channel.members.has(vmChannel.owner_id)) return interaction.reply({ content: 'Owner is still in the channel.', ephemeral: true }); db.prepare('UPDATE voicemaster_channels SET owner_id = ? WHERE channel_id = ?').run(interaction.user.id, channel.id); return interaction.reply({ content: '✅ Channel claimed.', ephemeral: true });
    }
  }
});

// ==================== LOGIN ====================
client.login(process.env.DISCORD_TOKEN);
