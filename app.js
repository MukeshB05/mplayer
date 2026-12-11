// Dreamly5 Music Player — API adapter + HTML5 audio playback
const MUSIC_API_BASE_URL = "https://dreamly5api-three.vercel.app/api/";
const LYRICS_API_BASE_URL = "https://lrclib.net/api/";
const ART_API_BASE_URL = "https://itunes.apple.com/search";
const API_BASE = MUSIC_API_BASE_URL;
const API = {
  // If your deployment uses different route names, edit only these paths.
  searchSongs: q => `search/songs?query=${encodeURIComponent(q)}`,
  trending: () => `search/songs?query=trending`,
  recommendations: () => `search/songs?query=`,
  suggestions: id => `songs/${encodeURIComponent(id)}/suggestions?limit=10`,
  lyrics: id => `songs/${encodeURIComponent(id)}/lyrics`
};

const $ = id => document.getElementById(id);
const audio = $("audio");
let queue = [], currentIndex = -1, isShuffle = false, repeatMode = 0;
let liked = JSON.parse(localStorage.getItem("d5-liked") || "[]");
let recent = JSON.parse(localStorage.getItem("d5-recent") || "[]");
let toastTimer;

function notify(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2300)}
function cleanText(v){return String(v??"").replace(/<[^>]*>/g,"").trim()}
function first(...vals){return vals.find(v=>v!==undefined&&v!==null&&v!=="")}
function normalizeSong(raw){
  const s=raw?.song||raw?.track||raw||{};
  const artists=s.artists?.primary||s.artists?.all||s.artists||s.artist||s.primaryArtists||s.singers||"";
  const artist=Array.isArray(artists)?artists.map(a=>cleanText(a.name||a)).filter(Boolean).join(", "):cleanText(artists);
  const images=s.image||s.images||s.album?.image||[];
  const image=Array.isArray(images)?(images.find(x=>x.quality==="500x500")||images[images.length-1])?.url||images[images.length-1]?.link:images?.url||images;
  const urls=s.downloadUrl||s.download_url||s.audioUrl||s.media_url||[];
  const qualityUrls={};
  const addQuality=(label,url)=>{if(url)qualityUrls[label]=url};
  const qualityLabel=value=>{const q=String(value||"").toLowerCase().replace(/\s/g,"");if(/flac|lossless/.test(q))return "flac";const n=q.match(/(128|192|256|320)/);return n?n[1]:/high|hq/.test(q)?"320":/medium/.test(q)?"192":/low|standard/.test(q)?"128":""};
  if(Array.isArray(urls))urls.forEach(item=>{if(typeof item==="string")return;const url=item?.url||item?.link||item?.downloadUrl;addQuality(qualityLabel(item?.quality||item?.bitrate||item?.format),url)});
  else if(urls&&typeof urls==="object")Object.entries(urls).forEach(([key,value])=>addQuality(qualityLabel(key),typeof value==="string"?value:(value?.url||value?.link)));
  const audioUrl=Array.isArray(urls)?(urls.find(x=>typeof x==="object"&&/320|high|medium/i.test(String(x.quality||x.bitrate||"")))||urls[urls.length-1]):(typeof urls==="string"?urls:urls?.url||urls?.link)||s.url;
  const resolvedAudioUrl=typeof audioUrl==="string"?audioUrl:(audioUrl?.url||audioUrl?.link||audioUrl?.downloadUrl||"");
  if(resolvedAudioUrl&&!Object.keys(qualityUrls).length)addQuality("",resolvedAudioUrl);
  return {id:first(s.id,s.songId,s.perma_url,s.url),title:cleanText(first(s.name,s.title,s.song,"Unknown track")),artist:artist||cleanText(s.subtitle||s.description||"Unknown artist"),album:cleanText(s.album?.name||s.album||""),image:first(image,s.thumbnail,s.cover,""),audioUrl:resolvedAudioUrl,qualityUrls,duration:first(s.duration,s.more_info?.duration,""),raw:s};
}
function extractList(payload){
  if(Array.isArray(payload))return payload;
  const d=payload?.data??payload?.results??payload;
  if(Array.isArray(d))return d;
  for(const k of ["results","songs","tracks","items","data","top"])if(Array.isArray(d?.[k]))return d[k];
  return [];
}
async function apiGet(path){
  const res=await fetch(new URL(path,API_BASE),{headers:{Accept:"application/json"}});
  if(!res.ok)throw new Error(`API ${res.status} for ${path}`);
  return res.json();
}
async function apiFirst(paths){
  let last;
  for(const path of paths){try{return await apiGet(path)}catch(e){last=e}}
  throw last||new Error("No API route succeeded");
}
const artworkCache = new Map();
async function lookupArtwork(song){
  if(song.image)return song.image;
  const key=`${song.title}|${song.artist}`.toLowerCase();
  if(artworkCache.has(key))return artworkCache.get(key);
  try{
    const url=new URL(ART_API_BASE_URL);url.searchParams.set("term",`${song.title} ${song.artist}`);url.searchParams.set("entity","song");url.searchParams.set("limit","1");
    const response=await fetch(url,{headers:{Accept:"application/json"}});if(!response.ok)throw new Error(`Artwork API ${response.status}`);
    const data=await response.json();const artwork=data.results?.[0]?.artworkUrl100?.replace(/\d+x\d+bb\./,"600x600bb.")||"";
    if(artwork){song.image=artwork;artworkCache.set(key,artwork);return artwork;}
  }catch(error){console.warn("iTunes artwork lookup failed",error)}
  song.image="https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=500";return song.image;
}
async function getLyrics(song){
  const params=new URLSearchParams({track_name:song.title,artist_name:song.artist});
  if(song.album)params.set("album_name",song.album);
  const seconds=Number(song.duration);if(Number.isFinite(seconds)&&seconds>0)params.set("duration",String(seconds));
  try{
    let response=await fetch(`${LYRICS_API_BASE_URL}get?${params}`);
    if(response.ok){const data=await response.json();if(data?.plainLyrics||data?.syncedLyrics)return data;}
    response=await fetch(`${LYRICS_API_BASE_URL}search?${params}`);
    if(!response.ok)throw new Error(`LRCLIB ${response.status}`);
    const results=await response.json();return results.find(x=>x.syncedLyrics||x.plainLyrics)||null;
  }catch(error){console.warn("Lyrics lookup failed",error);return null;}
}
function showLyrics(song){
  const panel=$("lyricsPanel");panel.hidden=false;$("lyricsText").textContent="Loading lyrics…";
  getLyrics(song).then(data=>{
    if(!data){$("lyricsText").textContent="Lyrics not found for this track.";return;}
    const raw=data.syncedLyrics||data.plainLyrics||"Lyrics not available.";
    panel.dataset.synced=data.syncedLyrics||"";
    $("lyricsText").textContent=data.plainLyrics||raw.replace(/\[[^\]]+\]/g,"");
    if(data.syncedLyrics)syncLyrics();
  });
}
function syncLyrics(){
  const lines=$("lyricsPanel").dataset.synced;if(!lines)return;
  const timed=lines.split("\n").map(line=>{const m=line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/);return m?{time:Number(m[1])*60+Number(m[2]),text:m[3].trim()}:null}).filter(Boolean);
  let current=timed.filter(line=>line.time<=audio.currentTime).pop();if(current)$("lyricsText").textContent=timed.map(line=>(line===current?"▶ ":"")+line.text).join("\n");
}
async function loadHome(){
  try{
    const [reco,trend]=await Promise.all([
      apiFirst([API.recommendations(), "search/songs?query=arijit%20singh"]),
      apiFirst([API.trending(),"search/songs?query=latest%20hits"])
    ]);
    renderCards("recommendations",extractList(reco).map(normalizeSong).filter(x=>x.title).slice(0,5));
    renderTracks("trendingList",extractList(trend).map(normalizeSong).filter(x=>x.title).slice(0,8));
    $("apiDot").className="ok";$("apiStatus").textContent="Dreamly5 API connected";
  }catch(err){
    $("apiDot").className="err";$("apiStatus").textContent="API connection issue";
    $("recommendations").innerHTML='<div class="empty-state">Could not load music from the API. Check the API route configuration in app.js.</div>';
    $("trendingList").innerHTML='<div class="empty-state">No tracks loaded. Search for a song to try again.</div>';
    console.error("Dreamly5 API:",err);
  }
}
function renderCards(target,songs){
  const el=$(target);if(!songs.length){el.innerHTML='<div class="empty-state">No music found.</div>';return}
  el.innerHTML=songs.map((s,i)=>`<article class="music-card" data-index="${i}"><div class="cover-wrap"><img loading="lazy" src="${safe(s.image)}" alt=""><button class="card-play" aria-label="Play">▶</button></div><h3>${safe(s.title)}</h3><p>${safe(s.artist)}</p></article>`).join("");
  [...el.querySelectorAll(".music-card")].forEach((card,i)=>{card.addEventListener("click",()=>playFrom(songs,i));if(!songs[i].image)lookupArtwork(songs[i]).then(url=>{const img=card.querySelector("img");if(img)img.src=url})});
}
function renderTracks(target,songs){
  const el=$(target);if(!songs.length){el.innerHTML='<div class="empty-state">No tracks available.</div>';return}
  el.innerHTML=songs.map((s,i)=>`<div class="track-row" data-index="${i}"><span class="track-num">${String(i+1).padStart(2,"0")}</span><img loading="lazy" src="${safe(s.image)}" alt=""><div class="track-info"><b>${safe(s.title)}</b><span>${safe(s.artist)}</span></div><span class="track-duration">${formatTime(s.duration)}</span><button class="track-heart" title="Like">♡</button></div>`).join("");
  [...el.querySelectorAll(".track-row")].forEach((row,i)=>{row.addEventListener("click",e=>{if(!e.target.closest(".track-heart"))playFrom(songs,i)});row.querySelector(".track-heart").addEventListener("click",e=>{e.stopPropagation();toggleLike(s)})});
}
function safe(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function formatTime(v){if(!v)return "—";const n=Number(v);if(!Number.isFinite(n))return String(v);return `${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,"0")}`}
function currentSong(){return queue[currentIndex]||null}
function getDownloadUrl(song,quality){if(!song)return "";const urls=song.qualityUrls||{};if(quality!=="auto"&&urls[quality])return urls[quality];if(quality!=="auto")return "";return urls["320"]||urls.flac||urls["192"]||urls["128"]||song.audioUrl||""}
function syncQualityOptions(song){const available=song?.qualityUrls||{};["downloadQuality","expandedDownloadQuality"].forEach(id=>{const select=$(id);if(!select)return;const options=[...select.options];options.forEach(option=>{if(option.value==="auto")option.disabled=false;else option.disabled=!available[option.value]});if(select.value!=="auto"&&select.selectedOptions[0]?.disabled)select.value="auto"})}
function downloadCurrent(which="downloadQuality"){const song=currentSong();if(!song){notify("Choose a song first.");return}const quality=$(which)?.value||"auto";const url=getDownloadUrl(song,quality);if(!url){notify(quality==="auto"?"No downloadable audio URL was provided by the API.":`${quality.toUpperCase()} is not available for this track.`);return}const a=document.createElement("a");a.href=url;a.download=`${song.title} - ${song.artist}.${quality==="flac"?"flac":"mp3"}`;a.rel="noopener";document.body.appendChild(a);a.click();a.remove();notify(`Starting ${quality==="auto"?"best available":quality+" kbps"} download.`)}
function playFrom(list,index){queue=list.slice();currentIndex=index;playCurrent()}
async function playCurrent(){
  const s=queue[currentIndex];if(!s)return;
  setNowPlaying(s);
  if(!s.image)lookupArtwork(s).then(url=>{if(queue[currentIndex]===s){$("currentCover").src=url;$("expandedCover").src=url}});
  if(!s.audioUrl&&s.id){
    try{const data=await apiFirst([`songs/${encodeURIComponent(s.id)}`,`songs?id=${encodeURIComponent(s.id)}`]);const candidate=normalizeSong(data?.data||data);s.audioUrl=candidate.audioUrl||"";s.qualityUrls=candidate.qualityUrls||s.qualityUrls||{}}
    catch(e){console.warn("Song detail lookup failed",e)}
  }
  if(!s.audioUrl){notify("Audio URL missing for this track in the API response.");return}
  audio.src=s.audioUrl;audio.load();
  try{await audio.play();$("playBtn").textContent="Ⅱ";$("expandedPlay").textContent="Ⅱ"}
  catch(e){notify("Playback was blocked or the audio URL is unavailable.");console.error(e)}
  recent=[s,...recent.filter(x=>x.id!==s.id)].slice(0,30);localStorage.setItem("d5-recent",JSON.stringify(recent));
}
function setNowPlaying(s){
  syncQualityOptions(s);
  $("currentTitle").textContent=s.title;$("currentArtist").textContent=s.artist;$("currentCover").src=s.image;
  $("expandedTitle").textContent=s.title;$("expandedArtist").textContent=s.artist;$("expandedCover").src=s.image;
  $("likeCurrent").classList.toggle("liked",liked.some(x=>x.id===s.id));
}
function togglePlay(){if(!audio.src){if(queue.length)playCurrent();else notify("Choose a song first.");return}if(audio.paused)audio.play().then(()=>syncPlay(true)).catch(()=>notify("Unable to play this audio."));else{audio.pause();syncPlay(false)}}
function syncPlay(playing){$("playBtn").textContent=playing?"Ⅱ":"▶";$("expandedPlay").textContent=playing?"Ⅱ":"▶"}
function next(){if(!queue.length)return;if(isShuffle)currentIndex=Math.floor(Math.random()*queue.length);else currentIndex=(currentIndex+1)%queue.length;playCurrent()}
function previous(){if(audio.currentTime>3){audio.currentTime=0;return}if(!queue.length)return;currentIndex=(currentIndex-1+queue.length)%queue.length;playCurrent()}
function toggleLike(s){if(!s)return;const exists=liked.some(x=>x.id===s.id);liked=exists?liked.filter(x=>x.id!==s.id):[s,...liked];localStorage.setItem("d5-liked",JSON.stringify(liked));$("likeCurrent").classList.toggle("liked",!exists);$("likeCurrent").textContent=exists?"♡":"♥";notify(exists?"Removed from Liked Songs":"Added to Liked Songs")}
async function search(q){
  if(!q.trim())return;
  $("content").innerHTML=`<div class="welcome-row"><div><p class="eyebrow">SEARCH DREAMLY5</p><h1>Results for <em>${safe(q)}</em></h1><p class="muted">Songs from your music universe.</p></div></div><div class="track-list" id="searchResults"><div class="loading-card">Searching…</div></div>`;
  try{const data=await apiFirst([API.searchSongs(q),`search?query=${encodeURIComponent(q)}`]);const songs=extractList(data).map(normalizeSong).filter(s=>s.title);renderTracks("searchResults",songs);if(songs.length){queue=songs;notify(`${songs.length} tracks found`)}else $("searchResults").innerHTML='<div class="empty-state">No results found.</div>'}
  catch(e){$("searchResults").innerHTML='<div class="empty-state">Search endpoint did not respond. Check API.searchSongs in app.js.</div>';console.error(e)}
}
function showCollection(type){
  let songs=type==="liked"?liked:type==="recent"?recent:[];
  $("content").innerHTML=`<div class="welcome-row"><div><p class="eyebrow">YOUR MUSIC</p><h1>${type==="liked"?"Liked Songs":"Recently Played"}</h1><p class="muted">Saved in this browser.</p></div></div><div class="track-list" id="collectionList"></div>`;
  renderTracks("collectionList",songs);
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(n=>n.classList.remove("active"));b.classList.add("active");if(b.dataset.view==="home")location.reload();else if(b.dataset.view==="search"){$("searchInput").focus();$("content").innerHTML='<div class="welcome-row"><div><p class="eyebrow">FIND YOUR NEXT FAVOURITE</p><h1>Search <em>music.</em></h1><p class="muted">Search songs, albums and artists.</p></div></div><div class="empty-state">Type in the search bar above to get started.</div>'}else if(b.dataset.view==="liked"||b.dataset.view==="recent")showCollection(b.dataset.view);else notify("Your library is ready for saved collections.")}));
$("searchInput").addEventListener("keydown",e=>{if(e.key==="Enter")search(e.target.value)});
$("discoverBtn").addEventListener("click",()=>$("searchInput").focus());
$("refreshReco").addEventListener("click",loadHome);$("showTrending").addEventListener("click",()=>search("trending"));
$("quickGrid").addEventListener("click",e=>{const b=e.target.closest("[data-quick]");if(b)search(({trending:"trending",new:"latest new songs",albums:"top albums",artists:"popular artists"})[b.dataset.quick])});
$("playBtn").addEventListener("click",togglePlay);$("expandedPlay").addEventListener("click",togglePlay);$("nextBtn").addEventListener("click",next);$("expandedNext").addEventListener("click",next);$("prevBtn").addEventListener("click",previous);$("expandedPrev").addEventListener("click",previous);
$("shuffleBtn").addEventListener("click",()=>{isShuffle=!isShuffle;$("shuffleBtn").classList.toggle("active",isShuffle)});
$("repeatBtn").addEventListener("click",()=>{repeatMode=(repeatMode+1)%3;$("repeatBtn").classList.toggle("active",repeatMode>0);$("repeatBtn").textContent=repeatMode===2?"↻¹":"↻"});
$("likeCurrent").addEventListener("click",()=>toggleLike(queue[currentIndex]));
$("seekBar").addEventListener("input",e=>{if(audio.duration)audio.currentTime=(Number(e.target.value)/1000)*audio.duration});
$("volumeBar").addEventListener("input",e=>audio.volume=Number(e.target.value));audio.volume=.8;
audio.addEventListener("timeupdate",()=>{syncLyrics();if(audio.duration){$("seekBar").value=audio.currentTime/audio.duration*1000;$("currentTime").textContent=formatTime(audio.currentTime);$("duration").textContent=formatTime(audio.duration)}});
audio.addEventListener("ended",()=>{if(repeatMode===2){audio.currentTime=0;audio.play()}else if(repeatMode===1)playCurrent();else next()});
audio.addEventListener("play",()=>syncPlay(true));audio.addEventListener("pause",()=>syncPlay(false));
$("themeToggle").addEventListener("click",()=>{document.body.classList.toggle("light");localStorage.setItem("d5-theme",document.body.classList.contains("light")?"light":"dark")});
if(localStorage.getItem("d5-theme")==="light")document.body.classList.add("light");
$("expandPlayer").addEventListener("click",()=>{$("expandedPlayer").classList.add("open");$("expandedPlayer").setAttribute("aria-hidden","false")});
$("closeExpanded").addEventListener("click",()=>{$("expandedPlayer").classList.remove("open");$("expandedPlayer").setAttribute("aria-hidden","true")});
$("lyricsBtn").addEventListener("click",()=>{const song=queue[currentIndex];if(song)showLyrics(song);else notify("Play a song first to view lyrics.")});
$("closeLyrics").addEventListener("click",()=>{$("lyricsPanel").hidden=true});
$("downloadBtn").addEventListener("click",()=>downloadCurrent("downloadQuality"));
$("expandedDownloadBtn").addEventListener("click",()=>downloadCurrent("expandedDownloadQuality"));
$("downloadQuality").addEventListener("change",e=>$("expandedDownloadQuality").value=e.target.value);
$("expandedDownloadQuality").addEventListener("change",e=>$("downloadQuality").value=e.target.value);
loadHome();
