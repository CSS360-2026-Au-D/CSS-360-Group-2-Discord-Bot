import {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} from "discord.js";

import { searchITunes } from "../commands/song.js";

const SONGS_PER_PAGE = 3;

function formatSong(song) {
    return song
        .replace(/\*\*/g, "")
        .replace(/^🎵\s*Playing\s+/i, "")
        .replace(/!\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();
}

async function getSongInfo(song) {
    const cleanSong = formatSong(song);

    const fallback = {
        title: cleanSong,
        artist: "Unknown",
        artwork: null
    };

    try {
        const searchTerm = cleanSong.replace(/\s+by\s+/i, " ");
        const track = await searchITunes(searchTerm);
if (!track || !track.trackName) {
    return fallback;
}

const savedName = cleanSong.toLowerCase();
const trackName = track.trackName.toLowerCase();
const fullName = `${track.trackName} by ${track.artistName}`.toLowerCase();

if (savedName !== trackName && savedName !== fullName) {
    return fallback;
}

        return {
            title: track.trackName || cleanSong,
            artist: track.artistName || "Unknown",
            artwork: track.artworkUrl100 || null
        };

    } catch (error) {
        console.error("Favorite song lookup failed:", error);
        return fallback;
    }
}
async function createSongCard(song, index) {
    const info = await getSongInfo(song);

    const searchTerm = formatSong(song).replace(/\s+by\s+/i, " ");
    const spotifyUrl = `https://open.spotify.com/search/${encodeURIComponent(searchTerm)}`;

    const card = new EmbedBuilder()
        .setColor(0x1db954)
        .setTitle(`${index + 1}. ${info.title}`.slice(0, 256))
        .setDescription(
            `Artist: ${info.artist}\n\n[Search on Spotify](${spotifyUrl})`
        );

    if (info.artwork) {
        card.setThumbnail(info.artwork);
    }

    return card;
}
export async function buildFavoritePage(songs, page = 0) {
    const totalPages = Math.ceil(songs.length / SONGS_PER_PAGE);

    const start = page * SONGS_PER_PAGE;
    const end = start + SONGS_PER_PAGE;

    const pageSongs = songs.slice(start, end);

    const embeds = await Promise.all(
        pageSongs.map((song, index) =>
            createSongCard(song, start + index)
        )
    );

    return {
    content: `🎧 **Your Personal Soundtrack**\n` +
        `Page ${page + 1} of ${totalPages} | ${songs.length} songs saved\n\n` +
        "**Quick Actions**\n" +
        "`/removefavorite` — Remove a song by number\n" +
        "`/clearfavorites` — Clear all favorites\n" +
        "Reply to a song message with `/saveFavorite` to add more.",
    embeds,
    components: [createNavigationButtons(page, totalPages)]
};
}
function createNavigationButtons(page, totalPages) {
    const previousButton = new ButtonBuilder()
        .setCustomId("favorites_previous")
        .setLabel("◀ Previous")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 0);

    const nextButton = new ButtonBuilder()
        .setCustomId("favorites_next")
        .setLabel("Next ▶")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= totalPages - 1);

    return new ActionRowBuilder()
        .addComponents(previousButton, nextButton);
}
export async function showFavoritePages(songs, userId, sendReply) {
    const savedSongs = [...songs];
    let page = 0;

    const totalPages = Math.ceil(savedSongs.length / SONGS_PER_PAGE);

    const reply = await sendReply(
        await buildFavoritePage(savedSongs, page)
    );

    if (totalPages <= 1) return;

    const collector = reply.createMessageComponentCollector({
        filter: (interaction) =>
            ["favorites_previous", "favorites_next"]
                .includes(interaction.customId),
        time: 300000
    });

    let updating = false;

    collector.on("collect", async (interaction) => {
        try {
            if (interaction.user.id !== userId) {
                await interaction.reply({
                    content: "These are not your favorite songs.",
                    ephemeral: true
                });
                return;
            }

            if (updating) {
                await interaction.deferUpdate();
                return;
            }

            updating = true;

            try {
                await interaction.deferUpdate();

                const direction =
                    interaction.customId === "favorites_next" ? 1 : -1;

                page = Math.max(
                    0,
                    Math.min(page + direction, totalPages - 1)
                );

                await reply.edit(
                    await buildFavoritePage(savedSongs, page)
                );
            } finally {
                updating = false;
            }
        } catch (error) {
            console.error("Favorites navigation failed:", error);
        }
    });

    collector.on("end", async () => {
        await reply.edit({ components: [] }).catch(console.error);
    });
}