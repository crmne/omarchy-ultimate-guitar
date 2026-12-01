# Ultimate Guitar Tabs for Omarchy

Whatever is playing, its tab is one click away in the bar.

The widget picks up whatever you are playing and, when you open the reader,
finds the best-rated tab for it on Ultimate Guitar and renders it right in the
shell: chords colored, columns
aligned, with auto-scroll for when both your hands are on the guitar.

https://github.com/user-attachments/assets/5707ef71-4145-4ad7-be4e-b41d56e6759e

Music in the film: "What Child Is This? (Greensleeves)", played by Derek K. Miller, [CC BY 2.5 Canada](https://creativecommons.org/licenses/by/2.5/ca/).

![The guitar icon in the Omarchy bar with the tab reader open beneath it, showing an invented song and tab](preview.png)

The screenshot shows the actual widget and reader with a made-up song: the
artist, the title, the tab and the cover are invented for it.

`guitar icon` · `song + artist` · `instrument picker` · `version switcher` · `auto-scroll` · `text size`

## Why

I play guitar in the gaps, usually while a coding agent is off doing something.
The tab for whatever is already playing should be right there in the bar, not
three clicks and a browser tab away, because that gap is exactly where the
looking-it-up cost stops you from picking the guitar up at all.

It earns its keep when friends come over too. Somebody puts something on, and
the tab is up before anyone asks for it. That is why the version switcher and
the text size sit in the panel: the person reading is not always the person at
the keyboard.

## Install

```bash
omarchy plugin add https://github.com/crmne/omarchy-ultimate-guitar.git --enable --yes
omarchy bar move crmne.ultimate-guitar --section right --before omarchy.tray
```

## Requirements

- Omarchy Quattro with its Quickshell-based shell.
- Any media player that tells the desktop what it is playing (the standard
  MPRIS interface, which nearly all of them speak).
- `/usr/bin/python3` for the fetch and album-art helpers. No extra packages, no
  account.

## Using it

| Action | What it does |
|---|---|
| left click | open the tab reader |
| right click | open the tab on ultimate-guitar.com |
| middle click | look the song up again, ignoring the cache (the next time the reader opens, if it is closed) |

Inside the reader: pick the instrument, pick another version, start auto-scroll
and set its speed, or step the text size up and down. Scrolling by hand stops
auto-scroll. The instrument, text size, scroll speed, and whether the reader was
expanded are remembered in
`~/.local/state/omarchy/settings/ultimate-guitar.json`.

The reader opens compact; the button in its header gives the tab more room.
Bar settings expose the starting instrument, the expanded size, and whether the
widget hides when nothing is playing.

## Instruments

The picker covers everything Ultimate Guitar serves as text: guitar tab, guitar
chords, bass, ukulele, and drums. Pick one and it sticks, so the next song comes
up on the same instrument.

A search returns every type at once, so switching instrument costs no extra
request -- it only changes which result is picked. Plenty of songs have never
been tabbed for bass or drums; those fall back to guitar rather than showing an
empty panel, and the header names the type you actually got.

## Official tabs

Ultimate Guitar's *Official* tabs are not text. They are Guitar Pro-style
binaries that only Ultimate Guitar's own interactive player can render, so the
reader cannot show them. When a song has one, the reader shows an **Official tab
available** button that opens it in your browser, where your Ultimate Guitar
session already is. Everything else -- Chords, Tabs, Bass, Ukulele, Drums -- is
plain text and renders in the shell.

## IPC

```bash
omarchy-shell crmne.ultimate-guitar status     # what is playing and what was found
omarchy-shell crmne.ultimate-guitar toggle     # open or close the reader
omarchy-shell crmne.ultimate-guitar show       # open the reader
omarchy-shell crmne.ultimate-guitar hide       # close the reader
omarchy-shell crmne.ultimate-guitar refresh    # look the song up again
omarchy-shell crmne.ultimate-guitar open       # open the tab in the browser
omarchy-shell crmne.ultimate-guitar official   # open the official tab in the browser
```

Bind `toggle` to a key in `~/.config/hypr/bindings.conf` to summon the reader
without reaching for the bar.

## Remove

```bash
omarchy plugin remove crmne.ultimate-guitar --yes
```

## Development

Put or link this repository at `~/.config/omarchy/plugins/crmne.ultimate-guitar`
and run:

```bash
omarchy-shell shell rescanPlugins
omarchy plugin enable crmne.ultimate-guitar --section right --before omarchy.tray
```

Saving any file under `~/.config/omarchy/plugins/` reloads the plugin.

The fetch helper is usable on its own, which is the quickest way to see what the
shell is working with:

```bash
bin/ug-tabs search "artist song"
bin/ug-tabs tab https://tabs.ultimate-guitar.com/tab/...
```

Matching, ranking, and rendering live in `Model.js` as pure functions, and the
fetch and album-art helpers have their own tests:

```bash
node --test tests/*.test.js
python3 -m unittest discover -s tests
```

Tab URLs and redirects come from remote page state, so they are treated as input
rather than as addresses. Only `https` on `ultimate-guitar.com` and its
subdomains is fetched, every redirect hop is re-checked and its body never
read, and the same guard runs before any URL is handed to the browser, so a
control labelled as an Ultimate Guitar link cannot open somewhere else. Pages
are size-limited before and after decompression, search results, versions and
tab text are capped, and the shell collects at most 2 MiB of the helper's
output.

Nothing is looked up while the reader is closed: a track that starts playing
is sent to Ultimate Guitar only when you open the reader, and opening it for a
song looked up before shows the cached tab without asking again.

The search query (artist and title) and the tab URL both name the song you are
playing, and any user on the machine can read a process's arguments. So the
shell runs the helper with only fixed words and flags on its command line
(`ug-tabs search` or `ug-tabs tab`) and hands the query or URL over in the
environment (`UG_TABS_QUERY`, `UG_TABS_URL`), which only you can read; the
helper removes them from its environment on start. Each run has one overall
deadline of 45 seconds, enforced by `timeout`, on top of the helper's
per-read network timeouts, and the shell text around it is fixed, with
nothing from the player or the network in it. The one place a song reaches a
command line is when you click to open a page: the Ultimate Guitar URL is
handed to `omarchy-launch-browser`, as any link you open is.

The cover in the reader header never reaches Qt as a URL. Given an `https`
URL, Qt's `Image` holds the whole response in memory before decoding it, so a
cover server answering with something huge could exhaust the memory of the
shell and every widget in it. Instead, while the reader is open, the plugin
runs `/usr/bin/python3` with `bin/artwork`, which downloads the cover the
player advertises with a hard limit of 16 MiB and 20 seconds, refusing it as
soon as either is passed, and the reader loads it from a private cache under
`~/.cache/omarchy/ultimate-guitar/artwork` (the 64 most recent covers, up to 64 MiB in
all). Only `https` is followed, with every redirect re-checked and its body
never read, and the cover URL travels in the helper's environment
(`ARTWORK_URL`), not on its command line.

The player chooses where its cover lives, so the helper connects only to
public internet addresses. A cover on this machine or on a local or private
network (loopback, private and link-local ranges, carrier-grade NAT and the
like) is refused before any connection is made, on every redirect hop, and the
address checked is the one connected to. Proxy settings are not used for
covers, since a proxy would make that connection instead.

A small file can still cost a lot to decode: a PNG of a few kilobytes can
declare billions of pixels, or carry compressed text and colour profiles that
inflate to gigabytes. So the helper hands Qt only a PNG or JPEG no larger than
3072 pixels a side, rewritten with just what draws the picture: text, colour
profiles, EXIF, comments and other metadata are dropped, and a PNG whose pixel
data inflates to more than its size needs is refused. Covers the player keeps
on disk (`file://`), often saved by a browser from a web page, go through the
same check into the same cache once they are regular files within 16 MiB, so
Qt only ever opens the helper's own copy, never the player's path. Anything
else, including GIF, WebP and larger pictures, shows no cover.

`preview.png` is rendered by `tools/capture/render-preview.py` from the
production QML, on a made-up desktop: a stock theme's wallpaper under a
stand-in for the Omarchy bar, with the widget in it and the reader open. It
feeds the service a fixture player and tab (`tools/capture/fixtures.json`,
`tools/capture/cover.svg`) through its real handlers, and never reads a media
player or touches the network. It needs a running Wayland session, since the
desktop is shown for a few seconds as a layer-shell surface that never takes
the keyboard, and it fails on any QML error. It also runs the production
helper command through Quickshell against a stand-in helper and checks that
the query arrives in the environment and on no command line.

Responses are cached under `~/.cache/omarchy/ultimate-guitar` -- searches for
six hours, tabs for a week. Pass `--no-cache` to bypass it. The cache directory
is private to you, entries are read without following symlinks or waiting on
anything that is not a regular file, and they are written to a private
temporary file and renamed into place.

## License

MIT. Tabs belong to their contributors and to Ultimate Guitar; this plugin only
displays the public pages their site already serves.
