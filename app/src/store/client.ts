import { connect } from "./connection";
import BankiWorker from "./worker?worker&inline";

/** The store and the importer from the main thread. SQLite runs in a Web Worker. */
export const openAppStore = () => connect(new BankiWorker());
