//@ pragma OmarchyLoadPatch
// Renders the plugin on a made-up desktop for the README and marketplace
// images. The desktop is a full-screen layer holding the theme's wallpaper
// and a stand-in for the Omarchy bar, with the production widget in it; the
// reader opens beneath it, as a popup of that window, as on a real bar.
//
// The production BarWidget, TabView, Service and Model are copied next to
// this file by render-preview.py, which removes only the plumbing: the
// service's MPRIS source becomes a list this host fills with an invented
// player, and its helper runs are removed, so nothing is ever fetched. The
// invented tab goes in through the service's real handler.
//
// The pragma loads the plugin as Omarchy's shell does.
import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import qs.Commons as Commons

ShellRoot {
  id: shell

  readonly property string plugin: "file://" + Quickshell.env("UG_PREVIEW_PLUGIN")
  readonly property string outDir: Quickshell.env("UG_PREVIEW_OUT")
  readonly property string wallpaper: Quickshell.env("UG_PREVIEW_WALLPAPER") || ""
  property var fixtures: null

  FileView {
    path: Quickshell.env("UG_PREVIEW_FIXTURES")
    onLoaded: shell.fixtures = JSON.parse(text())
  }

  Loader { id: service; source: shell.plugin + "/Service.qml" }
  Loader { id: probe; source: shell.plugin + "/Probe.qml" }

  // ---- Stand-in for the bar the widget sits in.
  QtObject {
    id: fakeBar
    property string position: "top"
    property bool vertical: false
    property int barSize: Style.bar.sizeHorizontal
    property var activePopout: null
    property var clickTargets: []
    property color barForeground: Commons.Color.bar.text
    property color foreground: Commons.Color.bar.text
    property color background: Commons.Color.bar.background
    property color urgent: Commons.Color.urgent
    property bool foregroundAnimationEnabled: false
    property bool transparent: false
    property string fontFamily: Style.font.family
    property var shell: QtObject {
      property var barConfig: null
      property var pluginRegistry: null
      function serviceFor(id) { return service.item }
      function updateEntryInline(id, entry) { return true }
    }
    function run(command) {}
    function requestPopout(key) { activePopout = key }
    function releasePopout(key) { if (activePopout === key) activePopout = null }
    function targetBelongsToWindow(target, window) { return false }
    function switchPanelFrom(item, direction) { return false }
    function setCenterHoverRevealSuppressed(value) {}
    function showTooltip(item, text) {}
    function hideTooltip(item) {}
  }

  // A glyph in the bar, drawn the way Omarchy's status icons are.
  component BarGlyph: Text {
    property bool dim: false
    width: Style.bar.iconSlot
    height: fakeBar.barSize
    horizontalAlignment: Text.AlignHCenter
    verticalAlignment: Text.AlignVCenter
    color: Commons.Color.bar.text
    opacity: dim ? 0.5 : 1
    font.family: Style.font.family
    font.pixelSize: Style.bar.iconFont
  }

  // A layer-shell surface, so nothing on the desktop is retiled, and one
  // that never takes the keyboard.
  PanelWindow {
    id: desktop
    anchors { top: true; left: true; right: true; bottom: true }
    exclusionMode: ExclusionMode.Ignore
    color: Commons.Color.background
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
    WlrLayershell.namespace: "ultimate-guitar-preview"

    Item {
      id: desktopContent
      anchors.fill: parent

      Image {
        anchors.fill: parent
        source: shell.wallpaper ? "file://" + shell.wallpaper : ""
        fillMode: Image.PreserveAspectCrop
        asynchronous: false
        smooth: true
        mipmap: true
      }

      Rectangle {
        id: barStrip
        anchors { top: parent.top; left: parent.left; right: parent.right }
        height: fakeBar.barSize
        color: Commons.Color.bar.background

        Row {
          anchors { left: parent.left; leftMargin: Style.space(4); verticalCenter: parent.verticalCenter }
          BarGlyph { text: "\ue900"; font.family: "omarchy" }
          Repeater {
            model: 5
            BarGlyph {
              required property int index
              width: Style.space(20)
              text: index === 0 ? "\u{F14FB}" : String(index + 1)
              dim: index > 2
            }
          }
        }

        Text {
          anchors.centerIn: parent
          text: "Tuesday 14:32"
          color: Commons.Color.bar.text
          font.family: Style.font.family
          font.pixelSize: Style.font.body
        }

        Row {
          anchors { right: parent.right; rightMargin: Style.space(4); top: parent.top; bottom: parent.bottom }
          spacing: Style.space(6)

          Loader {
            id: widget
            height: parent.height
            width: item ? item.implicitWidth : 0
            active: !!service.item
            source: shell.plugin + "/BarWidget.qml"
            onLoaded: {
              item.settings = { hideWhenIdle: true, panelWidthPercent: 50, panelHeightPercent: 100 }
              item.bar = fakeBar
            }
          }

          Row {
            height: parent.height
            BarGlyph { text: "\u{F00AF}" }
            BarGlyph { text: "\u{F057E}" }
            BarGlyph { text: "\u{F05A9}" }
          }
        }
      }
    }
  }

  function popup() {
    var data = widget.item ? widget.item.data : []
    for (var i = 0; i < data.length; i++)
      if (data[i] && data[i].triggerMode !== undefined) return data[i]
    return null
  }
  function cardItem() {
    var p = popup()
    var card = p && p.contentItem.length ? p.contentItem[0] : null
    while (card && card.borderSpec === undefined) card = card.parent
    return card
  }

  // Grabs come out at the window's device scale, so as sharp as the screen.
  function grab(item, name, next) {
    item.grabToImage(function (result) {
      result.saveToFile(shell.outDir + "/" + name + ".png")
      next()
    })
  }

  // The production helper invocation, run by Quickshell's Process against a
  // stand-in helper that reports what reached it; render-preview.py checks it.
  function startProbe() { probe.item.start(Quickshell.env("UG_PREVIEW_PROBE")) }
  Connections {
    target: probe.item
    function onOutputChanged() {
      if (probe.item.output) console.log("UG-PROBE " + probe.item.output.trim())
    }
  }

  property int step: 0
  function next() {
    step++
    if (step === 1) {
      if (!service.item || !widget.item || !shell.fixtures || !probe.item) { step--; wait.restart(); return }
      // Clicking outside a real reader closes it through Hyprland's focus
      // grab; here nobody clicks, and the preview must not take the input.
      shell.popup().triggerMode = "hover"
      shell.startProbe()
      service.item.players = [Object.assign({ isPlaying: true, playbackState: 1,
        dbusName: "org.mpris.MediaPlayer2.fixture",
        trackArtUrl: "file://" + Quickshell.env("UG_PREVIEW_COVER") }, shell.fixtures.player)]
      // Past the service's debounce, which would restart a lookup.
      wait.interval = 1500
      wait.restart()
    } else if (step === 2) {
      var s = service.item
      widget.item.popupOpen = true
      s.tabSerial = s.serial
      s.handleTab(JSON.stringify({ ok: true, tab: shell.fixtures.tab }))
      wait.interval = 1500
      wait.restart()
    } else if (step === 3) {
      var card = shell.cardItem()
      var status = service.item.statusObject()
      console.log("UG-STATE " + JSON.stringify(status))
      if (!card) { console.log("UG-ERROR no reader card"); Qt.quit(); return }
      // The card fills a popup placed at its anchor rectangle, in the
      // desktop window's coordinates; a popup knows no global position.
      var p = shell.popup()
      console.log("UG-GEOMETRY " + JSON.stringify({
        card: { x: p.anchor.rect.x, y: p.anchor.rect.y, width: card.width, height: card.height },
        desktop: { width: desktop.width, height: desktop.height }, bar: { height: barStrip.height }
      }))
      shell.grab(desktopContent, "desktop", function () {
        shell.grab(card, "card", function () { widget.item.popupOpen = false; Qt.quit() })
      })
    }
  }

  Timer { id: wait; interval: 1200; running: true; onTriggered: shell.next() }
}
