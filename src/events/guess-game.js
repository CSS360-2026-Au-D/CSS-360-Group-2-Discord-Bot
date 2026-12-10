// ==================================================
// Guess the Song (/guess) and scores (/leaderboard)
//
// HOW THE GAME WORKS
// 1. The bot shows the rules, then the player who typed /guess picks:
//    - how to play:  🎧 Solo (only they can guess) or 👥 With others (anyone in the channel)
//    - a genre:      Pop, Rock, ... or "Surprise me"
//    (They can skip the buttons by typing it: "/guess solo rock".)
// 2. There are 3 rounds. Each round gives a bigger hint:
//      Round 1: 10 seconds (from a random spot) + release year + word count   -> 6 points
//      Round 2: 20 seconds + blurred cover + a few letters of the title       -> 4 points
//      Round 3: 30 seconds + blurred cover + more letters + the artist's name -> 2 points
// 3. Each player gets 2 guesses per round. The FIRST correct title wins the points.
//    Naming the artist in rounds 1-2 earns bonus points (first person only),
//    and the game keeps going for the title.
//    The bot reacts to every guess: ✅ title, 🎤 artist, ❌ wrong, 🚫 out of guesses.
// 4. If nobody gets it after round 3, the bot reveals the answer.
//
// WHAT IT USES
// - iTunes Search API to find a random song (same API as /song)
// - ffmpeg to cut the audio and blur the cover (same tool as /play)
// No new packages are needed.
//
// HOW THE CODE IS ORGANIZED (top to bottom)
// 1. Settings           - rounds, timers, genres, modes, and spam limits
// 2. Game memory        - which games are running, and everyone's scores
// 3. Checking guesses   - deciding if a guess matches the title or artist
// 4. Setting up a game  - the rules card, and the mode and genre buttons
// 5. Making the hints   - picking a song, cutting audio, blurring the cover, letter hints
// 6. Collecting guesses - listening to the chat during one round
// 7. The game itself    - playing the 3 rounds
// 8. The leaderboard    - showing the top scores
// 9. The event          - what messageCreate.js calls for every message
// ==================================================

import axios from "axios"; // makes web requests (to iTunes)
import { spawn } from "child_process"; // runs another program (ffmpeg)
import ffmpegPath from "ffmpeg-static"; // where the ffmpeg program is installed
import {
  ActionRowBuilder, // a row of buttons
  AttachmentBuilder, // a file to send (the clip or the cover)
  ButtonBuilder, // one button
  ButtonStyle, // button colors
  EmbedBuilder, // the cards the bot sends
} from "discord.js";

// ==================================================
// 1. Settings
// ==================================================

// One entry per round. To change the game (more rounds, longer clips,
// different points, more letters), you only need to edit this list.
// The rules card is built from these numbers, so it updates by itself.
//   seconds        - how long the clip is
//   points         - points for the title
//   artistPoints   - bonus for naming the artist (0 = no bonus this round)
//   randomStart    - start the clip at a random spot instead of the beginning
//   showYear       - show the release year and how many words the title has
//   lettersShown   - share of the title's letters to show (0.15 = about 15%)
//   showCover      - show the blurred album cover
//   showArtist     - show the artist's name
const ROUNDS = [
  { seconds: 10, points: 6, artistPoints: 3, randomStart: true, showYear: true, lettersShown: 0, showCover: false, showArtist: false },
  { seconds: 20, points: 4, artistPoints: 2, randomStart: false, showYear: false, lettersShown: 0.15, showCover: true, showArtist: false },
  { seconds: 30, points: 2, artistPoints: 0, randomStart: false, showYear: false, lettersShown: 0.3, showCover: true, showArtist: true },
];

// iTunes previews are 30 seconds long. Used to pick a random start
// that still leaves room for the whole clip.
const PREVIEW_SECONDS = 30;

// How many guesses each player gets in each round.
const GUESSES_PER_ROUND = 2;

// How long each round lasts (30,000 ms = 30 seconds).
const GUESS_TIME_MS = 30_000;

// How long the player has to click a button (30 seconds).
const PICK_TIME_MS = 30_000;

// The two ways to play.
const SOLO = "solo"; // only the person who typed /guess can guess
const GROUP = "group"; // anyone in the channel can guess

// The genre buttons. "value" is what we search iTunes for.
// To add a genre, just add a line here. (The slash command uses this list too.)
const GENRES = [
  { label: "Pop", value: "pop", emoji: "🎤" },
  { label: "Rock", value: "rock", emoji: "🎸" },
  { label: "Hip Hop", value: "hip hop", emoji: "🎧" },
  { label: "R&B", value: "r&b", emoji: "💜" },
  { label: "Country", value: "country", emoji: "🤠" },
  { label: "Dance", value: "dance", emoji: "💃" },
  { label: "Indie", value: "indie", emoji: "🌿" },
  { label: "K-Pop", value: "k-pop", emoji: "✨" },
];

// The extra "Surprise me" button picks one of the genres above at random.
const RANDOM = "random";

// Limits that stop people from spamming /guess and slowing down the bot.
// (Each game runs ffmpeg several times, which uses a lot of computer power.)
const MAX_GAMES_AT_ONCE = 5; // across the whole bot
const COOLDOWN_MS = 5_000; // a player must wait 5 seconds between games

// ==================================================
// 2. Game memory
// These are kept in memory, so they reset when the bot restarts
// (the same way favorite songs work right now).
// ==================================================

// The games that are running, one per channel.
// Example: Map { "channel-123" => { starterId: "user-456", mode: "group", ... } }
// "mode" is null until the starter picks Solo or With others.
// "artistWinner" is who named the artist (null until someone does).
// "lettersShown" is which letters of the title the hints have shown so far.
const activeGames = new Map();

// Each player's total points.
// Example: Map { "user-456" => 7 }
const scores = new Map();

// When each player's last game ended (used for the cooldown).
// Example: Map { "user-456" => 1732400000000 }  (a time in milliseconds)
const lastPlayed = new Map();

// ==================================================
// 3. Checking guesses
// ==================================================

// Cleans up a song title so small differences don't matter.
// Example: "Levitating (feat. DaBaby)" and "LEVITATING!" both become "levitating".
export function normalizeTitle(text) {
  return text
    .toLowerCase() // "Hello" -> "hello"
    .normalize("NFD") // split letters from their accents
    .replace(/[\u0300-\u036f]/g, "") // then drop the accents: "café" -> "cafe"
    .replace(/\(.*?\)|\[.*?\]/g, "") // remove anything in brackets: "(feat. X)", "[Live]"
    .replace(/\s-\s.*$/, "") // remove endings like " - Remastered 2011"
    .replace(/&/g, "and") // "Rock & Roll" -> "rock and roll"
    .replace(/[^\p{L}\p{N}\s]/gu, "") // remove punctuation, but keep letters from any language
    .replace(/\s+/g, " ") // turn double spaces into single spaces
    .trim(); // remove spaces at the start and end
}

// Returns true if the guess matches the song title (after cleaning both).
export function isCorrectGuess(guess, title) {
  const answer = normalizeTitle(title);

  // If the title is empty after cleaning (e.g. the whole title was "(Intro)"),
  // nothing should count as correct.
  if (!answer) return false;

  return normalizeTitle(guess) === answer;
}

// Returns true if the guess names the artist. For songs with several artists
// ("Calvin Harris & Dua Lipa"), naming any one of them counts.
export function isArtistGuess(guess, artistName) {
  if (!artistName) return false;

  // The full name, plus each name split on ",", "&", "feat." and "ft."
  const names = [artistName, ...artistName.split(/,|&|\bfeat\.?|\bft\.?/i)];
  const cleanGuess = normalizeTitle(guess);

  return names.some((name) => {
    const cleanName = normalizeTitle(name);
    return cleanName !== "" && cleanName === cleanGuess;
  });
}

// Returns true if this message counts as a guess in the game running
// in its channel. Used in two places:
// - messageCreate.js, so a guess like "ping" or "help" is NOT also run as a command
// - collectGuesses below, to decide which chat messages are guesses
export function isGuessMessage(message, game) {
  if (!game) return false; // no game running here
  if (message.author?.bot) return false; // bots never guess

  const text = (message.content || "").trim();
  if (!text) return false; // a picture or sticker with no text isn't a guess
  if (text.startsWith("/")) return false; // commands like "/song" still work during a game

  // With others: anyone's message is a guess.
  // Solo (or while the starter is still picking): only the starter's messages are.
  if (game.mode === GROUP) return true;
  return message.author?.id === game.starterId;
}

// The version messageCreate.js uses: looks up the game in this message's channel.
export function isPlayingGuessGame(message) {
  return isGuessMessage(message, activeGames.get(message.channel?.id));
}

// Discord rejects embeds with very long text (titles max 256 characters),
// so this cuts long names and adds "…" at the end.
function shorten(text, max) {
  if (!text) return "Unknown";
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

// Returns true only for normal "https://" web links.
// ffmpeg can also open files on the bot's computer, so we never hand it
// anything else, even though the links come from iTunes.
export function isSafeUrl(url) {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false; // not a valid link at all
  }
}

// ==================================================
// 4. Setting up a game
// ==================================================

// Reads what the player typed after "/guess".
//   "/guess"            -> { mode: null, genre: null }   (ask for both)
//   "/guess rock"       -> { mode: null, genre: "rock" } (ask for the mode)
//   "/guess solo rock"  -> { mode: "solo", genre: "rock" } (ask nothing)
export function parseGuessCommand(text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);

  // If the first word is "solo" or "group", that's the mode.
  let mode = null;
  if (words[0] === SOLO || words[0] === GROUP) {
    mode = words.shift(); // take it off the front of the list
  }

  // Whatever is left is the genre (it can be more than one word, like "hip hop").
  const genre = words.join(" ") || null;
  return { mode, genre };
}

// The rules card shown at the start of every game.
// It's built from the settings, so it's always correct.
function rulesCard(game, genre) {
  const points = ROUNDS.map((round) => round.points).join(" / ");

  // The rounds with an artist bonus, e.g. "1 or 2" and "3 / 2".
  const bonusRounds = ROUNDS.filter((round) => round.artistPoints > 0);
  const bonusRoundNumbers = bonusRounds.map((round) => ROUNDS.indexOf(round) + 1).join(" or ");
  const bonusPoints = bonusRounds.map((round) => round.artistPoints).join(" / ");

  const card = new EmbedBuilder()
    .setColor(0x5865f2) // Discord blue
    .setTitle("🎵 Guess the Song: How to play")
    .setDescription(
      [
        "• Listen to the clip and type the song title in chat",
        `• ${ROUNDS.length} rounds, and each one gives a bigger hint`,
        `• ${GUESSES_PER_ROUND} guesses per round. Faster = more points (${points})`,
        bonusRounds.length > 0
          ? `• Name the artist in round ${bonusRoundNumbers} for bonus points (${bonusPoints}). First person only!`
          : null,
        "• Reactions: ✅ title · 🎤 artist · ❌ wrong · 🚫 out of guesses",
      ]
        .filter(Boolean) // drop the artist line if no round has a bonus
        .join("\n")
    );

  // Once a choice is made, show it on the card.
  if (game.mode === SOLO) {
    card.addFields({ name: "Mode", value: `🎧 Solo: only <@${game.starterId}> can guess` });
  } else if (game.mode === GROUP) {
    card.addFields({ name: "Mode", value: "👥 With others: anyone in this channel can guess!" });
  }
  if (genre) {
    const label = genre === RANDOM ? "Surprise me 🎲" : genreLabel(genre);
    card.addFields({ name: "Genre", value: shorten(label, 100) });
  }
  return card;
}

// "hip hop" -> "Hip Hop". A genre someone typed that isn't a button stays as typed.
function genreLabel(genre) {
  return GENRES.find((g) => g.value === genre)?.label || genre;
}

// Discord allows at most 5 buttons per row, so this splits buttons into rows of 5.
function toRows(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 5) {
    rows.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
  }
  return rows;
}

// The "Solo" and "With others" buttons.
function modeButtons() {
  return toRows([
    new ButtonBuilder()
      .setCustomId(`guess-mode:${SOLO}`)
      .setLabel("Play solo")
      .setEmoji("🎧")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`guess-mode:${GROUP}`)
      .setLabel("Play with others")
      .setEmoji("👥")
      .setStyle(ButtonStyle.Primary),
  ]);
}

// The genre buttons, plus "Surprise me".
function genreButtons() {
  const choices = [...GENRES, { label: "Surprise me", value: RANDOM, emoji: "🎲" }];

  return toRows(
    choices.map((choice) =>
      new ButtonBuilder()
        .setCustomId(`guess-genre:${choice.value}`) // tells us which button was clicked
        .setLabel(choice.label)
        .setEmoji(choice.emoji)
        .setStyle(choice.value === RANDOM ? ButtonStyle.Primary : ButtonStyle.Secondary)
    )
  );
}

// Waits for the starter to click one of the buttons whose ID starts with `prefix`.
// Returns the click, or null if nobody clicked in time.
async function waitForClick(prompt, starterId, prefix) {
  try {
    return await prompt.awaitMessageComponent({
      filter: async (interaction) => {
        if (interaction.user.id === starterId && interaction.customId.startsWith(prefix)) {
          return true; // the starter clicked the right kind of button
        }
        // Someone else clicked. Quietly acknowledge it so Discord doesn't show
        // "This interaction failed", but don't change anything.
        await interaction.deferUpdate().catch(() => {});
        return false;
      },
      time: PICK_TIME_MS,
    });
  } catch {
    return null; // awaitMessageComponent throws an error when time runs out
  }
}

// Shows the rules card and asks for whatever the player didn't type
// (the mode, the genre, or both). Every step edits the SAME message,
// so the chat doesn't fill up.
// Returns the genre, or null if the game was cancelled.
// (The mode is saved straight onto `game`.)
async function setUpGame(message, game, typed) {
  let genre = typed.genre;
  let mode = typed.mode;

  // What the message should show right now, based on what's still missing.
  const screen = () => {
    if (!mode) return { content: "How do you want to play?", components: modeButtons() };
    if (!genre) return { content: "Pick a genre:", components: genreButtons() };
    return { content: "Starting the game... 🎶", components: [] };
  };
  const show = () => ({ embeds: [rulesCard({ ...game, mode }, genre)], ...screen() });

  // Send the rules card (with buttons if something is missing).
  const prompt = await message.reply(show());

  // Ask for the mode, if they didn't type one.
  if (!mode) {
    const click = await waitForClick(prompt, game.starterId, "guess-mode:");
    if (!click) return cancel(prompt);
    mode = click.customId.slice("guess-mode:".length); // "guess-mode:solo" -> "solo"
    await click.update(show()); // move on to the next step in the same message
  }

  // Ask for the genre, if they didn't type one.
  if (!genre) {
    const click = await waitForClick(prompt, game.starterId, "guess-genre:");
    if (!click) return cancel(prompt);
    genre = click.customId.slice("guess-genre:".length); // "guess-genre:rock" -> "rock"
    await click.update(show());
  }

  game.mode = mode; // from now on, guesses are counted using this mode
  return genre;
}

// Ends the setup when nobody clicked in time. Returns null so
// setUpGame can write "return cancel(prompt)".
async function cancel(prompt) {
  await prompt
    .edit({ content: "⏰ Nothing was picked, so the game was cancelled.", embeds: [], components: [] })
    .catch(() => {});
  return null;
}

// ==================================================
// 5. Making the hints
// ==================================================

// Searches iTunes and returns one random song (or null if none were found).
async function pickRandomTrack(genre) {
  // Use the genre the player chose, or pick a random one for "Surprise me".
  const term =
    genre === RANDOM
      ? GENRES[Math.floor(Math.random() * GENRES.length)].value
      : genre;

  const response = await axios.get("https://itunes.apple.com/search", {
    params: {
      term: term.slice(0, 100), // keep the search short, in case someone types an essay
      entity: "song",
      limit: 50, // get 50 songs so we have plenty to pick from
      explicit: "No", // no explicit songs (this is a class server)
    },
    timeout: 10_000, // give up after 10 seconds if iTunes doesn't answer
  });

  // Some songs are missing a preview or a cover. We can't use those,
  // so keep only the songs that have everything the game needs.
  const playable = (response.data.results || []).filter(
    (track) =>
      isSafeUrl(track.previewUrl) && // audio to play, as a safe https link
      isSafeUrl(track.artworkUrl100) && // a cover to blur, as a safe https link
      track.trackExplicitness !== "explicit" && // double-check: no explicit songs
      track.trackName && // a title
      normalizeTitle(track.trackName) && // a title that isn't empty after cleaning
      !normalizeTitle(track.trackName).includes(normalizeTitle(term)) // not a song called "Rock" when the genre is rock
  );

  if (playable.length === 0) return null;

  // Pick one at random.
  return playable[Math.floor(Math.random() * playable.length)];
}

// Downloads a file (the song preview or the album cover) and returns its bytes.
// We download with Node and hand the bytes to ffmpeg, instead of letting
// ffmpeg download them itself: the ffmpeg we install can't look up web
// addresses inside the dev container. (playlist-player.js does the same.)
export async function download(url) {
  if (!isSafeUrl(url)) throw new Error("Only https links can be downloaded");

  const response = await axios.get(url, {
    responseType: "arraybuffer", // raw bytes, not text
    timeout: 10_000, // give up after 10 seconds
    maxContentLength: 5 * 1024 * 1024, // previews are about 1 MB, so refuse anything over 5 MB
  });
  return Buffer.from(response.data);
}

// Runs ffmpeg on `input` (the bytes of a file) and gives back its output
// (the cut audio or the blurred image) as a Buffer.
// Both makeClip and makeBlurredCover use this.
function runFfmpeg(input, args) {
  return new Promise((resolve, reject) => {
    // "-loglevel error"            keeps ffmpeg quiet unless something goes wrong.
    // "-protocol_whitelist pipe"   ffmpeg can't open any links or files, only what we hand it.
    // "-i pipe:0"                  read the input from us...
    // "pipe:1"                     ...and hand the result back to us instead of saving a file.
    const ffmpeg = spawn(ffmpegPath, [
      "-loglevel", "error",
      "-protocol_whitelist", "pipe",
      "-i", "pipe:0",
      ...args,
      "pipe:1",
    ]);

    const chunks = []; // ffmpeg sends its output in small pieces, so we collect them
    const errors = []; // and its error messages, so a failure says what went wrong

    // Safety net: if ffmpeg hangs, stop it after 20 seconds.
    const timer = setTimeout(() => ffmpeg.kill(), 20_000);

    ffmpeg.stdout.on("data", (chunk) => chunks.push(chunk));
    ffmpeg.stderr.on("data", (chunk) => errors.push(chunk));

    // ffmpeg can stop reading early (it only needs the first few seconds),
    // which is normal, so ignore errors from feeding it the input.
    ffmpeg.stdin.on("error", () => {});

    // ffmpeg could not start at all.
    ffmpeg.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    // ffmpeg finished. Code 0 means success.
    ffmpeg.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && chunks.length > 0) {
        resolve(Buffer.concat(chunks)); // join the pieces into one file
      } else {
        const details = Buffer.concat(errors).toString().trim().slice(0, 300);
        reject(new Error(`ffmpeg stopped with code ${code}: ${details}`));
      }
    });

    // Hand ffmpeg the file.
    ffmpeg.stdin.end(input);
  });
}

// Returns `seconds` of the song preview as an mp3, starting at `startAt` seconds.
// (mp3 is used because Discord can play it right in the chat.)
export function makeClip(audio, seconds, startAt = 0) {
  return runFfmpeg(audio, [
    "-ss", String(startAt), // skip to this point
    "-t", String(seconds), // only keep this many seconds
    "-vn", // ignore any video/artwork inside the audio file
    "-map_metadata", "-1", // remove hidden file info, which could reveal the song title
    "-f", "mp3", // output format: mp3
    "-b:a", "128k", // audio quality
  ]);
}

// Returns the album cover, blurred so it's a hint and not the answer, as a png.
export function makeBlurredCover(image) {
  return runFfmpeg(image, [
    "-vf", "scale=300:300,boxblur=12:2", // resize, then blur (bigger numbers = blurrier)
    "-frames:v", "1", // it's one picture, not a video
    "-f", "image2pipe", // output a single image...
    "-c:v", "png", // ...as a png
  ]);
}

// The title the way the hints show it: without "(feat. X)", "[Live]"
// or " - Remastered", which players don't need to type.
export function displayTitle(title) {
  return title
    .replace(/\(.*?\)|\[.*?\]/g, "") // remove anything in brackets
    .replace(/\s-\s.*$/, "") // remove endings like " - Remastered 2011"
    .replace(/\s+/g, " ") // turn double spaces into single spaces
    .trim();
}

// True for a letter in any language ("a", "é", "다"). Numbers and punctuation are not letters.
function isLetter(char) {
  return /\p{L}/u.test(char);
}

// "📅 2019 · 2 words" (the year is left out if iTunes doesn't have one).
export function yearHint(track) {
  const words = displayTitle(track.trackName).split(" ").length;
  const wordText = `${words} word${words === 1 ? "" : "s"}`;
  const year = (track.releaseDate || "").slice(0, 4); // "2019-11-29T08:00:00Z" -> "2019"
  return /^\d{4}$/.test(year) ? `📅 ${year} · ${wordText}` : wordText;
}

// Picks which letters of the title to show, ADDING to the ones shown before,
// so round 3 keeps round 2's letters. Returns the positions as a Set.
//   fraction     - how much of the title to show (0.15 = about 15%)
//   alreadyShown - the letters shown in earlier rounds
//   random       - where random numbers come from (tests pass their own)
// Rules: never more than a third of any word (so words under 3 letters
// stay hidden), and at least 1 letter when the title allows it.
export function pickLetters(title, fraction, alreadyShown = new Set(), random = Math.random) {
  const chars = Array.from(displayTitle(title)); // Array.from splits other languages safely
  const shown = new Set(alreadyShown);

  // Group the letter positions by word: "Hey Jude" -> [[0, 1, 2], [4, 5, 6, 7]]
  const words = [];
  let word = [];
  chars.forEach((char, position) => {
    if (char === " ") {
      if (word.length > 0) words.push(word);
      word = [];
    } else if (isLetter(char)) {
      word.push(position);
    }
  });
  if (word.length > 0) words.push(word);

  const totalLetters = words.reduce((sum, w) => sum + w.length, 0);
  const target = Math.max(1, Math.round(totalLetters * fraction));
  const limit = (w) => Math.floor(w.length / 3); // a third of the word, rounded down
  const shownIn = (w) => w.filter((position) => shown.has(position)).length;

  // Keep adding one random letter until we reach the target
  // or every word is at its limit.
  while (shown.size < target) {
    const choices = words
      .filter((w) => shownIn(w) < limit(w))
      .flatMap((w) => w.filter((position) => !shown.has(position)));
    if (choices.length === 0) break;
    shown.add(choices[Math.floor(random() * choices.length)]);
  }
  return shown;
}

// Turns the title into a hint like "B _ _ _ _ I _ _   L _ G _ _ _".
// Shown letters are capitals, hidden letters are "_", and numbers,
// punctuation and spaces always show.
export function letterHint(title, shown) {
  return Array.from(displayTitle(title))
    .map((char, position) => {
      if (char === "`") return "'"; // a backtick would break Discord's code block
      if (!isLetter(char)) return char;
      return shown.has(position) ? char.toUpperCase() : "_";
    })
    .join(" "); // spaces between letters, and 3 spaces between words
}

// " (artist: 3)" while the artist bonus is still up for grabs this round.
function artistBonusText(game, round) {
  if (round.artistPoints === 0) return "";
  if (game.artistWinner) return " (artist already named)";
  return ` (artist: ${round.artistPoints})`;
}

// Sends one round's hints: the clip, plus the year, letters, cover and artist when it's time.
// `media` holds the downloaded preview and cover (see playGame).
async function sendHints(message, game, track, media, round, roundNumber) {
  // Hint 1 (every round): the audio clip. In round 1 it starts at a random
  // spot, so it isn't always the same famous part of the song.
  const startAt = round.randomStart
    ? Math.floor(Math.random() * (PREVIEW_SECONDS - round.seconds + 1))
    : 0;
  const files = [
    new AttachmentBuilder(await makeClip(media.audio, round.seconds, startAt), {
      name: `guess-${roundNumber}.mp3`,
    }),
  ];

  const whoCanGuess =
    game.mode === GROUP
      ? `Everyone gets ${GUESSES_PER_ROUND} guesses.`
      : `You get ${GUESSES_PER_ROUND} guesses.`;

  // The yellow card that explains this round.
  const hint = new EmbedBuilder()
    .setColor(0xf1c40f) // yellow
    .setTitle(`🎵 Round ${roundNumber} of ${ROUNDS.length}`)
    .setDescription(
      `Listen to **${round.seconds} seconds** and type the song title.\n` +
      `You have ${GUESS_TIME_MS / 1000} seconds. ${whoCanGuess} ` +
      `Worth **${round.points}** point${round.points === 1 ? "" : "s"}${artistBonusText(game, round)}.`
    );

  // Round 1: the release year and how many words the title has.
  if (round.showYear) {
    hint.addFields({ name: "Hint", value: yearHint(track) });
  }

  // Rounds 2 and 3: some letters of the title. Each round adds to the last one's.
  if (round.lettersShown > 0) {
    game.lettersShown = pickLetters(track.trackName, round.lettersShown, game.lettersShown);
    const letters = shorten(letterHint(track.trackName, game.lettersShown), 1000);
    hint.addFields({ name: "Title", value: "```\n" + letters + "\n```" }); // a code block keeps the spacing even
  }

  // Hint 2 (rounds 2 and 3): the blurred album cover.
  if (round.showCover) {
    files.push(
      new AttachmentBuilder(await makeBlurredCover(media.cover), {
        name: "cover.png",
      })
    );
    // "attachment://cover.png" tells Discord to show the file we attached
    // inside the card, instead of as a separate file.
    hint.setImage("attachment://cover.png");
  }

  // Hint 3 (round 3 only): the artist's name.
  if (round.showArtist) {
    hint.addFields({ name: "Artist", value: shorten(track.artistName, 1024) });
  }

  await message.channel.send({ embeds: [hint], files });
}

// ==================================================
// 6. Collecting guesses
// ==================================================

// Adds a reaction to a guess. If the bot isn't allowed to react,
// the game just carries on without it.
function react(guess, emoji) {
  Promise.resolve()
    .then(() => guess.react(emoji))
    .catch(() => {});
}

// Listens to the chat for ONE round and returns { winner, reason }:
//   winner - the first guess with the right title, or null
//   reason - why the round ended: "correct", "time", or "out-of-guesses"
// The round ends when:
//   - someone types the right title, or
//   - time runs out, or
//   - (solo only) the player has used all their guesses.
// In a group game, one player running out doesn't end the round,
// so everyone else still gets the full time.
// The first person to name the artist gets the bonus straight away
// (saved on game.artistWinner), and the round keeps going.
export function collectGuesses(channel, game, track, round, timeMs = GUESS_TIME_MS) {
  return new Promise((resolve) => {
    const guessesUsed = new Map(); // userId -> how many guesses they've used this round
    let winner = null;
    let roundOver = false;

    // Ends the round. Discord can still deliver a message or two just after
    // stop() is called, so "roundOver" makes sure those late guesses are ignored.
    const endRound = (reason) => {
      roundOver = true;
      collector.stop(reason);
    };

    // A collector keeps listening to the channel until we stop it or time runs out.
    // (Unlike waiting for one message at a time, it never misses a message
    // that arrives while we're busy reacting to the previous one.)
    const collector = channel.createMessageCollector({
      filter: (message) => isGuessMessage(message, game),
      time: timeMs,
    });

    // Runs for every guess, in the order they were sent.
    collector.on("collect", (guess) => {
      if (roundOver) return; // a late message after the round ended

      const userId = guess.author.id;
      const used = guessesUsed.get(userId) || 0;

      // Out of guesses: react 🚫 and don't check the guess at all.
      if (used >= GUESSES_PER_ROUND) {
        react(guess, "🚫");
        return;
      }
      guessesUsed.set(userId, used + 1);

      // Right title! They win the round.
      if (isCorrectGuess(guess.content, track.trackName)) {
        winner = guess;
        react(guess, "✅");
        endRound("correct");
        return;
      }

      // Right artist, in a round with a bonus, and nobody has named it yet:
      // bonus points, and the round keeps going for the title.
      if (
        round.artistPoints > 0 &&
        !game.artistWinner &&
        isArtistGuess(guess.content, track.artistName)
      ) {
        game.artistWinner = { userId, points: round.artistPoints };
        scores.set(userId, (scores.get(userId) || 0) + round.artistPoints);
        react(guess, "🎤");
      } else {
        // Wrong (this includes naming the artist after someone else already did).
        react(guess, "❌");
      }

      // In solo, the round is over once the player has used all their guesses.
      if (game.mode === SOLO && used + 1 >= GUESSES_PER_ROUND) {
        endRound("out-of-guesses");
      }
    });

    // The round is over (someone won, time ran out, or the solo player is out of guesses).
    collector.on("end", (_collected, reason) => {
      roundOver = true; // covers time running out too
      resolve({ winner, reason });
    });
  });
}

// ==================================================
// 7. The game itself
// ==================================================

// The card shown at the end, revealing the real song.
function answerCard(track) {
  const card = new EmbedBuilder()
    .setColor(0x1db954) // green, same as the /song card
    .setTitle(shorten(track.trackName, 256))
    .setDescription(`by **${shorten(track.artistName, 200)}**`)
    .addFields({ name: "Album", value: shorten(track.collectionName, 1024) })
    .setThumbnail(track.artworkUrl100.replace("100x100", "300x300")); // the real, un-blurred cover

  // Make the title a link to the song on Apple Music, if we have one.
  if (track.trackViewUrl) card.setURL(track.trackViewUrl);
  return card;
}

// "🎤 Artist bonus: @name +3" at the end of the game, if someone named the artist.
function artistBonusLine(game) {
  if (!game.artistWinner) return "";
  return `\n🎤 Artist bonus: <@${game.artistWinner.userId}> +${game.artistWinner.points}`;
}

// Runs a whole game: rules and choices, then up to 3 rounds.
// `typedText` is whatever came after "/guess" (empty if nothing).
async function playGame(message, typedText) {
  const channelId = message.channel.id;
  const starterId = message.author.id;

  // Check the limits before starting. Each one returns a short message
  // explaining why the game can't start yet.

  // Only one game per channel, otherwise guesses would get mixed up.
  if (activeGames.has(channelId)) {
    await message.reply("A guessing game is already running in this channel. Wait for it to finish!");
    return;
  }

  // Only one game per player at a time.
  if ([...activeGames.values()].some((game) => game.starterId === starterId)) {
    await message.reply("You're already playing in another channel. Finish that game first!");
    return;
  }

  // Not too many games across the whole bot.
  if (activeGames.size >= MAX_GAMES_AT_ONCE) {
    await message.reply("Too many games are running right now. Try again in a minute!");
    return;
  }

  // A short break between a player's games.
  const waitMs = COOLDOWN_MS - (Date.now() - (lastPlayed.get(starterId) || 0));
  if (waitMs > 0) {
    await message.reply(`Take a breather! You can play again in ${Math.ceil(waitMs / 1000)} seconds.`);
    return;
  }

  // Remember that a game is now running in this channel.
  // (The mode stays null until the starter picks one.)
  const game = { starterId, mode: null, artistWinner: null, lettersShown: new Set() };
  activeGames.set(channelId, game);

  // "try ... finally" makes sure the channel is ALWAYS freed at the end,
  // even if something goes wrong in the middle (like iTunes being down).
  try {
    // Show the rules and ask for the mode and genre (unless they were typed).
    const genre = await setUpGame(message, game, parseGuessCommand(typedText));
    if (!genre) return; // nothing was picked in time, so the game is cancelled

    await message.channel.sendTyping(); // shows "Bot is typing..." while we search

    const track = await pickRandomTrack(genre);
    if (!track) {
      await message.channel.send("I couldn't find a song for that genre. Try another one, like: /guess pop");
      return;
    }

    // Download the preview and a bigger cover once, and reuse them every round.
    const [audio, cover] = await Promise.all([
      download(track.previewUrl),
      download(track.artworkUrl100.replace("100x100", "300x300")),
    ]);
    const media = { audio, cover };

    // Play the rounds one at a time.
    for (let i = 0; i < ROUNDS.length; i++) {
      const round = ROUNDS[i];
      const roundNumber = i + 1; // people count from 1, code counts from 0

      await sendHints(message, game, track, media, round, roundNumber);
      const { winner, reason } = await collectGuesses(message.channel, game, track, round);

      // SOMEONE GOT IT: give them the points, show the answer, and end the game.
      if (winner) {
        const winnerId = winner.author.id;
        const total = (scores.get(winnerId) || 0) + round.points;
        scores.set(winnerId, total);

        const result = {
          content:
            `🎉 <@${winnerId}> got it in round ${roundNumber}! +${round.points} (total: ${total})` +
            artistBonusLine(game),
          embeds: [answerCard(track)],
          allowedMentions: { parse: [] }, // show the name without sending a ping
        };
        // Reply to the winning guess. If that message was deleted, post it normally.
        await winner.reply(result).catch(() => message.channel.send(result));
        return;
      }

      // NOBODY GOT IT: move on to the next round with a bigger hint.
      // (No message after the last round, because the answer is revealed below.)
      const isLastRound = roundNumber === ROUNDS.length;
      if (!isLastRound) {
        const why = reason === "out-of-guesses" ? "❌ Out of guesses for this round!" : "⏰ Time's up!";
        await message.channel.send(`${why} Here's a bigger hint...`);
      }
    }

    // Nobody got it after the last round: reveal the answer.
    await message.channel.send({
      content: "😢 Nobody got it! The answer was:" + artistBonusLine(game),
      embeds: [answerCard(track)],
    });
  } finally {
    // The game is over (won, lost, cancelled, or crashed), so free up
    // the channel and start the starter's cooldown.
    activeGames.delete(channelId);
    lastPlayed.set(starterId, Date.now());
  }
}

// ==================================================
// 8. The leaderboard
// ==================================================

// Shows the top 10 players, highest score first.
async function showLeaderboard(message) {
  const top = [...scores.entries()] // turn the Map into a list of [userId, points]
    .sort((a, b) => b[1] - a[1]) // sort by points, highest first
    .slice(0, 10); // keep the top 10

  if (top.length === 0) {
    await message.reply("No scores yet. Start a game with /guess!");
    return;
  }

  // "<@userId>" is how Discord shows a user's name in a message.
  const lines = top.map(([userId, points], i) => `${i + 1}. <@${userId}>: ${points} pts`);

  await message.reply({
    content: `🏆 **Guess the Song leaderboard**\n${lines.join("\n")}`,
    allowedMentions: { parse: [] }, // show the names, but don't send everyone a ping
  });
}

// ==================================================
// 9. The event
// messageCreate.js (typed commands) and interactionCreate.js (slash commands)
// call execute() with the message.
// ==================================================

const event = {
  name: "messageCreate",

  async execute(message) {
    // Ignore messages from bots (including this one).
    if (message.author.bot) return;

    // Lowercase so "/Guess" and "/GUESS" also work.
    const content = message.content.trim().toLowerCase();
    const isGuess = content === "/guess" || content.startsWith("/guess ");
    const isLeaderboard = content === "/leaderboard";

    // Not one of our commands, so do nothing.
    if (!isGuess && !isLeaderboard) return;

    try {
      if (isGuess) {
        // Everything after "/guess", e.g. "/guess solo rock" -> "solo rock".
        await playGame(message, content.slice("/guess".length));
      } else {
        await showLeaderboard(message);
      }
    } catch (error) {
      // If anything goes wrong, log it and tell the player.
      // An error here must never crash the whole bot.
      console.error("Guess game error:", error);
      await message
        .reply("Sorry, something went wrong with the game. Try again in a moment.")
        .catch(() => {}); // if even this reply fails (e.g. no permission to post), ignore it
    }
  },
};

export default event;

// Exported so the tests (and the slash command setup) can use them.
export { scores, activeGames, lastPlayed, GENRES, SOLO, GROUP, GUESSES_PER_ROUND };