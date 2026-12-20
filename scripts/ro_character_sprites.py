"""Shared indexed SPR and ACT transforms for character bodies and equipment."""
from PIL import Image, ImageOps


ACTIONS = ("idle", "walk", "sit", "pickup", "ready", "attack", "hurt",
           "freeze", "dead", "freeze2", "attack2", "attack3", "cast")


def render_pose(images, layers):
    parts = []
    for layer in layers:
        if layer["index"] < 0:
            continue
        if layer["kind"] or layer["color"] != (255, 255, 255, 255):
            raise ValueError("Sprite uses a non-indexed or tinted ACT layer")
        image = images[layer["index"]]
        if layer["mirror"]:
            image = ImageOps.mirror(image)
        if layer["sx"] < 0:
            image = ImageOps.mirror(image)
        if layer["sy"] < 0:
            image = ImageOps.flip(image)
        if (abs(layer["sx"]), abs(layer["sy"])) != (1, 1):
            image = image.resize((max(1, round(image.width * abs(layer["sx"]))),
                                  max(1, round(image.height * abs(layer["sy"])))),
                                 Image.Resampling.NEAREST)
        if layer["angle"]:
            image = image.rotate(-layer["angle"], resample=Image.Resampling.NEAREST, expand=True)
        # Match the existing bodies and heads: floor the top-left coordinate
        # before trimming, so odd-sized frames don't drift right or down.
        left = layer["x"] - (image.width + 1) // 2
        top = layer["y"] - (image.height + 1) // 2
        parts.append((image, left, top))
    if not parts:
        raise ValueError("Empty sprite frame")
    left = min(x for _, x, _ in parts)
    top = min(y for _, _, y in parts)
    right = max(x + image.width for image, x, _ in parts)
    bottom = max(y + image.height for image, _, y in parts)
    canvas = Image.new("RGBA", (right - left, bottom - top))
    for image, x, y in parts:
        canvas.alpha_composite(image, (x - left, y - top))
    box = canvas.getbbox()
    if not box:
        raise ValueError("Transparent sprite frame")
    return canvas.crop(box), (-left - box[0], -top - box[1])
