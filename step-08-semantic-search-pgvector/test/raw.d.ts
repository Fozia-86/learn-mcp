// A file's own text, for the tests that read the tools' source code or a policy.
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's own way to read many files at once, only as this project uses it: file name to text.
interface ImportMeta {
  glob(pattern: string, options: { eager: true; query: "?raw"; import: "default" }): Record<string, string>;
}
