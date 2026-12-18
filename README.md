[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://github.com/codespaces/new?hide_repo_select=true&ref=main&repo=542440024)

# Music AI Discord Bot with Gemini

Names: Jack Jiang, Suna, Tyler, Michael W, Arshitha

# Sprint Release v2.1

## Overview

This release adds live Spotify chart playback, a multiplayer mode for Guess the Song with smarter hints, and interactive favorite song cards. It also includes an updated SBOM that reflects the project's current dependencies.

## New Features

### 1. Live Spotify Charts (`/spotifyplay`)
- Plays Spotify's live charts straight into the voice channel without saving them as a playlist.
- Supported charts: Today's Top Hits, Top 50 - Global, Top 50 - USA, Viral 50 - Global, and RapCaviar.
- Plays up to 50 songs per chart and caches each chart for one hour to reduce repeated requests.

### 2. Guess the Song: Multiplayer Mode
- Added a Solo mode and a With Others mode so the whole channel can play together.
- Added `mode` and `genre` slash command options, including a "Surprise me" genre.
- Added a rules card that explains how the game works before it starts.

### 3. Guess the Song: Better Hints and Artist Bonus
- Each round gives more hints: the release year, a blurred album cover, letters of the title, and finally the artist's name.
- Points drop as more hints are shown: 6, 4, then 2 points.
- Naming the artist in rounds 1 and 2 earns bonus points.

### 4. Interactive Favorite Song Cards
- Displays saved favorite songs in individual cards
- Displays up to three favorite songs per page.
- Includes song titles, artist names, and album artwork when available.
- Added Previous and Next buttons for paging through the list.
- Provides clickable Spotify search links for each song. 

### 5. AI-Generated Playlists (`/aiplaylist`)
- Describe a mood, artist, or genre and Gemini builds a saved playlist for you.
- Choose how many songs to include (1-30) and optionally name the playlist.
- Playlists are saved to your collection and work with `/viewplaylist`, `/playplaylist`, `/addtoplaylist`, and `/removefromplaylist`.
- Duplicate songs are filtered out, and iTunes previews are found when the playlist is played.

### 6. Listening Stats (`/mystats` and `/resetstats`)
- Tracks how long you have listened and how many times you have played each song.
- `/mystats` shows your total time listened, songs played, top 5 songs, and top 5 artists.
- Works with `/play`, `/playplaylist`, and `/aiplay`. Time spent paused is not counted.
- Stats are saved in `listening-stats.json` and survive bot restarts.
- `/resetstats` deletes your own listening history.

## Improvements

- Moved favorite card building into a new shared service, `src/services/favorite-card.js`.
- Registered the new `/spotifyplay` command and the `/guess` options in `deploy-commands.js`.
- Added and updated unit tests for Guess the Song and favorite song cards.
- Moved the Gemini song recommendation logic into a shared function, `getAISongRecommendations`, used by both `/aiplay` and `/aiplaylist`.
- Registered the new `/aiplaylist`, `/mystats`, and `/resetstats` commands in `deploy-commands.js`.

## Software Bill of Materials (SBOM)

- Generated using Anchore Syft v1.58.0.
- CycloneDX JSON format (specification version 1.7).
- Identified 102 packages from `package-lock.json`, up from 99 in v2.0.2.
- Lists each package's version, license, and package URL (purl).
- Included the updated SBOM as `sbom-v2.1.json` in the repo and attached it to the v2.1 release.

## Summary

This sprint made the bot more social and easier to use. Users can now play live Spotify charts, play Guess the Song together with better hints and bonus points, and browse their favorites with interactive cards. The updated SBOM keeps our dependency list current and supports software supply chain transparency.

# Sprint Release v2.0.2

## Overview

This release introduces Spotify playlist importing and AI-powered music queue generation, expanding the bot's music discovery, playlist management, and playback capabilities. It also improves command discoverability and project maintainability.

## New Features

### 1. AI Integration (Google Gemini API)
- Integrated Google's Gemini API into the Discord bot.
- Enabled users to interact with AI directly through Discord.
- Used Gemini to understand natural-language requests and generate personalized music recommendations.

### 2. Manage Favorite Songs
- Reply to one of the bot's song messages with `/saveFavorite` to save it.
- Repeated saves of the same song are rejected, even if capitalization or bot formatting differs.
- Use `/viewFavorites` to see your numbered list.
- Use `/removeFavorite <number>` to remove a song by its list number.
- Use `/clearFavorites` to clear your list.
- Favorite songs are stored in a JSON file and remain available after restarting the bot in the same environment.
- Invalid favorites JSON files are automatically backed up, allowing the bot to continue working after successful recovery.

### 3. Similar Song Recommendations (`/similar`)
- Recommends songs similar to a user-provided song.
- Helps users discover new music through AI-powered recommendations.

### 4. Song Preview Cards (`/song`)
- Displays song preview cards with album cover art.
- Provides song information in a visually appealing format.
- Uses iTunes to retrieve song information and available audio previews.

### 5. Voice Channel Song Preview (`/play`)
- Allows users to listen to song previews directly in Discord voice channels.
- Uses available iTunes audio previews for playback.
- Enhances the interactive music experience through Discord voice channels.

### 6. Guess the Song (`/guess`)
- Choose a genre with buttons or `/guess <genre>`, then identify songs from audio clips.
- Earn more points for guessing with fewer hints.
- Use `/leaderboard` to view top scores.

### 7. Spotify Playlist Import

- Added the ability to import public Spotify playlists using their playlist URLs.
- Retrieves song information from public Spotify playlists without requiring users to connect their Spotify accounts.
- Converts imported Spotify playlists into savable playlists within the Discord bot.
- Implements persistent JSON storage to preserve saved playlists after the bot restarts.
- Provides a separate playlist management system from the existing favorite songs feature.
- List of available commands:
    - `/createplaylist`: Creates a new playlist with a name and description.
    - `/viewplaylists`: Displays the user's available playlists.
    - `/viewplaylist`: Displays the songs and details of a selected playlist.
    - `/addtoplaylist`: Adds a song to an existing playlist.
    - `/removefromplaylist`: Removes a song from an existing playlist.
    - `/deleteplaylist`: Deletes a selected playlist.
    - `/renameplaylist`: Changes the name and/or description of an existing playlist.
    - `/importspotify`: Imports songs from a publicly accessible Spotify playlist URL.
    - `/playplaylist`: Starts playing a selected playlist in a voice channel.
    - Reaction controls on the bot's playback message:
      - ⏮️ Previous song
      - ⏯️ Pause/Resume
      - ⏭️ Skip song
      - ⏹️ Stop playback


### 8. AI-Powered Music Queue (`/aiplay`)

- Generates music queues based on natural-language descriptions.
- Uses Gemini AI to understand requested artists, genres, moods, and activities.
- Allows users to specify how many songs they want in their queue.
- Uses iTunes search to find matching songs and retrieve available audio previews.
- Plays recommended songs sequentially in Discord voice channels.
- Provides reaction controls for previous, pause/resume, skip, and stop.
- Filters duplicate recommendations and handles songs without available audio previews.

### 9. Slash Command Previews
<img width="905" height="464" alt="image" src="https://github.com/user-attachments/assets/fe5ae287-ae7f-45b8-afb1-a240b2d304a9" />

- Added command descriptions and input options to Discord's slash command interface.
- Allows users to discover available commands by typing `/` in Discord.
- Displays command descriptions and required or optional parameters before users execute commands.

## Improvements

- Separated test data from actual user data to prevent automated tests from overwriting saved favorite songs.
- Refactored `messageCreate.js` into a message router, separating command handling from the event entry point.
- Organized text commands into individual modules in `src/commands/`, with shared Gemini API logic in `src/services/gemini.js`.
- Kept feature-specific handlers in separate files under `src/events/`.
- Improved playlist handling and playback management.
- Updated slash command registration to include the new `/aiplay` command and its input options.
- Removed unused variables and functions to improve code cleanliness and maintainability.
- Improved the organization of project files to make future development and testing easier.

## Documentation

- Updated README.md with the latest features and available commands.
- Updated project documentation to reflect the latest functionality.
- Generated an updated Software Bill of Materials (SBOM) using Syft.
- Exported the SBOM in CycloneDX JSON format (specification version 1.7).
- Updated the SBOM to reflect the project's current dependencies.

## Software Bill of Materials (SBOM)

- Generated using Anchore Syft v1.57.2.
- CycloneDX JSON format (specification version 1.7).
- Identified 99 packages.
- Included the updated SBOM as `sbom-v2.0.2.json`.
- Regenerated for the final v2.1 release with Anchore Syft. No new dependencies were added by the new features.

## Summary

This sprint expanded our Discord bot with AI-powered conversations, favorite song management, personalized music recommendations, visual song previews, voice channel playback, and a song-guessing game with a leaderboard. New Spotify playlist importing and AI-powered music queue generation features further enhance music discovery and playlist management. Slash command previews improve usability, while the updated SBOM and code organization support software supply-chain transparency and maintainability.

--------------------------------------------------------------------------------------------------------


