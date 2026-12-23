/** The questions of the FAQ page. The id is the address of the answer on that page. */
export const faqs: { id: string; q: string; a: string }[] = [
  {
    id: "free",
    q: "Is JSONLens really free?",
    a: "Yes. Every feature is free, with no account, no usage limit and no watermark. There is no paid tier.",
  },
  {
    id: "private",
    q: "Is my JSON uploaded anywhere?",
    a: "No. Reading, drawing, editing, queries, comparison and conversion all run in your own browser. Nothing you paste or open is sent to a server, so it is safe to use with API responses, configuration files and other private data.",
  },
  {
    id: "map",
    q: "What is the map good for?",
    a: "It shows where the weight of a document is. Every value is a block whose area is its bytes, so a picture hidden in a text, a list that grew too long or a hundred empty fields stand out at once. Select a block to zoom in; the text and the tree follow.",
  },
  {
    id: "size",
    q: "How large a file can I open?",
    a: "Files of tens of megabytes work well. Large documents are read in a background thread, and the tree, the map and the table only draw what is on screen. Above five million characters the editor shows the part around the selected value instead of the whole text, and you can edit it there. Files larger than 200 MB cannot be opened, and the memory of your device may set a lower limit.",
  },
  {
    id: "errors",
    q: "What does the validator tell me when JSON is invalid?",
    a: "It reports the exact line and column of the first problem with a plain-language message, for example \"Trailing comma: remove the comma before }\" or \"Property names must be wrapped in double quotes\". Click the message to jump to that position in the editor.",
  },
  {
    id: "mend",
    q: "What can \"Mend it\" fix?",
    a: "Common slips from hand-edited or copied JSON: trailing and missing commas, single or curly quotes, names without quotes, comments, Python words such as True and None, NaN, hexadecimal numbers, code around the data, and brackets left open at the end. Only the faulty places change; spacing, order and every digit stay. You get a list of what was done and can undo it. Where it had to guess what you meant, the list shows what was there and what is there now.",
  },
  {
    id: "jsonpath",
    q: "Which JSONPath syntax is supported?",
    a: "The standard syntax from RFC 9535: $ for the root, .name and ['name'] for properties, [0] and [-1] for indexes, [*] wildcards, .. recursive descent, [start:end:step] slices, unions such as [0,2], and filters such as $.items[?(@.price > 20 && @.tags)]. Filters support comparisons, && and ||, !, the length(), count(), match() and search() functions and the common =~ /regex/ operator.",
  },
  {
    id: "compare",
    q: "How does the comparison work?",
    a: "It compares values, not text: spacing and the order of names do not count. Items of a list are matched by an id or a name if they have one and by their content otherwise, so one new item at the top does not mark everything below it as changed. You can also compare position by position, and copy the difference as a JSON Patch (RFC 6902).",
  },
  {
    id: "schema",
    q: "What does the schema check cover?",
    a: "It checks a document against a JSON Schema and explains every fault in a sentence that leads to the value. It knows the types, limits, patterns, formats, conditions and combinations of draft 2020-12 and of the drafts before it, and references inside the schema. It never loads a schema from the internet; such references are listed as not checked.",
  },
  {
    id: "csv",
    q: "How are nested objects converted to CSV?",
    a: "Nested keys are flattened into dotted column names, so { \"user\": { \"city\": \"Oslo\" } } becomes a user.city column, and array items become tags.0, tags.1 and so on. Converting the CSV back rebuilds the same nested structure. When a table has no place for something, a sentence below the result says so. You can turn flattening off to keep nested values as JSON text in a single cell.",
  },
  {
    id: "typescript",
    q: "How are the TypeScript interfaces generated?",
    a: "JSONLens infers a type for every value. Objects become named interfaces, arrays of objects are merged into one interface with optional properties where a key is missing from some items, and mixed values become union types such as string | null.",
  },
  {
    id: "digits",
    q: "Are long numbers and the order of names kept?",
    a: "Yes. Numbers are copied digit by digit and never turned into JavaScript numbers, so 12345678901234567890 and 1.50 stay what they are when you format, edit, mend, compare or convert. Names keep their order unless you ask to sort them. When another notation cannot hold something exactly, a sentence below the result says what became of it.",
  },
  {
    id: "memory",
    q: "Does JSONLens remember what I pasted?",
    a: "Yes, on this device only. The document you work on and the one before it are kept in the storage of this browser, so they are still there when you come back; documents above 30 MB are not kept. You can switch this off in the viewer, and \"Clear saved work\" on the privacy page deletes everything that was kept.",
  },
  {
    id: "offline",
    q: "Does it work offline?",
    a: "Yes. After your first visit the viewer also opens without a connection, and you can keep working.",
  },
];
