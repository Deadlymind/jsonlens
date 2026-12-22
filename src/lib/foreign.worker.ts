import { troubleOf, type Order, type Reply } from "./protocol";
import { ForeignError, csvToJson, yamlToJson } from "./json/foreign";
import { scan } from "./json/scan";
import { format } from "./json/write";

/** Somebody is going to read it: short lists and objects on one line, everything else on lines of its own. */
const laidOut = (json: string) => format(scan(json), "fit");

self.onmessage = (event: MessageEvent<Order>) => {
  const order = event.data;
  let reply: Reply;
  try {
    if (order.do === "yaml") reply = { id: order.id, ok: true, result: laidOut(yamlToJson(order.text)) };
    else if (order.do === "csv") reply = { id: order.id, ok: true, result: laidOut(csvToJson(order.text, order.options)) };
    else throw new Error("Not for this worker.");
  } catch (error) {
    reply = {
      id: order.id,
      ok: false,
      trouble: error instanceof ForeignError ? { kind: "foreign", message: error.message, line: error.line, column: error.column, code: error.code } : troubleOf(error),
    };
  }
  self.postMessage(reply);
};
