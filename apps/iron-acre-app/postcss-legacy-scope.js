// Confines the pre-Tailwind stylesheets to pages that have not been rebuilt yet.
// Rebuilt pages set data-ui="coach" on <html>; :where() keeps legacy specificity unchanged.
const LEGACY_FILES = ["bootstrap.css", "ironacre-ui.css", "gymworkout.css", "join.css"];
const NOT_COACH = ':where(:not([data-ui="coach"]))';

function scopeSelector(selector) {
  const root = selector.match(/^(html|:root)(?![\w-])/);
  if (root) return `${root[1]}${NOT_COACH}${selector.slice(root[1].length)}`;
  return `:where(html:not([data-ui="coach"])) ${selector}`;
}

module.exports = () => ({
  postcssPlugin: "legacy-scope",
  Once(css) {
    const file = css.source?.input?.file?.replace(/\\/g, "/") ?? "";
    if (!LEGACY_FILES.some((name) => file.endsWith(`/styles/${name}`))) return;
    css.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
      rule.selectors = rule.selectors.map(scopeSelector);
    });
  },
});
module.exports.postcss = true;
module.exports.scopeSelector = scopeSelector;
