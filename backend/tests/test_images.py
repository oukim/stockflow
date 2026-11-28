"""Photos produit prises au téléphone : toutes tailles, formats de téléphone, normalisation."""
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image
from pillow_heif import register_heif_opener

from app.config import get_settings

register_heif_opener()

GPS_TAG = 0x8825
ORIENTATION_TAG = 0x0112


def encode(img: Image.Image, fmt: str, **kw) -> bytes:
    buf = BytesIO()
    img.save(buf, fmt, **kw)
    return buf.getvalue()


def phone_jpeg(size=(4032, 3024), orientation=6) -> bytes:
    """Photo type smartphone : grande, pivotée par EXIF (portrait), avec position GPS."""
    img = Image.new("RGB", size, "white")
    img.paste((200, 30, 30), (0, 0, size[0] // 4, size[1]))  # bande rouge à gauche du capteur
    exif = Image.Exif()
    exif[ORIENTATION_TAG] = orientation
    exif[GPS_TAG] = {1: "N", 2: (33.0, 35.0, 0.0), 3: "W", 4: (7.0, 36.0, 0.0)}
    return encode(img, "JPEG", exif=exif, quality=90)


def upload(client, headers, product, data: bytes, name="photo.jpg", mime="image/jpeg"):
    return client.post(f"/api/products/{product['id']}/images", headers=headers,
                       files={"file": (name, data, mime)})


def stored(client, url: str) -> Image.Image:
    r = client.get(url)
    assert r.status_code == 200
    return Image.open(BytesIO(r.content))


def test_phone_photo_is_rotated_resized_and_stripped(client, manager, product):
    r = upload(client, manager, product, phone_jpeg())
    assert r.status_code == 201, r.text
    assert r.json()["url"].endswith(".jpg")
    img = stored(client, r.json()["url"])
    # 4032×3024 pivotée (orientation 6 = 90° horaire) → portrait, réduite à 2000 px de haut
    assert img.size == (1500, 2000)
    # La bande rouge, à gauche sur le capteur, se retrouve en haut une fois redressée
    assert img.getpixel((750, 10))[0] > 150 and img.getpixel((750, 10))[1] < 100
    assert img.getpixel((750, 1990)) == (255, 255, 255) or min(img.getpixel((750, 1990))) > 240
    # Plus d'EXIF : ni orientation résiduelle, ni position GPS
    exif = img.getexif()
    assert GPS_TAG not in exif and ORIENTATION_TAG not in exif


@pytest.mark.parametrize("size", [(120, 90), (640, 480), (1080, 1920)])
def test_any_size_accepted_small_images_not_upscaled(client, manager, product, size):
    r = upload(client, manager, product, encode(Image.new("RGB", size, "blue"), "JPEG"))
    assert r.status_code == 201, r.text
    assert stored(client, r.json()["url"]).size == size


@pytest.mark.parametrize(("fmt", "mime", "name"), [
    ("PNG", "image/png", "capture.png"),
    ("WEBP", "image/webp", "photo.webp"),
    ("HEIF", "image/heic", "IMG_0001.HEIC"),
])
def test_phone_formats_accepted_and_served_as_jpeg(client, manager, product, fmt, mime, name):
    data = encode(Image.new("RGB", (3000, 4000), (10, 120, 60)), fmt)
    r = upload(client, manager, product, data, name, mime)
    assert r.status_code == 201, r.text
    img = stored(client, r.json()["url"])
    assert img.format == "JPEG" and img.size == (1500, 2000)


def test_transparent_png_stays_png(client, manager, product):
    img = Image.new("RGBA", (800, 800), (0, 0, 0, 0))
    img.paste((255, 0, 0, 255), (200, 200, 600, 600))
    r = upload(client, manager, product, encode(img, "PNG"), "logo.png", "image/png")
    assert r.status_code == 201, r.text
    assert r.json()["url"].endswith(".png")
    out = stored(client, r.json()["url"])
    assert out.mode == "RGBA" and out.getpixel((0, 0))[3] == 0


def test_heavy_file_under_limit_accepted(client, manager, product):
    """Photo lourde (bruit, peu compressible) de plus de 8 Mo : acceptée, stockée bien plus légère."""
    import os
    noise = Image.frombytes("RGB", (3000, 3000), os.urandom(3000 * 3000 * 3))
    data = encode(noise, "JPEG", quality=100)
    assert len(data) > 8 * 1024 * 1024
    r = upload(client, manager, product, data)
    assert r.status_code == 201, r.text
    path = Path(get_settings().media_dir) / r.json()["url"].removeprefix(get_settings().media_url).lstrip("/")
    assert path.stat().st_size < len(data) / 2


def test_too_heavy_file_refused(client, manager, product):
    limit = get_settings().image_max_mb * 1024 * 1024
    r = upload(client, manager, product, b"\xff\xd8" + b"0" * limit)
    assert r.status_code == 413 and r.json()["error"]["code"] == "image_too_large"


@pytest.mark.parametrize(("data", "name"), [
    (b"pas une image", "note.txt"),
    (encode(Image.new("RGB", (100, 100)), "GIF"), "anim.gif"),
    (encode(Image.new("RGB", (100, 100)), "BMP"), "scan.bmp"),
])
def test_non_photo_files_refused(client, manager, product, data, name):
    r = upload(client, manager, product, data, name, "application/octet-stream")
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_image"


def test_seller_without_edit_right_cannot_upload(client, make_seller, product):
    _, seller = make_seller(can_edit_products=False)
    r = upload(client, seller, product, encode(Image.new("RGB", (100, 100)), "JPEG"))
    assert r.status_code == 403
