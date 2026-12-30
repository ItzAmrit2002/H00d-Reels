"""Makes pictures with FLUX.2 klein on this Mac, and cuts characters out of their background. The app starts it
with a list of tasks on stdin and reads one JSON line per finished task from stdout. It never goes online."""
import gc
import json
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
import cv2
import numpy as np


def read(path, size=None):
    """The colors, and the transparency if the picture came without a background."""
    img = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError("no character found")
    if img.dtype != np.uint8:
        img = (img / 257).astype(np.uint8)
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    alpha = img[..., 3] if img.shape[2] == 4 else None
    # Some pictures say they are transparent but have a painted background.
    if alpha is not None and (alpha < 32).mean() < 0.05:
        alpha = None
    img = img[..., :3].copy()
    if alpha is not None:
        # Whatever color hides under see-through pixels must not count as a difference between the two pictures.
        img[alpha == 0] = 200
    if size and (img.shape[1], img.shape[0]) != size:
        img = cv2.resize(img, size, interpolation=cv2.INTER_AREA)
        alpha = None if alpha is None else cv2.resize(alpha, size, interpolation=cv2.INTER_AREA)
    return img, alpha


def cut(closed_path, open_path, closed_out, open_out):
    closed, clear = read(closed_path)
    h, w = closed.shape[:2]
    opened, clear_open = read(open_path, (w, h))

    def solid(img):
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
        # The studio background changes slowly from top to bottom, so compare each row with its own edges.
        side = np.concatenate([lab[:, : w // 20], lab[:, -w // 20:]], axis=1)
        row = cv2.GaussianBlur(np.median(side, axis=1).reshape(h, 1, 3), (1, 41), 0)
        diff = lab - row
        far = np.abs(diff[..., 1]) + np.abs(diff[..., 2]) + 0.45 * np.abs(diff[..., 0])
        # Soft shadows are gray and only a little darker; the character is colorful or much darker.
        seed = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
        seed[far > 16] = cv2.GC_PR_FGD
        seed[far > 42] = cv2.GC_FGD
        seed[far < 6] = cv2.GC_BGD
        e = max(4, w // 60)
        seed[:e], seed[:, :e], seed[:, -e:] = cv2.GC_BGD, cv2.GC_BGD, cv2.GC_BGD
        cv2.grabCut(img, seed, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
        mask = np.isin(seed, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        if n < 2:
            raise ValueError("no character found")
        mask = (labels == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
        # Fill small gaps and white eyes, but keep real openings where the background shows, such as between the legs.
        # Shaded eyes can match the background exactly, so holes in the face half are only opened when they are huge.
        rows = np.where(mask.any(axis=1))[0]
        middle = (rows[0] + rows[-1]) / 2
        holes = np.pad(mask, 1)
        cv2.floodFill(holes, None, (0, 0), 2)
        n, labels, stats, _ = cv2.connectedComponentsWithStats((holes[1:-1, 1:-1] == 0).astype(np.uint8))
        for i in range(1, n):
            hole = labels == i
            area, top = stats[i, cv2.CC_STAT_AREA] / mask.sum(), stats[i, cv2.CC_STAT_TOP]
            if area < (0.06 if top < middle else 0.002) or np.median(far[hole]) > 13:
                mask[hole] = 1
        return mask

    def drawn(alpha):
        # Everything that belongs to the character, also a floating hat or drop, but not stray specks.
        mask = (alpha > 100).astype(np.uint8)
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        if n < 2:
            raise ValueError("no character found")
        size = stats[1:, cv2.CC_STAT_AREA]
        return np.isin(labels, 1 + np.where(size > size.max() * 0.004)[0]).astype(np.uint8)

    ready = clear is not None and clear_open is not None
    a, b = (drawn(clear), drawn(clear_open)) if ready else (solid(closed), solid(opened))
    share = a.mean()
    if not 0.08 < share < 0.85:
        raise ValueError(f"the character fills {share:.0%} of the picture")
    overlap = (a & b).sum() / max(1, (a | b).sum())
    if overlap < 0.93:
        raise ValueError(f"the two mouth pictures only match {overlap:.0%}")

    # Anything else that moved between the two pictures would flicker, so only the biggest change, the mouth, is used.
    moved = cv2.GaussianBlur(cv2.absdiff(closed, opened), (0, 0), 2).max(axis=2)
    moved = cv2.morphologyEx(((moved > 14) & (a & b == 1)).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(moved)
    if n < 2:
        raise ValueError("the two mouth pictures are the same")
    mouth = cv2.dilate((labels == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8), np.ones((9, 9), np.uint8))
    soft = cv2.GaussianBlur(mouth.astype(np.float32), (0, 0), 3)[..., None]
    opened, b = (opened * soft + closed * (1 - soft)).astype(np.uint8), a

    ys, xs = np.where(a | b)
    pad = 12
    y0, y1, x0, x1 = max(0, ys.min() - pad), min(h, ys.max() + pad), max(0, xs.min() - pad), min(w, xs.max() + pad)
    for img, m, out in ((closed, a, closed_out), (opened, b, open_out)):
        if ready:
            # The model already made clean edges, so they are kept as they are.
            near = cv2.dilate(m, np.ones((5, 5), np.uint8))
            cv2.imwrite(out, np.dstack([img, clear * near])[y0:y1, x0:x1])
            continue
        inner = cv2.erode(m, np.ones((3, 3), np.uint8))
        alpha = cv2.GaussianBlur(inner * 255.0, (0, 0), 0.9)
        # Edge pixels are mixed with the gray background; borrow color from just inside instead.
        core = cv2.erode(m, np.ones((5, 5), np.uint8))
        clean = cv2.inpaint(img, ((cv2.dilate(m, np.ones((5, 5), np.uint8)) == 1) & (core == 0)).astype(np.uint8), 3, cv2.INPAINT_TELEA)
        cv2.imwrite(out, np.dstack([clean, alpha.astype(np.uint8)])[y0:y1, x0:x1])
    return share, overlap


def main():
    job = json.load(sys.stdin)
    parent = os.getppid()
    loaded = {}

    def model(editing):
        # Imported here because cutting out a character doesn't need the model.
        import mlx.core as mx
        from mflux.models.flux2.variants import Flux2Klein, Flux2KleinEdit
        kind = Flux2KleinEdit if editing else Flux2Klein
        # Without a limit, memory for reuse grows until macOS stops the app on a 16 GB Mac.
        mx.set_cache_limit(1024**3)
        # Drawing from a reference needs the other variant. Only one is kept in memory; loading takes about a second.
        if kind not in loaded:
            loaded.clear()
            gc.collect()
            mx.clear_cache()
            loaded[kind] = kind(model_path=job["model"])
        return loaded[kind]

    def make(prompt, out, seed, width, height, refs=None):
        if os.getppid() != parent:
            sys.exit("the app was closed")
        extra = {"image_paths": refs} if refs else {}
        picture = model(bool(refs)).generate_image(
            seed=seed, prompt=prompt, width=width, height=height, num_inference_steps=4, **extra
        )
        picture.save(path=out, overwrite=True)

    def say(**event):
        print("@" + json.dumps(event), flush=True)

    for task in job["tasks"]:
        if task["kind"] == "cut":
            cut(task["raw"], task["raw_open"], task["closed"], task["open"])
            say(done=task["id"])
            continue
        if task["kind"] == "picture":
            make(task["prompt"], task["out"], task["seed"], 720, 1280)
        else:
            raw, raw_open = task["closed"] + ".raw.png", task["open"] + ".raw.png"
            try:
                for tries in range(3):
                    try:
                        make(task["prompt"], raw, task["seed"] + tries, 1024, 1024)
                        say(step="mouth")
                        make("The same image, unchanged, except that the closed mouth on the character's face, right below its eyes, is now wide open as if shouting. There is only one mouth, and nothing else on the body changes", raw_open, task["seed"] + tries, 1024, 1024, [raw])
                        cut(raw, raw_open, task["closed"], task["open"])
                        break
                    except ValueError as e:
                        if tries == 2:
                            raise
                        say(step="retry", why=str(e))
            finally:
                for f in (raw, raw_open):
                    if os.path.exists(f):
                        os.remove(f)
        say(done=task["id"])


if __name__ == "__main__":
    main()
