import fs from "node:fs";
import { showFavoritePages } from "../services/favorite-card.js";

const favorites = new Map();
const favoritesFile = new URL(
    process.env.NODE_ENV === "test"
        ? "../../favorites-test.json"
        : "../../favorites.json",
    import.meta.url
);

// Load saved favorites if the JSON file exists
if (fs.existsSync(favoritesFile)) {
    try {
        const data = fs.readFileSync(favoritesFile, "utf8");
        const parsedData = JSON.parse(data);

        for (const [userId, songs] of Object.entries(parsedData)) {
            favorites.set(userId, songs);
        }
   } catch (error) {
    console.error("Failed to load favorite songs:", error);

    if (error instanceof SyntaxError) {
        const backupFile = new URL(
            `${favoritesFile.href}.corrupted-${Date.now()}.bak`
        );

        fs.renameSync(favoritesFile, backupFile);
        console.log("Corrupted favorites file backed up.");
    } else {
        throw error;
    }
}
}
// Save updated favorites to the JSON file
function saveFavorites() {
    const favoritesObject = Object.fromEntries(favorites);
    const jsonData = JSON.stringify(favoritesObject);
    fs.writeFileSync(favoritesFile, jsonData);
}
// Prefer plain message text; for embed-only song cards, build a title and
// artist string from the first titled embed.
export function getSongFromMessage(message) {
    const content = message.content?.trim();
    if (content) return content;

    const embed = message.embeds?.find((item) => item.title);
    const title = embed?.title?.trim();
    const artist = embed?.description
        ?.replace(/\*\*/g, "")
        .replace(/^by\s+/i, "")
        .trim();

    if (title && artist) return `${title} by ${artist}`;
    return title || "";
}

function formatSong(song) {
    // Remove bot-added playback text and Markdown so titles display cleanly.
    return song
        .replace(/\*\*/g, "")
        .replace(/^🎵\s*Playing\s+/i, "")
        .replace(/!\s*$/, "")
        .replace(/\s+/g, " ")
        .trim();
}

export function normalizeSong(song) {
    // Canonicalize song text before comparing favorites: remove Markdown and
    // /play's wrapper, collapse whitespace, and ignore capitalization.
    return formatSong(song).toLowerCase();
}

export function clearFavorites(userId) {
    const previousFavorites = favorites.get(userId);

    if (!previousFavorites || previousFavorites.length === 0) {
        return { status: "empty" };
    }

    favorites.delete(userId);

    try {
        saveFavorites();
        return { status: "cleared" };
    } catch (error) {
        favorites.set(userId, previousFavorites);
        console.error("Failed to clear favorite songs:", error);
        return { status: "error" };
    }
}

export function removeFavoriteNumber(userId, number) {
    const userFavorites = favorites.get(userId) || [];

    if (!/^[1-9]\d*$/.test(number)) {
        return { status: "invalid" };
    }

    const index = Number(number) - 1;
    if (index >= userFavorites.length) {
        return { status: "not-found" };
    }

    const [removedSong] = userFavorites.splice(index, 1);

    if (userFavorites.length === 0) {
        favorites.delete(userId);
    }

    try {
        saveFavorites();
        return { status: "removed", song: removedSong };
    } catch (error) {
        userFavorites.splice(index, 0, removedSong);
        favorites.set(userId, userFavorites);
        console.error("Failed to remove favorite song:", error);
        return { status: "error" };
    }
}

export function removeFavorite(userId, song) {
    const normalizedSong = normalizeSong(song);
    const userFavorites = favorites.get(userId) || [];
    const index = userFavorites.findIndex(
        (favorite) => normalizeSong(favorite) === normalizedSong
    );

    if (index === -1) {
        return { status: "not-found" };
    }

    const [removedSong] = userFavorites.splice(index, 1);

    if (userFavorites.length === 0) {
        favorites.delete(userId);
    }

    try {
        saveFavorites();
        return { status: "removed", song: removedSong };
    } catch (error) {
        userFavorites.splice(index, 0, removedSong);
        favorites.set(userId, userFavorites);
        console.error("Failed to remove favorite song:", error);
        return { status: "error" };
    }
}

export function addFavorite(userId, song) {
    const normalizedSong = normalizeSong(song);
    const userFavorites = favorites.get(userId) || [];

    if (userFavorites.some((favorite) => normalizeSong(favorite) === normalizedSong)) {
        return { status: "duplicate" };
    }

    const hadFavorites = favorites.has(userId);
    userFavorites.push(song);
    favorites.set(userId, userFavorites);

    try {
        saveFavorites();
        return { status: "added" };
    } catch (error) {
        userFavorites.pop();
        if (!hadFavorites) favorites.delete(userId);
        console.error("Failed to save favorite songs:", error);
        return { status: "error" };
    }
}

const event = {
  name: "messageCreate",

    async execute(message) {
        // Begin handling a user's favorite command. Ignore bot messages, then
        // view, remove, clear, or save only this user's favorites.
        if (message.author.bot) return;
        const content = message.content.trim();

       if (content === "/viewFavorites") {
    const userId = message.author.id;
    const userFavorites = favorites.get(userId) || [];

    if (userFavorites.length === 0) {
        await message.reply("You have no favorite songs yet!");
        return;
    }

    await showFavoritePages(
        userFavorites,
        userId,
        (payload) => message.reply(payload),
        {
            remove: removeFavorite,
            clear: clearFavorites
        }
    );

    return;
}

        if (content.startsWith("/removeFavorite")) {
            const userId = message.author.id;
            const number = content.slice("/removeFavorite".length).trim();
            if (!/^[1-9]\d*$/.test(number)) {
                return message.reply(
                    "Use /removeFavorite <number> with a number from /viewFavorites."
                );
            }

            const userFavorites = favorites.get(userId) || [];
            const index = Number(number) - 1;
            if (index >= userFavorites.length) {
                return message.reply("That number isn't in your favorites list.");
            }

            const [removedSong] = userFavorites.splice(index, 1);

if (userFavorites.length === 0) {
    favorites.delete(userId);
}

try {
    saveFavorites();
} catch (error) {
    userFavorites.splice(index, 0, removedSong);
    favorites.set(userId, userFavorites);
    console.error("Failed to remove favorite song:", error);
    return message.reply("Unable to remove your favorite song.");
}

return message.reply(`Removed ${removedSong} from your favorites.`);
        }

        if (content === "/clearFavorites") {
            const userId = message.author.id;
            if (!favorites.has(userId) || favorites.get(userId).length === 0) {
                return message.reply("Your favorites list is already empty.");
            }

        const previousFavorites = favorites.get(userId);
        favorites.delete(userId);

        try {
        saveFavorites();
}       catch (error) {
        favorites.set(userId, previousFavorites);
        console.error("Failed to clear favorite songs:", error);
        return message.reply("Unable to clear your favorite songs.");
}

        return message.reply("Your favorites list has been cleared.");
        }

        if (content !== "/saveFavorite") return;

        const replyId = message.reference?.messageId;

        if (!replyId) {
            return message.reply(
                "Reply to one of my song messages with /saveFavorite to save it."
            );
        }

        let originalMessage;
        try {
            originalMessage = await message.channel.messages.fetch(replyId);
        } catch (error) {
            console.error("Failed to fetch the replied-to message for a favorite:", error);
            return message.reply(
                "I couldn't read that message. Make sure I have permission to read the channel history."
            );
        }

        if (!originalMessage?.author) {
            return message.reply("I couldn't read the message you replied to.");
        }

        if (!originalMessage.author.bot) {
            return message.reply("You can only save a song message sent by this bot.");
        }

        if (originalMessage.author.id !== message.client.user.id) {
            return message.reply("You can only save a song message sent by this bot.");
        }

        const song = getSongFromMessage(originalMessage);
        if (!song.trim()) {
            return message.reply(
                "I couldn't find a song title in that message. Reply to a song result and try again."
            );
        }

        const result = addFavorite(message.author.id, song);

        if (result.status === "duplicate") {
            return message.reply("That song is already in your favorites.");
        }

        if (result.status === "error") {
            return message.reply("Unable to save your favorite song.");
        }

        await message.reply("Added to your favorites!");
    }
};

export default event;
export { favorites };