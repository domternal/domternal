# Mobile editor checks

Build the editor packages and the self-contained fixture from the repository root.

```sh
pnpm build
node e2e/mobile-device/build.mjs
```

The generated `tmp/domternal-mobile.html` includes the current editor build and the manual checklist. Rebuild it after code changes. Use only a freshly generated local copy. No web server is required.

## Opt-in physical iPhone check

On a Mac with Safari WebDriver already configured, connect a paired, unlocked test iPhone. The device must be available for Safari remote automation. Disconnect other test iPhones if the specific handset matters. Close any other WebDriver session. Run the following in a separate terminal.

```sh
safaridriver -p 4444
```

In the project terminal, run the check.

```sh
node e2e/mobile-device/safari.mjs --port 4444
```

The client only addresses the specified loopback port on 127.0.0.1. It requests Safari on iOS with device type iPhone and `safari:useSimulator` set to false. It sends the fixture into a new blank automation tab, clicks the editor, positions the caret at the end of “Hello”, sends “ world” through WebDriver, then clicks Undo and Redo. Each step checks the text and word count. The client closes its session even on a failed assertion. Stop the driver with Ctrl+C in its terminal when finished.

No arguments prints help without starting a session. The client never enables automation, changes system settings, starts a server, installs software, or falls back to another browser. For local capability and pairing requirements see `man safaridriver`. If the driver cannot create the requested session or refuses scripting a blank tab, record the check as blocked. Only a completed device run counts as a pass.

## Manual follow-up

Use the generated page on the test device in a browser that runs its inline script. Confirm that the status shows **Ready**. A file preview that shows **Loading** cannot run this check. Follow the checklist on the page using the actual software keyboard. Verify that a real tap reports **touch**, the caret remains visible after rotation, selection handles work, and predictive text, accented words and emoji commit once. Record the device model, OS, browser version, orientation and any failure. WebDriver text entry alone does not establish physical keyboard or touch behavior.

## Offline transport tests

```sh
node --test e2e/mobile-device/safari.test.mjs
```

These use an in-memory WebDriver responder to check session selection, the command sequence, error reporting and cleanup. They never start Safari or contact a device.
