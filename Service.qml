import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.Mpris
import "Model.js" as Model
import "Bridge.js" as Bridge

// Watches MPRIS for the current track and keeps one matching Ultimate Guitar
// tab loaded for it. Lives in the service plugin so a lookup happens once per
// song no matter how many monitors show the bar widget.
Item {
  id: root

  Component.onCompleted: Bridge.publish(root)
  Component.onDestruction: Bridge.clear(root)

  // Which instrument the reader is pointed at. Owned by the panel, which
  // persists it; the bar widget seeds it from settings at startup.
  property string instrument: "guitar"

  // Raised by IPC so a keybind can drive the panel the widget owns.
  signal toggleRequested()
  signal openRequested()
  signal closeRequested()

  // Mirrored back by the widget so `status` reports whether the panel is up.
  property bool panelOpen: false

  // The helper ships next to this file, so the plugin works the same whether
  // it was installed by `omarchy plugin add` or symlinked from a checkout.
  readonly property string helperPath: {
    var url = String(Qt.resolvedUrl("bin/ug-tabs"))
    return url.indexOf("file://") === 0 ? url.substring(7) : url
  }
  // Called explicitly rather than through the shebang: the shell inherits a
  // PATH where `python3` may be a version manager's shim.
  readonly property string python: "/usr/bin/python3"
  // The helper prints at most this much; bin/ug-tabs holds the same figure.
  // Whatever it prints passes through `head` first, so the shell never
  // collects more than this even if the helper misbehaves.
  readonly property int maxOutputBytes: 2 * 1024 * 1024
  // One deadline for a whole helper run, on top of its per-read socket
  // timeouts (see Model.helperInvocation).
  readonly property int helperTimeoutSeconds: 45

  // --- what is playing -----------------------------------------------------

  readonly property var players: Mpris.players ? Mpris.players.values : []
  readonly property var activePlayer: chooseActivePlayer()
  readonly property bool hasMedia: activePlayer !== null && title !== ""
  readonly property string title: activePlayer ? String(activePlayer.trackTitle || "") : ""
  readonly property string artist: activePlayer ? String(activePlayer.trackArtist || "") : ""
  readonly property string artUrl: activePlayer ? String(activePlayer.trackArtUrl || "") : ""
  // What the reader's cover loads: never the player's URL itself, which Qt
  // would download without a size limit. See Artwork.qml.
  readonly property string artSource: artwork.source
  readonly property string trackKey: hasMedia ? artist + " " + title : ""
  readonly property string nowPlaying: {
    if (!hasMedia) return ""
    return artist ? artist + " \u2014 " + title : title
  }

  function isProxy(player) {
    if (!player) return false
    var dbus = String(player.dbusName || "").toLowerCase()
    return dbus.indexOf("playerctld") !== -1
      || String(player.desktopEntry || "").toLowerCase() === "playerctld"
  }

  function isCandidate(player) {
    return !!(player && player.playbackState !== MprisPlaybackState.Stopped && player.trackTitle)
  }

  function chooseActivePlayer() {
    var fallback = null
    for (var i = 0; i < players.length; i++) {
      var player = players[i]
      if (!isCandidate(player)) continue
      if (player.isPlaying && !isProxy(player)) return player
      if (!fallback) fallback = player
    }
    return fallback
  }

  // --- lookup state --------------------------------------------------------

  // idle | searching | loading | ready | empty | error
  property string lookupState: "idle"
  property var tab: null
  property var versions: []
  property string errorText: ""

  readonly property bool busy: lookupState === "searching" || lookupState === "loading"
  // Both arrive from Ultimate Guitar's page state and end up behind controls
  // labelled as Ultimate Guitar links, so they are validated before anything
  // can offer them. A URL naming anywhere else comes back empty, which hides
  // the control rather than opening a remote-chosen destination under a
  // trusted label.
  readonly property string tabUrl: Model.externalUrl(tab ? tab.url : "")
  readonly property string officialUrl: Model.externalUrl(tab && tab.official ? tab.official.url : "")
  readonly property bool hasOfficial: officialUrl !== ""
  readonly property string searchUrl: hasMedia ? Model.searchPageUrl(artist, title) : ""

  // Every lookup carries the serial it started under; a track change bumps the
  // serial so results for the previous song are dropped instead of flashing up.
  property int serial: 0
  property int searchSerial: -1
  property int tabSerial: -1
  property var pendingQueries: []
  property bool bypassCache: false

  onTrackKeyChanged: {
    serial++
    tab = null
    versions = []
    errorText = ""
    debounce.stop()
    // With the reader closed nothing is sent: see Model.wantsLookup.
    lookupState = Model.stateAfterTrackChange(hasMedia, panelOpen)
    if (lookupState === "searching") debounce.restart()
  }

  // Opening the reader is what looks the track up. Results the helper has
  // cached come back without asking Ultimate Guitar.
  onPanelOpenChanged: if (Model.wantsLookup(hasMedia, panelOpen, lookupState)) startLookup()

  // Switching instrument re-picks for the song already playing rather than
  // waiting for the next one; with the reader closed, when it next opens.
  onInstrumentChanged: {
    if (!hasMedia) return
    if (panelOpen) startLookup()
    else forget()
  }

  // Drops what is shown for the current track, so opening the reader looks
  // it up again.
  function forget() {
    serial++
    tab = null
    versions = []
    errorText = ""
    debounce.stop()
    lookupState = "idle"
  }

  // Skipping through a playlist should cost one lookup, not one per track.
  Timer {
    id: debounce
    interval: 900
    onTriggered: root.startLookup()
  }

  function startLookup() {
    // A debounce that ends after the reader closed waits for it to open again.
    if (!hasMedia || !panelOpen) {
      lookupState = "idle"
      return
    }
    serial++
    errorText = ""
    lookupState = "searching"
    pendingQueries = Model.searchQueries(artist, title)
    nextSearch()
  }

  function refresh() {
    if (!hasMedia) return
    bypassCache = true
    // Closed: looked up again, past the cache, when the reader opens.
    if (panelOpen) startLookup()
    else forget()
  }

  // The query and the tab URL both name the song, so they go to the helper
  // in its environment, never on its command line (see Model.helperInvocation).
  function runHelper(proc, action, value) {
    var run = Model.helperInvocation({
      python: python,
      helper: helperPath,
      action: action,
      value: value,
      noCache: bypassCache,
      maxOutputBytes: maxOutputBytes,
      timeoutSeconds: helperTimeoutSeconds
    })
    proc.running = false
    proc.command = run.command
    proc.environment = run.environment
    Qt.callLater(function () { proc.running = true })
  }

  function nextSearch() {
    if (!pendingQueries.length) {
      lookupState = "empty"
      return
    }
    var query = pendingQueries[0]
    pendingQueries = pendingQueries.slice(1)
    searchSerial = serial
    runHelper(searchProc, "search", query)
  }

  function loadTab(url) {
    url = Model.externalUrl(url)
    if (!url) return
    tabSerial = serial
    lookupState = "loading"
    runHelper(tabProc, "tab", String(url))
  }

  function parsePayload(raw) {
    return Model.parseHelperOutput(raw, maxOutputBytes)
  }

  function fail(message) {
    errorText = String(message || "Something went wrong")
    lookupState = "error"
  }

  function handleSearch(raw) {
    if (searchSerial !== serial) return
    var payload = parsePayload(raw)
    if (!payload) {
      fail("Could not run the tab fetcher. Is " + python + " present?")
      return
    }
    if (!payload.ok) {
      fail(payload.error)
      return
    }
    var best = Model.pickBest(payload.results, artist, title, instrument)
    if (!best) {
      // The tidied query found nothing; the verbatim one may still land.
      if (pendingQueries.length) nextSearch()
      else lookupState = "empty"
      return
    }
    loadTab(best.url)
  }

  function handleTab(raw) {
    if (tabSerial !== serial) return
    bypassCache = false
    var payload = parsePayload(raw)
    if (!payload) {
      fail("Could not run the tab fetcher. Is " + python + " present?")
      return
    }
    if (!payload.ok) {
      fail(payload.error)
      return
    }
    tab = payload.tab
    versions = Model.renderableVersions(payload.tab ? payload.tab.versions : [], instrument)
    lookupState = tab && tab.content ? "ready" : "empty"
  }

  // Fetched only while the reader is up, the only place the cover shows.
  Artwork {
    id: artwork
    url: root.artUrl
    active: root.panelOpen
  }

  Process {
    id: searchProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.handleSearch(text)
    }
  }

  Process {
    id: tabProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.handleTab(text)
    }
  }

  // --- opening pages -------------------------------------------------------

  // Checked again here so no future caller can reach the browser with a URL
  // that has not been through the guard. Only ever on an explicit click: the
  // URL names the song, and opening a link in the browser puts it on the
  // browser's command line, as any link the user opens does.
  function openUrl(url) {
    var safe = Model.externalUrl(url)
    if (!safe) return false
    Quickshell.execDetached(["omarchy-launch-browser", safe])
    return true
  }

  // Official tabs are Guitar Pro-style binaries played by Ultimate Guitar's own
  // web player, so they open in the browser, where the user's Pro session lives.
  function openOfficial() { return openUrl(officialUrl) }
  function openCurrent() { return openUrl(tabUrl) }
  function openSearch() { return openUrl(searchUrl) }

  function statusObject() {
    return {
      playing: hasMedia,
      artist: artist,
      title: title,
      state: lookupState,
      panelOpen: panelOpen,
      url: tabUrl,
      official: officialUrl,
      type: tab ? String(tab.type || "") : "",
      instrument: instrument,
      versions: versions.length,
      error: errorText
    }
  }

  IpcHandler {
    target: "crmne.ultimate-guitar"

    function status(): string {
      return JSON.stringify(root.statusObject())
    }

    function refresh(): string {
      root.refresh()
      return "ok"
    }

    function toggle(): string {
      root.toggleRequested()
      return "ok"
    }

    function show(): string {
      root.openRequested()
      return "ok"
    }

    function hide(): string {
      root.closeRequested()
      return "ok"
    }

    function open(): string {
      return root.openCurrent() ? "ok" : "unhandled"
    }

    function official(): string {
      return root.openOfficial() ? "ok" : "unhandled"
    }
  }
}
