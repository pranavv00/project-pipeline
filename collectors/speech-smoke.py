"""Manual macOS check. No transcript or sample audio survives the run."""
import subprocess
import tempfile
from pathlib import Path

base = Path(__file__).resolve().parents[1] / ".studio/collectors"
with tempfile.TemporaryDirectory(dir=base) as cwd:
    failures = []
    for voice, phrase in [
        ("Lekha", "नमस्ते दोस्तों, आज हम विज्ञान और नई तकनीक के बारे में बात करेंगे।"),
        ("Samantha", "Hello friends. Today we will talk about science and new technology."),
    ]:
        subprocess.run(["say", "-v", voice, "-o", "sample.aiff", phrase], cwd=cwd, check=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "sample.aiff", "-ar", "16000", "-ac", "1", "speech.wav"], cwd=cwd, check=True)
        result = subprocess.run(["whisper-cli", "-ng", "-m", base / "ggml-small.bin", "-l", "auto", "-f", "speech.wav", "-nt"], cwd=cwd, capture_output=True, text=True)
        if result.returncode:
            failures.append(voice)
            print(voice, "no usable speech", Path(cwd, "speech.wav").stat().st_size, "WAV bytes")
            continue
        print(voice, next((line for line in result.stderr.splitlines() if "auto-detected" in line), ""), len(result.stdout.split()), "words")
        if ("विज्ञान" if voice == "Lekha" else "science") not in result.stdout:
            failures.append(voice)
    if failures:
        raise SystemExit("Speech checks failed for " + ", ".join(failures))
