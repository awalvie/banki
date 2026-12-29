/* The sheet of sync and logins: sign in, how sync stands, and what you can do with the login. */
import { useEffect, useState, type FormEvent } from "react";
import { Button as RACButton, Input, Label, Radio, RadioGroup, TextField, ToggleButton } from "react-aria-components";
import { toast } from "sonner";
import { Button } from "../components/Button";
import { MAX_NAME_LENGTH } from "../engine/sync/wire";
import { Action, ActionBar } from "./action-bar";
import { IconEye, IconEyeOff, IconKey, IconSignOut, IconTrash } from "./icons";
import { Sheet } from "./Sheet";
import { useSync } from "./sync-context";
import { errorLine, syncState, toSend, type Mark } from "./sync-words";
import "./account.css";

/** The sign of how sync stands. Its words stand beside it, so it says nothing itself. */
export function SyncMark({ mark }: { mark: Mark }) {
  return <span className={`bk-mark-state is-${mark}`} aria-hidden="true">{mark === "ended" ? "!" : ""}</span>;
}

/** A password, with a button that shows it. */
function Password({ label, value, onChange, autoComplete, name, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password"; name: string; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="bk-password">
      <TextField className="bk-field" name={name} type={shown ? "text" : "password"} value={value} onChange={onChange} autoComplete={autoComplete} autoFocus={autoFocus} spellCheck="false">
        <Label>{label}</Label>
        <Input autoCapitalize="none" autoCorrect="off" />
      </TextField>
      <ToggleButton className="bk-icon bk-eye" aria-label="Show password" isSelected={shown} onChange={setShown}>
        {shown ? <IconEyeOff /> : <IconEye />}
      </ToggleButton>
    </div>
  );
}

/** Runs one step of a form: one at a time, and a failure as one line. */
function useStep(signedIn = false) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (step: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (e) {
      console.warn("banki:", e);
      setError(errorLine(e, signedIn));
    }
    setBusy(false);
  };
  return { busy, error, run, clear: () => setError(null) };
}

const Failed = ({ line }: { line: string | null }) => line && <p className="bk-err" role="alert">{line}</p>;

const onSubmit = (step: () => void) => (e: FormEvent) => {
  e.preventDefault();
  step();
};

/** Sign in, or make a login. With a session that ended, the name is set. */
function SignIn({ name: fixed, mode, setMode, onSignOut }: { name: string | null; mode: "login" | "signup"; setMode: (m: "login" | "signup") => void; onSignOut: () => void }) {
  const { signup, signIn, close } = useSync();
  const [name, setName] = useState(fixed ?? "");
  const [password, setPassword] = useState("");
  const { busy, error, run, clear } = useStep();
  const how = fixed === null && signup ? mode : "login";
  const submit = () => {
    if (!name.trim() || !password) return;
    void run(async () => {
      await signIn(how, { name, password });
      close();
    });
  };
  const cta = how === "signup" ? "Create" : "Sign in";
  return (
    <form className="bk-form" onSubmit={onSubmit(submit)}>
      {fixed === null && signup && (
        <RadioGroup aria-label="Sign in or new login" className="bk-switch" orientation="horizontal" value={mode} onChange={(v) => { setMode(v as "login" | "signup"); clear(); }}>
          <Radio value="login" className="bk-switch-item">Sign in</Radio>
          <Radio value="signup" className="bk-switch-item">New login</Radio>
        </RadioGroup>
      )}
      <TextField className="bk-field" name="username" value={name} onChange={setName} autoComplete="username" isReadOnly={fixed !== null && fixed !== ""} autoFocus={!fixed} maxLength={MAX_NAME_LENGTH} spellCheck="false">
        <Label>Name</Label>
        <Input autoCapitalize="none" autoCorrect="off" />
      </TextField>
      <Password label="Password" name="password" value={password} onChange={setPassword} autoComplete={how === "signup" ? "new-password" : "current-password"} autoFocus={!!fixed} />
      <Failed line={error} />
      <div className="bk-dialog-actions">
        <Button variant="secondary" onPress={close}>Cancel</Button>
        <Button type="submit" isDisabled={busy || !name.trim() || !password}>{busy ? "Signing in…" : cta}</Button>
      </div>
      {fixed !== null && <div className="bk-account-more"><RACButton className="bk-textaction" isDisabled={busy} onPress={onSignOut}>Sign out</RACButton></div>}
    </form>
  );
}

function ChangePassword({ name, onDone }: { name: string; onDone: () => void }) {
  const { changePassword } = useSync();
  const [old, setOld] = useState("");
  const [next, setNext] = useState("");
  const { busy, error, run } = useStep(true);
  const submit = () => {
    if (!old || !next) return;
    void run(async () => {
      await changePassword(old, next);
      toast("Password changed.");
      onDone();
    });
  };
  return (
    <form className="bk-form" onSubmit={onSubmit(submit)}>
      {/* For a password manager: whose password this is. */}
      <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
      <Password label="Old password" name="password" value={old} onChange={setOld} autoComplete="current-password" autoFocus />
      <Password label="New password" name="new-password" value={next} onChange={setNext} autoComplete="new-password" />
      <Failed line={error} />
      <div className="bk-dialog-actions">
        <Button variant="secondary" onPress={onDone}>Cancel</Button>
        <Button type="submit" isDisabled={busy || !old || !next}>Change</Button>
      </div>
    </form>
  );
}

function DeleteLogin({ onBack }: { onBack: () => void }) {
  const { deleteLogin, close } = useSync();
  const [password, setPassword] = useState("");
  const { busy, error, run } = useStep(true);
  const submit = () => {
    if (!password) return;
    void run(async () => {
      await deleteLogin(password);
      close();
      toast("Login deleted.");
    });
  };
  return (
    <form className="bk-form" onSubmit={onSubmit(submit)}>
      <p className="bk-dialog-body">This device keeps its decks.</p>
      <Password label="Password" name="password" value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
      <Failed line={error} />
      <div className="bk-dialog-actions is-danger">
        <Button variant="secondary" onPress={onBack}>Cancel</Button>
        <Button type="submit" isDisabled={busy || !password}>Delete</Button>
      </div>
    </form>
  );
}

/** The question before a sign out that would lose something. */
function SignOutQuestion({ lost, onCancel }: { lost: number; onCancel: () => void }) {
  const { signOut, backUp } = useSync();
  const { busy, error, run } = useStep();
  return (
    <div className="bk-form">
      <p className="bk-dialog-body">{lost > 0 ? `${toSend(lost).replace(" to send", "")} ${lost === 1 ? "change is" : "changes are"} not sent.` : "The decks leave this device."}</p>
      <Failed line={error} />
      <div className="bk-dialog-actions is-stack">
        <Button variant="secondary" autoFocus onPress={onCancel}>Cancel</Button>
        <Button variant="secondary" isDisabled={busy} onPress={() => void run(backUp)}>Back up</Button>
        <Button variant="danger" isDisabled={busy} onPress={() => void run(signOut)}>{lost > 0 ? "Sign out anyway" : "Sign out"}</Button>
      </div>
    </div>
  );
}

type View = "main" | "password" | "delete" | { lost: number };

function Account() {
  const { login, timer, unsent, syncNow, startSignOut, signOut, stay, isOpen, close } = useSync();
  const [view, setView] = useState<View>("main");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [leaving, setLeaving] = useState(false);
  const ended = timer.problem === "signed-out";

  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      const { lost, ended } = await startSignOut();
      // All is on the server: nothing to ask.
      if (lost === 0 && !ended) await signOut();
      else setView({ lost });
    } catch (e) {
      console.error(e);
      toast.error("banki couldn't sign out.");
      stay();
    }
    setLeaving(false);
  };
  const cancel = () => {
    stay();
    setView("main");
  };
  const dismiss = () => {
    if (leaving) return;
    if (typeof view === "object") stay();
    close();
  };
  // A sheet that was closed starts at the front again.
  useEffect(() => {
    if (!isOpen) setView("main");
  }, [isOpen]);

  const { mark, words } = syncState(timer, unsent);
  const form = login === null || (ended && view === "main");
  const title = typeof view === "object" ? "Sign out?" : view === "password" ? "Change password" : view === "delete" ? "Delete login" : form ? (login === null && mode === "signup" ? "New login" : "Sign in") : login.name || "Sync";

  return (
    <Sheet isOpen={isOpen} onClose={dismiss} title={title} alert={typeof view === "object"}>
      {typeof view === "object" ? (
        <SignOutQuestion lost={view.lost} onCancel={cancel} />
      ) : form ? (
        <SignIn name={login?.name ?? null} mode={mode} setMode={setMode} onSignOut={() => void leave()} />
      ) : view === "password" ? (
        <ChangePassword name={login.name} onDone={() => setView("main")} />
      ) : view === "delete" ? (
        <DeleteLogin onBack={() => setView("main")} />
      ) : (
        <div className="bk-form">
          <p className="bk-sync-state" role="status"><SyncMark mark={mark} />{words}</p>
          {timer.problem !== null && unsent > 0 && <p className="bk-note">{toSend(unsent)}</p>}
          <div className="bk-dialog-actions is-stack">
            {timer.problem === "reload"
              ? <Button onPress={() => location.reload()}>Reload</Button>
              : <Button isDisabled={timer.busy || leaving} onPress={syncNow}>{timer.busy ? "Syncing…" : "Sync now"}</Button>}
          </div>
          <ActionBar label="Login">
            <Action icon={<IconKey />} isDisabled={leaving} onPress={() => setView("password")}>Password</Action>
            <Action icon={<IconSignOut />} isDisabled={leaving} onPress={() => void leave()}>{leaving ? "Signing out…" : "Sign out"}</Action>
            <Action icon={<IconTrash />} isDanger isDisabled={leaving} onPress={() => setView("delete")}>Delete</Action>
          </ActionBar>
        </div>
      )}
    </Sheet>
  );
}

/** Mounted only where there is something to show. */
export function AccountSheet() {
  const { available, epoch } = useSync();
  return available ? <Account key={epoch} /> : null;
}
