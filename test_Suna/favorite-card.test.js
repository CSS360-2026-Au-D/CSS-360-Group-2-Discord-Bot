import { describe, it, expect, beforeEach, vi } from "vitest";
import { buildFavoritePage, showFavoritePages } from "../src/services/favorite-card.js";
import { searchITunes } from "../src/commands/song.js";

vi.mock("../src/commands/song.js", () => ({
    searchITunes: vi.fn()
}));

describe("Favorite song cards", () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("displays song information and album artwork", async () => {
        searchITunes.mockResolvedValue({
            trackName: "Hello",
            artistName: "Adele",
            artworkUrl100: "https://example.com/cover.jpg"
        });

        const result = await buildFavoritePage(["Hello by Adele"]);
        const card = result.embeds[0].toJSON();

        expect(card.title).toBe("1. Hello");
        expect(card.description).toContain("Artist: Adele");
        expect(card.thumbnail.url).toBe("https://example.com/cover.jpg");
        expect(card.description).toContain(
            "https://open.spotify.com/search/Hello%20Adele"
        );
    });

    it("displays only three songs per page", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = [
        "Song A",
        "Song B",
        "Song C",
        "Song D",
        "Song E"
    ];

    const result = await buildFavoritePage(songs, 0);

    expect(result.embeds).toHaveLength(3);
    expect(result.content).toContain("Page 1 of 2");
    expect(result.content).toContain("5 songs saved");

    expect(result.embeds[0].toJSON().title).toBe("1. Song A");
    expect(result.embeds[1].toJSON().title).toBe("2. Song B");
    expect(result.embeds[2].toJSON().title).toBe("3. Song C");
});
it("displays the remaining songs on the second page", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = [
        "Song A",
        "Song B",
        "Song C",
        "Song D",
        "Song E"
    ];

    const result = await buildFavoritePage(songs, 1);

    expect(result.embeds).toHaveLength(2);
    expect(result.content).toContain("Page 2 of 2");
    expect(result.embeds[0].toJSON().title).toBe("4. Song D");
    expect(result.embeds[1].toJSON().title).toBe("5. Song E");
});
it("disables navigation buttons at page boundaries", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = [
        "Song A",
        "Song B",
        "Song C",
        "Song D",
        "Song E"
    ];

    const firstPage = await buildFavoritePage(songs, 0);
    const firstButtons = firstPage.components[0].toJSON().components;

    expect(firstButtons[0].disabled).toBe(true);
    expect(firstButtons[1].disabled).toBe(false);

    const lastPage = await buildFavoritePage(songs, 1);
    const lastButtons = lastPage.components[0].toJSON().components;

    expect(lastButtons[0].disabled).toBe(false);
    expect(lastButtons[1].disabled).toBe(true);
});
it("handles missing song information", async () => {
    searchITunes.mockResolvedValue(undefined);

    const result = await buildFavoritePage(["Song A"]);
    const card = result.embeds[0].toJSON();

    expect(card.title).toBe("1. Song A");
    expect(card.description).toContain("Artist: Unknown");
    expect(card.thumbnail).toBeUndefined();
});

it("rejects unrelated song results", async () => {
    searchITunes.mockResolvedValue({
        trackName: "Different Song",
        artistName: "Different Artist",
        artworkUrl100: "https://example.com/cover.jpg"
    });

    const result = await buildFavoritePage(["Hello by Adele"]);
    const card = result.embeds[0].toJSON();

    expect(card.title).toBe("1. Hello by Adele");
    expect(card.description).toContain("Artist: Unknown");
    expect(card.thumbnail).toBeUndefined();
});
it("handles iTunes API failures without crashing", async () => {
    searchITunes.mockRejectedValue(new Error("Network error"));

    const result = await buildFavoritePage(["Song A"]);
    const card = result.embeds[0].toJSON();

    expect(card.title).toBe("1. Song A");
    expect(card.description).toContain("Artist: Unknown");
    expect(card.thumbnail).toBeUndefined();
    expect(card.description).toContain("Search on Spotify");
});
it("navigates to the next page when Next is clicked", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = [
        "Song A",
        "Song B",
        "Song C",
        "Song D",
        "Song E"
    ];

    const collector = {
        on: vi.fn()
    };

    const reply = {
        createMessageComponentCollector: vi.fn().mockReturnValue(collector),
        edit: vi.fn().mockResolvedValue(undefined)
    };

    const sendReply = vi.fn().mockResolvedValue(reply);

    await showFavoritePages(songs, "user-1", sendReply);

    const collectHandler = collector.on.mock.calls.find(
        call => call[0] === "collect"
    )[1];

    const interaction = {
        user: { id: "user-1" },
        customId: "favorites_next",
        deferUpdate: vi.fn().mockResolvedValue(undefined)
    };

    await collectHandler(interaction);

    const updatedPage = reply.edit.mock.calls[0][0];

    expect(updatedPage.content).toContain("Page 2 of 2");
    expect(updatedPage.embeds).toHaveLength(2);
    expect(updatedPage.embeds[0].toJSON().title).toBe("4. Song D");
});
it("returns to the previous page when Previous is clicked", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = [
        "Song A",
        "Song B",
        "Song C",
        "Song D",
        "Song E"
    ];

    const collector = {
        on: vi.fn()
    };

    const reply = {
        createMessageComponentCollector: vi.fn().mockReturnValue(collector),
        edit: vi.fn().mockResolvedValue(undefined)
    };

    const sendReply = vi.fn().mockResolvedValue(reply);

    await showFavoritePages(songs, "user-1", sendReply);

    const collectHandler = collector.on.mock.calls.find(
        call => call[0] === "collect"
    )[1];

    const interaction = {
        user: { id: "user-1" },
        customId: "favorites_next",
        deferUpdate: vi.fn().mockResolvedValue(undefined)
    };

    await collectHandler(interaction);

    interaction.customId = "favorites_previous";

    await collectHandler(interaction);

    const updatedPage = reply.edit.mock.calls[1][0];

    expect(updatedPage.content).toContain("Page 1 of 2");
    expect(updatedPage.embeds).toHaveLength(3);
    expect(updatedPage.embeds[0].toJSON().title).toBe("1. Song A");
});
it("prevents other users from navigating favorites", async () => {
    searchITunes.mockResolvedValue(undefined);

    const songs = ["Song A", "Song B", "Song C", "Song D"];

    const collector = {
        on: vi.fn()
    };

    const reply = {
        createMessageComponentCollector: vi.fn().mockReturnValue(collector),
        edit: vi.fn().mockResolvedValue(undefined)
    };

    const sendReply = vi.fn().mockResolvedValue(reply);

    await showFavoritePages(songs, "user-1", sendReply);

    const collectHandler = collector.on.mock.calls.find(
        call => call[0] === "collect"
    )[1];

    const interaction = {
        user: { id: "user-2" },
        customId: "favorites_next",
        reply: vi.fn().mockResolvedValue(undefined)
    };

    await collectHandler(interaction);

    expect(interaction.reply).toHaveBeenCalledWith({
        content: "These are not your favorite songs.",
        ephemeral: true
    });

    expect(reply.edit).not.toHaveBeenCalled();
});
});