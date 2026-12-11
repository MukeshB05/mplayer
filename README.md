# Dreamly5 Music Player

Premium responsive music-player website built with HTML, CSS and JavaScript.

## Run locally
1. Extract the ZIP.
2. Open the folder in VS Code.
3. Start `index.html` with Live Server (recommended), or serve the folder with a static web server.

## API services
- Music: `https://dreamly5api-three.vercel.app/api/`
- Lyrics: `https://lrclib.net/api/`
- Artwork fallback: `https://itunes.apple.com/search`

## Features
- Responsive premium dark interface and light-theme toggle
- HTML5 audio playback, seeking, volume, next/previous, shuffle and repeat
- Search, recommendations and trending sections
- Liked songs and recently played saved in browser localStorage
- Expanded now-playing screen and lyrics lookup
- Download quality selector for Best Available, 128, 192, 320 kbps and FLAC
- Download controls in the bottom player and expanded player

## Important audio-quality behavior
Download choices are enabled only when the selected song's API response contains a matching quality URL in `downloadUrl`, `download_url`, `audioUrl`, or `media_url` entries. The player does not transcode audio or invent higher bitrates. If the API returns only one generic audio URL, it is exposed as Best Available; the 128/192/320/FLAC options remain unavailable. Actual format and bitrate depend on the source file. Browser cross-origin download behavior also depends on the audio host's CORS and response headers.

## API route note
The frontend currently tries these music routes:
- `search/songs?query=...`
- `songs/{id}`
- `songs/{id}/suggestions?limit=10`

Verify the exact routes and response fields against your deployed API documentation. The API must provide playable, authorized audio URLs and allow browser CORS requests. This player does not bypass DRM or provider restrictions.

## Deployment
Upload `index.html`, `styles.css`, `app.js` and `README.md` to Vercel or Cloudflare Pages. No build step is required.
