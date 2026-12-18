export const faqs: { q: string; a: string }[] = [
  {
    q: "Is JSONLens really free?",
    a: "Yes. Every feature is free, with no account, no usage limit and no watermark. There is no paid tier.",
  },
  {
    q: "Is my JSON uploaded anywhere?",
    a: "No. JSONLens is a static site: parsing, formatting, the tree view, queries, diffs and conversions all run in your browser, inside a Web Worker. Nothing you paste or open is sent to a server, so it is safe to use with API responses, configuration files and other private data.",
  },
  {
    q: "How large a file can I open?",
    a: "Files of tens of megabytes work well. The document is parsed off the main thread and the tree only renders the rows on screen, so scrolling stays smooth with millions of nodes. Above about 5 MB the text editor switches to a read-only preview of the start of the file, while the tree, search, queries, formatting and downloads keep working on the whole document. The practical limit is your device's memory.",
  },
  {
    q: "What does the validator tell me when JSON is invalid?",
    a: "It reports the exact line and column of the first problem with a plain-language message, for example \"Trailing comma: remove the comma before }\" or \"Property names must be wrapped in double quotes\". Click the message to jump to that position in the editor.",
  },
  {
    q: "What can \"Try to repair\" fix?",
    a: "Common slips from hand-edited or copied JSON: trailing commas, missing commas, single or curly quotes, unquoted property names, comments, Python literals such as True, False and None, undefined and NaN, hexadecimal numbers, and brackets left open at the end. The repaired document is re-formatted. Always review the result, because a repair is a best guess at what you meant.",
  },
  {
    q: "Which JSONPath syntax is supported?",
    a: "The standard syntax from RFC 9535: $ for the root, .name and ['name'] for properties, [0] and [-1] for indexes, [*] wildcards, .. recursive descent, [start:end:step] slices, unions such as [0,2], and filters such as $.items[?(@.price > 20 && @.tags)]. Filters support comparisons, && and ||, !, the length(), count(), match() and search() functions and the common =~ /regex/ operator.",
  },
  {
    q: "How does the diff compare two documents?",
    a: "Structurally, not as text. Both documents are parsed first, so whitespace and the order of object keys never count as a difference. Each property is reported as added, removed or changed, and unchanged branches are folded away. Array items are compared by position.",
  },
  {
    q: "How are nested objects converted to CSV?",
    a: "Nested keys are flattened into dotted column names, so { \"user\": { \"city\": \"Oslo\" } } becomes a user.city column, and array items become tags.0, tags.1 and so on. Converting the CSV back rebuilds the same nested structure. You can turn flattening off to keep nested values as JSON text in a single cell.",
  },
  {
    q: "How are the TypeScript interfaces generated?",
    a: "JSONLens infers a type for every value. Objects become named interfaces, arrays of objects are merged into one interface with optional properties where a key is missing from some items, and mixed values become union types such as string | null.",
  },
  {
    q: "Does JSONLens remember what I pasted?",
    a: "By default the last document in the viewer is saved in your browser's local storage so it is still there when you come back (documents larger than about 1.5 MB are not saved). It never leaves your device. You can clear it with the Clear button or switch the feature off in the settings menu.",
  },
  {
    q: "Does it work offline?",
    a: "Yes. Once the viewer has loaded, everything runs locally, so you can keep working without a connection.",
  },
  {
    q: "Are big numbers and key order preserved?",
    a: "Key order is preserved unless you choose Sort keys. Numbers follow JavaScript rules, like in every browser: integers beyond 9,007,199,254,740,991 and decimals with more than about 17 significant digits lose precision when a document is re-formatted. The tree view and the validator do not change your text; only Format, Minify, Sort keys and Repair rewrite it.",
  },
];
