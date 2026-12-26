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
export const PLACEHOLDER = true;

export const media = {
  banner: { file: "banner.png",     w: 2560, h: 1280, kind: "banner",
            alt: "A smuggler's tank on a small, round Moon under a low Sun" },
  jump:   { file: "shot-jump.png",  w: 1920, h: 1080, kind: "screenshot",
            alt: "The tank firing its thrusters on a long jump over lunar hills" },
  hide:   { file: "shot-hide.png",  w: 1920, h: 1080, kind: "screenshot",
            alt: "The tank gone cold behind a rock while a hunter passes overhead" },
  foot:   { file: "shot-foot.png",  w: 1920, h: 1080, kind: "screenshot",
            alt: "The driver out on foot beside a docked ship" },
  orbit:  { file: "shot-orbit.png", w: 1920, h: 1080, kind: "screenshot",
            alt: "The tank in orbit above the Moon, its ship rising to meet it" },
  art1:   { file: "art-1.png",      w: 1920, h: 1080, kind: "art",
            alt: "Concept art for Farside" },
  art2:   { file: "art-2.png",      w: 1920, h: 1080, kind: "art",
            alt: "Concept art for Farside" },
  art3:   { file: "art-3.png",      w: 1920, h: 1080, kind: "art",
            alt: "Concept art for Farside" },
  icon:   { file: "icon.png",       w: 1024, h: 1024, kind: "icon",
            alt: "Farside icon: a tank firing across a Moon" },
};
