import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const read = path => readFileSync(new URL("../"+path, import.meta.url), "utf8");
const source = read("src/components/CollapsiblePanel.tsx");
const css = read("app/globals.css");
const require = createRequire(import.meta.url);
function render(props = {}, { small = true } = {}) {
  const result = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const exports = {};
  const load = name => {
    if (name === "react") return {
      ...React,
      // Simulate the effective browser media-query result for this render.
      useSyncExternalStore: (_subscribe, getSnapshot) => {
        if (getSnapshot.name === "closed") return true;
        return small;
      }
    };
    return require(name);
  };
  new Function("require", "exports", result.outputText)(load, exports);
  return renderToStaticMarkup(React.createElement(exports.default, {
    title:"Risk details", description:"Recorded account data", ...props,
  }, React.createElement("p", null, "Original details")));
}
test("disclosure hides rather than removes contents; aria-controls targets the real panel", () => {
  const markup = render();
  assert.match(markup,/aria-expanded="false"/);
  const target=markup.match(/aria-controls="([^"]+)"/)?.[1];
  assert.ok(target);
  assert.ok(markup.includes('id="'+target+'" hidden=""'));
  assert.match(markup,/Original details/);
  assert.match(css,/\.au-collapse-body\[hidden\]\s*\{\s*display:\s*none/);
});
test("risk is open on desktop and closed on mobile by default; other sections are closed everywhere", () => {
  assert.match(render({desktopOpen:true},{small:false}),/aria-expanded="true"/);
  assert.match(render({desktopOpen:true},{small:true}),/aria-expanded="false"/);
  assert.match(render({}, {small:false}),/aria-expanded="false"/);
  assert.match(render({open:true}),/aria-expanded="true"/);
  assert.doesNotMatch(render({open:true}),/hidden=""/);
  assert.match(render({desktopOpen:true,open:false},{small:false}),/aria-expanded="false"/);
  assert.match(source,/setPreference\(!expanded\)/);
  assert.match(source,/onOpenChange\?\.\(!expanded\)/);
  assert.ok(css.includes(source.match(/const mobileQuery = "([^"]+)"/)[1]));
});
test("overview retains execution controls and shows radar before the trade calendar", () => {
  const bot=read("app/bot/page.tsx");
  assert.match(bot,/<Panel title="Execution gate"/);
  assert.match(bot,/<CollapsiblePanel title="Risk snapshot" desktopOpen/);
  assert.ok(bot.indexOf("<LiveSetupRadarPanel ")<bot.indexOf("<TradeCalendar "));
  assert.match(bot,/<NewsGuardPanel /);
  assert.match(bot,/Emergency halt/);
});
test("journal comparison and position history default closed; asking a question opens its response", () => {
  const journal=read("app/journal/page.tsx");
  assert.match(journal,/\[answerOpen,setAnswerOpen\]=useState\(false\)/);
  assert.match(journal,/const ask=.*setAnswerOpen\(true\)/);
  assert.match(journal,/<CollapsiblePanel nested[^>]*title=\{question\}[^>]*open=\{answerOpen\}/);
  assert.match(journal,/<CollapsiblePanel title="Position history"/);
  assert.match(journal,/<details className="au-settings-disclosure au-journal-suggestions">/);
});
test("long records and market settings are expandable without hiding main actions", () => {
  const decisions=read("app/autopsy/page.tsx"), queue=read("src/components/BacktestQueue.tsx");
  const settings=read("src/components/V3RuntimePanel.tsx");
  assert.match(decisions,/<CollapsiblePanel title="Engine events"/);
  assert.match(decisions,/onClick=\{exportCsv\}/);
  for(const name of ["Saved simulations","Monthly performance","Yearly performance","Trade journal","Data provenance and limitations"]) {
    assert.ok(queue.includes('<CollapsiblePanel title="'+name+'"'),name);
  }
  assert.match(queue,/<Panel title="Run a custom backtest"/);
  assert.match(queue,/<Panel title="Performance"/);
  assert.match(settings,/markets\.map\(m=><CollapsiblePanel/);
  assert.match(settings,/<Panel title="Risk limits"/);
  assert.match(settings,/<Panel title="News protection"/);
  assert.match(settings,/Save settings &amp; disarm/);
  assert.match(read("app/dashboard/page.tsx"),/markets\.map\(m=><CollapsiblePanel/);
});
test("expanded record lists remain bounded and keyboard-scrollable", () => {
  for(const path of ["app/autopsy/page.tsx","app/journal/page.tsx","src/components/BacktestQueue.tsx"]){
    assert.match(read(path),/className="au-table-wrap au-record-list" role="region" tabIndex=\{0\} aria-label=/);
  }
  assert.match(css,/\.au-record-list\s*\{[^}]*max-height:\s*min\(540px, 60dvh\);[^}]*overflow:\s*auto/);
});
