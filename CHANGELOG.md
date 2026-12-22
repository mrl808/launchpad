# Changelog

## 0.9.4 (2026-12-22)

- VST3 plugins on Windows: instruments on pads, keys and in the sequencer, effects on a channel or on everything, with their own windows. They also play in exported MP3, WAV and UniPack files
- Plugins need a chosen sound card (Windows or ASIO). A plugin that crashes is turned off and the sound comes back
- Recorded piano and electric piano instead of synthesized ones, an optional acoustic drum kit, and five new instruments: upright bass, church organ, marimba, vibraphone and harp
- Four new games on the grid: Jumper (a side-scrolling platformer), Falling blocks, Ping-pong against the computer, and Snake
- ASIO: changing the card many times in a row in the driver's program is no longer taken for a failure
- When the card does stop, the app goes back to it by itself as soon as nothing is playing, and the message says plainly what you hear
- The project is now called launchpad-studio on GitHub

## 0.9.3 (2026-12-22)

- ASIO: changing the card or buffer in the driver's own program no longer switches you to the system output
- Your sound card choice is kept even when the card does not work for a moment, with the reason and a Try again button in the settings
- Messages are no longer hidden behind the settings window
- The close button stays visible when you scroll the settings

## 0.9.2 (2026-12-22)

- Saving to MP3, WAV and UniPack and analysing recordings no longer slow down the window
- Cancel stops an export at once
- Fixed a silent or incomplete file when saving right after opening a song
- The Apple Silicon version has now been started and tested on a Mac

## 0.9.1 (2026-12-22)

- Linux: AppImage, Ubuntu/Debian and Arch packages
- Mac: separate downloads for Apple Silicon and Intel
- The Apple Silicon version was built and checked, but has not been started on a real Mac yet
- The Mac blocks the program the first time: open System Settings, Privacy & Security, and choose Open Anyway
- Sound card choice that fits each system

## 0.9.0 (2026-12-22)

First test release of Launchpad Studio.

- Play, loop, sequence and record on a Launchpad, with ASIO output on Windows
- Import UniPack, MIDI and MP3/WAV, with automatic cutting, lights and difficulty
- Practice mode, light painting, timeline, games, MP3/WAV/UniPack export
- English, Polish, German, French and Japanese
- Start screen, program information and a question about updates at startup
- Sound card choice, sound test, Launchpad test and reconnecting
- Three pad looks, pad size, full screen for touch, whole grid on the computer keyboard

The entries below come from the original project.

<a name="0.2.0"></a>
## [0.2.0](https://gitlab.com/temamagic/launchpad/compare/v0.1.0...0.2.0)

> 2023-09-23

### Feat

* preload audio samples to pads 

### Fix

* remember color only when first play (avoid cyan remember when playing already) 


<a name="v0.1.0"></a>
## [v0.1.0](https://gitlab.com/temamagic/launchpad/compare/v0.0.1...v0.1.0)

> 2023-09-22

### Chore

* CHANGELOG.md update 0.1.0 
* add autogen autotag & changelog, make 
* update readme 
* update readme 
* added mp3s for example (I hope they don't violate anyone's rights as an example) 
* added readme, changed some colors 

### Feat

* record mic on pads 
* support custom colors for pads from preset 

### Fix

* update readme, remove duplicate let targetCell 
* remember previous pad color after play 
* do not enable empty sample 


<a name="v0.0.1"></a>
## v0.0.1

> 2023-09-20

### Refactor

* squashed [feat: preloader samples by url
feat: animations
feat: works without midi
fix: improvements read all data id once and then work with map instead query select all times
fix: now audios is map note => audio. so we can prevent run same audio button twice
feat: add settings, async play, highlights, replaced single audio to multiple
refactor: now can't drop somewhere on some buttons with prevent default action
refactor: moved parts of code, add target midi device detection instead send to all outputs, added stop command and logo icon, added some control pads to table, wrong button now uses previous background instead set manual
feat: add base]

