// Basic text commands: hello, ping, help


const HELP_TEXT =
  "Available commands:\n" +
  "hello - Welcome message\n" +
  "ping - Check bot status\n" +
  "help - Show commands\n" +
  "\n🎵 Music Commands:\n" +
  "/ai question - Ask Gemini AI\n" +
  "/aiplay [prompt] [count] - Generate an AI DJ queue and play songs (max 50 songs)\n" +
  "/similar song name - Recommend similar songs\n" +
  "/song song name [by artist] - Search for a song and preview\n" +
  "/guess [solo|group] [genre] - Play Guess the Song (alone or with everyone)\n" +
  "/leaderboard - Show Guess the Song scores\n" +
  "\n❤️ Favorite Songs:\n" +
  "/saveFavorite - Save a song (reply to a bot song message)\n" +
  "/viewFavorites - View your favorite songs\n" +
  "/removeFavorite <number> - Remove a favorite song\n" +
  "/clearFavorites - Clear all favorite songs\n" +
  "\n📀 Playlist Commands:\n" +
  "/createplaylist - Create a playlist\n" +
  "/viewplaylists - View your playlists\n" +
  "/viewplaylist - View songs in a playlist\n" +
  "/addtoplaylist - Add a song to a playlist\n" +
  "/removefromplaylist - Remove a song from a playlist\n" +
  "/deleteplaylist - Delete a playlist\n" +
  "/renameplaylist - Rename a playlist\n" +
  "/importspotify - Import songs from a Spotify playlist\n" +
  "/playplaylist - Play a playlist";


const REPLIES = {
  hello: "Hi! Welcome to our Discord server! 👋",
  ping: "Pong! 🏓",
  help: HELP_TEXT,
};

export default {
  name: "basic",
  matches: (content) => content in REPLIES,

  async execute(message, rawContent) {
    const content = rawContent.toLowerCase();
    await message.reply(REPLIES[content]);
  },
};
