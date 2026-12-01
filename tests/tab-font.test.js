const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Model = require("../Model.js")

// Tabs only line up in a fixed-width face, and fontconfig may give Quickshell
// a proportional one for the "monospace" alias, so the reader resolves the
// alias through fc-match and draws in that family.

test("the monospace alias is resolved by fc-match, as an argument list", () => {
  assert.deepEqual(Model.monospaceCommand(), ["fc-match", "-f", "%{family[0]}", "monospace"])
})

test("fc-match's family is used, and anything unusable falls back to the alias", () => {
  assert.equal(Model.monospaceFamily("JetBrainsMono Nerd Font"), "JetBrainsMono Nerd Font")
  assert.equal(Model.monospaceFamily("  DejaVu Sans Mono\n"), "DejaVu Sans Mono")
  for (const output of ["", "   ", null, undefined, "a\nb", "Mono,Other", "x".repeat(200)])
    assert.equal(Model.monospaceFamily(output), "monospace", JSON.stringify(output))
})

test("tab text never asks Qt for the monospace alias by name", () => {
  const view = fs.readFileSync(path.join(__dirname, "..", "TabView.qml"), "utf8")
  assert.equal(/font\.family:\s*"monospace"/.test(view), false)
  const uses = view.match(/font\.family:\s*root\.monospaceFamily/g) || []
  assert.equal(uses.length, 3, "the line metrics, the width metrics and the tab lines")
  const plain = view.match(/font\.features:\s*Model\.TAB_FONT_FEATURES/g) || []
  assert.equal(plain.length, 3, "every place tab text is drawn or measured turns ligatures off")
})

test("tab text is drawn without ligatures, so bar lines stay as typed", () => {
  assert.deepEqual(Model.TAB_FONT_FEATURES, { calt: 0, liga: 0, dlig: 0 })
})
