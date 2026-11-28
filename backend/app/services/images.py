"""Photos produit : acceptées telles qu'elles sortent d'un téléphone, puis normalisées.

- Formats : JPG (dont MPO, Samsung…), PNG, WEBP, HEIC/HEIF (iPhone), AVIF. Aucune taille minimale.
- Orientation EXIF appliquée (photo prise en portrait qui apparaîtrait couchée).
- Réduction au plus grand côté `max_side` (2000 px par défaut) : pages plus légères, stockage maîtrisé.
- Métadonnées retirées (EXIF, dont la position GPS du téléphone) : seul le profil couleur est gardé.
- Sortie : JPEG (qualité 85), ou PNG si l'image a une vraie transparence.
"""
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from app.errors import AppError

register_heif_opener()  # HEIC / HEIF (format par défaut des iPhone)

# Au-delà, refus sans décoder (image piégée « décompression bombe ») ; 250 Mpx couvre les capteurs 200 Mpx.
Image.MAX_IMAGE_PIXELS = 250_000_000

ACCEPTED_FORMATS = {"JPEG", "MPO", "PNG", "WEBP", "HEIF", "AVIF"}
FORMATS_LABEL = "JPG, PNG, WEBP ou HEIC"


def _invalid(message: str = "Fichier image illisible.") -> AppError:
    return AppError(422, "invalid_image", message)


def _has_transparency(img: Image.Image) -> bool:
    if img.mode == "P":
        return "transparency" in img.info
    if img.mode in ("RGBA", "LA", "PA"):
        return img.getchannel("A").getextrema()[0] < 255
    return False


def normalize_photo(raw: bytes, max_side: int) -> tuple[bytes, str]:
    """Renvoie (octets, extension) de la photo prête à être servie. Lève 422 invalid_image."""
    try:
        Image.open(BytesIO(raw)).verify()
        img = Image.open(BytesIO(raw))
        if img.format not in ACCEPTED_FORMATS:
            raise _invalid(f"Format non pris en charge. Formats acceptés : {FORMATS_LABEL}.")
        icc = img.info.get("icc_profile")
        if img.format in ("JPEG", "MPO"):
            img.draft("RGB", (max_side, max_side))  # décodage à échelle réduite : rapide et peu de mémoire
        img = ImageOps.exif_transpose(img)
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    except Image.DecompressionBombError:
        raise _invalid("Image trop grande pour être traitée.")
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise _invalid()

    out = BytesIO()
    extra = {"icc_profile": icc} if icc else {}
    if _has_transparency(img):
        img.convert("RGBA").save(out, "PNG", optimize=True, **extra)
        return out.getvalue(), "png"
    img.convert("RGB").save(out, "JPEG", quality=85, optimize=True, progressive=True, **extra)
    return out.getvalue(), "jpg"
