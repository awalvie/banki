/// <reference lib="webworker" />
/**
 * Says "this tab is here" to a tab that asks (see `tab-lock.ts`). It is a worker of its own for two reasons. The
 * store worker can be busy for long with an import. And a browser that puts a tab to sleep stops its workers, while
 * the page itself can still get messages. The worker's name is the tab's id.
 */
import { CHANNEL, type TabMessage } from "./tab-lock";

const channel = new BroadcastChannel(CHANNEL);
channel.onmessage = (e: MessageEvent<TabMessage>) => {
  if ("ping" in e.data && e.data.ping === self.name) channel.postMessage({ pong: self.name } satisfies TabMessage);
};
