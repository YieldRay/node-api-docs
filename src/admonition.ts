import type { MarkdownIt, StateBlock } from "markdown-it";

const openRe = /^:::(note|info|tip|caution|warning)(?:[ \t]+(.*))?[ \t]*$/;
const closeRe = /^:::[ \t]*$/;

export default function admonitionPlugin(md: MarkdownIt) {
  md.block.ruler.before(
    "fence",
    "admonition",
    (
      state: StateBlock,
      startLine: number,
      endLine: number,
      silent: boolean,
    ) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false;

      const start = state.bMarks[startLine] + state.tShift[startLine];
      const firstLine = state.src.slice(start, state.eMarks[startLine]);
      const match = firstLine.match(openRe);
      if (!match) return false;
      if (silent) return true;

      let nextLine = startLine + 1;
      let found = false;
      for (; nextLine < endLine; nextLine++) {
        const lineStart = state.bMarks[nextLine] + state.tShift[nextLine];
        const line = state.src.slice(lineStart, state.eMarks[nextLine]);
        if (closeRe.test(line)) {
          found = true;
          break;
        }
      }
      if (!found) return false;

      const type = match[1];
      const title = match[2]?.trim() ||
        type.charAt(0).toUpperCase() + type.slice(1);

      const open = state.push("admonition_open", "div", 1);
      open.block = true;
      open.attrSet("class", `admonition ${type}`);
      open.map = [startLine, nextLine + 1];

      const titleOpen = state.push("admonition_title_open", "div", 1);
      titleOpen.block = true;
      titleOpen.attrSet("class", "title");

      const inline = state.push("inline", "", 0);
      inline.content = title;
      inline.children = [];

      const titleClose = state.push("admonition_title_close", "div", -1);
      titleClose.block = true;

      state.md.block.tokenize(state, startLine + 1, nextLine);

      const close = state.push("admonition_close", "div", -1);
      close.block = true;
      close.map = [startLine, nextLine + 1];

      state.line = nextLine + 1;
      return true;
    },
  );
}
