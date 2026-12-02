"""Download verified model revisions into the ignored local cache."""

import argparse
import hashlib
import os
from pathlib import Path
from urllib.request import urlopen

from partsarc_ai.inference import MODEL_DIR, MODEL_FILES, REVISION

SHA256 = {
    "damage": "8cd9bd96c22491ce5f09b7f5124259e11dd53cf52f8e8665f50d53584578042a",
    "parts": "0aa64f4d1ef79829c41425cb7f9132cd649ac0d5fefca094365e522deed9565e",
    "tyres": "66add98d8a0aa8e86a09781f86b5f7a0811d654d847fa998d856edb4ffc5bef6",
}


def download(name: str) -> Path:
    destination = MODEL_DIR / MODEL_FILES[name]
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and hashlib.sha256(destination.read_bytes()).hexdigest() == SHA256[name]:
        print(f"{name}: verified cached file {destination}")
        return destination
    url = f"https://huggingface.co/beaunix/colcar-vision/resolve/{REVISION}/{MODEL_FILES[name]}?download=true"
    temporary = destination.with_suffix(".download")
    digest = hashlib.sha256()
    with urlopen(url, timeout=60) as source, temporary.open("wb") as output:
        while chunk := source.read(1024 * 1024):
            output.write(chunk)
            digest.update(chunk)
    if digest.hexdigest() != SHA256[name]:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"{name} checksum did not match the published repository file")
    os.replace(temporary, destination)
    print(f"{name}: downloaded and verified {destination}")
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("models", nargs="*", choices=list(MODEL_FILES), default=["damage"])
    args = parser.parse_args()
    for model in args.models:
        download(model)
