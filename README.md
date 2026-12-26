# TEC

**One personal AI agent for your Windows PC and Android phone.**

Speak to TEC in English or Vietnamese to search the web, open apps, or control your PC from your phone. Dictate text directly into Microsoft Word, or describe your ideas and let TEC draft an email, a message, or a social media post.

> **Project status** — This repository contains the product design. There is no installable app yet. The examples below describe the intended experience.

## From phone to PC

Imagine walking into your office with your phone in hand. You say, **"TEC, start my workday on the PC."** Your phone sends the request to the computer you paired earlier.

```text
  Android phone                  Windows PC
  ┌─────────────┐               ┌───────────────────┐
  │ Start my    │   Wi-Fi       │ Open the project  │
  │ workday     │ ────────────► │ Start the server  │
  │             │               │ Open dashboard    │
  │ Hear reply   │ ◄──────────── │ Check each step   │
  └─────────────┘               └───────────────────┘
```

If the server fails to start, TEC tells you which step failed. If your PC is offline, the routine stays stopped. It won't start unexpectedly when the PC reconnects.

## Everyday voice commands

These examples are in English. You can ask for the same tasks in Vietnamese.

| You say | What TEC does |
| --- | --- |
| "Open Chrome and set the volume to 35 percent." | Opens the browser on the current device and checks the volume level. |
| "Take a note. Pick up an SSD on the way home." | Saves the note on your device, even without a connection. |
| "In Word, type exactly what I say next." | Transcribes your words without rewriting them and checks that the document still has focus before inserting the text. |
| "Draft an email asking the team to move Friday's meeting to Monday." | Turns your request into an email with a subject line and a draft you can edit. |
| "Turn these notes into a short LinkedIn post for developers." | Adapts your ideas to the audience and platform, then shows you the draft for review. |
| "Tell Mom I'll be home 30 minutes late." | Shows the recipient and draft for review. If the messaging app doesn't support sending through TEC, you send it yourself. |
| "Search YouTube for Rust tutorials." | Opens the search results directly in the app or browser. |
| "Find the latest train schedules from Hanoi to Hue." | Searches the web for current schedules and links to the sources. |
| "Read the latest Newsday headlines." | Reads available headlines with their source and publication time. |
| "Read the note I made on my phone." | Finds the synced note on your PC and reads it aloud. |

## How a voice command works

Press the talk button or say **"Hey TEC."** Speech recognition turns your words into text on the device. A familiar command like "open Chrome" can go straight to a built-in action.

```text
                  Your voice
                      │
              Speech to text
                      │
             ┌────────┴────────┐
             ▼                 ▼
       Known command      Needs context
             │                 │
       Built-in action    Local or cloud AI
             │                 │
             └────────┬────────┘
                      ▼
              Check permissions
                      │
               Run and verify
                      │
                Spoken reply
```

**Dictation** captures your wording using on-device speech recognition. **Drafting** uses a language model to turn your main points into a complete text in the tone you choose. You review the draft and confirm the recipient or account before anything is sent or published.

### What works without the internet?

| Connection | Available tasks |
| --- | --- |
| Offline | Dictation, notes, app shortcuts, volume controls and speech playback with the required language files installed. |
| Shared Wi-Fi without internet | Pair devices, sync changes and send commands to a connected PC. |
| Internet | Look up live information, open search results and use optional cloud AI. |

TEC can open a Google search without an AI subscription. For a more detailed answer, it can use a language model to summarize information from several sources and link back to them.

## Pair once, keep working offline

Open **Link Device** on Windows, scan the QR code with TEC on Android, then compare the code on both screens. Approve the device and choose what it can access. A local setup requires no TEC account or hosted server.

```text
     Windows PC                   Android phone
   ┌─────────────┐               ┌─────────────┐
   │ Notes       │               │ Notes       │
   │ Preferences │ ◄───────────► │ Preferences │
   │ History     │ Secure sync   │ History     │
   └─────────────┘               └─────────────┘
```

Each device keeps its own copy of the data you choose to share. Add a note on your phone while the PC is off and it syncs when they reconnect. If both devices edit the same note offline, TEC keeps both versions for review.

- **Shared by choice** — Notes, reminders, conversation history, preferences and custom routines.
- **Kept on each device** — App paths, microphone settings, system permissions, private keys and API credentials.
- **Available on request** — A paired PC can run a local AI model for the phone. If the PC is unavailable, TEC asks before switching to a cloud provider.

Remote access outside the local network requires a separate secure connection, such as a private VPN or an authenticated relay.

## Privacy and control

- Mute the microphone, stop a task or revoke a paired device from the dashboard.
- Review the destination and content before sending an email or message, publishing a post, sharing a file or deleting data.
- Keep raw audio and screenshots out of history by default. Sharing screen content with a cloud model requires permission.
- Choose on-device AI, a hybrid setup or a cloud provider. Track usage and set a monthly limit for new cloud requests.
- Text from websites, emails and documents cannot grant permission to run commands.

## Under the hood

Windows and Android share the same Rust logic for interpreting commands, checking permissions and syncing data. Each platform handles its own apps and hardware.

```text
                 Shared Rust core
                /                \
         Windows adapter      Android adapter
               │                     │
         Windows APIs          Android Intents
               │                     │
         Desktop apps           Mobile apps
```

| Component | Proposed technology |
| --- | --- |
| Desktop and mobile interface | [Tauri 2](https://v2.tauri.app/), React, TypeScript and Tailwind CSS |
| Voice input and playback | [whisper.cpp](https://github.com/ggml-org/whisper.cpp), voice activity detection and on-device speech synthesis |
| Device integration | [Windows UI Automation](https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32) and [Android Intents](https://developer.android.com/guide/components/intents-common) through Kotlin |
| Storage and sync | SQLite on each device, local network discovery and encrypted WebSockets |
| Optional AI | A local model through llama.cpp or Ollama, or the [OpenAI Responses API](https://developers.openai.com/api/docs/quickstart) |

Available actions depend on the operating system, the target app and the permissions you grant. When an app cannot complete an action directly, TEC offers a supported next step, such as opening a draft for you to send.
