import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import axios from "axios";

import event, { favorites } from "../src/events/favorite-song.js";

beforeEach(() => {
    // Keep each test independent
    favorites.clear();
});

function createMessage({
    content,
    userId = "user-1",
    authorBot = false,
    fetchedMessage = null,
    hasReference = true
}) {
    const replies = [];

    const message = {
        author: {
            id: userId,
            bot: authorBot
        },
        content,
        reference: hasReference ? { messageId: "reply-1" } : null,
        channel: {
            messages: {
                fetch: async () => fetchedMessage
            }
        },
        client: {
            user: { id: "bot-1" }
        },
        reply: async (response) => {
            replies.push(response);
        }
    };

    return { message, replies };
}

function favoriteEmbed(reply) {
    return reply.embeds[0].toJSON();
}

test("A user can save a song sent by this bot", async () => {
    const botSong = {
        author: { bot: true, id: "bot-1" },
        content: "Perfect by Ed Sheeran"
    };

    const { message, replies } = createMessage({
        content: "/saveFavorite",
        fetchedMessage: botSong
    });

    await event.execute(message);

    assert.deepEqual(
        favorites.get("user-1"),
        ["Perfect by Ed Sheeran"]
    );

    assert.deepEqual(replies, ["Added to your favorites!"]);
});

test("A user can save a song from this bot's embed", async () => {
    const botSong = {
        author: { bot: true, id: "bot-1" },
        content: "",
        embeds: [{ title: "Perfect", description: "by **Ed Sheeran**" }]
    };

    const { message, replies } = createMessage({
        content: "/saveFavorite",
        fetchedMessage: botSong
    });

    await event.execute(message);

    assert.deepEqual(favorites.get("user-1"), ["Perfect by Ed Sheeran"]);
    assert.deepEqual(replies, ["Added to your favorites!"]);
});

test("A user cannot save the same song twice with different formatting", async () => {
    const firstSave = createMessage({
        content: "/saveFavorite",
        fetchedMessage: {
            author: { bot: true, id: "bot-1" },
            content: "Perfect by Ed Sheeran"
        }
    });
    const duplicateSave = createMessage({
        content: "/saveFavorite",
        fetchedMessage: {
            author: { bot: true, id: "bot-1" },
            content: "🎵 Playing **Perfect** by **Ed Sheeran**!"
        }
    });

    await event.execute(firstSave.message);
    await event.execute(duplicateSave.message);

    assert.deepEqual(favorites.get("user-1"), ["Perfect by Ed Sheeran"]);
    assert.deepEqual(duplicateSave.replies, [
        "That song is already in your favorites."
    ]);
});

test("A user can view their saved favorites", async (t) => {
    const tracks = {
        "Perfect Ed Sheeran": {
            trackName: "Perfect",
            artistName: "Ed Sheeran"
        },
        "Hello Adele": {
            trackName: "Hello",
            artistName: "Adele"
        }
    };

    t.mock.method(axios, "get", async (url, options) => {
        const track = tracks[options.params.term];

        return {
            data: {
                results: track ? [track] : []
            }
        };
    });

    favorites.set("user-1", [
        "Perfect by Ed Sheeran",
        "Hello by Adele"
    ]);

    const { message, replies } = createMessage({
        content: "/viewFavorites"
    });

    await event.execute(message);

    const payload = replies[0];
    const firstCard = favoriteEmbed(payload);
    const secondCard = payload.embeds[1].toJSON();

    assert.equal(replies.length, 1);
    assert.equal(payload.embeds.length, 2);

    assert.equal(firstCard.title, "1. Perfect");
    assert.ok(firstCard.description.includes("Artist: Ed Sheeran"));

    assert.equal(secondCard.title, "2. Hello");
    assert.ok(secondCard.description.includes("Artist: Adele"));

    assert.ok(payload.content.includes("Your Personal Soundtrack"));
    assert.ok(payload.content.includes("2 songs saved"));
    assert.ok(payload.content.includes("Page 1 of 1"));
    assert.ok(payload.content.includes("/removefavorite"));
    assert.ok(payload.content.includes("/clearfavorites"));
    assert.ok(payload.content.includes("/saveFavorite"));
});

test("A user with no favorites receives an empty-list message", async () => {
    const { message, replies } = createMessage({
        content: "/viewFavorites"
    });

    await event.execute(message);

    assert.deepEqual(replies, [
        "You have no favorite songs yet!"
    ]);
});

test("Users cannot see another user's favorites", async () => {
    favorites.set("user-1", ["Perfect by Ed Sheeran"]);

    const { message, replies } = createMessage({
        content: "/viewFavorites",
        userId: "user-2"
    });

    await event.execute(message);

    assert.deepEqual(replies, [
        "You have no favorite songs yet!"
    ]);
});

test("A user can remove a favorite by its displayed number", async () => {
    favorites.set("user-1", ["Perfect by Ed Sheeran", "Hello by Adele"]);

    const { message, replies } = createMessage({
        content: "/removeFavorite 1"
    });

    await event.execute(message);

    assert.deepEqual(favorites.get("user-1"), ["Hello by Adele"]);
    assert.deepEqual(replies, [
        "Removed Perfect by Ed Sheeran from your favorites."
    ]);
});

test("Removing an invalid favorite number does not change the list", async () => {
    favorites.set("user-1", ["Perfect by Ed Sheeran"]);

    const { message, replies } = createMessage({
        content: "/removeFavorite 2"
    });

    await event.execute(message);

    assert.deepEqual(favorites.get("user-1"), ["Perfect by Ed Sheeran"]);
    assert.deepEqual(replies, ["That number isn't in your favorites list."]);
});

test("A user can clear only their own favorites", async () => {
    favorites.set("user-1", ["Perfect by Ed Sheeran"]);
    favorites.set("user-2", ["Hello by Adele"]);

    const { message, replies } = createMessage({
        content: "/clearFavorites"
    });

    await event.execute(message);

    assert.equal(favorites.has("user-1"), false);
    assert.deepEqual(favorites.get("user-2"), ["Hello by Adele"]);
    assert.deepEqual(replies, ["Your favorites list has been cleared."]);
});

test("Clearing an empty favorites list gives feedback", async () => {
    const { message, replies } = createMessage({
        content: "/clearFavorites"
    });

    await event.execute(message);

    assert.deepEqual(replies, ["Your favorites list is already empty."]);
});

test("A user cannot save a song sent by another user", async () => {
    const userSong = {
        author: { bot: false, id: "user-1" },
        content: "Hello by Adele"
    };

    const { message, replies } = createMessage({
        content: "/saveFavorite",
        userId: "user-2",
        fetchedMessage: userSong
    });

    await event.execute(message);

    assert.equal(favorites.has("user-2"), false);
    assert.deepEqual(replies, [
        "You can only save a song message sent by this bot."
    ]);
});