# Fomi Canvas — The Iteration-First Creative Environment

A production-grade, highly responsive AI Content Generation Workspace built for **Fomi** using **Next.js 14 (App Router)**, **Tailwind CSS**, and **JavaScript**.

Inspired by the creative workflows of professional designers, art directors, and photographers, Fomi Canvas replaces linear throwaway feeds with a **spatial iteration tree** where every generation is a first-class creative asset with visible lineage.

---

## 🌟 Core Concepts Implemented

### 1. Spatial Canvas & Iteration Threads (The Signature Feature)
- **Pannable & Zoomable 2D Canvas:** AI generations live as interactive nodes on an infinite canvas with zoom (`+` / `-` / 100%) and pan controls.
- **Visual Generation Trees:** SVG bezier curves visually link parent generations to branch children.
- **One-Click Branching:** Clicking **"Branch"** on any node inherits its prompt, aspect ratio, and model settings to branch a new creative variation without copy-pasting.

### 2. Always-Visible Floating Command Bar
- **Keyboard-First Prompt Dock:** A minimal floating command dock at the bottom of the canvas keeps the canvas clear while offering instant prompt entry (`⌘+Enter`).
- **Branch Context Pill:** Displays the active parent node being branched (`✦ Branching from node #...`), allowing effortless A/B tweaking.

### 3. Command Palette (`⌘ + K`)
- Instant keyboard accelerator to switch models (`Fomi Flash`, `Fomi Pro`, `Fomi Ultra`), change aspect ratios, jump to nodes, trigger random prompt inspirations, or launch comparisons.

### 4. Canvas A/B Comparison Mode (Hotkey: `C`)
- Check any 2 nodes on the canvas and hit `C` (or use the command palette) to open the side-by-side comparative inspection modal.
- One-click **"Pick Winner & Branch"** advances the selected candidate as the new branch head.

### 5. Dual View Switcher (Top Navigation)
- **Spatial Canvas Mode:** The infinite tree-based creative canvas.
- **Studio Grid Mode:** The classic 3-column split view with the fixed 380px control panel and responsive masonry grid.

---

## 🛠️ Tech Stack & Architecture

- **Next.js 14 App Router:** Clean client/server boundaries with route handlers (`/api/generate`, `/api/history`, `/api/items`, `/api/images/[name]`).
- **JavaScript (ES6+):** Pure JavaScript without TypeScript overhead.
- **Tailwind CSS:** Premium black & orange editorial theme (`#0A0A0A` canvas, `#171717` surfaces, `#EA580C` accent), 1px borders, ambient shadows, and shimmer animations.
- **Custom UI Components:** Zero external UI libraries (`Button`, `Dropdown`, `Accordion`, `Skeleton`, `Toast`).
- **Performance:** Dynamic imports for heavy modals, `next/image` optimization with responsive `sizes`, memoized result cards.
- **Accessibility:** Skip-to-content anchor, semantic landmarks, full keyboard navigation (arrows, Enter, Esc), ARIA attributes.

---

## 📁 Project Structure

```text
app/
  layout.js                 # Global HTML root, skip-link, viewport/metadata
  page.js                   # Master view integrating Spatial Canvas & Studio Grid
  globals.css               # Tailwind directives, sleek scrollbars, shimmer keyframes
  api/
    generate/route.js       # POST generation: validates, calls Pollinations, saves image files + nodes, deducts credits
    history/route.js        # GET saved nodes + credits
    items/route.js          # PATCH favorite/upscale, DELETE clear canvas
    images/[name]/route.js  # Serves saved image files from .data/images/
components/
  canvas/
    SpatialCanvas.jsx       # Infinite canvas, SVG branch lines, node placement & zooming
    CommandBar.jsx          # Bottom floating prompt bar with branching context & ⌘K
    CommandPalette.jsx      # ⌘K Command palette for power-user speed
    CompareModal.jsx        # A/B comparison modal with 'Pick Winner' workflow (Hotkey: C)
  layout/
    Navbar.jsx              # View switcher (Canvas vs Grid), ⌘K trigger, credits, user profile
    HistoryBar.jsx          # Filmstrip roll carousel of recent creations
    ControlPanel.jsx        # Fixed 380px studio sidebar for Grid mode
  workspace/
    WorkspaceGrid.jsx       # Active prompt banner, responsive masonry grid, empty/skeleton states
    ResultCard.jsx          # Memoized cards with hover overlay & micro-actions
    PreviewModal.jsx        # Keyboard-navigable full inspector modal with focus trap
  ui/
    Button.jsx              # Reusable button with variants & loading states
    Dropdown.jsx            # ARIA-compliant dropdown with arrow-key navigation
    Accordion.jsx           # Animated height accordion
    Skeleton.jsx            # Shimmer loading cards
    Toast.jsx               # Auto-dismissing slide-in notifications
lib/
  constants.js              # Aspect ratios, real models, style presets, config
  imageService.js           # Pollinations calls, prompt/style composition, key fallback
  store.js                  # Server persistence: .data/db.json + .data/images/
  mockData.js               # Starter prompt ideas only (no fake history)
  utils.js                  # Hashing, clipboard, download, relative time, cn helpers
hooks/
  useGeneration.js          # Workspace state synced with the API (items, credits, branching, compare)
  useMediaQuery.js          # Responsive viewport listener
.data/                      # Local runtime data (gitignored): db.json + images/
PRODUCT_THINKING.md         # Full Product Thinking submission document
```

---

## 🔁 How Generation Actually Works

1. The browser sends `POST /api/generate` with the prompt, style, model, ratio, seed, negative prompt and parent node id.
2. The route builds the final prompt (style presets add their prompt modifier), checks credits and parent lineage, then calls Pollinations.
3. Each image is downloaded and saved as a file in `.data/images/`.
4. Node metadata (`id`, `parentId`, `url`, `seed`, real `model`, `createdAt`, ...) is saved in `.data/db.json`.
5. Credits are deducted only for images that were saved.
6. `GET /api/images/[name]` serves saved files; `GET /api/history` returns saved nodes and credits; `PATCH /api/items` handles favorite and upscale; `DELETE /api/items` clears the canvas and its files.

### Real Models and the API Key

The model selector uses real Pollinations models: **Z-Image Turbo** (`tongyi-mai/z-image-turbo`), **MOSS Image** (`openmoss/moss-image`) and **MAI Image 2.7 Flash** (`microsoft/mai-image-2.7-flash`).

- **With `POLLINATIONS_API_KEY`:** the selected model runs, batches up to 8 images run in parallel, and upscaling works immediately.
- **Without a key:** the app uses the key-free legacy endpoint. That endpoint only runs one anonymous model (`sana`), ignores model selection, and allows 1 image every 45 seconds per network. The app limits no-key generation to 1 image per request, records the real model name (`Sana (no-key fallback)`), and reports this in a notice.

Set the key in `.env.local` (see `.env.example`):

```bash
POLLINATIONS_API_KEY=your_key_here
```

## ⚙️ Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Optional: add your API key for real models and batches
cp .env.example .env.local

# 3. Run local development server
npm run dev

# 4. Build for production
npm run build
npm run start
```
Visit `http://localhost:3000` to interact with Fomi Canvas.
