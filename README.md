# sketch2ride — draw a vehicle by hand, get a coloured one back

A drawing on paper becomes a shaded cartoon vehicle, in place, at the size you drew it. Everything runs in the browser: no libraries, no build step, no design tool. Just typed arrays and pixel maths.

Live page: https://moustafamzaalouk.github.io/sketch2ride/

The idea came from a short reel that draws a truck with a marker straight on a kitchen counter and turns it into a finished cartoon truck with Python + NumPy + OpenCV. This is the same trick as a self-contained web app that works from a phone camera photo.

## What it does

1. You photograph a hand-drawn vehicle: two wheels (closed circles) and a body outline.
2. The app finds the ink: grayscale → integral image → adaptive threshold, so a pencil on paper and a marker on a dark counter both work.
3. It finds the two wheels with a circular Hough vote, then verifies every candidate by asking how much of its circumference really lies on drawn ink. The best matching pair that sits side by side becomes the wheels.
4. It fills the shape you actually drew: the interior of your outline is flood-filled (the ink acts as a wall), shaded top-to-bottom, given a rim, a specular streak, a dark outline, generated cab windows that follow your roof line, a door line and a headlight.
5. Wheels are painted over your drawn circles: treaded tyre, rim, six spokes, hub.
6. The paint is composited back over your photo, multiplied by the photo's own brightness so the surface texture still shows through, plus a soft contact shadow.

If your outline is open (the flood leaks out), it switches to a fallback: it redraws a cartoon body fitted to your wheels and the extent of your drawing.

## Using it

- Open the page, tap **صوّر رسمتك** (take a photo / choose an image), or **جرّب مثال جاهز** to run it on the included sketch.
- Pick a body colour; drag the **قبل / بعد** slider to compare with your drawing.
- If the wheels were found in the wrong place, tap **عدّل العجل**, drag the two handles onto your wheels, set the radius with the slider, and it repaints.
- **نزّل الصورة** saves the result as a PNG.

## How it is built

- `core.js` — the whole pipeline as pure functions over `{data: Uint8ClampedArray, width, height}`. No DOM. Runs in the browser and in Node (the test harness uses it directly).
- `app.js` — camera/upload, canvas, colour swatches, compare slider, wheel handles, download.
- `index.html` — Arabic RTL UI, no framework.

Roughly 400 ms for a 1200×900 photo on a laptop, and the whole thing is under 40 KB of JavaScript.

## What works, and what does not

Tested on nine synthetic sketches (pencil on paper, marker on a dark counter, rotated, an open outline, a plain box) at 1200×900:

- Wheel detection: correct on all closed-circle sketches (within a few pixels of the true centre and radius), including the rotated and dark-background ones.
- Fill mode: renders a clean coloured vehicle on all of those.
- Open outlines: falls back to the redrawn body. It works, but the vehicle is a generic shape rather than yours, and your leftover outline stays visible around it.

Not verified, and honest limits:

- **Real phone photos are untested.** All testing was on synthetic images. A photo with a hand in frame, a strong shadow across the paper, or a page seen at a steep angle will likely need the manual wheel handles.
- **Wheels drawn as ellipses** (common when the phone is tilted) are found less reliably than circles; the manual handles exist for that.
- **One vehicle shape family.** The fill follows your outline, but the generated details (windows, door, headlight) assume a side view of a car-like vehicle facing right. A van seen from the front, or a motorcycle, will look wrong.
- **No perspective correction.** The paint follows the photo as drawn, so a photo taken at an angle stays at that angle.
- **The countertop in the original reel is not reproduced**: the app paints on your photo, it does not remove the table.

## Running it locally

Any static server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

It needs a server rather than `file://` because `app.js` is an ES module.

## Test harness

`test/` holds the synthetic-sketch generator (`gen.py`, `gen2.py`), a Node runner that applies the same `core.js` to a PNG (`run.mjs`, `info.mjs`) and the outputs. It reads and writes raw RGBA through ffmpeg, so no image library is needed:

```bash
cd test
python3 gen2.py
node run.mjs t_marker.png out.png yellow
```
