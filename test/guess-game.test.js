import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

import event, {
  normalizeTitle,
  isCorrectGuess,
  isPlayingGuessGame,
  isSafeUrl,
  download,
  parseGuessCommand,
  collectGuesses,
  scores,
  activeGames,
  lastPlayed,
  isArtistGuess,
  displayTitle,
  yearHint,
  pickLetters,
  letterHint,
  SOLO,
  GROUP,
} from "../src/events/guess-game.js";

beforeEach(() => {
  scores.clear();
  activeGames.clear();
  lastPlayed.clear();
});

// ----- Fake Discord objects -----

// A fake "/guess" (or any) message.
function createMessage(content, { userId = "user-1", channelId = "chan-1" } = {}) {
  const replies = [];
  return {
    replies,
    content,
    author: { id: userId, bot: false },
    channel: { id: channelId, sendTyping: async () => {} },
    reply: async (r) => replies.push(r),
  };
}

// A fake rules message with buttons. `clicks` is the list of button clicks,
// in order, like { userId: "user-1", customId: "guess-mode:solo" }.
// When the list runs out, it acts like time ran out.
function fakePrompt(clicks) {
  const queue = [...clicks];
  const prompt = {
    edits: [], // changes made with prompt.edit (used when the game is cancelled)
    updates: [], // changes made by clicking a button
    deferred: [], // clicks that were quietly ignored
    privateReplies: [], // should stay empty: ignored clicks get no message
    edit: async (m) => prompt.edits.push(m),
    awaitMessageComponent: async ({ filter }) => {
      while (queue.length > 0) {
        const { userId, customId } = queue.shift();
        const interaction = {
          user: { id: userId },
          customId,
          deferUpdate: async () => prompt.deferred.push(userId),
          reply: async (m) => prompt.privateReplies.push(m),
          update: async (m) => prompt.updates.push(m),
        };
        if (await filter(interaction)) return interaction;
      }
      throw new Error("time ran out");
    },
  };
  return prompt;
}

// Starts "/guess" with a fake rules message. Returns what was sent.
async function startGame(content, clicks) {
  const message = createMessage(content);
  const prompt = fakePrompt(clicks);
  message.reply = async (r) => { message.replies.push(r); return prompt; };
  await event.execute(message);
  return { message, prompt };
}

// A fake channel whose message collector works like Discord's:
// it only collects messages that pass the filter, and it ends
// when stop() is called or time runs out. Like the real one, it can still
// deliver a message that arrives just after it stopped.
function fakeChannel() {
  const channel = {
    createMessageCollector({ filter, time }) {
      const collector = new EventEmitter();
      let ended = false;
      const timer = setTimeout(() => collector.stop("time"), time);
      collector.stop = (reason = "user") => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        collector.emit("end", null, reason);
      };
      // Used by the tests to "send" a chat message.
      collector.send = (message) => {
        if (filter(message)) collector.emit("collect", message);
      };
      channel.collector = collector;
      return collector;
    },
  };
  return channel;
}

// A fake chat message (a guess). It remembers the reactions the bot added.
function chat(userId, content, { bot = false } = {}) {
  const message = {
    author: { id: userId, bot },
    content,
    reactions: [],
    react: async (emoji) => message.reactions.push(emoji),
  };
  return message;
}

// Reactions are added in the background, so wait a moment before checking them.
const nextTick = () => new Promise((resolve) => setImmediate(resolve));

// ----- Checking guesses -----

test("normalizeTitle ignores case, punctuation and extras in brackets", () => {
  assert.equal(normalizeTitle("Blinding Lights"), "blinding lights");
  assert.equal(normalizeTitle("Don't Stop Me Now!"), "dont stop me now");
  assert.equal(normalizeTitle("Levitating (feat. DaBaby)"), "levitating");
  assert.equal(normalizeTitle("Here Comes the Sun - Remastered 2019"), "here comes the sun");
  assert.equal(normalizeTitle("Café"), "cafe");
});

test("isCorrectGuess accepts the title written differently", () => {
  assert.equal(isCorrectGuess("blinding lights", "Blinding Lights"), true);
  assert.equal(isCorrectGuess("  LEVITATING ", "Levitating (feat. DaBaby)"), true);
  assert.equal(isCorrectGuess("rock and roll", "Rock & Roll"), true);
});

test("isCorrectGuess rejects wrong or partial answers", () => {
  assert.equal(isCorrectGuess("blinding", "Blinding Lights"), false);
  assert.equal(isCorrectGuess("", "Blinding Lights"), false);
  assert.equal(isCorrectGuess("anything", "(Intro)"), false);
});

test("isCorrectGuess works for titles that are not in English letters", () => {
  assert.equal(isCorrectGuess("다이너마이트", "다이너마이트"), true);
});

// ----- Which messages count as guesses -----

test("solo: only the starter's messages count as guesses", () => {
  activeGames.set("chan-1", { starterId: "user-1", mode: SOLO });
  assert.equal(isPlayingGuessGame(createMessage("x")), true);
  assert.equal(isPlayingGuessGame(createMessage("x", { userId: "user-2" })), false);
  assert.equal(isPlayingGuessGame(createMessage("x", { channelId: "chan-2" })), false);
});

test("with others: anyone's messages in that channel count as guesses", () => {
  activeGames.set("chan-1", { starterId: "user-1", mode: GROUP });
  assert.equal(isPlayingGuessGame(createMessage("x", { userId: "user-2" })), true);
  assert.equal(isPlayingGuessGame(createMessage("x", { userId: "user-2", channelId: "chan-2" })), false);
});

test("while the starter is still picking, only they are treated as playing", () => {
  activeGames.set("chan-1", { starterId: "user-1", mode: null });
  assert.equal(isPlayingGuessGame(createMessage("x")), true);
  assert.equal(isPlayingGuessGame(createMessage("x", { userId: "user-2" })), false);
});

test("commands, empty messages and missing games never count as guesses", () => {
  assert.equal(isPlayingGuessGame(createMessage("x")), false); // no game
  assert.equal(isPlayingGuessGame({ content: "x", author: {}, channel: {} }), false);

  activeGames.set("chan-1", { starterId: "user-1", mode: GROUP });
  assert.equal(isPlayingGuessGame(createMessage("/song hello")), false); // a command
  assert.equal(isPlayingGuessGame(createMessage("   ")), false); // no text
});

// ----- Reading the command -----

test("parseGuessCommand reads the mode and genre", () => {
  assert.deepEqual(parseGuessCommand(""), { mode: null, genre: null });
  assert.deepEqual(parseGuessCommand(" rock "), { mode: null, genre: "rock" });
  assert.deepEqual(parseGuessCommand("solo"), { mode: SOLO, genre: null });
  assert.deepEqual(parseGuessCommand("group hip hop"), { mode: GROUP, genre: "hip hop" });
  assert.deepEqual(parseGuessCommand("SOLO Rock"), { mode: SOLO, genre: "rock" });
});

// ----- Setting up a game -----

test("/guess refuses to start a second game in the same channel", async () => {
  activeGames.set("chan-1", { starterId: "user-2", mode: GROUP });
  const message = createMessage("/guess");
  await event.execute(message);
  assert.match(message.replies[0], /already running/);
});

test("/guess shows the rules and mode buttons, and cancels if nobody picks", async () => {
  const { message, prompt } = await startGame("/guess", []);

  const first = message.replies[0];
  assert.match(first.embeds[0].data.title, /How to play/);
  assert.match(first.embeds[0].data.description, /2 guesses per round/);
  assert.match(first.embeds[0].data.description, /6 \/ 4 \/ 2/); // title points per round
  assert.match(first.embeds[0].data.description, /artist in round 1 or 2 for bonus points \(3 \/ 2\)/);
  assert.match(first.content, /How do you want to play/);
  assert.equal(first.components[0].components.length, 2); // Solo + With others

  assert.match(prompt.edits[0].content, /cancelled/);
  assert.deepEqual(prompt.edits[0].components, []); // buttons removed
  assert.equal(activeGames.has("chan-1"), false); // channel is free again
});

test("other people's clicks are quietly ignored, with no message", async () => {
  const { prompt } = await startGame("/guess", [
    { userId: "someone-else", customId: "guess-mode:group" },
  ]);

  assert.deepEqual(prompt.deferred, ["someone-else"]); // acknowledged silently
  assert.equal(prompt.privateReplies.length, 0); // no "this isn't your game" message
  assert.equal(prompt.updates.length, 0); // nothing changed
  assert.match(prompt.edits[0].content, /cancelled/); // the starter never picked
});

test("picking a mode moves the same message on to the genre buttons", async () => {
  const { prompt } = await startGame("/guess", [
    { userId: "user-1", customId: "guess-mode:group" },
  ]);

  const genreStep = prompt.updates[0];
  assert.match(genreStep.content, /Pick a genre/);
  assert.equal(genreStep.components.length, 2); // 9 genre buttons -> 2 rows
  assert.match(genreStep.embeds[0].data.fields[0].value, /anyone in this channel/);
  assert.match(prompt.edits[0].content, /cancelled/); // then no genre was picked
});

test("/guess rock only asks for the mode", async () => {
  const { message } = await startGame("/guess rock", []);
  const first = message.replies[0];
  assert.match(first.content, /How do you want to play/);
  assert.equal(first.embeds[0].data.fields[0].value, "Rock"); // genre already shown
});

test("/guess solo only asks for the genre", async () => {
  const { message } = await startGame("/guess solo", []);
  const first = message.replies[0];
  assert.match(first.content, /Pick a genre/);
  assert.match(first.embeds[0].data.fields[0].value, /Solo/);
});

// ----- Safety limits (from the threat model) -----

test("a player can't run two games at once in different channels", async () => {
  activeGames.set("other-channel", { starterId: "user-1", mode: SOLO });
  const message = createMessage("/guess");
  await event.execute(message);
  assert.match(message.replies[0], /already playing/);
});

test("no new games start when the bot is at its limit", async () => {
  for (let i = 0; i < 5; i++) {
    activeGames.set(`chan-${i + 10}`, { starterId: `player-${i}`, mode: SOLO });
  }
  const message = createMessage("/guess");
  await event.execute(message);
  assert.match(message.replies[0], /Too many games/);
});

test("a player has to wait a few seconds between games", async () => {
  lastPlayed.set("user-1", Date.now()); // their last game just ended
  const message = createMessage("/guess");
  await event.execute(message);
  assert.match(message.replies[0], /play again in \d+ seconds/);
});

test("the cooldown starts when a game ends", async () => {
  await startGame("/guess", []); // nobody picks, so the game ends
  assert.ok(lastPlayed.has("user-1"));
});

test("isSafeUrl only allows https links", () => {
  assert.equal(isSafeUrl("https://audio-ssl.itunes.apple.com/song.m4a"), true);
  assert.equal(isSafeUrl("http://example.com/song.m4a"), false);
  assert.equal(isSafeUrl("file:///etc/passwd"), false);
  assert.equal(isSafeUrl("not a link"), false);
  assert.equal(isSafeUrl(undefined), false);
});

test("download refuses anything that isn't an https link", async () => {
  await assert.rejects(download("http://example.com/song.m4a"), /https/);
  await assert.rejects(download("file:///etc/passwd"), /https/);
});

// ----- Collecting guesses during a round -----

const TRACK = { trackName: "Blinding Lights", artistName: "The Weeknd" };
const NO_BONUS = { artistPoints: 0 }; // a round without an artist bonus (like round 3)
const BONUS = { artistPoints: 3 }; // a round with an artist bonus (like round 1)

test("the first correct guess wins, and later guesses are ignored", async () => {
  const channel = fakeChannel();
  const round = collectGuesses(channel, { starterId: "a", mode: GROUP }, TRACK, NO_BONUS, 1000);

  const wrong = chat("b", "levitating");
  const first = chat("a", "blinding lights");
  const second = chat("b", "Blinding Lights");
  channel.collector.send(wrong);
  channel.collector.send(first);
  channel.collector.send(second); // arrives just after the round ended

  const { winner, reason } = await round;
  await nextTick();
  assert.equal(winner, first);
  assert.equal(reason, "correct");
  assert.deepEqual(wrong.reactions, ["❌"]);
  assert.deepEqual(first.reactions, ["✅"]);
  assert.deepEqual(second.reactions, []);
});

test("a third guess gets 🚫 and doesn't count, even if it's right", async () => {
  const channel = fakeChannel();
  const round = collectGuesses(channel, { starterId: "a", mode: GROUP }, TRACK, NO_BONUS, 50);

  const guesses = [chat("b", "one"), chat("b", "two"), chat("b", "blinding lights")];
  guesses.forEach((g) => channel.collector.send(g));

  const { winner, reason } = await round;
  await nextTick();
  assert.equal(winner, null);
  assert.equal(reason, "time");
  assert.deepEqual(guesses.map((g) => g.reactions[0]), ["❌", "❌", "🚫"]);
});

test("with others: one player running out doesn't end the round for everyone", async () => {
  const channel = fakeChannel();
  const round = collectGuesses(channel, { starterId: "a", mode: GROUP }, TRACK, NO_BONUS, 1000);

  channel.collector.send(chat("a", "wrong one"));
  channel.collector.send(chat("a", "wrong two")); // "a" is out of guesses
  const late = chat("b", "blinding lights"); // but "b" can still win
  channel.collector.send(late);

  const { winner } = await round;
  assert.equal(winner, late);
});

test("solo: other people are ignored, and 2 wrong guesses end the round", async () => {
  const channel = fakeChannel();
  const round = collectGuesses(channel, { starterId: "a", mode: SOLO }, TRACK, NO_BONUS, 1000);

  const stranger = chat("b", "blinding lights");
  channel.collector.send(stranger); // not their game
  channel.collector.send(chat("a", "wrong one"));
  channel.collector.send(chat("a", "wrong two"));

  const { winner, reason } = await round;
  await nextTick();
  assert.equal(winner, null);
  assert.equal(reason, "out-of-guesses");
  assert.deepEqual(stranger.reactions, []); // ignored completely
});

test("commands and bot messages don't use up guesses", async () => {
  const channel = fakeChannel();
  const round = collectGuesses(channel, { starterId: "a", mode: GROUP }, TRACK, NO_BONUS, 1000);

  channel.collector.send(chat("a", "/song hello"));
  channel.collector.send(chat("bot", "blinding lights", { bot: true }));
  channel.collector.send(chat("a", "wrong one"));
  const win = chat("a", "blinding lights"); // still their 2nd guess, so it counts
  channel.collector.send(win);

  const { winner } = await round;
  assert.equal(winner, win);
});

test("the round ends when time runs out, and late guesses are ignored", async () => {
  const channel = fakeChannel();
  const { winner, reason } = await collectGuesses(
    channel, { starterId: "a", mode: GROUP }, TRACK, NO_BONUS, 20
  );
  assert.equal(winner, null);
  assert.equal(reason, "time");

  const late = chat("a", "blinding lights"); // arrives just after time ran out
  channel.collector.send(late);
  await nextTick();
  assert.deepEqual(late.reactions, []); // no misleading ✅
});

test("naming the artist gives bonus points and 🎤, and the round keeps going", async () => {
  const channel = fakeChannel();
  const game = { starterId: "a", mode: GROUP, artistWinner: null };
  const round = collectGuesses(channel, game, TRACK, BONUS, 1000);

  const artist = chat("b", "the weeknd");
  const title = chat("a", "blinding lights");
  channel.collector.send(artist);
  channel.collector.send(title); // the title can still be won after the artist

  const { winner } = await round;
  await nextTick();
  assert.deepEqual(artist.reactions, ["🎤"]);
  assert.deepEqual(game.artistWinner, { userId: "b", points: 3 });
  assert.equal(scores.get("b"), 3);
  assert.equal(winner, title);
});

test("only the first person to name the artist gets the bonus", async () => {
  const channel = fakeChannel();
  const game = { starterId: "a", mode: GROUP, artistWinner: null };
  const round = collectGuesses(channel, game, TRACK, BONUS, 50);

  const first = chat("a", "The Weeknd");
  const copycat = chat("b", "the weeknd");
  channel.collector.send(first);
  channel.collector.send(copycat);

  await round;
  await nextTick();
  assert.deepEqual(copycat.reactions, ["❌"]);
  assert.equal(scores.get("a"), 3);
  assert.equal(scores.has("b"), false);
});

test("naming the artist in round 3 earns nothing", async () => {
  const channel = fakeChannel();
  const game = { starterId: "a", mode: GROUP, artistWinner: null };
  const round = collectGuesses(channel, game, TRACK, NO_BONUS, 50);

  const artist = chat("a", "the weeknd");
  channel.collector.send(artist);

  await round;
  await nextTick();
  assert.deepEqual(artist.reactions, ["❌"]);
  assert.equal(game.artistWinner, null);
  assert.equal(scores.size, 0);
});

test("an artist guess uses up one of your 2 guesses", async () => {
  const channel = fakeChannel();
  const game = { starterId: "a", mode: GROUP, artistWinner: null };
  const round = collectGuesses(channel, game, TRACK, BONUS, 50);

  const guesses = [chat("a", "the weeknd"), chat("a", "wrong"), chat("a", "blinding lights")];
  guesses.forEach((g) => channel.collector.send(g));

  const { winner } = await round;
  await nextTick();
  assert.equal(winner, null); // the 3rd guess didn't count
  assert.deepEqual(guesses.map((g) => g.reactions[0]), ["🎤", "❌", "🚫"]);
});

test("isArtistGuess accepts the artist, or any one of several", () => {
  assert.equal(isArtistGuess("the weeknd", "The Weeknd"), true);
  assert.equal(isArtistGuess("Dua Lipa", "Calvin Harris & Dua Lipa"), true);
  assert.equal(isArtistGuess("calvin harris & dua lipa", "Calvin Harris & Dua Lipa"), true);
  assert.equal(isArtistGuess("Bruno Mars", "Lady Gaga, Bruno Mars"), true);
  assert.equal(isArtistGuess("calvin", "Calvin Harris"), false); // part of a name doesn't count
  assert.equal(isArtistGuess("anything", undefined), false);
});

// ----- Hints -----

// Fake "random" numbers that are the same on every test run.
function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

test("displayTitle drops the extras players don't need to type", () => {
  assert.equal(displayTitle("Levitating (feat. DaBaby)"), "Levitating");
  assert.equal(displayTitle("Here Comes the Sun - Remastered 2019"), "Here Comes the Sun");
  assert.equal(displayTitle("Don't Stop Me Now"), "Don't Stop Me Now");
});

test("yearHint shows the year and the word count", () => {
  assert.equal(yearHint({ trackName: "Blinding Lights", releaseDate: "2019-11-29T08:00:00Z" }), "📅 2019 · 2 words");
  assert.equal(yearHint({ trackName: "Hello (Live)", releaseDate: "2015-10-23T07:00:00Z" }), "📅 2015 · 1 word");
  assert.equal(yearHint({ trackName: "Hello" }), "1 word"); // no year from iTunes
});

test("letterHint hides letters but shows spaces, numbers and punctuation", () => {
  assert.equal(letterHint("Hey Jude", new Set()), "_ _ _   _ _ _ _");
  assert.equal(letterHint("Hey Jude", new Set([0, 4])), "H _ _   J _ _ _");
  assert.match(letterHint("Don't Stop", new Set()), /^_ _ _ ' _ /);
  assert.equal(letterHint("22", new Set()), "2 2");
  assert.equal(letterHint("Rock `n", new Set()), "_ _ _ _   ' _"); // a backtick would break the code block
});

test("pickLetters never shows more than a third of any word", () => {
  const titles = ["Blinding Lights", "Don't Stop Me Now", "Bohemian Rhapsody", "Hey Jude", "다이너마이트"];
  for (const title of titles) {
    for (let seed = 1; seed <= 50; seed++) {
      const shown = pickLetters(title, 0.9, new Set(), seededRandom(seed)); // ask for way too many
      for (const word of letterHint(title, shown).split("   ")) {
        const letters = word.split(" ").filter((c) => c === "_" || /\p{L}/u.test(c));
        const visible = letters.filter((c) => c !== "_").length;
        assert.ok(visible <= Math.floor(letters.length / 3), `${title}: "${word}" shows too much`);
      }
    }
  }
});

test("round 3 keeps round 2's letters and adds more", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const random = seededRandom(seed);
    const round2 = pickLetters("Blinding Lights", 0.15, new Set(), random);
    const round3 = pickLetters("Blinding Lights", 0.3, round2, random);
    assert.equal(round2.size, 2); // 15% of 14 letters
    assert.equal(round3.size, 4); // 30% of 14 letters
    for (const position of round2) assert.ok(round3.has(position));
  }
});

test("pickLetters shows at least 1 letter, but never gives away short words", () => {
  assert.equal(pickLetters("Hey", 0.15).size, 1); // 15% of 3 letters rounds down to 0, so 1
  assert.equal(pickLetters("Up", 0.3).size, 0); // a third of 2 letters is 0
});

// ----- Leaderboard -----

test("/leaderboard says when there are no scores", async () => {
  const message = createMessage("/leaderboard");
  await event.execute(message);
  assert.match(message.replies[0], /No scores yet/);
});

test("/leaderboard lists players from highest to lowest", async () => {
  scores.set("low", 1);
  scores.set("high", 6);
  const message = createMessage("/leaderboard");
  await event.execute(message);
  const text = message.replies[0].content;
  assert.ok(text.indexOf("<@high>") < text.indexOf("<@low>"));
  assert.deepEqual(message.replies[0].allowedMentions, { parse: [] });
});

test("other messages are ignored", async () => {
  const message = createMessage("hello");
  await event.execute(message);
  assert.equal(message.replies.length, 0);
});