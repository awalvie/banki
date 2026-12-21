import { connect } from "./connection";
import BankiWorker from "./worker?worker&inline";

/** The store and the importer from the main thread. SQLite runs in a Web Worker. */
export async function openAppStore() {
  const worker = new BankiWorker();
  try {
    return await connect(worker);
  } catch (e) {
    worker.terminate();
    throw e;
  }
}
