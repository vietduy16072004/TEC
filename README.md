<h1 align="center">
  <img src="design/brand-01/TEC-Wordmark.svg" width="260" alt="TEC">
</h1>

<p align="center"><strong>A personal AI agent for Windows and Android.</strong></p>

Use English or Vietnamese to launch apps, control music and work with visible controls on a phone or PC. Try a typed command first. Voice input, device pairing, browser access and cloud AI are optional.

[Download TEC 4.1](https://github.com/vietduy16072004/TEC/releases/tag/v4.1) · [Control guide](V3.md) · [Media examples](V2.md) · [APK verification](https://github.com/vietduy16072004/TEC/actions/workflows/android.yml)

## Install the 4.1 sandbox preview

This preview brings faster Android app lookup, Vietnamese speech alternatives and more natural app and chat commands to Android and Windows. The browser companion waits for supported pages to load and cancels selection on navigation. See [the voice and app control plan](V4.1.md) for scope and validation. Install the APK over the existing sandbox app. Close TEC on Windows, extract the complete ZIP into a fresh folder and launch the new executable. Replace the files in your unpacked extension folder and click **Reload** in the browser's extension manager.

In **Settings → Wake by voice → Test command recognition**, say a phrase to preview the transcript without executing it. When available, the timing covers final processing only. Android may use its network speech provider. See the [offline voice evaluation](scripts/voice-lab/README.md) for model results and limitations.

Run `Get-FileHash <file> -Algorithm SHA256` and compare the result with the SHA-256 value beside the download on GitHub. These are evaluation builds. Back up local data before upgrading.

| Download | Getting started |
| --- | --- |
| Windows x64 ZIP | Extract the unsigned portable build to a writable folder and open `TEC.exe` with WebView2 installed. The local speech engine and models are included. Keep the `voice` folder beside TEC.exe. Press Ctrl+Alt+T while TEC is running to open TEC Mini. Local AI models are separate. |
| Android APK | Install the universal debug APK on ARM64 or x86-64. Android requires the same signing identity to update an existing sandbox installation. |
| Browser ZIP | Extract it, enable developer mode at `chrome://extensions` or `edge://extensions` and load the unpacked folder. In TEC Desktop, choose **Settings → Browser → Create code**. Pair within two minutes and allow each HTTPS site individually. |

## Try TEC 4 in a minute

| What to try | Android | Windows |
| --- | --- | --- |
| Open the assistant | Select TEC as the default digital assistant, then use the phone's assistant shortcut. On supported phones, assign the power button to the digital assistant. | Start TEC and press **Ctrl+Alt+T** to open TEC Mini. Drag the panel to reposition it. |
| Resume music | Pause a track in your player, then say **Phát tiếp** or **Play** from the panel. | Pause a track, open TEC Mini and try **Play**, then **Pause**. |
| Send a command to a PC | Pair the PC first. Review the draft and destination in TEC before confirming. | Keep TEC running and grant only the permissions needed for the paired phone. |

### Voice and playback settings

- **Music player** — Choose **Active session**, Spotify, YouTube Music or Zing MP3. If playback does not start, open the selected app and play a track once. A sent request alone does not confirm playback.
- **Voice library** — Select the interface language, use **Preview** to hear a voice and choose **Save voice**. The list depends on the device. **On device** and **Online** describe speech output. Android voice input may require a separate language pack.
- **Vietnamese reading styles** — Mộc, An, Mai, Lam, Minh and Hạ use installed voices with different speaking rates and pitches. Several styles may share a speaker. Use **Manage Android voices** for system voice options.
- **Preferences → Send after 1 second** — Supported local voice commands start counting down on a matching preview. Changed wording restarts the timer. On Android, the floating assistant can also act on a stable first-video command if final recognition stalls. Other commands wait for the final transcript. Edit the text or cancel to prevent automatic execution. Use the paper plane to send immediately. PC requests from the Android panel still require review.

### Wake by voice

In **Settings → Wake by voice**, choose **Test** and say “Hi Tét”. For hands-free use, wait for the listening panel before speaking your command.

- **In TEC** — The in-app listening session lasts up to five minutes and stops when TEC loses focus.
- **Across apps** — Turn on **Listen across apps** for the current session. On Android 12 or later, select TEC as the default digital assistant, allow microphone access for the bundled [Vietnamese Vosk model](https://alphacephei.com/vosk/models) (small-vn-0.4, Apache 2.0). Android accepts the greetings Hi Tét and Hi Téc, the standalone names Tét and Téc, and the letters T-A-C or T-E-C. Wait for the panel before speaking a command. Long commands wrap below the countdown. Listening pauses while locked and during calls. The original greeting detector runs independently of the extended vocabulary. Use the full greeting during media playback. Android may silence the input if another app is recording. During silence, local speech decoding pauses while the microphone remains available to detect sound. Listening resumes automatically after unlocking or after a call ends. In the Android digital assistant settings, tap the default assistant row and select TEC. On supported phones the assistant button can open the panel while locked. Unlock through Android before commands run. For first-item selection, enable TEC Accessibility and invoke the panel over a YouTube feed or the Messenger, Apexbolt or Zalo inbox. Say “Mở video đầu tiên” or “Mở tin nhắn đầu tiên trên AB”. Stop from Settings or the microphone notification. On Windows, keep TEC running with its local voice files and use **Stop wake listening** to turn it off.
- **Privacy and battery** — Wake detection runs locally. The microphone stays in use while listening and can increase battery and CPU use. Follow-up commands use normal speech recognition. Android speech providers may use the network.

### Try the compact assistant

| Say | Where to test |
| --- | --- |
| “Tắt nhạc”, “Dừng nhạc” or “Stop” | Start playback first. TEC requests a pause so you can resume later. |
| “Mở video đầu tiên” | Open TEC over a visible YouTube video list. On Windows, allow the active www.youtube.com tab in the paired extension. |
| “Mở phiên chat đầu tiên” | Open TEC over the Messenger, Apexbolt or Zalo inbox on Android. On Windows, use an approved www.messenger.com inbox tab. This opens a conversation without sending a message. |

### Open an app and select an item

Try “Mở Messenger và mở tin nhắn Văn Thiên Trần”, “Mở Messenger và mở tin nhắn đầu tiên” or “Mở YouTube và mở video đầu tiên”. TEC only opens the selected conversation. It does not send a message.

- Android uses TEC Accessibility. On Windows, YouTube and Messenger open in the default browser. Sign in, pair the Browser companion and allow automation for **www.youtube.com** and **www.messenger.com** first. Keep the tab active.
- Inbox searches start at the top of a scrollable list. Use a number, a name or initials. TEC ignores accents and emoji and can match a truncated title. Use a full name if an abbreviation is ambiguous. Searches are bounded and may miss older conversations.
- For Zalo and Apexbolt, name the app explicitly. Try “Mở Zalo và mở tin nhắn thứ hai” or “Mở AB và mở tin nhắn Nhóm Bơ”. On Windows this needs the installed app to expose a recognizable conversation list and selectable items to Windows UI Automation. Availability depends on the app version.
- On YouTube, the first eligible item can be a regular video, mix or playlist. TEC skips recognized ad slots.


On Android, selecting visible items requires the optional TEC Accessibility service. A different layout, a hidden item or an unrecognized label may prevent selection. Confirm the result in the target app.

## More commands

Choose **EN** or **VI**. Tap the microphone, speak and wait for the countdown or press the **paper plane** to send. TEC shows the submitted text. Use **■** to review or edit first. Windows transcribes locally and Android uses the system speech provider, which may use a network connection.

| Command | Result |
| --- | --- |
| `Open Spotify` | Find an installed app by its display name. |
| `Open AB` or `Mở AB` | Launch Apexbolt when installed. You can also add a single letter such as `A` as a personal voice alias in the library. |
| `Open Word` or `Mở Zalo` | Resolve the app using the enabled voice aliases. |
| `Open Chrome extensions` | Open the extension manager on Windows. |
| `Close Chrome` | Ask Windows to close the matching window. Select a window if needed. |
| `Search for train schedules` | Open a web search. |
| `Open playlist US` | Navigate to a visible playlist without requesting playback. |
| `Play playlist US` | Find the named playlist and request playback. |
| `Play` | Resume the current track. |
| `Next track` or `Previous track` | Use the player controls. |
| `On github.com, click Issues` | Start a task and review the matching control. |

In **Settings → App & website library**, expand a supported app to review built-in commands, manage voice aliases and inspect learned actions. Spotify offers up to ten desktop shortcuts including play, pause, previous, next and five-second seeking. Availability depends on the player and platform. The library filters out selected shortcuts and utilities while preserving installed apps and saved workflows.

### Personal voice aliases

Open **Settings → App & website library** to browse or search a dedicated page. Expand an app or saved website and enter a short phrase, for example `my messages`. Say `Open my messages` or `Mở my messages`. Tap an alias to disable it or remove a custom phrase. Aliases stay on this device and exact installed names take priority.

### Managing history

Use the checkboxes in **History** to select individual commands or select the visible results. Deselect any row before confirming deletion. **Clear history** covers the entire history including older and filtered entries. Deletions follow the existing revision and sharing rules. Notes are separate.

## App and website controls

TEC reads available controls using Windows UI Automation, Android Accessibility or the paired browser extension. Review the target before acting. Auto-run handles up to eight navigation steps. Check the result in the target app, especially if the layout changes. See the [control guide](V3.md) for saved navigation, OCR and optional Vision.

Local scanning works without an API key. Sending a Vision request shares the processed preview and goal with OpenAI through the PC. Mask private content before sending. Android requires separate PC permission for Vision and Android 14 or later for window capture.

## Android preview

Download the APK from GitHub Releases. The debug build uses the sandbox package `com.vietduy.tec.sandbox` and is intended for testing. Updates require a matching signing identity.

If you choose TEC as your default digital assistant, Android’s assistant shortcut opens a compact command panel over the current screen. With microphone permission, the panel starts listening automatically. Tap the text field to type, the paper plane to send, the TEC logo to expand or Back to dismiss. If Android still opens the old panel after upgrading, select TEC again as your default digital assistant. The panel handles app launches, time, web searches and media controls. Commands targeting a paired PC open a draft for review. The exact shortcut depends on the device. Back also returns from the library to Settings and then to the previous page.

Launching apps does not require Accessibility. If Android blocks the optional service, review the [Android restricted settings guidance](https://support.google.com/android/answer/12623953) first. Only if you trust the build, open the TEC app info menu, choose **Allow restricted settings** if available, then return to Accessibility to enable the service. Device policies may prevent changes.

For Spotify, sign in to the official Android app. Open **TEC → Settings → App and web controls**. The optional Android Accessibility service can read window contents. On request it can read labels, tap controls and fill fields in the selected app or site. Turn the service off in Android Accessibility settings at any time. Launching apps does not require this permission.

Choose the local phone as your target. TEC brings Spotify forward and looks for controls in English or Vietnamese. Make the playlist visible in Your Library, or expand the player if its controls are hidden. Hidden items, duplicate names, different Spotify layouts or account restrictions can prevent playback. Android playback is experimental. Android app termination is unsupported.

## Development

Keep signing material, tokens, service credentials and database files outside version control. The Docker sandbox uses PostgreSQL on a private volume and a loopback API. Direct pairing uses port 42659 in sandbox builds and 42658 in production builds.

## Start TEC Cloud locally

Use PowerShell 7.4+, Docker Desktop with Linux containers, Node.js and the Windows development prerequisites. Run `pwsh ./scripts/local.ps1 up` in this repository. The API listens on 127.0.0.1 port 48190. PostgreSQL has no host port. Keep the Docker API on loopback. This setup does not expose an Internet relay.

### Connect a phone over Wi-Fi

1. Install the 4.1 sandbox APK over the previous sandbox build. Keep the Windows sandbox and Docker running on the same trusted Wi-Fi network as your phone. Use the language menu to switch the interface and voice input together.
2. On Windows, open **TEC Cloud → Space → Local server**, enable **Allow LAN connections**, select the Wi-Fi IPv4 address and create a QR code. Invitations expire after three minutes, one use or five attempts.
3. On Android, choose **TEC Cloud → Space → Scan QR code** and allow network and camera access when prompted. Alternatively choose **Discover servers** or **Enter manually**. Use the IP, server ID and pairing code from the PC. Signing into the same account and unlocking a Space are separate steps.
4. The Windows app authenticates the device and forwards encrypted requests to Docker over loopback. The phone remembers the PC public key and tries mDNS after an IP change. If multicast is blocked, use a new QR code. Android uses foreground polling for Cloud notifications in the sandbox. Direct Space pairing and its permissions remain separate.
5. Disable the switch to stop listening. Revoke individual phones on Windows. For a lost phone also revoke its Cloud session and any direct Space pairing.

If Windows Firewall blocks the bridge on a trusted Wi-Fi network, run `pwsh ./scripts/wifi.ps1` as administrator on the host. The default program is `src-tauri/target/TEC-Local/TEC.exe`. Override it with `-Program` if needed. The rules allow TCP 48191 and UDP 5353 for that program on the current Wi-Fi interface, profile and IPv4 subnet. Remove them with `pwsh ./scripts/wifi.ps1 -Remove` before changing networks. Avoid guest networks with client isolation. Never forward these ports on the router. USB reverse forwarding to 48190 remains a developer fallback on unpaired phones.

Open Settings → TEC Cloud. Register with a test email and a unique test password. Run `pwsh ./scripts/local.ps1 mail` on the host to read recent verification or reset codes. They expire after 15 minutes. Anyone with host file access can see them. Sign in, generate a recovery key, store it separately and link the Space. Enter that same key on another signed-in device. For existing Windows data, use the optional import on the sign-in form before linking. Local records are not removed by logout. Use separate OS profiles for separate owners.

Choose collections and sync. Automatic sync is opt-in per session while the app is visible. The service stores encrypted changes and up to five snapshots. Restore creates copies. Resetting a password does not recover a lost encryption key. Use Devices to enable incoming commands, then explicitly approve each action. This preview checks for incoming commands while open. LAN and VPN remain separate direct paths. Revoke a lost phone in both places.

Use `pwsh ./scripts/local.ps1 backup` to save a PostgreSQL dump outside the volume, and `pwsh ./scripts/local.ps1 stop` to stop without deleting data. Local support operators can list tickets with `pwsh ./scripts/support.ps1` and respond with `-Ticket <id> -Reply <message>`. The app reports estimated monthly AI usage only on request. Local plan changes and support messages stay inside Docker.

## Release operations

Run `node scripts/sign.mjs local` before the first sandbox build if the local launcher has not created the key. Sign a package with `node scripts/sign.mjs local windows <exe> <version>` or the equivalent android APK. Serve only the updates directory. The app checks the channel, signature, version and artifact digest, then stages a verified newer version. On Windows close TEC and replace the executable while preserving ai and voice. Keep the previous executable and a database backup before upgrading. Android uses the system installer and requires the same signing identity.

Production is a separate, unlaunched deployment. Use infrastructure/docker-compose.prod.yml with a separate Docker context, hostname, production secrets, update signing key and application build. Compile with TEC_PRODUCTION_URL set to the HTTPS origin and TEC_UPDATE_PUBLIC set to the production Ed25519 public key. Sign outside the repository with TEC_SIGNING_KEY. Use release Android signing and a Windows signing certificate. Production requires a verified email sender and Stripe payment links configured via price IDs and a signed /stripe webhook. Paid passes last 30 days, with no automatic renewal. Local never sends mail or charges a card.

Before public release, validate TLS, email delivery, checkout, refunds, recovery drills, device revocation, update rollback, store policies, privacy terms, license notices, support procedures and real hosting costs. The preview uses one PostgreSQL connection, foreground polling, and per-installation usage estimates. It is not a multi-tenant production capacity or security certification.

## Use AI

Extract the Windows package and keep the **ai** and **voice** folders beside TEC.exe. For a source build, run `pwsh ./scripts/ai.ps1` to download the pinned CPU runtime and model. The local pack uses [llama.cpp](https://github.com/ggml-org/llama.cpp) and [Qwen2.5 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF). Both licenses are included with the pack.

Type or dictate in Assistant and tap the sparkle button. Select Ask, Analyze, Summarize or Draft. Choose **Run locally**. Android uses the paired PC after you allow **Local AI on this PC** under Space. Review output before using it. AI output never runs as a command. Saving a draft can sync it if draft sharing is enabled.

**Local only** is the default. To use OpenAI on Windows, open Settings → Intelligence, select Hybrid, enter your own API key, set a monthly USD limit and save. Review each request and choose **Send once**. For text tasks, TEC sends your input and task instructions via the Responses API with storage disabled. Local failures never trigger cloud calls. The phone cannot access the key or spend the PC budget.

The Windows account protects the key with DPAPI. The monthly estimate uses [GPT-4.1 mini standard pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini), $0.40 per million input tokens and $1.60 per million output tokens. TEC reserves a conservative amount before sending and reconciles returned usage. Interrupted requests can retain the reservation. The counter rolls over in UTC and covers only this installation. It does not enforce the provider account budget.

## Use a private network

Pair on a LAN first. Connect both devices to the same Tailscale network. Enable **Private network** on the PC. Enter its Tailscale IPv4 on the phone in Space → Devices and select **Save route**. Permit TCP 42659 (sandbox) or 42658 (production) between these two devices on the VPN. Do not forward a public port. TEC tries LAN before the configured VPN and checks the pinned device key. The phone shows the active route. After an interrupted submission, check the PC before issuing another command. **LAN only** removes the saved VPN address. Revoking the phone clears permissions.

## Run the preview

Run `npm ci` from the project root on Windows with Node.js, Rust and the Tauri 2 prerequisites installed.

- **Windows** — Run `pwsh ./scripts/windows.ps1` and open `src-tauri/target/windows/TEC.exe`. Keep the adjacent voice folder with the executable. The first build downloads the local speech engine and model.
- **Android** — Configure JDK 17, Android SDK 37 and the NDK, then run `pwsh ./scripts/android.ps1`. The debug APK targets ARM64 and x86-64. Android voice input and playback use the phone's system services. Tap the microphone to grant audio access. TEC uses the selected interface language (vi-VN or en-US). Android may use a network service for recognition. If access was denied, open App permissions in Android settings and enable Microphone. If recognition is unavailable, check your system speech provider and language packs. TEC returns recognized text for review.

The Android scanner opens in portrait and accepts a QR code from the rear camera or the system photo picker. Use a TEC Cloud code for the Wi-Fi bridge and a Space code for direct device pairing. The photo is decoded on the phone.

Choose EN or VI, tap the microphone, then send directly or stop to review. Create notes in the Notes tab. Try `Open Spotify`, `Search for train schedules`, or `What time is it?`. Typed commands work without a speech service.

Stopping for review leaves the transcript in the composer. Windows captures audio directly from the selected input and transcribes it locally. Android uses the system recognizer. To invoke TEC from an Android assistant shortcut, choose TEC as the default digital assistant on supported devices.

Use **Open an app** to browse launchable apps or type `Open Spotify` or `Mở Spotify`. TEC matches names from the Windows Apps folder or Android launcher. Use the full name when multiple apps match. A paired phone needs app control permission to launch apps on the PC.

On Windows, use `Close Spotify` or `Đóng Chrome` to request a normal window close. When the name is ambiguous, select a window. Apps may ask you to save work or minimize to the tray. TEC does not force processes to stop.

Use `Open playlist US` or `Mở playlists US` to navigate to a named Spotify playlist. TEC looks for a unique matching playlist in the visible Spotify library using Windows UI Automation. Expand the library or filter it if the item is not visible. The command does not start playback. Use `Play playlist US` for the playlist button, `Play` to resume the current track, and `Next track` or `Previous track` to navigate. TEC checks whether Spotify rewound the same track before requesting Previous a second time. Use the local device as the target for Spotify controls.

## Connect a phone to Windows

1. Open **Space → Devices** on the PC and choose **Create pairing QR**. Connect both devices to the same private network. If prompted, allow TEC on private networks only. TEC uses TCP and UDP port 42659 in the sandbox and 42658 in production.
2. On Android choose **Scan QR code** or paste the one-time code. Check the PC ID before requesting access. Verify the phone ID on Windows and approve within two minutes.
3. Enable each collection on both devices. Sharing includes older revisions. **Library** lists conflicts when two devices edit the same item offline. Choose which revision to keep. Reminders are text entries without scheduled alerts.
4. To open PC apps, enable **Run apps & searches** on Windows. Select **Run on PC** on Android and try “Open Notepad”. Available targets depend on the permissions granted and apps installed on the PC. Commands expire and are never queued offline.
5. In **Library → Custom commands**, enter a name on line one, followed by up to five supported commands. Say or type the name and review the steps. Drafts stay in TEC until you copy them elsewhere.
6. In **Transfer**, choose a file up to 2 MB. On Windows, incoming files stay in the inbox until you save or discard them. Unrecognized extensions are saved as .bin. A file offered by Windows is available until sharing stops or the app closes.

Use **Revoke phone** on Windows to end access. If you forget the PC while offline, revoke on Windows too. Revoking access leaves previous local copies intact. Discovery after a network change depends on UDP broadcasts being allowed. If blocked, revoke and pair again.

```text
Android phone       Encrypted LAN       Windows PC
Scan QR          ───────────────────►   Approve device
Local journal    ◄──────────────────►   Local journal
App request      ───────────────────►   Check access and run
```
