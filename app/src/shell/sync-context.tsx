/*
 * Sync and logins in the web app (ADR 0018): whether the server has them, who is signed in, when to sync, and the
 * steps that the sheets run. With no banki server there is nothing to show (`available` is false).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { fetchApi } from "../engine/sync/api";
import { forgetBackup, noteBackup } from "./backup-state";
import { download } from "./download";
import { useEngine } from "./engine-context";
import { backupFileName } from "./format";
import { keepOnDevice } from "./keep-on-device";
import { clearDraft } from "./list-draft";
import { go } from "./route";
import { deleteLogin, endSession, findServer, keepLogin, keptLogin, sendAll, signIn, signOut, watchApi, type Login, type Who } from "./sync-steps";
import { IDLE, syncTimer, throttle, type TimerState } from "./sync-timing";

type SyncState = {
  /** There is something to show: a banki server, or a login on this device. */
  available: boolean;
  /** The server takes new logins. */
  signup: boolean;
  /** The login that the decks here belong to. It stays when the session has ended. */
  login: Login | null;
  timer: TimerState;
  unsent: number;
  /** The sheet of the account. */
  isOpen: boolean;
  open: () => void;
  close: () => void;
  signIn: (how: "login" | "signup", who: Who) => Promise<void>;
  syncNow: () => void;
  changePassword: (old: string, next: string) => Promise<void>;
  deleteLogin: (password: string) => Promise<void>;
  /** Sends what waits, and says what a sign out would lose. Then `signOut` or `stay`. */
  startSignOut: () => Promise<{ lost: number; ended: boolean }>;
  signOut: () => Promise<void>;
  stay: () => void;
  /** Saves a backup file. */
  backUp: () => Promise<void>;
  /** While true, nothing comes in from the server: a review or a card editor is on screen. */
  hold: (hold: boolean) => void;
  /** Goes up at each sign out: the screens start anew, with nothing of the decks that went. */
  epoch: number;
};

const SyncContext = createContext<SyncState | null>(null);

export const useSync = () => {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useSync needs a SyncProvider");
  return value;
};

export function SyncProvider({ children }: { children: ReactNode }) {
  const { engine, onWrite, refresh, forgetRun } = useEngine();
  const [api] = useState(() => fetchApi());
  const [server, setServer] = useState<{ signup: boolean } | false | null>(null);
  const [login, setLogin] = useState<Login | null>(null);
  const [timer, setTimer] = useState<TimerState>(IDLE);
  const [unsent, setUnsent] = useState(0);
  const [isOpen, setOpen] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const busy = useRef(false);
  const held = useRef(false);

  const count = useCallback(() => {
    void engine?.unsent().then(setUnsent, (e) => console.error(e));
  }, [engine]);

  // At most one read of the screens in a second, however many signals a sync gives.
  const reread = useRef(refresh);
  reread.current = refresh;
  const [refreshSoon] = useState(() => throttle(() => void reread.current().catch((e) => console.error(e))));

  const sync = useMemo(() => {
    const watched = watchApi(api);
    const made = syncTimer({
      visible: () => document.visibilityState === "visible",
      onState: (state) => {
        busy.current = state.busy;
        setTimer(state);
      },
      sync: async ({ sendOnly, signal }) => {
        if (!engine) return;
        let done = false;
        try {
          await engine.sync({ api: watched.api, sendOnly, signal });
          done = !sendOnly;
        } finally {
          // Ratings from another device change no content, so the engine gives no signal for them.
          if (!sendOnly && watched.came()) {
            refreshSoon();
            if (done) watched.seen();
          }
          count();
        }
      },
    });
    made.hold(held.current);
    return made;
  }, [api, engine, count, refreshSoon]);

  // The login is what the store says, never what a cookie says.
  useEffect(() => {
    if (!engine) return;
    let live = true;
    void engine.syncLogin().then((id) => {
      if (!live) return;
      if (id === null) {
        keepLogin(null);
        setLogin(null);
        void endSession(api);
        return;
      }
      const kept = keptLogin();
      setLogin(kept?.id === id ? kept : { id, name: kept?.name ?? "" });
      sync.start();
      count();
    }, (e) => console.error(e));
    return () => {
      live = false;
      sync.stop();
    };
  }, [engine, sync, api, count]);

  // What a sync writes shows while it still runs: the decks of a first sign in do not wait for their pictures.
  // Files that come in have a signal of their own (`onMediaChange`): only the cards that miss one read again.
  useEffect(() => engine?.onContentChange(() => (busy.current ? refreshSoon() : sync.changed())), [engine, sync, refreshSoon]);
  useEffect(() => onWrite(() => {
    sync.changed();
    count();
  }), [onWrite, sync, count]);

  // Ask whether there is a server, and ask again when a failed request may now work.
  const ask = useCallback(async () => {
    const found = await findServer(api);
    if (found === null) return;
    setServer(found && { signup: found.signup });
    // The name can have been lost with the browser's storage.
    if (found && found.user) setLogin((now) => (now && now.id === found.user!.id ? found.user : now));
  }, [api]);
  useEffect(() => void ask(), [ask]);

  useEffect(() => {
    const back = () => {
      if (server === null) void ask();
      if (engine) void engine.syncLogin().then((id) => (id === null ? endSession(api) : sync.wake()), (e) => console.error(e));
    };
    const seen = () => (document.visibilityState === "visible" ? back() : sync.hidden());
    const gone = () => sync.hidden();
    window.addEventListener("online", back);
    window.addEventListener("pagehide", gone);
    document.addEventListener("visibilitychange", seen);
    return () => {
      window.removeEventListener("online", back);
      window.removeEventListener("pagehide", gone);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [engine, sync, api, ask, server]);

  const backUp = useCallback(async () => {
    if (!engine) throw new Error("The decks are not open yet.");
    download(await engine.backup(), backupFileName(Date.now()));
    noteBackup(Date.now());
    toast("Backup saved.");
  }, [engine]);

  const steps = {
    async signIn(how: "login" | "signup", who: Who) {
      const user = await signIn({ engine: engine!, api, save: backUp }, how, who);
      keepOnDevice();
      setLogin(user);
      sync.start();
      count();
    },
    syncNow: () => sync.wake(),
    changePassword: (old: string, next: string) => api.password({ old, new: next }),
    async deleteLogin(password: string) {
      await deleteLogin({ engine: engine!, api }, password);
      sync.stop();
      setLogin(null);
      setTimer(IDLE);
    },
    async startSignOut() {
      sync.stop();
      return sendAll({ engine: engine!, api });
    },
    async signOut() {
      sync.stop();
      await signOut({ engine: engine!, api });
      // Nothing of these decks stays on a screen, in a toast or in the list.
      toast.dismiss();
      clearDraft();
      forgetBackup();
      forgetRun();
      setLogin(null);
      setTimer(IDLE);
      setUnsent(0);
      setOpen(false);
      go({ name: "decks" });
      setEpoch((n) => n + 1);
      await refresh();
    },
    stay: () => sync.start(),
  };

  const hold = useCallback((on: boolean) => {
    held.current = on;
    sync.hold(on);
  }, [sync]);

  const value: SyncState = {
    ...steps,
    available: !!server || login !== null,
    signup: !!server && server.signup,
    login,
    timer,
    unsent,
    isOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    backUp,
    hold,
    epoch,
  };
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
