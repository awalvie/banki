// banki's server: the web app's files, and sync when BANKI_DATA is set (ADR 0018).
//   BANKI_ROOT     the built web app
//   PORT           8080
//   BANKI_DATA     the folder for the logins, decks and media. Not set: no sync.
//   BANKI_SIGNUP   "off": no new logins
// `banki password <name>` sets a new password for a login.
// `banki restored` is for an older copy of the data folder that was put back: the devices then send all they have again.
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import { openData, databaseFile, renewServer, type Data } from "./db.ts";
import { HttpError } from "./errors.ts";
import { createApp } from "./http.ts";
import { clearTemporary } from "./media.ts";
import { resetPassword } from "./users.ts";

/** How long a request in progress gets to end after a stop signal. */
const STOP_MS = 5000;

function stopWith(message: string): never {
  console.error(`banki: ${message}`);
  process.exit(1);
}

/** Reads one line. On a terminal the text does not show. */
async function ask(prompt: string): Promise<string> {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) {
    let text = "";
    for await (const chunk of stdin.setEncoding("utf8")) text += chunk;
    return text.split(/\r?\n/)[0]!;
  }
  stderr.write(prompt);
  stdin.setRawMode(true).setEncoding("utf8").resume();
  return new Promise((resolve) => {
    const typed: string[] = [];
    const read = (keys: string) => {
      for (const key of keys) {
        if (key === "\r" || key === "\n") {
          stdin.off("data", read).setRawMode(false).pause();
          stderr.write("\n");
          return resolve(typed.join(""));
        }
        if (key === "\u0003" || key === "\u0004") {
          stdin.setRawMode(false);
          process.exit(130);
        }
        if (key === "\u007f" || key === "\b") typed.pop();
        else if (key >= " ") typed.push(key);
      }
    };
    stdin.on("data", read);
  });
}

function existingData(): Data {
  const dir = process.env.BANKI_DATA;
  if (!dir) stopWith("set BANKI_DATA to the data folder");
  if (!fs.existsSync(databaseFile(dir))) stopWith("there is no data in BANKI_DATA");
  return openData(dir);
}

function restored(): void {
  const data = existingData();
  renewServer(data);
  data.db.close();
  console.log("banki: done. Start the server again: each device then sends what this copy does not have");
}

async function password(name: string): Promise<void> {
  const data = existingData();
  const first = await ask("New password: ");
  if (process.stdin.isTTY && (await ask("Again: ")) !== first) stopWith("the two passwords are not the same");
  try {
    if (!(await resetPassword(data, name, first))) stopWith("there is no login with that name");
  } catch (error) {
    if (error instanceof HttpError) stopWith("the password needs 8 characters or more");
    throw error;
  }
  data.db.close();
  console.log("banki: the password is changed");
}

function serve(): void {
  const root = process.env.BANKI_ROOT;
  if (!root) stopWith("set BANKI_ROOT to the built web app");
  const data = process.env.BANKI_DATA ? openData(process.env.BANKI_DATA) : null;
  if (data) clearTemporary(data);
  const server = createApp({ root, data, signup: process.env.BANKI_SIGNUP !== "off" });
  server.listen(Number(process.env.PORT || 8080), () => {
    console.log(`banki: http://localhost:${(server.address() as AddressInfo).port} (sync ${data ? "on" : "off"})`);
  });

  const stop = () => {
    server.close(() => {
      data?.db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), STOP_MS).unref();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

// The data is private: only the user that runs banki can read it.
process.umask(0o077);
const [command, ...args] = process.argv.slice(2);
if (command === undefined) serve();
else if (command === "password" && args.length === 1) await password(args[0]!);
else if (command === "restored" && args.length === 0) restored();
else stopWith("usage: banki [password <name> | restored]");
