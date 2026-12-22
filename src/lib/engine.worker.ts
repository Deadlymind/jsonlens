import { perform, troubleOf, type Order, type Reply } from "./protocol";
import { Session } from "./json/session";
import { eventLog } from "./samples";

/** The large documents of this page, by name. */
const sessions = new Map<string, Session>();

function carryOut(order: Order): unknown {
  switch (order.do) {
    case "ask": {
      let session = sessions.get(order.doc);
      if (!session) sessions.set(order.doc, (session = new Session()));
      return perform(session, order.name, order.input);
    }
    case "sample": {
      const session = new Session();
      sessions.set(order.doc, session);
      return session.open({ text: eventLog(order.megabytes), hint: "json", version: order.version });
    }
    case "forget":
      sessions.delete(order.doc);
      return null;
    default:
      throw new Error("Not for this worker.");
  }
}

self.onmessage = (event: MessageEvent<Order>) => {
  const { id } = event.data;
  let reply: Reply;
  try {
    reply = { id, ok: true, result: carryOut(event.data) };
  } catch (error) {
    reply = { id, ok: false, trouble: troubleOf(error) };
  }
  self.postMessage(reply);
};
