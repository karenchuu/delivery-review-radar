# Delivery Review Radar (外送評論雷達)

**English** | [繁體中文](README.zh-TW.md)

Before you order delivery, check what Google reviews say about the restaurant's hygiene, taste, speed and service.

Open the side panel on a foodpanda or Uber Eats restaurant page and the extension will:

1. Extract the restaurant's name, address and menu
2. Find the same restaurant on Google Maps
3. Read reviews from the past year, newest first (if there are fewer than 15, it fills up with older ones until there are 15)
4. Summarize the key points with the model you choose

> Not an official foodpanda, Uber Eats or Google tool. Everything it shows is an automated summary of third-party reviews, for personal reference only. See the [Disclaimer](#disclaimer).

The UI is available in English and Traditional Chinese, and it is designed for restaurants in Taiwan.

![Demo](docs/demo.en.gif)

A walkthrough of the English UI with demo data (about 33 seconds). [Download the MP4](docs/demo.en.mp4)

![Demo in Chinese](docs/demo.gif)

A recording of the Chinese UI in real use (about 26 seconds, some parts sped up). [Download the MP4](docs/demo.mp4)

## Features

- **English or Chinese UI**: Switch with the EN / 中文 button at the top of the side panel, or in Settings. It follows your browser language by default. With the English UI, AI summaries are written in English too
- **Restaurant matching**: Compares name, city, street address and distance. If no restaurant has a similar name, it searches by address for the same street number. If the address doesn't match either, it asks you to confirm before writing a summary
- **Hygiene alerts**: Cockroaches, bugs, hair or other foreign objects, stomach problems, mold, undercooked food. A context-aware keyword scan runs first (it skips negations like "no cockroaches"), then the AI reads each review. Keyword false positives can be removed with one click
- **Four dimensions**: Hygiene, taste, speed and service, each scored 1–5, with the biggest problem called out at the top
- **Operations alerts**: One kitchen listed under several restaurant names, restaurants that keep taking orders after closing, orders marked ready when they aren't
- **Recommended and avoid**: Dishes to order and dishes to skip, shown side by side
- **Menu item stats**: Matches the delivery page's menu against the reviews to show which dishes get praised or criticized (no model needed)
- **Recent reviews only**: The past 12 months by default, newest first, filled up to 15 if there are too few. Adjustable to 3, 6 or 24 months, or no limit
- **Local stats first**: Local statistics appear right away while the AI sections show "generating"
- **Automatic retry**: If Google Maps doesn't load, it re-runs the query automatically, up to 3 times
- **Switch models without re-fetching**: Re-summarize the reviews already collected with a different model; earlier summaries are kept
- **Local history**: Searchable, exportable to Markdown or JSON

## Models

Model lists come live from each provider's `/models` API. The dropdown defaults to "Auto", which picks the newest fast model (mini, flash, haiku).

| Option | Cost | Notes |
|---|---|---|
| ChatGPT subscription (Sign in with ChatGPT) | Uses your ChatGPT plan | OpenAI's official flow for open-source and personal projects, currently in preview |
| Hand off to claude.ai / chatgpt.com | Uses your web subscription | Opens a new tab and fills the prompt into the input box; you press send |
| Claude, OpenAI, Gemini, OpenRouter API | Pay per use | Your own API key |
| Ollama | Free | Local models; your data never leaves your computer |

Anthropic's terms don't allow Claude Pro / Max subscriptions to be used in third-party tools, so to use Claude you either add an API key or choose "Hand off to claude.ai".

## Install (development build)

1. In Chrome, go to `chrome://extensions` and turn on "Developer mode" (top right)
2. Click "Load unpacked" and select this folder
3. Open a restaurant page on foodpanda or Uber Eats and click the radar icon in the toolbar to open the side panel
4. When a restaurant is detected, the "查評論" (check reviews) button glows. Click it to start. Automatic analysis is off by default and can be turned on in Settings

## Development

```bash
npm install            # jsdom, only needed for tests
npm test               # unit tests: extraction, matching, keywords, date ranges, etc.
npm run pack           # builds dist/delivery-review-radar-<version>.zip for the Chrome Web Store
npm run store-images   # regenerates store screenshots and promo images (needs Playwright)
```

```
background.js        Main flow: matching, reading reviews, summarizing, history
content/extract.js   Extracts name, address and menu from delivery pages
content/delivery.js  Content script for delivery pages
content/gmaps.js     Injected only into the Google Maps tab the extension opens; reads reviews
lib/                 Keywords, matching, models, prompt, export
sidepanel/ options/  UI
store/               Store assets and listing copy (LISTING.md)
docs/privacy.html    Privacy policy
```

## Known limitations

- Reading Google Maps reviews depends on the page structure (`data-review-id`, `aria-label`), so a Google redesign can break it. All of that code is in `content/gmaps.js`
- Reading Google Maps pages isn't permitted by Google's Terms of Service; this is meant for light personal use. The Places API is the official route, but it returns at most 5 reviews per place
- The keyword scan can't detect sarcasm and can misfire; the AI review pass is what handles those cases

## Privacy

There is no relay server. API keys, login credentials and history are stored only in `chrome.storage.local`. See [docs/privacy.html](docs/privacy.html).

## Disclaimer

This tool is for personal reference before ordering. Everything it shows is compiled from reviews that third-party users posted publicly on Google Maps, processed by keyword matching and automated AI summarization. It may match the wrong restaurant, take reviews out of context, or be outdated or wrong. Results don't represent the author's views and are not statements or findings of fact about any restaurant's hygiene, food safety or legality. This tool is not affiliated with foodpanda, Uber Eats, Google or any restaurant. Please don't publish results as grounds for accusing a restaurant; for food-safety concerns, rely on announcements from the health authorities.

## License

[AGPL-3.0](LICENSE). Copyright © 2026 Karen.
