// Farside page — the one place to change when the real files and releases land.
// Everything the page shows that Gokulan still has to supply is listed here, so each
// swap is a single edit. No image or download URL is hard-coded anywhere else.

// ---- Downloads --------------------------------------------------------------
// The release files do not exist yet. Leave this false and every button reads
// "Coming soon". Flip to true the day the files are uploaded; nothing else changes.
export const DOWNLOADS_LIVE = false;

export const RELEASE_BASE =
  "https://github.com/GokulanRatna/moon-tanks-download/releases/latest/download/";
export const REPO = "https://github.com/GokulanRatna/moon-tanks-download";
export const ISSUES = REPO + "/issues";

// One row per build. `os` is what the browser must look like for this to be the
// visitor's own system. Mac ships twice because the browser can't tell M-series
// from Intel, so both are always offered. iPhone has no build yet.
export const downloads = [
  { os: "windows", label: "Windows",          file: "Farside-Windows.zip",      note: "Windows 10 or 11" },
  { os: "mac",     label: "Mac, M1 or newer",  file: "Farside-Mac-M-series.zip", note: "Macs from late 2020 on" },
  { os: "mac",     label: "Mac, Intel",        file: "Farside-Mac-Intel.zip",   note: "Older Intel Macs" },
  { os: "android", label: "Android",           file: "Farside-Android.apk",     note: "Phones from the last few years" },
];

// ---- Pictures ---------------------------------------------------------------
// While PLACEHOLDER is true every image wears a small "Placeholder" tag and is a
// stand-in pulled from the game's own screenshots. When the real files are in
// img/ under these names, set it to false. w/h are the FINAL sizes, used to
// reserve space so nothing jumps as images load. kind "art" is always captioned
// as concept art and never shown as a screenshot.
export const PLACEHOLDER = false;

export const media = {
  banner: { file: "banner.jpg", w: 1672, h: 836, kind: "art",
    alt: "A smuggler's tank parked on the rim of a quarry, looking down on a domed city with a cable rising from it into black sky" },
  jump: { file: "shot-jump.jpg", w: 1600, h: 900, kind: "screenshot",
    alt: "The striped tank jumping off the Moon on four thrusters" },
  hide: { file: "shot-hide.jpg", w: 1600, h: 900, kind: "screenshot",
    alt: "The tank parked cold in shadow below a ridge while a purple patrol drives past in the sun" },
  foot: { file: "shot-foot.jpg", w: 1600, h: 900, kind: "screenshot",
    alt: "The driver on foot at the bottom of the ladder up a tall teal ship" },
  orbit: { file: "shot-orbit.jpg", w: 1600, h: 900, kind: "screenshot",
    alt: "The tank in orbit above the Moon, with its ship coming to meet it" },
  three: { file: "art-three.jpg", w: 1672, h: 941, kind: "art",
    alt: "A mechanic, her father and a big man in a purple suit sitting on a case with their helmets off, talking" },
  port: { file: "art-port.jpg", w: 1672, h: 941, kind: "art",
    alt: "A space station with two lit rings at the top of a cable, a passenger car arriving from the Moon below" },
  tankfight: { file: "art-tankfight.jpg", w: 1672, h: 941, kind: "art",
    alt: "The striped tank in mid-leap, firing down at two purple tanks" },
  steal: { file: "art-steal.jpg", w: 1672, h: 941, kind: "art",
    alt: "Someone climbing the ladder of a purple patrol boat while two soldiers walk away" },
  pickup: { file: "art-pickup.jpg", w: 1672, h: 941, kind: "art",
    alt: "A tank in orbit and a cargo ship with its door open, somebody inside waving it in" },
  tube: { file: "art-tube.jpg", w: 1672, h: 941, kind: "art",
    alt: "The tank creeping through a huge lava tube, sunlight falling through a hole in the roof" },
  soldiers: { file: "art-soldiers.jpg", w: 1672, h: 941, kind: "art",
    alt: "Three soldiers in purple armour caught by surprise on the Moon" },
  title: { file: "art-title.jpg", w: 1600, h: 800, kind: "art",
    alt: "The word Farside cut in half by a shot from a teal tank on the Moon" },
  fight: { file: "art-fight.jpg", w: 1600, h: 900, kind: "art",
    alt: "The tank lifting off on its thrusters as a missile breaks up beside it and something explodes behind" },
  wheel: { file: "art-wheel.jpg", w: 1671, h: 941, kind: "art",
    alt: "The mechanic and the big man leaning on a workbench over a tank wheel, looking at each other" },
  shipfight: { file: "art-shipfight.jpg", w: 1670, h: 941, kind: "art",
    alt: "A teal ship firing its railgun through a purple patrol boat while its small guns tear up an incoming missile" },
  icon: { file: "icon.png", w: 1024, h: 1024, kind: "icon",
    alt: "Farside icon: a tank firing across a Moon" },
};
