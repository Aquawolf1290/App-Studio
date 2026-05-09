# App Studio

AI-powered Website to Native App Generator for turning websites into customizable mobile app experiences with native preview, selective fallback rendering, and Android build export.

## Overview

App Studio is a full-stack builder that takes a website URL, analyzes its structure, classifies important UI and data patterns, reconstructs the experience into a native-first app schema, and exports working mobile project output.

This project is not designed as a simple WebView wrapper. The main path is:

`Website -> analysis -> semantic mapping -> native app schema -> interactive preview -> exportable mobile app`

Fallback rendering still exists, but only for unsupported or protected flows.

## Screens

### Builder overview

![Builder overview](docs/assets/builder-overview.svg)

### Unified native preview

![Unified native preview](docs/assets/native-preview.svg)

### Agent workflow

![Agent workflow](docs/assets/agent-workflow.svg)

## What this project does

- Accepts a public website URL
- Verifies ownership with meta tag or uploaded file flows
- Crawls site metadata, navigation, DOM sections, imagery, and content blocks
- Detects semantic structures such as heroes, promos, product lists, grids, forms, and navigation
- Builds a native app blueprint for Android and iOS previews
- Supports selective fallback preview for flows that cannot be safely reconstructed
- Generates interactive mobile app output from template-driven code generation
- Supports Android APK and AAB export through the local Android builder
- Creates PWA output with manifest, service worker, and offline page
- Supports Firebase push notification registration and sending

## Product direction

The current architecture is built around a native-first app generator:

- shared preview renderer for Android and iOS
- semantic UI mapping instead of generic card dumping
- data-aware platform adapters for connected experiences
- fallback proxy for hard-to-reconstruct or blocked pages
- template-based code generation for interactive mobile output

## Tech stack

### Frontend

- React
- Vite

### Backend

- Node.js
- Express
- MongoDB

### AI and orchestration

- LangChain for agent orchestration
- OpenAI API for structured generation

### Mobile and export

- React Native / Expo template generation
- Dedicated local Android build flow

### Notifications

- Firebase Cloud Messaging

## Architecture

### Agent pipeline

The backend is organized as an agent pipeline around a shared conversion state:

```json
{
  "url": "",
  "rawHtml": "",
  "components": [],
  "semanticComponents": [],
  "dataLayer": {},
  "navigation": {},
  "mappedUI": {},
  "optimizedUI": {},
  "code": {}
}
```

### Main agents

- `supervisorAgent`
  - orchestrates the full pipeline
- `websiteAnalyzerAgent`
  - collects structure, metadata, content, and links
- `structureGeneratorAgent`
  - creates app sections and hierarchy
- `uiMapperAgent`
  - maps semantic structures into native preview blocks
- `codeGeneratorAgent`
  - injects JSON data into the mobile app template
- `optimizationAgent`
  - applies preview and fallback rules

### Backend services

- preview proxy and fallback rendering
- Android local build pipeline
- verification service
- notification service
- conversion and template rendering service

## Repository structure

```text
.
|- backend/
|  |- agents/
|  |- routes/
|  |- services/
|  |- tools/
|  `- server.js
|- frontend/
|  |- src/
|  `- package.json
|- templates/
|  |- pwa/
|  `- react-native/
|- docs/
|  `- assets/
`- README.md
```

## Quick start

### 1. Clone the repository

```bash
git clone https://github.com/Aquawolf1290/App-Studio.git
cd App-Studio
```

### 2. Install backend dependencies

```bash
cd backend
npm install
copy .env.example .env
```

Fill in your backend `.env` values before running production-like features.

### 3. Install frontend dependencies

```bash
cd ..\frontend
npm install
copy .env.example .env
```

### 4. Start MongoDB

Make sure MongoDB is running locally or point `MONGODB_URI` at your hosted instance.

### 5. Start the backend

```bash
cd ..\backend
npm start
```

Backend health check:

- [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health)

### 6. Start the frontend

Recommended local port:

```bash
cd ..\frontend
npm run dev -- --host 127.0.0.1 --port 5190
```

Open:

- [http://127.0.0.1:5190/](http://127.0.0.1:5190/)

## Environment files

### Backend `.env`

```env
PORT=4000
FRONTEND_URL=http://127.0.0.1:5190
MONGODB_URI=mongodb://127.0.0.1:27017/ai-website-to-app
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
PUBLIC_BASE_URL=http://127.0.0.1:4000
PUBLIC_MOBILE_API_URL=http://127.0.0.1:4000
REQUIRE_SITE_VERIFICATION=false
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
EXPO_TOKEN=
EXPO_OWNER=
EXPO_PROJECT_ID=
ANDROID_GOOGLE_SERVICES_JSON_PATH=
ANDROID_BUILD_PROVIDER=auto
ANDROID_SDK_ROOT=
ANDROID_HOME=
JAVA_HOME=
ANDROID_KEYSTORE_PATH=
ANDROID_KEYSTORE_PASSWORD=
ANDROID_KEY_ALIAS=
ANDROID_KEY_PASSWORD=
```

### Frontend `.env`

```env
VITE_API_BASE_URL=http://127.0.0.1:4000
```

## Running on a phone

If your phone is on the same Wi-Fi network:

1. Find your computer's local IP
2. Start the frontend with `--host 0.0.0.0` if needed
3. Open `http://YOUR_LOCAL_IP:5190/` on the phone browser
4. Keep the backend running on port `4000`

Example:

```bash
npm run dev -- --host 0.0.0.0 --port 5190
```

## Android build flow

The platform supports a local Android builder for APK and AAB generation.

### Required tools

- Android SDK
- Java JDK
- Gradle-compatible environment

### Backend build status endpoint

- `GET /api/android/system`

### Build status by job

- `GET /api/android/status/:jobId`

### Download outputs

- `GET /api/android/download/apk/:jobId`
- `GET /api/android/download/aab/:jobId`

## API overview

### Convert a website

`POST /api/convert`

```json
{
  "url": "https://example.com",
  "verificationToken": "optional-token",
  "buildAndroid": false,
  "builderConfig": {}
}
```

### Start site verification

`POST /api/verification/challenge`

```json
{
  "url": "https://example.com"
}
```

### Verify ownership

`POST /api/verification/verify`

```json
{
  "url": "https://example.com",
  "token": "challenge-token",
  "method": "meta"
}
```

### Register a push token

`POST /api/notifications/register-token`

```json
{
  "siteUrl": "https://example.com",
  "token": "device-token",
  "platform": "android"
}
```

### Send a notification

`POST /api/send-notification`

```json
{
  "siteUrl": "https://example.com",
  "title": "New update",
  "body": "Your app has fresh content."
}
```

## Preview modes

The builder currently supports:

- `Native`
  - reconstructs the app as a native-first preview
- `Hybrid`
  - combines native reconstruction and fallback routes
- `Fallback`
  - uses the in-app preview proxy for unsupported pages and protected flows

## Fallback rendering notes

Fallback preview is still useful, but there are some real-world limits:

- anti-bot protected sites may block preview
- some checkout or secure account flows can require platform-specific integration
- unsupported pages may stay as fallback instead of being reconstructed

The project now keeps fallback requests inside the app preview whenever possible, including:

- proxied link navigation
- proxied HTML form submits
- proxied JavaScript cart and XHR requests
- preview session cookie persistence

## How the generated app works

The mobile export path uses template-driven code generation.

Instead of asking AI to write a whole mobile codebase from scratch every time, the system:

1. analyzes a site
2. creates structured JSON
3. injects that JSON into an app template
4. wires navigation, state, images, and fallback routes

This gives more stable output and fewer broken mock screens.

## Contributing

If you want to work on the project:

1. fork the repo
2. create a feature branch
3. run frontend and backend locally
4. keep generated output out of commits
5. open a pull request with a short summary and screenshots

## Recommended next improvements

- richer platform adapters for Shopify, WordPress, and portal systems
- stronger semantic detection for commerce and dashboard flows
- iOS export-ready pipeline
- visual drag-and-drop editor
- plugin marketplace and extension contracts
- stronger app authentication and billing

## Repository description

If you want a clean GitHub description, use:

`AI-powered Website to Native App Generator that converts websites into interactive Android/iOS app experiences with native preview, fallback rendering, APK export, and app builder customization.`
