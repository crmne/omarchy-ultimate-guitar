// Pure helpers for the Ultimate Guitar bar widget: turning MPRIS metadata into
// a usable search query, picking which of the ~50 results to show, and turning
// Ultimate Guitar's tab markup into Qt rich text.
//
// Kept free of QML types so `node --test tests/model.test.js` can exercise the
// matching and rendering rules directly.

// Types whose content is plain text we can render. "Pro" and "Official" tabs
// are Guitar Pro-style binaries driven by Ultimate Guitar's own player, and
// "Video" is a lesson link -- none of them have a text body to show.
var RENDERABLE_TYPES = ["Tabs", "Chords", "Bass Tabs", "Ukulele Chords", "Drum Tabs", "Power"]

// Junk MPRIS metadata carries that Ultimate Guitar's catalogue never has.
var BRACKETED_NOISE = /\s*[([][^)\]]*\b(remaster(ed)?|remix|live|acoustic|version|edit|mix|mono|stereo|deluxe|bonus|expanded|explicit|anniversary|feat\.?|featuring|with)\b[^)\]]*[)\]]/gi
var TRAILING_NOISE = /\s+-\s+.*\b(remaster(ed)?|radio edit|single version|album version|live|mono|stereo|re-?recorded|\d{4}\s+version)\b.*$/i
var FEATURING = /\s+[-(]?\s*\b(feat|ft|featuring)\b\.?\s+.*$/i

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019`]/g, "")
    // Ultimate Guitar spells out what players abbreviate: a track called
    // "Forty Six & 2" is filed as "Forty Six And 2".
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function cleanTitle(title) {
  var cleaned = String(title || "")
    .replace(BRACKETED_NOISE, "")
    .replace(TRAILING_NOISE, "")
    .replace(FEATURING, "")
    .trim()
  return cleaned || String(title || "").trim()
}

function cleanArtist(artist) {
  var cleaned = String(artist || "").replace(FEATURING, "").trim()
  return cleaned || String(artist || "").trim()
}

// Ultimate Guitar's title search matches "artist song" well, but MPRIS titles
// often carry remaster/version suffixes it has never heard of. Try the tidied
// query first and keep the verbatim one as a fallback.
function searchQueries(artist, title) {
  var queries = []
  var tidy = (cleanArtist(artist) + " " + cleanTitle(title)).trim()
  var verbatim = (String(artist || "") + " " + String(title || "")).trim()
  if (tidy) queries.push(tidy)
  if (verbatim && normalize(verbatim) !== normalize(tidy)) queries.push(verbatim)
  return queries
}

// What the reader can be pointed at, in the order the picker lists them. Each
// maps to the Ultimate Guitar types that count as that instrument, best first.
// These are exactly the types that carry a text body -- there is nothing to
// point at for piano or vocals, because those are Pro tabs.
var INSTRUMENTS = [
  { id: "guitar", label: "Guitar tab", types: ["Tabs", "Power"] },
  { id: "chords", label: "Guitar chords", types: ["Chords"] },
  { id: "bass", label: "Bass", types: ["Bass Tabs"] },
  { id: "ukulele", label: "Ukulele", types: ["Ukulele Chords"] },
  { id: "drums", label: "Drums", types: ["Drum Tabs"] }
]

// Accepts an id, the label shown in the picker, or the older tablature/chords
// wording, so a stored preference keeps working.
function normalizeInstrument(value) {
  var wanted = String(value || "").toLowerCase().trim()
  for (var i = 0; i < INSTRUMENTS.length; i++) {
    if (wanted === INSTRUMENTS[i].id || wanted === INSTRUMENTS[i].label.toLowerCase()) {
      return INSTRUMENTS[i].id
    }
  }
  if (wanted.indexOf("bass") !== -1) return "bass"
  if (wanted.indexOf("ukulele") !== -1) return "ukulele"
  if (wanted.indexOf("drum") !== -1) return "drums"
  if (wanted.indexOf("chord") !== -1) return "chords"
  return "guitar"
}

function instrumentFor(value) {
  var id = normalizeInstrument(value)
  for (var i = 0; i < INSTRUMENTS.length; i++) {
    if (INSTRUMENTS[i].id === id) return INSTRUMENTS[i]
  }
  return INSTRUMENTS[0]
}

function instrumentLabel(value) {
  return instrumentFor(value).label
}

// Ultimate Guitar's own type names do not read as English on their own:
// "Tabs" + " tab" is nonsense, and "Bass Tabs" is plural for one tab.
function typeLabel(type) {
  switch (String(type || "")) {
  case "Tabs": return "Guitar tab"
  case "Chords": return "Guitar chords"
  case "Bass Tabs": return "Bass tab"
  case "Ukulele Chords": return "Ukulele chords"
  case "Drum Tabs": return "Drum tab"
  case "Power": return "Power chords"
  case "Official": return "Official tab"
  }
  return safeDisplayText(type)
}

function typeWeight(type, instrument) {
  var candidate = String(type || "")
  if (RENDERABLE_TYPES.indexOf(candidate) === -1) return 0
  var chosen = instrumentFor(instrument).types.indexOf(candidate)
  if (chosen !== -1) return 100 - chosen * 10
  // Not the instrument that was asked for, but still readable. Plenty of songs
  // have never been tabbed for bass or ukulele, and a guitar tab beats an empty
  // panel; the type is named in the header, so the fallback is visible.
  if (candidate === "Tabs" || candidate === "Chords") return 5
  return 1
}

function looseMatch(left, right) {
  var a = normalize(left)
  var b = normalize(right)
  if (!a || !b) return false
  return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1
}

// A five-star tab with 3 votes is not better than a 4.8 with 40,000; weight the
// rating by how much of it we can believe.
function confidence(rating, votes) {
  var count = Math.max(0, Number(votes) || 0)
  return (Number(rating) || 0) * (count / (count + 25))
}

function scoreResult(result, artist, title, prefer) {
  if (!result) return -1
  var weight = typeWeight(result.type, prefer)
  if (!weight) return -1
  if (!looseMatch(result.song, cleanTitle(title))) return -1
  var score = weight * 1000 + confidence(result.rating, result.votes) * 100
  if (looseMatch(result.artist, cleanArtist(artist))) score += 10000
  if (result.verified) score += 25
  return score
}

function pickBest(results, artist, title, prefer) {
  var best = null
  var bestScore = -1
  var list = results || []
  for (var i = 0; i < list.length; i++) {
    var score = scoreResult(list[i], artist, title, prefer)
    if (score > bestScore) {
      best = list[i]
      bestScore = score
    }
  }
  return bestScore < 0 ? null : best
}

// Versions Ultimate Guitar lists for the tab we are showing, in the order the
// dropdown should present them: renderable ones first, best first.
function renderableVersions(versions, prefer) {
  var list = (versions || []).filter(function (version) {
    // A version pointing somewhere other than Ultimate Guitar could not be
    // fetched anyway, and must never reach the dropdown as something to open.
    return typeWeight(version.type, prefer) > 0 && isAllowedUrl(version.url)
  })
  return list.sort(function (a, b) {
    var delta = typeWeight(b.type, prefer) - typeWeight(a.type, prefer)
    if (delta !== 0) return delta
    return confidence(b.rating, b.votes) - confidence(a.rating, a.votes)
  })
}

// Text handed to shell components this plugin does not own, such as the bar
// tooltip and dropdown labels. Those render with QML's default, which sniffs a
// string for markup, so remote text reaching them could still load a resource
// even though every Text in this plugin's own panel is pinned to PlainText.
// Angle brackets are what makes Qt treat a string as rich text, so they go.
function safeDisplayText(value) {
  return String(value === null || value === undefined ? "" : value).replace(/[<>]/g, "")
}

function formatVotes(votes) {
  var count = Math.max(0, Number(votes) || 0)
  if (count >= 10000) return (count / 1000).toFixed(1).replace(/\.0$/, "") + "k"
  if (count >= 1000) return (count / 1000).toFixed(1) + "k"
  return String(count)
}

function formatRating(rating, votes) {
  if (!Number(rating)) return ""
  return "★" + (Number(rating).toFixed(1)) + " (" + formatVotes(votes) + ")"
}

function versionLabel(version) {
  if (!version) return ""
  var parts = []
  if (Number(version.version)) parts.push("Ver " + version.version)
  if (version.type) parts.push(safeDisplayText(version.type))
  var rating = formatRating(version.rating, version.votes)
  if (rating) parts.push(rating)
  return parts.join(" · ")
}

function metaLine(tab) {
  if (!tab) return ""
  var parts = []
  if (tab.type) parts.push(tab.type)
  if (Number(tab.version)) parts.push("Ver " + tab.version)
  var rating = formatRating(tab.rating, tab.votes)
  if (rating) parts.push(rating)
  if (tab.key) parts.push("Key " + tab.key)
  if (Number(tab.capo)) parts.push("Capo " + tab.capo)
  if (tab.tuningName && tab.tuningName !== "Standard") parts.push(tab.tuningName + " tuning")
  else if (tab.tuning) parts.push(tab.tuning)
  if (tab.difficulty) parts.push(tab.difficulty)
  return parts.join(" · ")
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

// Chord sheets and tablature both align on exact column positions, so every
// space has to survive as a non-breaking one and nothing may wrap.
function renderSegment(piece, isChord, chordColor) {
  if (!piece) return ""
  var body = escapeHtml(piece).replace(/ /g, "&nbsp;").replace(/\n/g, "<br/>")
  return isChord ? '<span style="color:' + chordColor + '">' + body + "</span>" : body
}

// Ultimate Guitar wraps chord names in [ch]...[/ch] and tablature blocks in
// [tab]...[/tab]. Chords become colored spans; the block markers just go away.
function renderTab(content, chordColor) {
  var text = String(content || "").replace(/\r\n/g, "\n")
  var markers = /\[(\/?)(ch|tab)\]/g
  var rendered = ""
  var depth = 0
  var cursor = 0
  var match
  while ((match = markers.exec(text)) !== null) {
    rendered += renderSegment(text.slice(cursor, match.index), depth > 0, chordColor)
    if (match[2] === "ch") depth = match[1] ? Math.max(0, depth - 1) : depth + 1
    cursor = markers.lastIndex
  }
  return rendered + renderSegment(text.slice(cursor), depth > 0, chordColor)
}

function plainTab(content) {
  return String(content || "").replace(/\[\/?(ch|tab)\]/g, "")
}

// One entry per line, so the reader can hand them to a ListView and lay out
// only the handful of lines actually on screen. Rendering a whole tab as a
// single rich text item costs seconds on long tablature, and Qt pays that cost
// again every time the popup is shown.
//
// Only lines that actually carry chords need rich text; plain tablature lines
// are far cheaper to lay out as plain text.
function tabLines(content, chordColor) {
  var raw = String(content || "").replace(/\r\n/g, "\n").split("\n")
  var lines = []
  for (var i = 0; i < raw.length; i++) {
    var hasChords = raw[i].indexOf("[ch]") !== -1
    lines.push({
      text: hasChords ? renderTab(raw[i], chordColor) : plainTab(raw[i]),
      rich: hasChords
    })
  }
  return lines
}

// Tabs only line up in a fixed-width face. Asking Qt for the "monospace"
// alias is not enough: fontconfig rules may match on the program name and hand
// Quickshell a proportional face for it (a shell font set that way is a
// legitimate setup). fc-match is its own program, so it resolves the alias as
// every terminal does, and the reader asks Qt for that family by name.
var MONOSPACE_ALIAS = "monospace"

function monospaceCommand() {
  return ["fc-match", "-f", "%{family[0]}", MONOSPACE_ALIAS]
}

// Programming fonts join "-|" and "|-" into single arrows, which turns a
// tab's bar lines into symbols that are not in it. Drawn as typed instead.
var TAB_FONT_FEATURES = { calt: 0, liga: 0, dlig: 0 }

// fc-match's answer, or the alias when it printed nothing usable.
function monospaceFamily(output) {
  var family = String(output === undefined || output === null ? "" : output).trim()
  if (!family || family.length > 128 || /[\u0000-\u001f\u007f,]/.test(family)) return MONOSPACE_ALIAS
  return family
}

// The widest line decides how far the reader can pan sideways. Tabs are
// monospaced, so the longest line is also the widest one.
function longestLine(content) {
  // Ultimate Guitar serves CRLF, and a stray carriage return both inflates the
  // count by one and confuses the metrics that size the panel.
  var lines = plainTab(content).replace(/\r\n/g, "\n").split("\n")
  var longest = ""
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].length > longest.length) longest = lines[i]
  }
  return longest
}

// Tab and official-tab URLs arrive from Ultimate Guitar's page state, and the
// panel hands them to the browser behind controls labelled as Ultimate Guitar
// links. A response naming somewhere else would turn those into an open
// redirect wearing a trusted label, so a URL is only handed on if it really is
// theirs. Mirrors the guard in bin/ug-tabs, which refuses to fetch anything
// else either.
// Anchored on purpose, and deliberately not a parser. Picking the host apart
// with string splits disagreed with the WHATWG parser browsers use: in
// `https://evil.example\\@ultimate-guitar.com/` a browser treats the backslash
// as a separator and goes to evil.example, while splitting on "@" reads the
// tail and calls it ours. Matching the whole URL against a strict shape leaves
// no authority to misread, since userinfo, backslashes, ports and whitespace
// simply fail to match.
var ALLOWED_URL = /^https:\/\/(?:[a-z0-9-]+\.)*ultimate-guitar\.com(?:\/[^\s]*)?$/i

function isAllowedUrl(url) {
  return ALLOWED_URL.test(String(url === null || url === undefined ? "" : url))
}

// The URL if it is safe to open, otherwise nothing, so a control bound to it
// disappears rather than presenting a link that goes somewhere else.
function externalUrl(url) {
  return isAllowedUrl(url) ? String(url) : ""
}

function searchPageUrl(artist, title) {
  var query = (cleanArtist(artist) + " " + cleanTitle(title)).trim()
  return "https://www.ultimate-guitar.com/search.php?search_type=title&value=" + encodeURIComponent(query)
}

// How the shell runs the fetch helper for one lookup: `action` is "search" or
// "tab", and `value` the query or the tab URL.
//
// The query names the artist and the song, and so does a tab URL, while a
// process's arguments are readable by every user on the machine
// (/proc/<pid>/cmdline). So the argument list carries only fixed words and
// flags, and the value travels in the environment, which only this user can
// read; the helper pops it from there.
//
// The shell text is a constant with numbers in it, never anything remote or
// from the player. `timeout` gives the whole run one deadline (the helper's
// own socket timeouts are per read, so a server trickling bytes could hold a
// lookup for much longer), and says so in the helper's JSON shape when it
// fires. `head` keeps what the shell collects bounded whatever happens.
var HELPER_ENV = { search: "UG_TABS_QUERY", tab: "UG_TABS_URL" }

// What is playing reaches Ultimate Guitar only when you open the reader,
// never because a track changed while it was closed. A track change with the
// reader closed leaves the lookup idle; opening the reader starts it.
function stateAfterTrackChange(hasMedia, panelOpen) {
  return hasMedia && panelOpen ? "searching" : "idle"
}

// Whether to search now: only for a track with no lookup yet, and only while
// the reader is open.
function wantsLookup(hasMedia, panelOpen, lookupState) {
  return !!hasMedia && !!panelOpen && lookupState === "idle"
}

function helperInvocation(options) {
  var action = options.action === "tab" ? "tab" : "search"
  var timedOut = JSON.stringify({ ok: false, code: "timeout",
    error: "Ultimate Guitar took too long to answer" })
  var script = "{ /usr/bin/timeout -k 2 " + Math.max(1, Math.floor(Number(options.timeoutSeconds) || 45))
    + " \"$@\" || [ $? -ne 124 ] || printf '%s\\n' '" + timedOut + "'; }"
    + " | /usr/bin/head -c " + (Math.floor(Number(options.maxOutputBytes) || 0) + 1)
  var command = ["/usr/bin/sh", "-c", script, "ug-tabs",
    String(options.python), String(options.helper)]
  if (options.noCache) command.push("--no-cache")
  command.push(action)
  var environment = {}
  environment[HELPER_ENV.search] = action === "search" ? String(options.value || "") : null
  environment[HELPER_ENV.tab] = action === "tab" ? String(options.value || "") : null
  return { command: command, environment: environment }
}

// What the fetch helper printed, as an object, or null when it printed nothing
// usable. Output past `limit` means the helper did not respect its own cap (the
// shell cuts it off one byte past it), so it is refused whole rather than
// parsed; results are trimmed to the most the helper ever sends.
var MAX_RESULTS = 60

function parseHelperOutput(raw, limit) {
  var text = String(raw || "")
  if (limit && text.length > limit)
    return { ok: false, error: "The tab fetcher returned more than any tab needs." }
  text = text.trim()
  if (!text) return null
  var payload
  try {
    payload = JSON.parse(text)
  } catch (error) {
    return null
  }
  if (!payload || typeof payload !== "object") return null
  if (Array.isArray(payload.results)) payload.results = payload.results.slice(0, MAX_RESULTS)
  return payload
}

if (typeof module !== "undefined") {
  module.exports = {
    RENDERABLE_TYPES: RENDERABLE_TYPES,
    normalize: normalize,
    cleanTitle: cleanTitle,
    cleanArtist: cleanArtist,
    searchQueries: searchQueries,
    INSTRUMENTS: INSTRUMENTS,
    normalizeInstrument: normalizeInstrument,
    instrumentFor: instrumentFor,
    instrumentLabel: instrumentLabel,
    typeLabel: typeLabel,
    typeWeight: typeWeight,
    looseMatch: looseMatch,
    confidence: confidence,
    scoreResult: scoreResult,
    pickBest: pickBest,
    renderableVersions: renderableVersions,
    formatVotes: formatVotes,
    formatRating: formatRating,
    versionLabel: versionLabel,
    metaLine: metaLine,
    safeDisplayText: safeDisplayText,
    isAllowedUrl: isAllowedUrl,
    externalUrl: externalUrl,
    escapeHtml: escapeHtml,
    renderTab: renderTab,
    plainTab: plainTab,
    tabLines: tabLines,
    longestLine: longestLine,
    MONOSPACE_ALIAS: MONOSPACE_ALIAS,
    monospaceCommand: monospaceCommand,
    monospaceFamily: monospaceFamily,
    TAB_FONT_FEATURES: TAB_FONT_FEATURES,
    searchPageUrl: searchPageUrl,
    HELPER_ENV: HELPER_ENV,
    stateAfterTrackChange: stateAfterTrackChange,
    wantsLookup: wantsLookup,
    helperInvocation: helperInvocation,
    parseHelperOutput: parseHelperOutput
  }
}
