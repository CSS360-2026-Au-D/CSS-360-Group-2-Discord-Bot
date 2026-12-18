
import fs from "node:fs";
import commands from "../commands/index.js";
import guessGame from "./guess-game.js";


import { executeStatsCommand, executeResetStatsCommand } from "./listening-stats.js";

import {
  addFavorite,
  clearFavorites,
  favorites,
  getSongFromMessage,
  removeFavorite,
} from "./favorite-song.js";
import { showFavoritePages } from "../services/favorite-card.js";
import { executePlaylistCommand } from "./playlists.js";
import { executeAIPlay } from "./aiplay.js";
import { executeSpotifyPlay } from "./spotify-charts.js";

// Use the same JSON file as favorite-song.js
const favoritesFile = new URL(
  process.env.NODE_ENV === "test"
    ? "../../favorites-test.json"
    : "../../favorites.json",
  import.meta.url
);

// Save favorites to JSON
function saveFavorites() {
  const favoritesObject = Object.fromEntries(favorites);
  fs.writeFileSync(
    favoritesFile,
    JSON.stringify(favoritesObject)
  );
}

const event = {
  name: "interactionCreate",

  async execute(interaction) {
    if (interaction.isButton()) {
      if (
        interaction.customId !== "song:add-favorite" &&
        interaction.customId !== "song:remove-favorite"
      ) {
        return;
      }

      const song = getSongFromMessage(interaction.message);
      if (!song) {
        await interaction.reply({
          content: "I couldn't find a song title on this card.",
          ephemeral: true,
        });
        return;
      }

      if (interaction.customId === "song:remove-favorite") {
        const result = removeFavorite(interaction.user.id, song);

        if (result.status === "not-found") {
          await interaction.reply({
            content: "That song isn't in your favorites.",
            ephemeral: true,
          });
          return;
        }

        if (result.status === "error") {
          await interaction.reply({
            content: "Unable to remove your favorite song.",
            ephemeral: true,
          });
          return;
        }

        await interaction.reply({
          content: `Removed **${song}** from your favorites!`,
          ephemeral: true,
        });
        return;
      }

      const result = addFavorite(interaction.user.id, song);
      if (result.status === "duplicate") {
        await interaction.reply({
          content: "That song is already in your favorites.",
          ephemeral: true,
        });
        return;
      }

      if (result.status === "error") {
        await interaction.reply({
          content: "Unable to save your favorite song.",
          ephemeral: true,
        });
        return;
      }

      await interaction.reply({
        content: `Added **${song}** to your favorites!`,
        ephemeral: true,
      });
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const commandName = interaction.commandName;
    let argument = "";

    if (commandName === "play" || commandName === "similar") {
      argument = interaction.options.getString("song") || "";
    } else if (commandName === "song") {
      argument = interaction.options.getString("name") || "";
    } else if (commandName === "ai") {
      argument = interaction.options.getString("question") || "";
    } else if (commandName === "guess") {
      // "/guess" with mode "solo" and genre "rock" becomes "/guess solo rock".
      // Either one can be empty, and the game asks for it with buttons.
      const mode = interaction.options.getString("mode");
      const genre = interaction.options.getString("genre");
      argument = [mode, genre].filter(Boolean).join(" ");
    }

    const rawContent = argument
      ? `/${commandName} ${argument}`
      : `/${commandName}`;

    let hasResponded = false;

    const sendResponse = async (content) => {
      if (!hasResponded) {
        hasResponded = true;
        return interaction.editReply(content);
      }

      return interaction.channel.send(content);
    };

    const message = {
      content: rawContent,
      author: {
        id: interaction.user.id,
        bot: false,
      },
      guild: interaction.guild,
      client: interaction.client,
      reply: sendResponse,

      channel: {
        id: interaction.channel.id,
        send: sendResponse,
        sendTyping: () => interaction.channel.sendTyping(),
        awaitMessages: (options) =>
          interaction.channel.awaitMessages(options),
        // Guess the Song listens to the chat with a collector
        createMessageCollector: (options) =>
          interaction.channel.createMessageCollector(options),
      },
    };

    try {
      await interaction.deferReply();

      if (commandName === "play") {
        if (!interaction.guild) {
          await sendResponse("Use /play in a server after joining a voice channel.");
          return;
        }

        const member = await interaction.guild.members.fetch(interaction.user.id);
        message.voiceChannel = member.voice.channel;
      }

      // AI DJ
      if (commandName === "aiplay") {
        await executeAIPlay(interaction);
        return;
      }

      // LISTENING STATS
      if (commandName === "mystats") {
        await executeStatsCommand(interaction);
        return;
      }

      if (commandName === "resetstats") {
        await executeResetStatsCommand(interaction);
        return;
      }
        
      // SPOTIFY LIVE PLAYLISTS
      if (commandName === "spotifyplay") {
        await executeSpotifyPlay(interaction);
        return;
      }

      // PLAYLIST COMMANDS
        const playlistCommands = [
        "createplaylist",
        "viewplaylists",
        "addtoplaylist",
        "viewplaylist",
        "removefromplaylist",
        "deleteplaylist",
        "renameplaylist",
        "playplaylist",
        "importspotify",
        "aiplaylist",
        ];

        if (playlistCommands.includes(commandName)) {
        await executePlaylistCommand(interaction);
        return;
        }

        //playlist


      const userId = interaction.user.id;

      // VIEW FAVORITES
      // VIEW FAVORITES
if (commandName === "viewfavorites") {
    const userFavorites = favorites.get(userId) || [];

    if (userFavorites.length === 0) {
        await interaction.editReply(
            "You don't have any favorite songs yet!"
        );
        return;
    }

    await showFavoritePages(
        userFavorites,
        userId,
        (payload) => interaction.editReply(payload),
        {
            remove: removeFavorite,
            clear: clearFavorites
        }
    );

    return;
}

      // REMOVE FAVORITE
      if (commandName === "removefavorite") {
        const number = interaction.options.getInteger("number");
        const userFavorites = favorites.get(userId) || [];

        if (userFavorites.length === 0) {
          await interaction.editReply(
            "Your favorites list is empty!"
          );
          return;
        }

        if (number > userFavorites.length) {
          await interaction.editReply(
            "That number isn't in your favorites list. Use /viewfavorites to check."
          );
          return;
        }

        const [removedSong] = userFavorites.splice(number - 1, 1);

        if (userFavorites.length === 0) {
          favorites.delete(userId);
        }

        try {
          saveFavorites();
        } catch (error) {
          userFavorites.splice(number - 1, 0, removedSong);
          favorites.set(userId, userFavorites);
          throw error;
        }

        await interaction.editReply(
          `Removed **${removedSong}** from your favorites!`
        );
        return;
      }

      // CLEAR FAVORITES
      if (commandName === "clearfavorites") {
        const previousFavorites = favorites.get(userId);

        if (!previousFavorites || previousFavorites.length === 0) {
          await interaction.editReply(
            "Your favorites list is already empty!"
          );
          return;
        }

        favorites.delete(userId);

        try {
          saveFavorites();
        } catch (error) {
          favorites.set(userId, previousFavorites);
          throw error;
        }

        await interaction.editReply(
          "Your favorite songs have been cleared! 🗑️"
        );
        return;
      }

      // GUESS THE SONG AND LEADERBOARD
      if (commandName === "guess" || commandName === "leaderboard") {
        await guessGame.execute(message);
        return;
      }

      // HELP
      if (commandName === "help") {
        const basicCommand = commands.find(
          (command) => command.name === "basic"
        );

        await basicCommand.execute(message, "help");
        return;
      }

      // EXISTING COMMAND IMPLEMENTATIONS
      const command = commands.find(
        (cmd) => cmd.name.replace("/", "") === commandName
      );

      if (!command) {
        await sendResponse(
          "Sorry, I don't recognize that command."
        );
        return;
      }

      await command.execute(message, rawContent);

    } catch (error) {
      console.error(
        `Slash command /${commandName} failed:`,
        error
      );

      const errorMessage =
        "Something went wrong while running that command. Please try again.";

      if (hasResponded) {
        await interaction.followUp(errorMessage).catch(() => {});
      } else if (interaction.deferred || interaction.replied) {
        await interaction.editReply(errorMessage).catch(() => {});
      } else {
        await interaction.reply(errorMessage).catch(() => {});
      }
    }
  },
};

export default event;