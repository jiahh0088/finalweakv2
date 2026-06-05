# 🤖 Weak Bot

A **Bleed.bot inspired** Discord bot with **70+ prefix commands** using `,` as the prefix. Features moderation, music, levels, giveaways, tickets, VoiceMaster, social integrations, and a unique **Random VC** feature.

## ✨ Features

- **Moderation:** ban, kick, timeout, warn, mute, jail, strip, purge, nuke, slowmode, lock, unlock, hide, unhide
- **Utility:** avatar, banner, servericon, serverbanner, userinfo, serverinfo, snipe, editsnipe, poll, remind, translate, weather
- **Fun:** 8ball, coinflip, dice, meme, roast, compliment, marry, divorce, tictactoe, blacktea
- **Music:** play, skip, pause, resume, stop, volume
- **Voice:** voicemaster (temp channels), randomvc (move to random unlocked VC)
- **Levels:** rank, leaderboard, levelreward — tracks messages + voice time
- **Giveaways:** start, end, reroll, cancel, list with role/level requirements
- **Tickets:** panel, close, add, remove, transcript
- **Config:** settings, autorole, autoresponder, reactionrole, buttonrole, counter, alias
- **Social:** lastfm, spotify, instagram, x, tiktok, pinterest, soundcloud

## 🚀 Deploy on Railway

1. Create repo on GitHub and upload these files
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub repo
3. Add Environment Variables:
   - `DISCORD_TOKEN` — from [Discord Developer Portal](https://discord.com/developers/applications)
4. Deploy!

## ⚙️ Setup

1. Get your bot token from [Discord Developer Portal](https://discord.com/developers/applications)
2. Enable intents: Message Content, Server Members, Presence
3. Copy `.env.example` to `.env` and fill in your token
4. Run `npm install`
5. Run `node index.js`

## 🔑 Commands

All commands use the `,` prefix:

```
,ban @user [reason]
,kick @user [reason]
,warn @user [reason]
,mute @user [duration] [reason]
,jail @user [reason]
,purge 50
,nuke
,lock
,unlock
,hide
,unhide
,slowmode 5s

,avatar @user
,banner @user
,servericon
,serverbanner
,userinfo @user
,serverinfo
,snipe
,editsnipe
,poll "question" "option1" "option2"
,remind 1h check oven
,weather London
,translate es hello world

,8ball will I win?
,coinflip
,dice 6 2
,meme
,roast @user
,compliment @user
,marry @user
,divorce
,tictactoe @user
,blacktea @user

,play song name
,skip
,pause
,resume
,stop
,volume 50

,voicemaster setup
,voicemaster rename My VC
,voicemaster limit 5
,voicemaster lock
,voicemaster unlock
,voicemaster ghost
,voicemaster unghost
,voicemaster permit @user
,voicemaster claim
,voicemaster transfer @user
,voicemaster music

,randomvc setup #source category_id
,randomvc toggle on
,randomvc status

,rank @user
,leaderboard
,levelreward add 5 @role
,levelreward remove 5
,levelreward list

,giveaway start 1d 1 "Nitro" #channel
,giveaway end message_id
,giveaway reroll message_id
,giveaway cancel message_id
,giveaway list

,ticket panel "Support" #channel category_id @support_role
,ticket close
,ticket add @user
,ticket remove @user
,ticket transcript

,settings welcome #channel [message]
,settings goodbye #channel [message]
,settings log #channel
,settings starboard #channel [threshold]
,settings autorole @role
,settings dj @role
,settings leaderboard #channel
,settings levelup #channel [message]
,settings bump #channel [message]
,settings view

,autorole add @role
,autorole remove
,autorole list

,autoresponder add "hello" "hi there!" --exact
,autoresponder remove 1
,autoresponder list

,reactionrole add message_id emoji @role
,reactionrole remove message_id emoji
,reactionrole create "Title" description

,buttonrole create "Title" description
,buttonrole add message_id @role "Label" [style]

,counter create members "Members: {count}"
,counter remove channel_id
,counter list

,alias add hi hello
,alias remove hi
,alias list

,lastfm nowplaying username
,lastfm recent username [limit]
,lastfm toptracks username [period]
,lastfm artist artist_name

,spotify search query
,spotify artist name
,spotify album name
```

## 🔀 Random VC

When a user joins a designated source channel, they get moved to a random unlocked voice channel in a target category.

```
,randomvc setup #lobby category_id
,randomvc toggle on
```

## 🏆 Activity Leaderboard

Tracks messages and voice time automatically. Set a leaderboard channel with `,settings leaderboard #channel`.

## 📝 API Keys (Optional)

- **Last.fm** — `YOUR_LASTFM_API_KEY` in the `lastfm` command
- **Spotify** — `CLIENT_ID` + `CLIENT_SECRET` in the `spotify` command

## 📁 Files

- `index.js` — Everything (database, commands, events, bot logic)
- `package.json` — Dependencies
- `Procfile` — Railway deployment
- `.env.example` — Environment template
- `.gitignore` — Git ignore
- `README.md` — Documentation
- `railway.json` — Railway config
