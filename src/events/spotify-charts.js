// /spotifyplay: play one of Spotify's live charts (like Today's Top Hits)
// straight into the Lounge, without saving it as a user playlist.
// To save your own Spotify playlist instead, use /importspotify.
// Each song is matched on iTunes right before it plays (needsLookup).

import { fetchSpotifyPlaylist } from "./spotify-import.js";
import { startPlaylistPlayback } from "./playlist-player.js";

// Spotify's editorial playlists. Spotify updates these, we just read them.
export const SPOTIFY_CHARTS = {
  todays_top_hits: { label: "Today's Top Hits", id: "37i9dQZF1DXcBWIGoYBM5M" },
  top50_global: { label: "Top 50 - Global", id: "37i9dQZEVXbMDoHDwVN2tF" },
  top50_usa: { label: "Top 50 - USA", id: "37i9dQZEVXbLRQDuF5jeBp" },
  viral50_global: { label: "Viral 50 - Global", id: "37i9dQZEVXbLiRSasKsNU9" },
  rapcaviar: { label: "RapCaviar", id: "37i9dQZF1DX0XUsuxWHRQd" },
};

const MAX_SONGS = 50;
const CACHE_MS = 60 * 60 * 1000; // re-read Spotify at most once an hour per chart

const cache = new Map(); // playlistId -> { time, playlist }

async function getChart(playlistId) {
  const cached = cache.get(playlistId);
  if (cached && Date.now() - cached.time < CACHE_MS) {
    return cached.playlist;
  }

  const playlist = await fetchSpotifyPlaylist(playlistId);
  cache.set(playlistId, { time: Date.now(), playlist });
  return playlist;
}

// Turn Spotify tracks into the song format playlist-player.js expects.
function toPlayerSongs(tracks, limit) {
  const seen = new Set();
  const songs = [];

  for (const track of tracks) {
    const key = `${track.title} by ${track.artist}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    songs.push({
      trackName: track.title,
      artistName: track.artist,
      albumName: null,
      previewUrl: null,
      artworkUrl: null,
      trackViewUrl: null,
      needsLookup: true,
    });
  }

  return songs.slice(0, limit);
}

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function executeSpotifyPlay(interaction) {
  const chartKey = interaction.options.getString("chart") || "todays_top_hits";
  const shuffle = interaction.options.getBoolean("shuffle") ?? false;
  const chart = SPOTIFY_CHARTS[chartKey];

  let spotifyPlaylist;

  try {
    await interaction.editReply(`🔎 Getting the latest **${chart.label}** from Spotify...`);
    spotifyPlaylist = await getChart(chart.id);
  } catch (error) {
    console.error("Spotify chart fetch error:", error);
    return interaction.editReply("I couldn't reach Spotify right now. Please try again later.");
  }

  const tracks = shuffle ? shuffled(spotifyPlaylist.tracks) : spotifyPlaylist.tracks;
  const songs = toPlayerSongs(tracks, MAX_SONGS);

  if (songs.length === 0) {
    return interaction.editReply(`**${chart.label}** doesn't have any songs I can play right now.`);
  }

  return startPlaylistPlayback(interaction, {
    name: `Spotify: ${chart.label}`,
    songs,
  });
}
