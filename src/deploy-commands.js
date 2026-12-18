
import { REST, Routes, SlashCommandBuilder } from "discord.js";
import { GENRES, SOLO, GROUP } from "./events/guess-game.js";
import { SPOTIFY_CHARTS } from "./events/spotify-charts.js";

const commands = [
  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Play a song")
    .addStringOption(option =>
      option.setName("song")
        .setDescription("Song name")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("similar")
    .setDescription("Find similar songs")
    .addStringOption(option =>
      option.setName("song")
        .setDescription("Song name")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("ai")
    .setDescription("Ask Gemini AI")
    .addStringOption(option =>
      option.setName("question")
        .setDescription("Your question")
        .setRequired(true)
    ),

    new SlashCommandBuilder()
    .setName("aiplay")
    .setDescription("Let Gemini DJ music for you")
    .addStringOption(option =>
      option.setName("prompt")
        .setDescription("Mood, artist, genre, or music preference")
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName("count")
        .setDescription("Number of songs (1-50)")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(50)
    ),

  new SlashCommandBuilder()
    .setName("song")
    .setDescription("Search for a song")
    .addStringOption(option =>
      option.setName("name")
        .setDescription("Song name")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Show Guess the Song scores"),

    new SlashCommandBuilder()
    .setName("guess")
    .setDescription("Play Guess the Song")
    // Both options are optional. Anything left empty is asked with buttons.
    .addStringOption(option =>
      option.setName("mode")
        .setDescription("Play on your own or with everyone in the channel")
        .setRequired(false)
        .addChoices(
          { name: "Solo", value: SOLO },
          { name: "With others", value: GROUP }
        )
    )
    .addStringOption(option =>
      option.setName("genre")
        .setDescription("Which kind of music")
        .setRequired(false)
        .addChoices(
          // The same genres as the buttons, plus "Surprise me"
          ...GENRES.map(genre => ({ name: genre.label, value: genre.value })),
          { name: "Surprise me", value: "random" }
        )
    ),

    new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show available commands"),

  // Existing favorite commands
  new SlashCommandBuilder()
    .setName("viewfavorites")
    .setDescription("View your favorite songs"),

  new SlashCommandBuilder()
    .setName("removefavorite")
    .setDescription("Remove a song from your favorites")
    .addIntegerOption(option =>
      option.setName("number")
        .setDescription("Song number from your favorites list")
        .setRequired(true)
        .setMinValue(1)
    ),

  new SlashCommandBuilder()
    .setName("clearfavorites")
    .setDescription("Clear your entire favorites list"),

  // Playlist commands
    new SlashCommandBuilder()
    .setName("playplaylist")
    .setDescription("Play a playlist with emoji controls")
    .addStringOption(option =>
        option.setName("playlist")
        .setDescription("Name of the playlist to play")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("createplaylist")
    .setDescription("Create a new playlist")
    .addStringOption(option =>
      option.setName("name")
        .setDescription("Your playlist name")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("description")
        .setDescription("Describe your playlist")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("viewplaylists")
    .setDescription("View all your playlists and song counts"),

  new SlashCommandBuilder()
    .setName("addtoplaylist")
    .setDescription("Add a song to one of your playlists")
    .addStringOption(option =>
      option.setName("playlist")
        .setDescription("Name of the playlist")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("song")
        .setDescription("Song title and artist")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("viewplaylist")
    .setDescription("View songs in a playlist")
    .addStringOption(option =>
      option.setName("playlist")
        .setDescription("Name of the playlist")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("removefromplaylist")
    .setDescription("Remove a song from a playlist")
    .addStringOption(option =>
      option.setName("playlist")
        .setDescription("Name of the playlist")
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName("number")
        .setDescription("Song number to remove")
        .setRequired(true)
        .setMinValue(1)
    ),

  new SlashCommandBuilder()
    .setName("deleteplaylist")
    .setDescription("Delete one of your playlists")
    .addStringOption(option =>
      option.setName("playlist")
        .setDescription("Name of the playlist")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("spotifyplay")
    .setDescription("Play a live Spotify chart like Today's Top Hits")
    .addStringOption((option) =>
      option.setName("chart")
        .setDescription("Which Spotify playlist (default: Today's Top Hits)")
        .addChoices(
          ...Object.entries(SPOTIFY_CHARTS).map(([value, chart]) => ({ name: chart.label, value }))
        )
    )
    .addBooleanOption((option) =>
      option.setName("shuffle").setDescription("Shuffle the songs")
    ),

  new SlashCommandBuilder()
    .setName("importspotify")
    .setDescription("Import a public Spotify playlist")
    .addStringOption((option) =>
        option.setName("url").setDescription("Spotify playlist link").setRequired(true)
    )
    .addStringOption((option) =>
        option.setName("name").setDescription("Name for the playlist (defaults to Spotify's name)")
    ),

  new SlashCommandBuilder()
    .setName("renameplaylist")
    .setDescription("Rename a playlist or update its description")
    .addStringOption(option =>
      option.setName("playlist")
        .setDescription("Current playlist name")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("new_name")
        .setDescription("New playlist name")
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName("description")
        .setDescription("New playlist description (optional)")
        .setRequired(false)
    ),
  
  new SlashCommandBuilder()
  .setName("resetstats")
  .setDescription("Delete your listening history"),

  new SlashCommandBuilder()
  .setName("aiplaylist")
  .setDescription("Let Gemini create a saved playlist for you")
  .addStringOption(option =>
    option.setName("prompt")
      .setDescription("Mood, artist, genre, or music preference")
      .setRequired(true)
  )
  .addIntegerOption(option =>
    option.setName("count")
      .setDescription("Number of songs (1-30)")
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(30)
  )
  .addStringOption(option =>
    option.setName("name")
      .setDescription("Playlist name (optional)")
      .setRequired(false)
  ),

  new SlashCommandBuilder()
    .setName("mystats")
    .setDescription("See your listening time, top songs, and top artists"),
    
].map(command => command.toJSON());

export default async function deployCommands(client) {
  const rest = new REST({ version: "10" })
    .setToken(process.env.DISCORD_TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(
      client.application.id,
      process.env.GUILD_ID
    ),
    { body: commands }
  );

  console.log("Successfully registered slash commands!");
}