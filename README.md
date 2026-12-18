# VC-assistant

An Android-first AI voice chat app derived from DeepSeek's open-source [`chat-demo`](https://github.com/deepseek-ai/chat-demo).

- Use any OpenAI-compatible text API with your own Base URL, API key, and model.
- Configure ASR and TTS independently; DeepSeek voice APIs are the default.
- Local/open-source speech providers can be registered through a common interface.
- Full-screen voice calls with silence detection, subtitles, automatic read-aloud, interruption, and hang-up.
- Android packaging through Capacitor.

See [README.zh-CN.md](README.zh-CN.md) for setup, configuration, Android builds, and the speech provider contract.

## Quick start

```sh
pnpm install
pnpm dev
```

Open <http://localhost:8090> and configure the app under **模型与语音 / Model & Voice**.

```sh
pnpm mock:api   # optional local test API on port 8091
pnpm type
pnpm lint
pnpm test
pnpm build
pnpm cap:sync
pnpm cap:open
```

## License

MIT. Third-party dependencies retain their own licenses.
