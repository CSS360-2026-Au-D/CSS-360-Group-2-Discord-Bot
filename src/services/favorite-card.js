import {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} from "discord.js";

import { searchITunes } from "../commands/song.js";

const SONGS_PER_PAGE = 1;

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
    if (songs.length === 0) {
        return {
            content: "You have no favorite songs yet!",
            embeds: [],
            components: []
        };
    }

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
        `Page ${page + 1} of ${totalPages} | ${songs.length} songs saved`,
    embeds,
    components: [
        createNavigationButtons(page, totalPages)
    ]
};
}
function createNavigationButtons(page, totalPages) {
    const previousButton = new ButtonBuilder()
        .setCustomId("favorites_previous")
        .setLabel("Previous")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 0);

    const removeButton = new ButtonBuilder()
        .setCustomId("favorites_remove_current")
        .setLabel("Remove Song")
        .setStyle(ButtonStyle.Danger);

    const clearButton = new ButtonBuilder()
        .setCustomId("favorites_clear")
        .setLabel("Clear All")
        .setStyle(ButtonStyle.Danger);

    const nextButton = new ButtonBuilder()
        .setCustomId("favorites_next")
        .setLabel("Next")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= totalPages - 1);

    return new ActionRowBuilder()
        .addComponents(previousButton, removeButton, clearButton, nextButton);
}
export async function showFavoritePages(songs, userId, sendReply, actions = {}) {
    const savedSongs = [...songs];
    let page = 0;

    let totalPages = Math.ceil(savedSongs.length / SONGS_PER_PAGE);

    const reply = await sendReply(
        await buildFavoritePage(savedSongs, page)
    );

    if (!reply?.createMessageComponentCollector) return;

    const collector = reply.createMessageComponentCollector({
        filter: (interaction) =>
            interaction.customId === "favorites_previous" ||
            interaction.customId === "favorites_next" ||
            interaction.customId === "favorites_clear" ||
            interaction.customId === "favorites_remove_current",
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

                if (interaction.customId === "favorites_remove_current") {
                    const removedSong = savedSongs[page];

                    if (typeof actions.remove === "function" && removedSong) {
                        actions.remove(userId, removedSong);
                    }

                    if (removedSong) savedSongs.splice(page, 1);
                    totalPages = Math.ceil(savedSongs.length / SONGS_PER_PAGE);
                    page = Math.min(page, Math.max(totalPages - 1, 0));
                    await reply.edit(await buildFavoritePage(savedSongs, page));
                } else if (interaction.customId === "favorites_clear") {
                    if (typeof actions.clear === "function") {
                        actions.clear(userId);
                    }
                    savedSongs.splice(0, savedSongs.length);
                    totalPages = 0;
                    page = 0;
                    await reply.edit(await buildFavoritePage(savedSongs, page));
                } else {
                    const direction =
                        interaction.customId === "favorites_next" ? 1 : -1;

                    page = Math.max(
                        0,
                        Math.min(page + direction, totalPages - 1)
                    );

                    await reply.edit(
                        await buildFavoritePage(savedSongs, page)
                    );
                }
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