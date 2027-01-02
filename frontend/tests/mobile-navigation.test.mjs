import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const navigation = readFileSync(new URL("../src/components/Navigation.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");

function renderNavigation(pathname) {
  const result = ts.transpileModule(navigation, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const require = createRequire(import.meta.url);
  const exports = {};
  const Link = ({children, ...props}) => React.createElement("a", props, children);
  const load = (name) => {
    if (name === "next/link") return {default: Link};
    if (name === "next/navigation") return {usePathname: () => pathname};
    if (name === "@/src/components/AureonLogo") return {default: () => React.createElement("span", null, "Logo")};
    if (name === "@/src/components/ThemeToggle") return {default: () => React.createElement("button", {"aria-label":"Switch theme"}, "Theme")};
    if (name === "@/src/components/ui") return {ErrorBanner: () => null};
    return require(name);
  };
  new Function("require", "exports", result.outputText)(load, exports);
  return renderToStaticMarkup(React.createElement(exports.default, {
    profiles: [{id:"qa-practice",label:"Practice QA",category:"PERSONAL_DEMO",mt5_login:123456},{id:"qa-prop",label:"Prop QA",category:"PROP_EVALUATION",mt5_login:654321}],
    selected:"qa-practice", onSelect: () => {}, onSignOut: () => {}
  }, React.createElement("p", null, "Workspace contents")));
}
const destinations = ["/bot","/dashboard","/journal","/autopsy","/backtest","/settings"];
test("mobile dock renders all six real routes and highlights only the current route", () => {
  for (const route of destinations) {
    const markup = renderNavigation(route);
    const mobile = markup.match(/<nav class="au-mobile-nav"[^>]*>(.*?)<\/nav>/s)?.[1];
    const desktop = markup.match(/<nav class="au-nav"[^>]*>(.*?)<\/nav>/s)?.[1];
    assert.ok(mobile && desktop);
    assert.deepEqual([...mobile.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),destinations);
    assert.deepEqual([...desktop.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),destinations);
    assert.deepEqual([...mobile.matchAll(/<a[^>]*aria-label="([^"]+)"/g)].map(m=>m[1]),["Home","Strategies","Journal","Decisions","Backtest","Accounts"]);
    assert.equal((mobile.match(/aria-current="page"/g)||[]).length,1);
    assert.ok(mobile.includes('aria-current="page" href="'+route+'"') ||
      mobile.match(new RegExp('<a[^>]*(?:href="'+route+'"[^>]*aria-current="page"|aria-current="page"[^>]*href="'+route+'")[^>]*>')));
  }
});
test("account selection and workspace actions have accessible names and default-closed disclosure", () => {
  const markup=renderNavigation("/bot");
  assert.match(markup,/aria-label="Select trading account"/);
  assert.match(markup,/value="qa-practice" selected=""/);
  assert.match(markup,/value="qa-prop"/);
  assert.match(markup,/aria-label="Workspace options"[^>]*aria-expanded="false"[^>]*aria-controls="au-workspace-actions"/);
  assert.match(markup,/id="au-workspace-actions"/);
  assert.match(markup,/aria-label="Sign out"/);
  assert.match(navigation,/document\.addEventListener\("pointerdown", outside\)/);
  assert.match(navigation,/event\.key === "Escape"/);
});
test("sticky header and fixed mobile dock reserve device safe areas without changing desktop shell", () => {
  const mobile=css.slice(css.indexOf("/* Mobile app shell."));
  assert.match(mobile,/\.au-topbar\s*\{[^}]*position:\s*sticky;\s*top:\s*0/);
  assert.match(mobile,/\.au-mobile-menu\s*\{[^}]*position:\s*fixed;\s*inset:\s*auto 0 0/);
  assert.match(mobile,/\.au-mobile-nav\s*\{[^}]*grid-template-columns:\s*repeat\(6,\s*minmax\(0, 1fr\)\)/);
  assert.match(mobile,/\.au-workspace\s*\{[^}]*padding-bottom:\s*calc\(var\(--mobile-dock-height\) \+ env\(safe-area-inset-bottom/);
  assert.match(mobile,/\.au-topbar\s*\{[^}]*env\(safe-area-inset-top/);
  assert.match(mobile,/\.au-toolbar-options\[data-open="true"\] \.au-toolbar-actions\s*\{\s*display:\s*flex/);
  assert.match(css,/\.au-shell\s*\{ display: grid; grid-template-columns: 230px/);
  assert.match(layout,/viewportFit: "cover"/);
});
test("mobile account picker uses only the account label and a native dropdown; logo is wordmark-free", () => {
  const markup=renderNavigation("/bot");
  const brand=markup.match(/<a[^>]*class="au-mobile-brand"[^>]*>(.*?)<\/a>/s)?.[1];
  assert.equal(brand,"<span>Logo</span>");
  assert.match(markup,/class="au-mobile-account-label" aria-hidden="true"><span>Practice QA<\/span>/);
  assert.match(markup,/Prop QA — Prop evaluation · #654321/);
  assert.match(css,/\.au-topbar \.au-account-select select\s*\{[^}]*position:\s*absolute;[^}]*opacity:\s*0/);
  assert.match(css,/\.au-topbar \.au-account-select small \{ display: none; \}/);
});
