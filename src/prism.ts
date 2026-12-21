import Prism from "prismjs";
import "prismjs/components/prism-typescript.js";
import "prismjs/components/prism-diff.js";
import "prismjs/components/prism-json.js";
import "prismjs/components/prism-bash.js";
import "prismjs/components/prism-json5.js";
import "prismjs/components/prism-jsx.js";
import "prismjs/components/prism-tsx.js";
import "prismjs/components/prism-python.js";

Prism.languages.jsonc = Prism.languages.json5;

export default Prism;
