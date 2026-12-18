import axios from "axios";
import {
  EmbedBuilder,
  PermissionFlagsBits,
} from "discord.js";
import { searchITunes } from "../commands/song.js";

import { recordListen } from "./listening-stats.js";
import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  StreamType,
  entersState,
  VoiceConnectionStatus,
} from "@discordjs/voice";

import { spawn } from "child_process";
import ffmpegPath from "ffmpeg-static";

const VOICE_CHANNEL_NAME = "lounge";

const EMOJIS = {
  previous: "⏮️",
  pause: "⏯️",
  next: "⏭️",
  stop: "⏹️",
};

const sessions = new Map();

function makePlayerEmbed(session, status = "Now playing") {
  const song = session.songs[session.currentIndex];

  const embed = new EmbedBuilder()
    .setColor(0x1db954)
    .setTitle(`🎵 ${session.playlistName}`)
    .setDescription(
      `**${song.trackName}**\n` +
      `by **${song.artistName}**`
    )
    .addFields(
      {
        name: "Track",
        value: `${session.currentIndex + 1} / ${session.songs.length}`,
        inline: true,
      },
      {
        name: "Status",
        value: status,
        inline: true,
      }
    )
    .setFooter({
      text: "⏮️ Previous  •  ⏯️ Pause/Resume  •  ⏭️ Next  •  ⏹️ Stop",
    });

  if (song.artworkUrl) {
    embed.setThumbnail(song.artworkUrl);
  }

  return embed;
}

async function updatePlayerMessage(session, status) {
  if (!session.message) return;

  try {
    await session.message.edit({
      embeds: [makePlayerEmbed(session, status)],
    });
  } catch (error) {
    console.error("Failed to update music player:", error);
  }
}

function killFFmpeg(session) {
  if (
    session.ffmpeg &&
    session.ffmpeg.exitCode === null &&
    session.ffmpeg.signalCode === null
  ) {
    session.ffmpeg.kill();
  }

  session.ffmpeg = null;
}


// Looks up an imported Spotify song on iTunes and saves the result,
// so each song is only ever searched once.
async function lookupSong(session, song) {
  try {
    const match = await searchITunes(song.trackName + " by "+ song.artistName);
    // for testing playlist song name in console
    // console.log(song.trackName + " by "+ song.artistName);

    if (match) {
      song.previewUrl = match.previewUrl;
      song.artworkUrl = match.artworkUrl100 || null;
      song.trackViewUrl = match.trackViewUrl || null;
    } else {
      console.log(`No iTunes match for ${song.trackName} by ${song.artistName}`);
    }

    song.needsLookup = false;

    try {
      session.saveSongs?.();
    } catch (error) {
      console.error("Failed to save looked-up song:", error);
    }
  } catch (error) {
    // iTunes unreachable or rate limited: leave needsLookup so it retries next time
    console.error(`iTunes lookup failed for ${song.trackName}:`, error);
  }
}

// Shares one lookup if the same song is requested twice (e.g. prefetch + play)
function resolveSong(session, song) {
  if (!song || song.previewUrl || !song.needsLookup) {
    return Promise.resolve();
  }

  if (!session.lookups.has(song)) {
    session.lookups.set(
      song,
      lookupSong(session, song).finally(() => session.lookups.delete(song))
    );
  }

  return session.lookups.get(song);
}


// Adds the time the current track actually played (paused time excluded).
function recordCurrentListen(session) {
  const resource = session.currentResource;
  session.currentResource = null; // prevents counting the same track twice
  if (!resource) return;

  const listeners = [...(session.channel?.members?.values() ?? [])]
    .filter((member) => !member.user.bot)
    .map((member) => member.id);

  recordListen(
    listeners,
    session.songs[session.currentIndex],
    resource.playbackDuration
  );
}

async function startTrack(session, index) {
  if (session.stopped) return false;

  const track = session.songs[index];

  await resolveSong(session, track);

  if (session.stopped) return false;

  if (!track?.previewUrl) {
    console.log(`Skipping unavailable preview: ${track?.trackName}`);
    return false;
  }

  try {
    const response = await axios.get(track.previewUrl, {
      responseType: "arraybuffer",
      timeout: 15000,
    });

    if (session.stopped) return false;

    const previewAudio = Buffer.from(response.data);

    const ffmpeg = spawn(ffmpegPath, [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-vn",
      "-f", "s16le",
      "-ar", "48000",
      "-ac", "2",
      "pipe:1",
    ]);

    session.ffmpeg = ffmpeg;

    ffmpeg.stderr.on("data", (chunk) => {
      console.error("FFmpeg:", chunk.toString());
    });

    ffmpeg.on("error", (error) => {
      console.error("FFmpeg process error:", error);
    });

    ffmpeg.stdin.on("error", (error) => {
        if (
            error.code === "EPIPE" ||
            error.code === "EOF"
        ) {
            return;
        }

        console.error("FFmpeg stdin error:", error);
    });

    const resource = createAudioResource(ffmpeg.stdout, {
      
      inputType: StreamType.Raw,
    });

    session.currentResource = resource;

    session.currentIndex = index;
    session.isTrackPlaying = true;

    session.player.play(resource);
    ffmpeg.stdin.end(previewAudio);

    await entersState(
      session.player,
      AudioPlayerStatus.Playing,
      15000
    );

    await updatePlayerMessage(session, "▶️ Now playing");

    resolveSong(session, session.songs[index + 1]);

    return true;
  } catch (error) {
    console.error(
      `Failed to play ${track.trackName}:`,
      error
    );

    killFFmpeg(session);
    session.isTrackPlaying = false;

    return false;
  }
}

async function advanceQueue(session) {
  if (session.stopped || session.isAdvancing) return;

  session.isAdvancing = true;

  try {
    let nextIndex = session.currentIndex + 1;

    while (nextIndex < session.songs.length) {
      const started = await startTrack(session, nextIndex);

      if (started) return;

      nextIndex++;
    }

    await stopSession(session, "🎉 Playlist finished!");
  } finally {
    session.isAdvancing = false;
  }
}

async function changeTrack(session, index) {
  if (session.stopped || session.isAdvancing) return;

  session.isAdvancing = true;

  try {
    session.isTrackPlaying = false;
    recordCurrentListen(session);

    // Prevent the old track's Idle event from
    // automatically advancing the queue.
    session.manualChange = true;

    session.player.stop(true);
    killFFmpeg(session);

    session.manualChange = false;

    const started = await startTrack(session, index);

    if (!started) {
      await advanceQueue(session);
    }
  } finally {
    session.manualChange = false;
    session.isAdvancing = false;
  }
}

async function stopSession(session, status = "⏹️ Playback stopped.") {
  if (session.stopped) return;

  session.stopped = true;
  session.isTrackPlaying = false;

  session.collector?.stop();
  recordCurrentListen(session);

  session.player.stop(true);
  killFFmpeg(session);

  session.connection.destroy();

  sessions.delete(session.guildId);

  try {
    await session.message.edit({
      embeds: [
        new EmbedBuilder()
          .setColor(0x808080)
          .setTitle(`🎵 ${session.playlistName}`)
          .setDescription(status)
          .setFooter({
            text: "Music player disconnected",
          }),
      ],
    });

    // Leave the player reactions visible after playback stops.
    try {
    await session.message.reactions.removeAll();
    } catch (error) {
    if (error.code !== 50013) {
        console.error("Failed to remove player reactions:", error);
    }
    }

  } catch (error) {
    console.error("Failed to finish music player message:", error);
  }
}

function setupReactionControls(session) {
    

  const filter = (reaction, user) => {
    return (
      user.id === session.ownerId &&
      Object.values(EMOJIS).includes(reaction.emoji.name)
    );
  };

  const collector = session.message.createReactionCollector({
    filter,
    dispose: true,
  });

  session.collector = collector;

  // User ADDS a reaction.
  collector.on("collect", async (reaction, user) => {
    if (session.stopped) return;

    const emoji = reaction.emoji.name;

    try {
      if (emoji === EMOJIS.pause) {
        if (session.player.state.status === AudioPlayerStatus.Playing) {
          session.player.pause();
          await updatePlayerMessage(session, "⏸️ Paused");
        }
        return;
      }

      if (emoji === EMOJIS.previous) {
        const previousIndex =
          session.currentIndex === 0
            ? 0
            : session.currentIndex - 1;

        await changeTrack(session, previousIndex);
      }

      if (emoji === EMOJIS.next) {
        const nextIndex = session.currentIndex + 1;

        if (nextIndex >= session.songs.length) {
          await stopSession(session, "⏹️ End of playlist.");
        } else {
          await changeTrack(session, nextIndex);
        }
      }

      if (emoji === EMOJIS.stop) {
        await stopSession(session);
      }

      // Remove navigation reactions so the owner
      // can press the same button again.
      if (emoji !== EMOJIS.stop && emoji !== EMOJIS.pause) {
        await reaction.users.remove(user.id).catch(() => {});
      }
    } catch (error) {
      console.error("Reaction control error:", error);
    }
  });

  
  
}

    // Handle pause reaction removal directly from the Discord client.
    export async function handlePlaylistReactionRemove(reaction, user) {
    try {
        // Fetch partial data if Discord did not provide the full objects.
        if (reaction.partial) {
        reaction = await reaction.fetch();
        }

        if (reaction.message.partial) {
        await reaction.message.fetch();
        }

        const guildId = reaction.message.guildId;
        const session = sessions.get(guildId);

        if (!session || session.stopped) return;

        // Only the person who started the playlist can resume it.
        if (user.id !== session.ownerId) return;

        // Normalize emoji names to handle variation selectors.
        const emojiName = reaction.emoji.name?.replace(/\uFE0F/g, "");
        const pauseEmoji = EMOJIS.pause.replace(/\uFE0F/g, "");

        if (emojiName !== pauseEmoji) return;

        // Make sure this is the actual player message.
        if (reaction.message.id !== session.message?.id) return;

        if (session.player.state.status === AudioPlayerStatus.Paused) {
        session.player.unpause();

        await updatePlayerMessage(session, "▶️ Now playing");

        // console.log("Playlist resumed by reaction removal.");
        }
    } catch (error) {
        console.error("Failed to handle pause reaction removal:", error);
    }
}


async function findLoungeChannel(guild) {
  let channels = guild.channels.cache;

  if (!channels.some(
    (channel) =>
      channel.isVoiceBased() &&
      channel.name.toLowerCase() === VOICE_CHANNEL_NAME
  )) {
    channels = await guild.channels.fetch();
  }

  return channels.find(
    (channel) =>
      channel?.isVoiceBased() &&
      channel.name.toLowerCase() === VOICE_CHANNEL_NAME
  );
}

export async function startPlaylistPlayback(
  interaction,
  playlist,
  { onSongUpdated, voiceChannel } = {} ) 
  {


  const guild = interaction.guild;

  if (!guild) {
    return interaction.editReply(
      "You can only play playlists inside a server."
    );
  }

  // Only songs with an iTunes preview can be played.
    const playableSongs = playlist.songs.filter(
    (song) =>
      typeof song === "object" &&
      (song.previewUrl || song.needsLookup)
  );

  const skippedSongs = playlist.songs.length - playableSongs.length;

  if (playableSongs.length === 0) {
    return interaction.editReply(
      "This playlist doesn't have any playable previews. " +
      "Try adding songs with /addtoplaylist."
    );
  }

  // Stop any existing playlist player in this server.
  const existingSession = sessions.get(guild.id);

  if (existingSession) {
    await stopSession(existingSession, "Replaced by another playlist.");
  }

  let channel;

  try {
    channel = voiceChannel || await findLoungeChannel(guild);
  } catch (error) {
    console.error("Failed to find Lounge channel:", error);

    return interaction.editReply(
      "I couldn't look up the Lounge voice channel."
    );
  }

  if (!channel) {
    return interaction.editReply(
      'I couldn\'t find a voice channel named "Lounge".'
    );
  }

  const botMember = guild.members.me;

  if (
    botMember &&
    !botMember.permissionsIn(channel).has([
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
    ])
  ) {
    return interaction.editReply(
      "I need Connect and Speak permissions in Lounge."
    );
  }

  let connection;

  try {
    connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: false,
    });

    const player = createAudioPlayer();

    const session = {
      guildId: guild.id,
      ownerId: interaction.user.id,
      playlistName: playlist.name,
      songs: playableSongs,
      currentIndex: 0,
      connection,
      player,
      message: null,
      collector: null,
      ffmpeg: null,
      stopped: false,
      isAdvancing: false,
      isTrackPlaying: false,
      manualChange: false,
      saveSongs: onSongUpdated,
      lookups: new Map(),

      channel,
      currentResource: null,

    };

    sessions.set(guild.id, session);

    connection.subscribe(player);

    player.on(AudioPlayerStatus.Idle, async () => {
      if (
        session.stopped ||
        session.manualChange ||
        !session.isTrackPlaying
      ) {
        return;
      }

      session.isTrackPlaying = false;
      recordCurrentListen(session);
      killFFmpeg(session);

      await advanceQueue(session);
    });

    player.on("error", async (error) => {
      console.error("Playlist audio player error:", error);

      if (!session.stopped) {
        session.isTrackPlaying = false;
        killFFmpeg(session);
        await advanceQueue(session);
      }
    });

    await entersState(
      connection,
      VoiceConnectionStatus.Ready,
      20000
    );

    const skippedNotice = skippedSongs
      ? `\n⚠️ ${skippedSongs} song(s) without previews were skipped.`
      : "";

    const playerMessage = await interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x1db954)
          .setTitle(`🎵 ${playlist.name}`)
          .setDescription("Starting your playlist...")
          .setFooter({
            text: "Preparing music player",
          }),
      ],
    });

    session.message = playerMessage;

    setupReactionControls(session);

    

    // Add the four player controls.
    for (const emoji of Object.values(EMOJIS)) {
      await playerMessage.react(emoji);
    }

    const started = await startTrack(session, 0);

    if (!started) {
      await advanceQueue(session);
    } else if (skippedNotice) {
      await interaction.followUp({
        content: skippedNotice,
        ephemeral: true,
      });
    }
  } catch (error) {
    console.error("Playlist playback failed:", error);

    const session = sessions.get(guild.id);

    if (session) {
      await stopSession(session, "❌ Playback failed.");
    } else if (connection) {
      connection.destroy();
    }

    await interaction.editReply(
      "I couldn't start playlist playback. Check the bot logs."
    ).catch(() => {});
  }




  // Adds the time the current track actually played (pauses excluded).
  function recordCurrentListen(session) {
    const resource = session.currentResource;
    session.currentResource = null; // prevents double counting
    if (!resource) return;

    const listeners = [...(session.channel?.members?.values() ?? [])]
      .filter((m) => !m.user.bot)
      .map((m) => m.id);

    recordListen(listeners, session.songs[session.currentIndex], resource.playbackDuration);
  }

}