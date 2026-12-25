# sketch2ride — draw a vehicle with your finger, get a coloured one back

You draw on the screen with your finger: two wheels, then the body. A moment later the same strokes are a shaded cartoon vehicle, in the same place and at the same proportions. Everything runs in the browser: no libraries, no build step, no design tool. Just typed arrays and pixel maths.

Live page: https://moustafamzaalouk.github.io/sketch2ride/

The idea came from a short reel where someone draws a vehicle on a screen with a finger and it turns into a finished cartoon render, made with Python + NumPy + OpenCV. This is the same trick as a self-contained web page that works on a phone.

## What it does

1. You draw with a finger or mouse on the canvas. Strokes are kept as points.
2. About half a second after you lift your finger, the strokes are rasterised and analysed:
   - **Ink** — grayscale, then an integral-image adaptive threshold, so light and heavy strokes both count.
   - **Wheels** — a circular Hough vote over the drawn ink, then every candidate is verified by asking how much of its circumference really lies on a stroke. The best side-by-side pair becomes the wheels.
   - **Body** — the interior of your outline is flood-filled with the drawn strokes acting as walls, then shaded top-to-bottom with a rim, a specular streak, a dark outline, generated cab windows that follow your roof line, a door line and a headlight.
   - **Wheels painted over your circles** — treaded tyre, rim, six spokes, hub.
3. The result replaces the drawing on the same canvas, so it sits exactly where you drew it. A **قبل / بعد** slider shows your raw drawing against the render.

If your outline is open (the flood leaks out), it switches to a fallback: it redraws a cartoon body fitted to your wheels and the extent of your drawing.

## Using it

- Draw on the canvas with your finger. Two closed circles for the wheels first, then the body outline.
- Pick a colour from the swatches; the vehicle repaints.
- Drag **قبل / بعد** to compare with your drawing.
- If the wheels were found in the wrong place, tap **عدّل العجل**, drag the two handles onto your circles, set the radius with the slider.
- **نزّل الصورة** saves the render as a PNG.
- **شوف مثال** draws a sample vehicle for you, so you can see what the app expects.

## How it is built

- `core.js` — the whole pipeline as pure functions over `{data: Uint8ClampedArray, width, height}`. No DOM. It runs unchanged in the browser and in Node (the test harness uses it directly).
- `app.js` — drawing surface, pointer events, canvas rasterising, colour swatches, compare slider, wheel handles, download.
- `index.html` — Arabic RTL UI, no framework.

Roughly 300–500 ms per render for an 1100 px canvas on a laptop, and the whole thing is about 40 KB of JavaScript.

## What works, and what does not

Verified in a real browser on the live page, and on synthetic drawings fed straight into `core.js` (pencil on paper, marker on a dark surface, rotated a few degrees, an open outline, a plain box) at 1200×900:

- **Fill mode works on the live page**: tapping **شوف مثال** draws a sample vehicle (two wheels plus a closed body outline, drawn through the same stroke pipeline as a finger), the two wheels are found automatically, and the render colours the drawn outline itself in about 400 ms on a 774×581 canvas.
- Wheel detection: correct on every closed-circle sketch, within a few pixels of the true centre and radius, including the rotated and dark-background ones.
- Open outlines: falls back to the redrawn body. It works, but the vehicle is a generic shape rather than yours, and your leftover stroke stays visible around it.
- The canvas rescales its strokes when it changes size (a webfont finishing, a phone rotating), so a drawing made before the resize is not distorted.

Honest limits:

- **One vehicle family.** The fill follows your outline, but the generated details (windows, door, headlight) assume a side view of a car-like vehicle facing right. A van seen from the front, or a motorcycle, will look wrong.
- **Wheels must be circles.** Ellipses and open arcs are found less reliably; the manual wheel handles exist for that.
- **Closed shapes only for fill mode.** If your body outline has a gap, the flood leaks out and you get the fallback shape instead of your own.
- **No undo history beyond stroke-by-stroke**, and no redo.
- **No perspective, no layers, no shading controls.** One colour per vehicle, one light direction.
- **Performance on old phones** is untested; the pipeline is single-threaded on the main thread, so a very slow device will show a short pause after each stroke.

## Running it locally

Any static server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

It needs a server rather than `file://` because `app.js` is an ES module.

## Test harness

`test/` holds the synthetic-sketch generators (`gen.py`, `gen2.py`), Node runners that apply the same `core.js` to a PNG (`run.mjs`, `info.mjs`) and the outputs. They read and write raw RGBA through ffmpeg, so no image library is needed:

```bash
cd test
python3 gen2.py
node run.mjs t_marker.png out.png yellow
```
