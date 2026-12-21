Make a 15-minute documentary video called "How We Taught Machines to Think",
the history of AI from Leibniz (1670s) to ChatGPT and the 2024 Nobel Prize.
Build it entirely in code. No stock footage, no AI image or video generators.

STORY
- Cold open: Turing's 1950 question "Can machines think?", typed on a page.
- 9 chapters, each with a title card (chapter number, title, years, a timeline
  ruler showing where we are in history):
  1 The Dream of Reckoning (Leibniz, Babbage, Lovelace, Boole)
  2 The Imitation Game (Turing machine, McCulloch-Pitts neuron, Bletchley, ENIAC, Turing test)
  3 A Summer at Dartmouth (1956, Logic Theorist, Samuel's checkers, "machine learning")
  4 The Perceptron (Mark I, the 1958 press hype, Minsky & Papert, XOR)
  5 The First Winter (ELIZA, Shakey, combinatorial explosion, Lighthill report)
  6 Rules of the Experts (MYCIN, XCON, Fifth Generation, brittleness, 1987 crash)
  7 Learning from Mistakes (backpropagation, LeCun's check reading, Deep Blue)
  8 The Deep Learning Big Bang (ImageNet, GPUs, AlexNet, AlphaGo and Move 37)
  9 Attention (Transformer, next-word prediction, scale, ChatGPT, Nobel 2024)
- Epilogue: "So. Can machines think?", then three portraits-as-initials
  (Leibniz, Lovelace, Turing), ending on "> What do you think?", then credits
  with key sources.
- Check every fact, date and number. No invented quotes.

HOOK (first 25 seconds)
TV static, then 11 flash-cuts of the film's biggest moments with their years,
speeding up over a heartbeat, ending in a boom. Then the true reveal: "Everything
you are about to see was drawn by code" (real source code scrolls), "Every word
was written by a machine" (the script scrolls), "And this voice? It isn't human
either" (live waveform glitches into NOT HUMAN). Rewind the year from 2026 to
1950: "It all began with a single question."

LOOK
- Each era has its own look: sepia engravings on paper with grain, dust and
  scratches (1600s-1940s); black-and-white "photo prints" with slow zoom and pan
  (1950s-60s); green CRT terminal (ELIZA); icy blue (AI winters); amber 80s
  screens (expert systems); dark navy with cyan and gold glowing neural networks
  (modern).
- Old photos are drawn illustrations labelled "illustration". Never draw a real
  person's face: show people as name cards with initials, name, dates and role.
- Every narration line is animated literally: rolling result wheels, a working
  Turing machine, a perceptron learning on screen, an A* path planner, real
  ImageNet error-rate bars, a Go board with Move 37, attention arcs between words.
- Burned-in subtitles timed to each spoken sentence.

SOUND
- Narration from an open-source TTS model (e.g. Kokoro). Synthesize sentence by
  sentence and record timings so visuals and subtitles sync to the speech. Respell
  hard names so they're pronounced right.
- Synthesized score that changes with the era, and timed sound effects for every
  on-screen action (typewriter, projector, relays, gears, chess, Go stones,
  glitches, whooshes, impacts). Duck the music under the voice, add light reverb.

METHOD
- script.json (captions + spoken text) -> TTS -> timeline.json -> one JS file per
  chapter drawn with @napi-rs/canvas at 1280x720, 30 fps, piped into ffmpeg
  (one MP4 per chapter) -> concat -> Python (numpy/scipy) for music, effects and mix.
- Before rendering video, draw still frames at the busiest moments of each
  chapter, look at them, and fix overlaps, clipping and unreadable text.
- Deliver a full-quality MP4, a smaller phone copy, and the source as a zip.
