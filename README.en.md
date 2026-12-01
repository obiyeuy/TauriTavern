# TauriTavern Personal · Android

Import character cards, connect a model service and chat with character settings, lorebooks and conversation history on your Android phone.

Maintained by **obiyeuy**, this personal TauriTavern fork targets **Android 8.0+ on ARM64**. The app manages local chats and settings; responses come from the service you configure. Installing the APK does not include an API key or model-service credit.

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [Русский](README.ru.md) · [Português (Brasil)](README.pt-BR.md)

**[Download the Android APK](https://github.com/obiyeuy/TauriTavern/releases/latest)** · [Usage and configuration guide (Chinese)](docs/UserGuide.md) · [Release notes](https://github.com/obiyeuy/TauriTavern/releases) · [Report an issue](https://github.com/obiyeuy/TauriTavern/issues)

## What you can do

| Feature | Purpose |
| --- | --- |
| Characters and chats | Import or create cards, edit messages, switch replies and manage conversation history |
| API connections | Configure the protocol, base URL, key and model separately |
| Presets and prompts | Adjust generation parameters, system prompts and model-specific message formatting |
| Personas and lorebooks | Define your identity in a story and provide background knowledge |
| Extensions and media | Use existing extension, image, audio and wallpaper features; investigate compatibility through specific examples |
| Local data | Manage chats, cards and settings with import, export, migration and backup tools |

Mobile navigation and grouping take inspiration from Telegram. The project retains SillyTavern data formats and extension interfaces while improving loading, narrow-screen usability and save feedback. A successful build does not guarantee compatibility with every card, MVU script, extension or service.

## From installation to your first reply

1. Open the [latest stable release](https://github.com/obiyeuy/TauriTavern/releases/latest), download the asset ending in `android-arm64-v8a.apk` and open it on your phone. Follow Android's installation prompts.
2. Create or import a character.
3. Open **API Connections**. Choose the documented protocol and enter the service URL, API key and model.
4. Save, then **Connect**. Choose a model from the returned list, or enter its exact ID when the service does not provide a list.
5. Open the character and send a message. **Test Message** sends a short model request and may use service credit.

For an OpenAI-compatible service, the source is usually **Custom (OpenAI-compatible)**. A base URL may look like `https://api.example.com/v1`; keep the provider's version path and avoid appending `/chat/completions` or `/models` yourself. Follow the service's protocol and model ID rather than guessing from a model's display name.

Start by making one connection work. Keep advanced templates and other parameters at their current defaults until the model, card or preset requires a change.

## Understanding configuration

```mermaid
flowchart LR
    connection["API connection<br/>Service, protocol, URL, key, model"] --> request["Request to the model service"]
    generation["Generation settings and presets<br/>Context, reply budget, sampling"] --> request
    story["Character, persona and lorebooks<br/>Identity and story knowledge"] --> request
    history["Chat history<br/>Messages and attachments"] --> request
    request --> reply["Generate a reply and save the chat"]
```

| What you want to change | Where to look |
| --- | --- |
| Service, model or credentials | API Connections |
| Context, response length or sampling | AI Response Configuration / generation settings |
| A reusable group of response parameters | Preset management |
| System instructions or model-specific formatting | Advanced Formatting |
| The character and story knowledge | Character Management and World Info |
| Your name, avatar and identity in a story | Persona Management |
| Fonts, theme and sending preferences | User Settings |
| App performance, data directory and backups | TauriTavern Settings |

Saving the current configuration and updating a named preset are separate actions. When restoring API connections with a preset is enabled, changing presets can also restore the source, URL and model; API keys are stored separately. Saved keys stay hidden, so an empty plaintext field can still have a **Saved** status.

## Updates and data

Public APKs are available in [this repository's Releases](https://github.com/obiyeuy/TauriTavern/releases). Download the matching personal APK and confirm the upgrade in Android's installer. The same package name and signing certificate allow an in-place upgrade without first uninstalling or clearing app data.

| Item | Behavior |
| --- | --- |
| Installation identity | `com.tauritavern.personal`, using the original personal signing certificate |
| Stable | Compares released version numbers; intended for everyday use |
| Canary | Compares source revisions; requires a published test release in that channel |
| Update checks | On app startup, or manually in **TauriTavern Version** |
| Installation | Download the release APK and confirm it in Android's installer |

There are no background push notifications or automatic APK installations. Publishing Stable does not also publish Canary. If an older test build shows no update, check its channel and run a manual check. Dismissing a startup prompt does not remove manual checking.

Chats and configuration are managed locally. Generating a reply sends the relevant messages and settings to your chosen service, so local storage does not mean all processing is offline.

Diagnostic reports include technical metadata by default. Adding detailed logs, settings and API bodies requires an explicit choice; that content may contain conversation context. Exporting a report does not upload it automatically. See the [user guide](docs/UserGuide.md) for save behavior, updates and troubleshooting.

## Troubleshooting

Keep the full error and distinguish a configuration-save failure from a connection, generation or character-script failure. For a 404, check the URL and protocol. A 503 indicates that a service is temporarily unavailable; it does not by itself show that a locally saved key was lost.

In an [issue](https://github.com/obiyeuy/TauriTavern/issues), include the app version, phone, Android version, reproduction steps and exact error. For MVU problems, also include the relevant card and extension versions and the script error. Review private content before sharing screenshots or detailed reports.

## Development and contribution

Regular users can install the APK directly. For source development, use **Node.js 24, pnpm 11 and Rust stable**. Android builds also require **JDK 21, Android SDK 36, NDK r29** and the appropriate signing configuration.

```sh
git clone https://github.com/obiyeuy/TauriTavern.git
cd TauriTavern
pnpm install --frozen-lockfile
pnpm run check
pnpm run android:build:personal
```

[Documentation](docs/README.md) · [Personal development and publishing](docs/PersonalDevelopment.md) · [Android development](docs/AndroidDevelopment.md) · [Contributing](CONTRIBUTING.md)

Task branches integrate into `dev` through PRs; Stable uses a reviewed `main` baseline. This fork maintains Android ARM64 builds and delivery. Retained source for other platforms does not imply corresponding personal release packages.

## Credits and license

Based on [Darkatse/TauriTavern](https://github.com/Darkatse/TauriTavern), using [SillyTavern](https://github.com/SillyTavern/SillyTavern) and [Tauri](https://tauri.app/). Upstream history and contributor attribution are retained; the original visual identity was designed by [@shiyue137](https://github.com/shiyue137).

Licensed under [AGPL-3.0](LICENSE).
