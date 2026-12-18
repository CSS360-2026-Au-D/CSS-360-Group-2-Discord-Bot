import fs from "node:fs";
import { EmbedBuilder } from "discord.js";

const statsFile = new URL("../../listening-stats.json", import.meta.url);

// userId -> { totalMs, plays, songs, artists }
const stats = new Map();

if (fs.existsSync(statsFile)) {
  try {
    const data = JSON.parse(fs.readFileSync(statsFile, "utf8"));
    for (const [id, s] of Object.entries(data)) stats.set(id, s);
  } catch (error) {
    console.error("Failed to load listening stats:", error);
  }
}

function saveStats() {
  const tmp = new URL("../../listening-stats.tmp.json", import.meta.url);
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(stats), null, 2));
  fs.renameSync(tmp, statsFile);
}

// Called by the player whenever a track stops (finished, skipped, or stopped).
export function recordListen(userIds, song, ms) {
  if (!song || ms < 1000 || userIds.length === 0) return;

  const songKey = `${song.trackName} — ${song.artistName}`;

  for (const id of userIds) {
    const s = stats.get(id) || {
      totalMs: 0,
      plays: 0,
      songs: {},
      artists: {},
    };

    s.totalMs += ms;
    s.plays += 1;

    s.songs[songKey] = s.songs[songKey] || { plays: 0, ms: 0 };
    s.songs[songKey].plays += 1;
    s.songs[songKey].ms += ms;

    s.artists[song.artistName] = s.artists[song.artistName] || {
      plays: 0,
      ms: 0,
    };
    s.artists[song.artistName].plays += 1;
    s.artists[song.artistName].ms += ms;

    stats.set(id, s);
  }

  try {
    saveStats();
  } catch (error) {
    console.error("Failed to save listening stats:", error);
  }
}

function formatDuration(ms) {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;

  if (h) return `${h}h ${m}m ${sec}s`;
  if (m) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function top(obj, n, label) {
  return (
    Object.entries(obj)
      .sort((a, b) => b[1].plays - a[1].plays || b[1].ms - a[1].ms)
      .slice(0, n)
      .map(([name, v], i) => `**${i + 1}.** ${name} — ${v.plays} ${label}`)
      .join("\n") || "*Nothing yet*"
  );
}

export async function executeStatsCommand(interaction) {
  const s = stats.get(interaction.user.id);

  if (!s) {
    return interaction.editReply(
      "You haven't listened to anything yet. " +
      "Try `/aiplay` or `/playplaylist` in a voice channel!"
    );
  }

  return interaction.editReply({
    embeds: [
      new EmbedBuilder()
        .setColor(0x1db954)
        .setTitle(`🎧 ${interaction.user.displayName}'s Listening Stats`)
        .addFields(
          {
            name: "⏱️ Time listened",
            value: formatDuration(s.totalMs),
            inline: true,
          },
          {
            name: "▶️ Songs played",
            value: String(s.plays),
            inline: true,
          },
          {
            name: "🔥 Top songs",
            value: top(s.songs, 5, "plays").slice(0, 1024),
          },
          {
            name: "🎤 Top artists",
            value: top(s.artists, 5, "plays").slice(0, 1024),
          }
        ),
    ],
  });
}

export async function executeResetStatsCommand(interaction) {
  const userId = interaction.user.id;
  const previous = stats.get(userId);

  if (!previous) {
    return interaction.editReply("You don't have any listening stats to reset.");
  }

  stats.delete(userId);

  try {
    saveStats();
  } catch (error) {
    stats.set(userId, previous); // put it back if saving failed
    console.error("Failed to reset listening stats:", error);
    return interaction.editReply("I couldn't reset your stats. Please try again.");
  }

  return interaction.editReply("🗑️ Your listening stats have been reset.");
}