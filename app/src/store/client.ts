import { connect } from "./connection";
import { pageTab } from "./page-tab";
import BankiWorker from "./worker?worker&inline";

/** The store and the importer from the main thread. SQLite runs in a Web Worker. */
export async function openAppStore() {
  const tab = pageTab();
  const worker = new BankiWorker({ name: tab?.name });
  try {
    const opened = await connect(worker);
    if (opened.mode === "idb" && tab) opened.onLost(tab.watch(() => opened.check()));
    else tab?.stop();
    return opened;
  } catch (e) {
    worker.terminate();
    tab?.stop();
    throw e;
  }
}
