# 🍊 Fruit Quality Inspector — AI Dashboard

A **machine vision web dashboard** that simulates a 7-stage AI-powered fruit quality inspection pipeline entirely in the browser. No server, no backend — pure HTML, CSS, and JavaScript.

---

## 🌐 Live Demo

> Open `index.html` in any modern browser, or serve locally:
> ```bash
> python -m http.server 7890
> # then visit http://localhost:7890
> ```

---

## 🔬 Pipeline Stages

| Stage | Section | Technique |
|-------|---------|-----------|
| S1 | Image Upload & Preview | File API + Canvas, RGB histogram |
| S2 | Edge Detection | Gaussian blur → Sobel gradient → Canny thresholding |
| S3 | GrabCut Segmentation | HSV-space background sampling + morphological dilation |
| S4 | YOLO Object Detection | Per-pixel HSV fruit mask → connected components → NMS |
| S5 | CNN Training Simulation | MobileNetV2 transfer learning visualisation (Chart.js) |
| S6 | Scene Report | Automated Pass/Fail verdict + annotated report image + CSV export |
| S7 | Live Webcam | Real-time frame analysis with persistent bounding box overlay |

---

## ✨ Features

- **7-section interactive pipeline** — each stage can be run independently or all at once
- **HSV-based fruit detection** — detects orange, apple, banana, lime, and grape colour ranges
- **Connected-component blob detection** with Union-Find and morphological bridge fills
- **Non-maximum suppression (NMS)** to eliminate duplicate detections
- **Post-merge step** to combine split blobs from watermarks or shadows
- **Vivid-pixel ratio freshness** — shadow-robust Fresh vs Defective classification
- **Live webcam** with flicker-free persistent bounding box overlay
- **Scroll-reveal animations** and auto nav highlight
- **Mobile-responsive** with hamburger sidebar toggle
- **Export** annotated report image (PNG) and detection data (CSV)
- **Dark glassmorphism UI** with neon accents, Chart.js visualisations

---

## 🏗️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Structure | HTML5 / Semantic markup |
| Styling | Vanilla CSS (custom design system, CSS variables) |
| Logic | Vanilla JavaScript (ES2020+) |
| Charts | [Chart.js](https://www.chartjs.org/) via CDN |
| Fonts | Google Fonts — Inter + JetBrains Mono |
| Camera | WebRTC `getUserMedia` API |
| Image | HTML5 Canvas 2D API |

---

## 📁 Project Structure

```
fruit_inspection/
├── index.html      # App shell — 7 pipeline sections
├── style.css       # Design system, layout, animations
├── app.js          # Core logic — image processing, detection, webcam
└── README.md
```

---

## 🧪 How to Use

1. **Upload** a fruit image (JPG/PNG/WebP) via drag & drop or file picker
2. Click **Run Edge Detection** → see Canny edges and pixel density stats
3. Click **Run Segmentation** → GrabCut mask with 4-label colour coding
4. Click **Run Detection** → YOLO-style boxes with Fresh/Defective verdict per fruit
5. Click **Simulate Training** → watch MobileNetV2 accuracy/loss curves animate
6. View the **Scene Report** → overall Pass/Fail verdict, export PNG or CSV
7. Click **Start Webcam** → hold fruits up to the camera for live inspection

Or click **⚡ Run Full Pipeline** in the sidebar to execute all stages automatically.

---

## 🤖 Detection Algorithm

The simulated YOLO pipeline (implemented in pure JS):

```
RGB pixels → HSV conversion
         → isFruitPixel() — hue/saturation/value thresholds
         → Adaptive grid cell density map
         → Bridge cells (morphological closing)
         → Union-Find connected components
         → Bounding box per blob
         → Non-maximum suppression (NMS)
         → mergeNearbyBoxes() — vertical split fix
         → Vivid-pixel ratio → Fresh / Defective classification
```

---

## 📸 Screenshots

> Run the dashboard and use the screenshot feature (S7 → Screenshot button) to capture results.

---

## 📄 License

MIT — free to use for academic and personal projects.
