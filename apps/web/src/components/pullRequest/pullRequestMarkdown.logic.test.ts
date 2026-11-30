import type { Element, Root } from "hast";
import { describe, expect, it } from "vite-plus/test";

import { wordsHast } from "~/markdown/wordsHast";
import {
  pullRequestCommentPreview,
  pullRequestMarkdownExtensions,
} from "./pullRequestMarkdown.logic";

function links(markdown: string) {
  const extensions = pullRequestMarkdownExtensions({
    provider: "github",
    url: "https://github.com/team/repo/pull/8",
  });
  const tree = wordsHast(markdown, {
    math: false,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions,
  });
  const found: Array<[string, unknown, unknown]> = [];
  const visit = (node: Root | Element) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.tagName === "a") {
        const label = child.children[0];
        found.push([
          label?.type === "text" ? label.value : "",
          child.properties.href,
          child.properties.dataPullRequestAutolink,
        ]);
      }
      visit(child);
    }
  };
  visit(tree);
  return found;
}

describe("pullRequestMarkdownExtensions", () => {
  it("links the host's references in prose and leaves links and code alone", () => {
    expect(links("Fixes #12 in **abcdef1**. [#13](https://example.com) `#14`")).toEqual([
      ["#12", "https://github.com/team/repo/issues/12", "reference"],
      ["abcdef1", "https://github.com/team/repo/commit/abcdef1", "commit"],
      ["#13", "https://example.com", undefined],
    ]);
  });
  it("renders GitHub emoji shortcodes in prose and leaves code literal", () => {
    const extensions = pullRequestMarkdownExtensions({
      provider: "github",
      url: "https://github.com/team/repo/pull/8",
    });
    const tree = wordsHast("Ship it :tada: :+1: `:tada:`", {
      math: false,
      breaks: false,
      escapeHtml: false,
      insights: false,
      extensions,
    });
    const text = (node: Root | Element | Root["children"][number]): string => {
      if (node.type === "text") return node.value;
      if (node.type === "element" && node.tagName === "code") {
        return `\`${node.children.map(text).join("")}\``;
      }
      return "children" in node ? node.children.map(text).join("") : "";
    };
    expect(text(tree)).toBe("Ship it 🎉 👍 `:tada:`");
  });
});

describe("pullRequestCommentPreview", () => {
  it.each([
    ["<!-- hidden -->\n> [!WARNING]\n**Guard** [this](https://example.com).", "Guard this."],
    [
      '<a href="https://example.com"><img src="badge.svg" /></a>\n<strong>Tasks keep the wrong computer</strong>',
      "Tasks keep the wrong computer",
    ],
    [
      "<details><summary>Review &amp; fixes</summary><p>First<br>Second</p></details>",
      "Review & fixes First Second",
    ],
    ['<p title="value > limit">Keep <strong>this</strong> readable.</p>', "Keep this readable."],
    [
      "Use `<div>` and `Promise<void>`.\n\n```html\n<span>example</span>\n```",
      "Use <div> and Promise<void>. <span>example</span>",
    ],
    ["![badge](https://example.com/badge.svg) **Review**", "badge Review"],
    ["```md\n[!TIP]\n> [!WARNING]\n```\n\n    [!NOTE]", "[!TIP] > [!WARNING] [!NOTE]"],
    [
      "Review :codex-file-citation{purpose='output'} safely.",
      "Review :codex-file-citation{purpose='output'} safely.",
    ],
    [":codex-followup[Prepare **print** version]", ":codex-followup[Prepare **print** version]"],
    ["Approved :thumbsup: `:warning:`", "Approved 👍 :warning:"],
    ["Approved :thumbsup:", "Approved :thumbsup:", "gitlab"],
  ])("extracts readable text from %s", (body, expected, provider = "github") => {
    expect(pullRequestCommentPreview(body, provider)).toBe(expected);
  });
});

it("preserves Arcanum YFM blocks through the shipped Markdown extensions", () => {
  const tree = wordsHast('{% note warning "Careful" %}\n\nKeep **this**.\n\n{% endnote %}', {
    math: false,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions: pullRequestMarkdownExtensions({
      provider: "arcanum",
      url: "https://a.yandex-team.ru/review/1",
    }),
  });
  expect(JSON.stringify(tree)).toContain("dataYfm");
  expect(JSON.stringify(tree)).toContain("Careful");
  expect(JSON.stringify(tree)).toContain('"tagName":"strong"');
});

it.each([false, true])("renders Arcanum math only when enabled: %s", (math) => {
  const tree = wordsHast("{% note info %}\n\nFormula $x^2$.\n\n{% endnote %}", {
    math,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions: pullRequestMarkdownExtensions({
      provider: "arcanum",
      url: "https://a.yandex-team.ru/review/1",
    }),
  });
  expect(JSON.stringify(tree).includes('"tagName":"svg"')).toBe(math);
});

it.each([
  ["Formula $x^2$.", "x^2", "inline"],
  ["Formula $$x^2$$.", "x^2", "display"],
  ["Formula $$a$b$$.", "a$b", "display"],
  ["```math\na$b\n```", "a$b", "display"],
  ["Formula $$$a$$b$$$.", "a$$b", "display"],
])("preserves Arcanum formula contents and layout: %s", (source, tex, layout) => {
  const tree = wordsHast(source!, {
    math: true,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions: pullRequestMarkdownExtensions({
      provider: "arcanum",
      url: "https://a.yandex-team.ru/review/1",
    }),
  });
  const formulas: Array<[unknown, unknown]> = [];
  const visit = (node: Root | Element) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.properties.dataMarkdownMath) {
        formulas.push([child.properties.dataMarkdownMath, child.properties.dataMarkdownCopy]);
      }
      visit(child);
    }
  };
  visit(tree);
  expect(formulas).toEqual([
    [layout, layout === "display" ? `\\[\n${tex}\n\\]\n\n` : `\\(${tex}\\)`],
  ]);
});

it.each(["Formula $\\sum_{i=0}^n i$ here.", "Formula $a\\$b$ here.", "Formula \\(a$b\\) here."])(
  "keeps Arcanum inline math geometry identical to ordinary Markdown: %s",
  (source) => {
    const options = { math: true, breaks: false, escapeHtml: false, insights: false };
    const svgProperties = (node: Root | Element): Element["properties"] | undefined => {
      for (const child of node.children) {
        if (child.type !== "element") continue;
        if (child.tagName === "svg") return child.properties;
        const found = svgProperties(child);
        if (found) return found;
      }
    };
    const ordinary = svgProperties(wordsHast(source, { ...options, extensions: {} }));
    const arcanum = svgProperties(
      wordsHast(source, {
        ...options,
        extensions: pullRequestMarkdownExtensions({
          provider: "arcanum",
          url: "https://a.yandex-team.ru/review/1",
        }),
      }),
    );
    expect(ordinary).toBeDefined();
    expect(arcanum).toEqual(ordinary);
  },
);

it("keeps the anchor target of an Arcanum collapsible heading", () => {
  const tree = wordsHast("[Go](#fold)\n\n##+ Fold {#fold}\n\nBody", {
    math: false,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions: pullRequestMarkdownExtensions({
      provider: "arcanum",
      url: "https://a.yandex-team.ru/review/1",
    }),
  });
  expect(JSON.stringify(tree)).toContain('"id":"user-content-fold"');
});
