"""Robi brzmienia programu (public/samples/inst, public/samples/kit) z bibliotek na licencji CC0.

  python tools/sounds.py <katalog z bibliotekami> [--check]

W katalogu muszą być: VCSL (Versilian Studios), virtuosity_drums (Versilian Studios) i karoryfer.sneakybass (Karoryfer Samples).
Wymaga numpy, scipy, soundfile oraz ffmpeg z libopus. --check tylko porównuje wysokości nagrań z nazwami plików.
Wysokości i pętle trafiają do src/engine/zones.json.
"""
import glob
import json
import os
import re
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, correlate, resample_poly, sosfiltfilt

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "samples")
NOTE = {"c": 0, "db": 1, "c#": 1, "d": 2, "eb": 3, "d#": 3, "e": 4, "f": 5, "gb": 6, "f#": 6, "g": 7, "ab": 8, "g#": 8, "a": 9, "bb": 10, "a#": 10, "b": 11}
V = "VCSL/"
I = V + "Idiophones/Struck Idiophones/"
# plik, które stopnie gamy brać (None = wszystkie), zakres nut, przesunięcie oktawy w nazwach, najdłuższe nagranie [s], pętla, wzmocnienie
INST = {
    "piano": dict(at=V + "Chordophones/Zithers/Grand Piano, Steinway B/Sus/JHPiano_Sus_Close_{n}_vl3_rr1.wav", steps={0, 4, 8}, long=9, kbps=96),
    "epiano": dict(at=V + "Electrophones/TX81Z/FM Piano/FMPiano_{n}_vl2.wav", steps={0, 4, 8}, lo=28, hi=96, long=6, kbps=56),
    "church": dict(at=V + "Aerophones/Edge-blown Aerophones/Pipe Organ/Quiet/*_{n}_rr1.wav", steps=None, long=5, loop=True, kbps=80),
    "upright": dict(at="karoryfer.sneakybass/Samples/finger/sneakybass_{n}_finger_rr1.wav", steps={0, 3, 6, 9}, hi=55, long=5, mono=True, kbps=64),
    "marimba": dict(at=I + "Marimba/Marimba_hit_Outrigger_{n}_med_01.wav", steps=None, long=3, kbps=80),
    "vibes": dict(at=I + "Vibraphone/Soft Mallets/*_{n}_*v2_rr1*.wav", steps=None, long=6, kbps=80),
    "harp": dict(at=V + "Chordophones/Composite Chordophones/Concert Harp/*_{n}_mf*.wav", steps=None, long=6, kbps=80),
}
D = "virtuosity_drums/Samples/"
# [(plik, głośność)], długość [s]
KIT = {
    "kick": ([(D + "kickmic/kick/kickmic_kick_snoff_vl3_rr1.flac", 1), (D + "oh/kick/oh_kick_snoff_vl3_rr1.flac", 0.7)], 0.9),
    "snare": ([(D + "snaremic/snare/snaremic_snare_center_vl9.flac", 1), (D + "oh/snare/oh_snare_center_vl9.flac", 0.8)], 0.9),
    "clap": ([(I + "Claps/Clap_rr1.wav", 1)], 0.8),
    "hat": ([(D + "mid/hh/mid_hh_closed_vl3_rr1.flac", 1), (D + "oh/hh/oh_hh_closed_vl3_rr1.flac", 0.7)], 0.5),
    "openhat": ([(D + "mid/hh/mid_hh_open_vl3_rr1.flac", 1), (D + "oh/hh/oh_hh_open_vl3_rr1.flac", 0.7)], 2.2),
    "tom": ([(D + "mid/htom/mid_htom_center_vl8.flac", 1), (D + "oh/htom/oh_htom_center_vl8.flac", 0.8)], 1.6),
    "rim": ([(D + "mid/snare/mid_snare_stick*_vl8.flac", 1), (D + "oh/snare/oh_snare_stick*_vl8.flac", 0.6)], 0.5),
    "cowbell": ([(I + "Cowbells/Cowbell1_Normal_v3_rr1_Mid.wav", 1)], 0.8),
    "crash": ([(D + "oh/crash/oh_crash_crash_vl3_rr1.flac", 1)], 4.5),
    "shaker": ([(I + "Shaker, Small/Mid_ShakerHighFaster_Down_rr1.wav", 1)], 0.35),
}


def read(path, mono=False):
    x, sr = sf.read(path, dtype="float64", always_2d=True)
    if x.shape[1] == 1 or mono:
        x = x.mean(axis=1, keepdims=True)
    x = x[:, :2]
    if sr != SR:
        g = np.gcd(SR, sr)
        x = resample_poly(x, SR // g, sr // g, axis=0)
    return x


def start(x):
    """Początek dźwięku: bez ciszy, z krótkim zapasem na atak."""
    m = np.abs(x).max(axis=1)
    i = int(np.argmax(m > m.max() * 0.02))
    return max(0, i - int(0.001 * SR))


def tune(x, want):
    """Odstęp od `want` w centach, szukany w promieniu 1,5 oktawy (suma harmonicznych)."""
    a = start(x) + int(0.08 * SR)
    y = x[a:a + SR].mean(axis=1)
    n = 1 << 18
    s = np.abs(np.fft.rfft(y * np.hanning(len(y)), n))
    s = np.sqrt(s)
    f0 = 440 * 2 ** ((want - 69) / 12)
    cents = np.arange(-1800, 1801, 2)
    f = f0 * 2 ** (cents / 1200)
    score = np.zeros(len(f))
    for h in range(1, 9):
        score += np.interp(f * h * n / SR, np.arange(len(s)), s) * 0.85 ** (h - 1)
        score -= 0.5 * np.interp(f * (h - 0.5) * n / SR, np.arange(len(s)), s) * 0.85 ** (h - 1)
    return int(cents[np.argmax(score)])


def fade(x, a, b):
    x = x.copy()
    n = int(a * SR)
    if n:
        x[:n] *= np.linspace(0, 1, n)[:, None]
    n = min(len(x), int(b * SR))
    x[-n:] *= (np.cos(np.linspace(0, np.pi, n)) / 2 + 0.5)[:, None]
    return x


def loop(x):
    """Pętla ze wmieszanym przejściem: szuka miejsca, w którym przebieg najlepiej pasuje do początku pętli."""
    a, n = int(1.6 * SR), int(0.25 * SR)
    ref = x[a - n:a].mean(axis=1)
    lo, hi = a + int(1.5 * SR), min(len(x) - n, a + int(3 * SR))
    y = x[lo - n:hi].mean(axis=1)
    power = np.concatenate([[0], np.cumsum(y ** 2)])
    c = correlate(y, ref, "valid", "fft") / (np.linalg.norm(ref) * np.sqrt(power[n:] - power[:-n]) + 1e-9)
    at, best = lo + int(np.argmax(c)), float(c.max())
    x = x[:at + int(0.05 * SR)].copy()
    w = np.linspace(0, 1, n)[:, None]
    # przy podobnych przebiegach głośność nie zapada się w środku przejścia
    k = np.sqrt((1 - w) ** 2 + w ** 2 + 2 * w * (1 - w) * max(0, best))
    x[at - n:at] = (x[at - n:at] * (1 - w) + x[a - n:a] * w) / k
    x[at:] = x[a:a + len(x) - at]
    return x, a, at, best


def save(x, path, kbps):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    p = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(x.shape[1]), "-i", "-", "-map_metadata", "-1", "-c:a", "libopus", "-b:a", f"{kbps}k", "-f", "ogg", path], input=x.astype("<f4").tobytes())
    p.check_returncode()


def zones(lib, name, o):
    pat = os.path.join(lib, o["at"])
    left, right = pat.split("{n}")
    found = {}
    for f in sorted(glob.glob(glob.escape(left).replace("[*]", "*") + "*" + glob.escape(right).replace("[*]", "*"))):
        m = re.search(r"_([A-Ga-g][#b]?)(-?\d)(?=[_.])", os.path.basename(f))
        if not m:
            continue
        n = NOTE[m[1].lower()] + 12 * (int(m[2]) + 1)
        if o["steps"] is None or n % 12 in o["steps"]:
            found.setdefault(n, f)
    return found


def main():
    lib = sys.argv[1]
    check = "--check" in sys.argv
    table = {}
    for name, o in INST.items():
        found = zones(lib, name, o)
        off = {n: tune(read(f), n) for n, f in found.items()}
        octave = 12 * round(float(np.median(list(off.values()))) / 1200) if off else 0
        print(name, len(found), "oktawa", octave, {n: c - octave * 100 for n, c in off.items()})
        if check:
            continue
        rows = []
        for n, f in sorted(found.items()):
            note = n + octave
            if not o.get("lo", 0) <= note <= o.get("hi", 127):
                continue
            x = read(f, o.get("mono", False))
            x = x[start(x):]
            row = {"n": note}
            cents = off[n] - octave * 100
            if abs(cents) > 60:
                print("  podejrzana wysokość", note, cents)
                cents = 0
            if abs(cents) >= 4:
                row["c"] = cents
            if o.get("loop"):
                x, a, b, q = loop(x)
                row["a"], row["b"] = a, b
                print("  pętla", note, round(q, 3))
                x = fade(x, 0.004, 0.005)
            else:
                # wysokie nuty gasną szybciej
                long = o["long"] * min(1, 1.25 - max(0, note - 48) / 80)
                x = x[:int(long * SR)]
                e = np.sqrt(np.convolve((x ** 2).mean(axis=1), np.ones(2400) / 2400, "same"))
                last = len(e) - int(np.argmax(e[::-1] > e.max() * 0.0015))
                x = fade(x[:max(last, SR // 4)], 0, min(1.5, len(x) / SR / 3))
            rms = np.sqrt((x[:int(0.5 * SR)] ** 2).mean())
            x *= min(0.13 / rms, 0.9 / np.abs(x).max())
            save(x, os.path.join(OUT, "inst", name, f"{note}.ogg"), o["kbps"])
            rows.append(row)
        table[name] = rows
    if check:
        return
    json.dump(table, open(os.path.join(ROOT, "src", "engine", "zones.json"), "w", encoding="utf-8", newline="\n"), separators=(",", ":"))
    for name, (parts, long) in KIT.items():
        mix = np.zeros((int(long * SR), 2))
        for pat, g in parts:
            f = sorted(glob.glob(os.path.join(lib, pat)))[0]
            x = read(f)
            x = x[start(x):][:len(mix)]
            mix[:len(x)] += x / np.abs(x).max() * g
        if name != "kick":
            mix = sosfiltfilt(butter(2, 45, "high", fs=SR, output="sos"), mix, axis=0)
        mix = fade(mix, 0, long * 0.5)
        mix *= 0.9 / np.abs(mix).max()
        save(mix, os.path.join(OUT, "kit", f"{name}.ogg"), 96)


main()
