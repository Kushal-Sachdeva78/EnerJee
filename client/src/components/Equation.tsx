import katex from "katex";
import "katex/dist/katex.min.css";

/** Renders TeX at build-free runtime with KaTeX; display maths by default. */
export default function Equation({ tex, inline = false }: { tex: string; inline?: boolean }) {
  const html = katex.renderToString(tex, { displayMode: !inline, throwOnError: false, output: "html" });
  return inline
    ? <span dangerouslySetInnerHTML={{ __html: html }} />
    : <div className="overflow-x-auto py-1" dangerouslySetInnerHTML={{ __html: html }} />;
}
