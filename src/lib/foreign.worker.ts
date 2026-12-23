import { csvToJson, yamlToJson } from "./json/foreign";
import { Notes } from "./json/notes";
import { scan } from "./json/scan";
import { format } from "./json/write";
import { troubleOf, type FromForeign, type Order, type Reply } from "./protocol";

function read(order: Order): FromForeign {
  const notes = new Notes();
  const json = order.do === "yaml" ? yamlToJson(order.text, notes) : order.do === "csv" ? csvToJson(order.text, order.options, notes) : null;
  if (json === null) throw new Error("Not for this worker.");
  // Somebody is going to read it: short lists and objects on one line, everything else on lines of its own.
  return { text: format(scan(json), "fit"), notes: notes.list };
}

self.onmessage = (event: MessageEvent<Order>) => {
  const { id } = event.data;
  let reply: Reply;
  try {
    reply = { id, ok: true, result: read(event.data) };
  } catch (error) {
    reply = { id, ok: false, trouble: troubleOf(error) };
  }
  self.postMessage(reply);
};
